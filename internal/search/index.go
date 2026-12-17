package search

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"phpide/internal/ignore"
)

const (
	// maxIncremental is the largest change batch applied path by path; larger
	// batches (composer install, git checkout) trigger a rebuild instead.
	maxIncremental = 500
	// rebuildDelay coalesces rebuilds while a burst of changes goes on.
	rebuildDelay = 300 * time.Millisecond
)

// Index is the in-memory list of a folder's files for quick open. Files that
// .gitignore excludes are left out, like VS Code's quick open.
type Index struct {
	mu       sync.RWMutex
	root     string
	matcher  *ignore.Matcher
	paths    []string // root-relative, "/"-separated
	lower    []string // lowercased paths, for matching
	where    map[string]int
	ready    bool   // a full build has finished for root
	gen      uint64 // bumped by each rebuild; stale builds are dropped
	debounce *time.Timer

	// Changes that arrive during a build are queued and applied after it,
	// since the walk may already have passed the folders they touch.
	building      bool
	queued        []string
	queueOverflow bool
}

// NewIndex creates an empty index.
func NewIndex() *Index { return &Index{where: map[string]int{}} }

// Rebuild indexes root from scratch in the background.
func (x *Index) Rebuild(root string) {
	x.mu.Lock()
	if x.root != root {
		x.root = root
		x.ready = false
		x.paths, x.lower, x.where = nil, nil, map[string]int{}
	}
	x.gen++
	gen := x.gen
	x.building = true
	x.queued, x.queueOverflow = nil, false
	x.mu.Unlock()
	go x.build(root, gen)
}

// scheduleRebuild rebuilds after the changes stop for rebuildDelay.
func (x *Index) scheduleRebuild() {
	x.mu.Lock()
	defer x.mu.Unlock()
	root := x.root
	if root == "" {
		return
	}
	if x.debounce != nil {
		x.debounce.Stop()
	}
	x.debounce = time.AfterFunc(rebuildDelay, func() { x.Rebuild(root) })
}

func (x *Index) build(root string, gen uint64) {
	m := ignore.NewMatcher(root)
	var paths []string
	walkInto(root, "", m, func(rel string) bool {
		paths = append(paths, rel)
		return x.current(gen)
	})
	if !x.current(gen) {
		return
	}
	lower := make([]string, len(paths))
	where := make(map[string]int, len(paths))
	for i, p := range paths {
		lower[i] = strings.ToLower(p)
		where[p] = i
	}
	x.mu.Lock()
	if gen != x.gen {
		x.mu.Unlock()
		return
	}
	x.matcher, x.paths, x.lower, x.where, x.ready = m, paths, lower, where, true
	x.building = false
	queued, overflow := x.queued, x.queueOverflow
	x.queued, x.queueOverflow = nil, false
	x.mu.Unlock()
	if overflow || len(queued) > 0 {
		x.Apply(root, queued, overflow)
	}
}

func (x *Index) current(gen uint64) bool {
	x.mu.RLock()
	defer x.mu.RUnlock()
	return gen == x.gen
}

// walkInto calls add for every non-ignored file under the root-relative folder
// dir (or for dir itself when it is a file). add returns false to stop.
func walkInto(root, dir string, m *ignore.Matcher, add func(rel string) bool) {
	start := filepath.Join(root, filepath.FromSlash(dir))
	_ = filepath.WalkDir(start, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			if d != nil && d.IsDir() {
				return fs.SkipDir // unreadable folder: skip it, keep going
			}
			return nil
		}
		r, err := filepath.Rel(root, p)
		if err != nil || r == "." {
			return nil
		}
		rel := filepath.ToSlash(r)
		if m.IgnoredHere(rel, d.IsDir()) {
			if d.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if d.IsDir() || d.Type()&fs.ModeSymlink != 0 && isDirLink(p) {
			return nil // symlinked folders are listed in the explorer but not indexed
		}
		if !add(rel) {
			return fs.SkipAll
		}
		return nil
	})
}

func isDirLink(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.IsDir()
}

// Apply updates the index for a batch of changed root-relative paths.
func (x *Index) Apply(root string, paths []string, overflow bool) {
	x.mu.Lock()
	if root != x.root {
		x.mu.Unlock()
		return
	}
	if x.building {
		if overflow || len(x.queued)+len(paths) > maxIncremental {
			x.queued, x.queueOverflow = nil, true
		} else if !x.queueOverflow {
			x.queued = append(x.queued, paths...)
		}
		x.mu.Unlock()
		return
	}
	m := x.matcher
	x.mu.Unlock()
	if overflow || len(paths) > maxIncremental {
		x.scheduleRebuild()
		return
	}
	for _, p := range paths {
		if p == ".gitignore" || strings.HasSuffix(p, "/.gitignore") {
			x.scheduleRebuild() // the rules changed: what is ignored may differ anywhere below
			return
		}
	}
	for _, p := range paths {
		st, err := os.Stat(filepath.Join(root, filepath.FromSlash(p)))
		switch {
		case errors.Is(err, fs.ErrNotExist):
			x.removeTree(p)
		case err != nil:
			continue
		case m.Ignored(p, st.IsDir()):
			x.removeTree(p) // e.g. a file moved into vendor/
		case st.IsDir():
			walkInto(root, p, m, func(rel string) bool { x.add(rel); return true })
		default:
			x.add(p)
		}
	}
}

func (x *Index) add(p string) {
	x.mu.Lock()
	defer x.mu.Unlock()
	if _, ok := x.where[p]; ok {
		return
	}
	x.where[p] = len(x.paths)
	x.paths = append(x.paths, p)
	x.lower = append(x.lower, strings.ToLower(p))
}

// removeTree removes p, and everything under it when p was a folder.
func (x *Index) removeTree(p string) {
	x.mu.Lock()
	defer x.mu.Unlock()
	if i, ok := x.where[p]; ok {
		x.removeAt(i)
		return
	}
	prefix := p + "/"
	for i := len(x.paths) - 1; i >= 0; i-- {
		if strings.HasPrefix(x.paths[i], prefix) {
			x.removeAt(i)
		}
	}
}

// removeAt deletes entry i by moving the last entry into its place.
func (x *Index) removeAt(i int) {
	last := len(x.paths) - 1
	delete(x.where, x.paths[i])
	if i != last {
		x.paths[i], x.lower[i] = x.paths[last], x.lower[last]
		x.where[x.paths[i]] = i
	}
	x.paths, x.lower = x.paths[:last], x.lower[:last]
}

// Query returns the best matches for q, the number of matches, the number of
// indexed files, and whether the first build is still running.
func (x *Index) Query(q string, limit int) (items []Match, total, files int, indexing bool) {
	x.mu.RLock()
	defer x.mu.RUnlock()
	pq := parseQuery(q)
	if len(pq) > 0 {
		items, total = rank(x.paths, x.lower, pq, limit)
	}
	return items, total, len(x.paths), !x.ready && x.root != ""
}

// Snapshot returns the folder, a copy of its indexed paths, and whether the
// first build has finished.
func (x *Index) Snapshot() (root string, paths []string, ready bool) {
	x.mu.RLock()
	defer x.mu.RUnlock()
	return x.root, append([]string(nil), x.paths...), x.ready
}
