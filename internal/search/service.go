package search

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"phpide/internal/ipc"
	"phpide/internal/workspace"
)

// Events of the workspace text search.
const (
	EventResults = "search:results" // TextResults: a batch of files with matches
	EventDone    = "search:done"    // TextDone
)

// TextResults is a batch of results of search ID.
type TextResults struct {
	ID    int           `json:"id"`
	Files []FileMatches `json:"files"`
}

// TextDone ends search ID.
type TextDone struct {
	ID         int    `json:"id"`
	Matches    int    `json:"matches"`
	Files      int    `json:"files"`
	Truncated  bool   `json:"truncated"`
	Error      string `json:"error,omitempty"`
	DurationMs int64  `json:"durationMs"`
}

// ReplaceRequest replaces the matches of Query in Paths (root-relative).
type ReplaceRequest struct {
	Query       TextQuery `json:"query"`
	Replacement string    `json:"replacement"`
	Paths       []string  `json:"paths"`
}

// ReplaceResult says what was replaced; Errors are per file.
type ReplaceResult struct {
	Replaced int               `json:"replaced"`
	Files    int               `json:"files"`
	Errors   map[string]string `json:"errors,omitempty"`
}

// QuickOpenResult is the answer to one quick open query.
type QuickOpenResult struct {
	Items    []Match `json:"items"`
	Total    int     `json:"total"`    // all matches, of which Items are the best
	Files    int     `json:"files"`    // files in the index
	Indexing bool    `json:"indexing"` // the first index build is still running
}

// Service answers quick open queries. Exported methods are bound to the UI.
type Service struct {
	rt  *ipc.Runtime
	idx *Index

	mu     sync.Mutex
	nextID int
	cancel context.CancelFunc // of the running text search
}

// New creates the search service; it follows the open folder and its changes.
func New(rt *ipc.Runtime) *Service {
	s := &Service{rt: rt, idx: NewIndex()}
	rt.On(workspace.EventOpened, func(d any) {
		if info, ok := d.(*workspace.Info); ok && info != nil {
			s.idx.Rebuild(info.Root)
		}
	})
	rt.On(workspace.EventChanged, func(d any) {
		if c, ok := d.(workspace.Changes); ok {
			// off the watcher's goroutine: Apply stats files and may walk folders
			go s.idx.Apply(c.Root, c.Paths, c.Overflow)
		}
	})
	return s
}

// QuickOpen returns the files best matching query (at most limit, up to 200).
func (s *Service) QuickOpen(query string, limit int) *QuickOpenResult {
	if limit <= 0 || limit > 200 {
		limit = 200
	}
	if len(query) > 256 {
		query = query[:256]
	}
	items, total, files, indexing := s.idx.Query(query, limit)
	if items == nil {
		items = []Match{}
	}
	return &QuickOpenResult{Items: items, Total: total, Files: files, Indexing: indexing}
}

// Search starts a workspace text search and returns its id. Results arrive as
// "search:results" events, batched about every 50 ms, then "search:done". A new
// search cancels the running one.
func (s *Service) Search(q TextQuery) int {
	s.mu.Lock()
	if s.cancel != nil {
		s.cancel()
	}
	s.nextID++
	id := s.nextID
	ctx, cancel := context.WithCancel(context.Background())
	s.cancel = cancel
	s.mu.Unlock()
	go s.run(ctx, id, q)
	return id
}

// CancelSearch stops the running search.
func (s *Service) CancelSearch() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cancel != nil {
		s.cancel()
		s.cancel = nil
	}
}

func (s *Service) run(ctx context.Context, id int, q TextQuery) {
	start := time.Now()
	done := TextDone{ID: id}
	defer func() {
		if ctx.Err() == nil { // a newer search replaced this one: say nothing
			done.DurationMs = time.Since(start).Milliseconds()
			s.rt.Emit(EventDone, done)
		}
	}()
	if _, err := q.Compile(); err != nil {
		done.Error = err.Error()
		return
	}
	// the first index build may still be running
	root, paths, ready := s.idx.Snapshot()
	for !ready && root != "" {
		select {
		case <-ctx.Done():
			return
		case <-time.After(50 * time.Millisecond):
		}
		root, paths, ready = s.idx.Snapshot()
	}
	if root == "" {
		done.Error = "no folder is open"
		return
	}

	var mu sync.Mutex
	var batch []FileMatches
	flush := func() {
		mu.Lock()
		b := batch
		batch = nil
		mu.Unlock()
		if len(b) > 0 && ctx.Err() == nil {
			s.rt.Emit(EventResults, TextResults{ID: id, Files: b})
		}
	}
	stop := make(chan struct{})
	flushed := make(chan struct{})
	go func() {
		defer close(flushed)
		t := time.NewTicker(50 * time.Millisecond)
		defer t.Stop()
		for {
			select {
			case <-t.C:
				flush()
			case <-stop:
				return
			}
		}
	}()
	files := 0
	total, truncated, err := SearchFiles(ctx, root, sortedCopy(paths), q, func(fm FileMatches) {
		mu.Lock()
		batch = append(batch, fm)
		files++
		mu.Unlock()
	})
	close(stop)
	<-flushed
	flush()
	done.Matches, done.Files, done.Truncated = total, files, truncated
	if err != nil {
		done.Error = err.Error()
	}
}

// Replace replaces the query's matches in the given files on disk. Open tabs
// pick the change up through the file watcher.
func (s *Service) Replace(req ReplaceRequest) (*ReplaceResult, error) {
	root, _, _ := s.idx.Snapshot()
	if root == "" {
		return nil, errors.New("no folder is open")
	}
	if _, err := req.Query.Compile(); err != nil {
		return nil, err
	}
	res := &ReplaceResult{}
	for _, rel := range req.Paths {
		abs := filepath.Join(root, filepath.FromSlash(rel))
		if r, err := filepath.Rel(root, abs); err != nil || strings.HasPrefix(r, "..") || filepath.IsAbs(rel) {
			setErr(res, rel, "outside the folder")
			continue
		}
		n, err := ReplaceInFile(abs, req.Query, req.Replacement)
		if err != nil {
			setErr(res, rel, err.Error())
			continue
		}
		if n > 0 {
			res.Replaced += n
			res.Files++
		}
	}
	return res, nil
}

func setErr(r *ReplaceResult, rel, msg string) {
	if r.Errors == nil {
		r.Errors = map[string]string{}
	}
	r.Errors[rel] = msg
}
