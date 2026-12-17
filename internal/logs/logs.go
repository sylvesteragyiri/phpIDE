// Package logs follows the Laravel application's log file and serves it to the
// Laravel Logs panel (LOG-001–LOG-010). Exported methods of Service are bound to the UI.
package logs

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"phpide/internal/ipc"
	"phpide/internal/laravel/project"
	"phpide/internal/laravel/runtime"
	"phpide/internal/logs/buffer"
	"phpide/internal/logs/parser"
	"phpide/internal/logs/tail"
	"phpide/internal/workspace"
)

// EventUpdated is emitted with a Status when entries were added or the view
// must be reloaded (Reset). The UI re-queries; it never receives entries in events.
const EventUpdated = "logs:updated"

const (
	initialTail = 2 << 20 // read at most the last 2 MB when opening a file (LOG-004)
	maxEntries  = 100_000 // entries kept in memory (LOG-008)
	pollEvery   = 500 * time.Millisecond
)

// Status describes what the panel shows.
type Status struct {
	Available bool     `json:"available"` // a Laravel project is open
	File      string   `json:"file"`      // root-relative path of the followed file
	Exists    bool     `json:"exists"`    // the followed file exists yet
	Files     []string `json:"files"`     // .log files in storage/logs, newest first
	Reset     bool     `json:"reset"`     // earlier entries are gone (truncated, switched, cleared)
}

// Frame is a stack frame with the matching project file, when there is one.
type Frame struct {
	parser.Frame
	Path   string `json:"path"`   // root-relative, "/"-separated; "" outside the project
	Vendor bool   `json:"vendor"` // under vendor/: collapsed by default (LOG-009)
}

// Detail is a whole entry, for the detail pane.
type Detail struct {
	buffer.Entry
	Frames []Frame `json:"frames"`
}

// Service follows one log file of the open project.
type Service struct {
	rt *ipc.Runtime

	mu       sync.Mutex
	root     string
	file     string // root-relative; "" when no Laravel project is open
	chosen   bool   // the user picked the file; do not switch on rotation
	follower *tail.Follower
	exists   bool
	gen      int
	buf      *buffer.Buffer
	wake     chan struct{}
}

// New creates the service; it follows the open folder.
func New(rt *ipc.Runtime) *Service {
	s := &Service{rt: rt, buf: buffer.New(maxEntries), wake: make(chan struct{}, 1)}
	rt.On(workspace.EventOpened, func(d any) {
		if info, ok := d.(*workspace.Info); ok && info != nil {
			s.openProject(info.Root)
		}
	})
	rt.On(workspace.EventChanged, func(d any) {
		if c, ok := d.(workspace.Changes); ok && touchesLogs(c) {
			s.poke()
		}
	})
	stop := make(chan struct{})
	rt.OnShutdown(func() { close(stop) })
	go s.loop(stop)
	return s
}

func touchesLogs(c workspace.Changes) bool {
	if c.Overflow {
		return true
	}
	for _, p := range c.Paths {
		if strings.HasPrefix(p, tail.LogsDir+"/") {
			return true
		}
	}
	return false
}

func (s *Service) poke() {
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

func (s *Service) openProject(root string) {
	s.mu.Lock()
	s.gen++
	s.root, s.file, s.chosen, s.follower, s.exists = root, "", false, nil, false
	if project.Detect(root).IsLaravel {
		s.file, _ = tail.Discover(root, project.ReadEnv(root))
		s.follower = tail.NewFollower(filepath.Join(root, filepath.FromSlash(s.file)), initialTail)
	}
	s.buf.Reset()
	s.mu.Unlock()
	s.emit(true)
	s.poke()
}

func (s *Service) loop(stop chan struct{}) {
	t := time.NewTicker(pollEvery)
	defer t.Stop()
	for {
		select {
		case <-stop:
			return
		case <-t.C:
		case <-s.wake:
		}
		s.poll()
	}
}

// poll reads what was appended, and moves to a new daily file when one appears.
func (s *Service) poll() {
	s.mu.Lock()
	if s.follower == nil {
		s.mu.Unlock()
		return
	}
	if !s.chosen && s.exists {
		// daily channel: today's file replaces yesterday's
		if next, _ := tail.Discover(s.root, project.ReadEnv(s.root)); next != s.file && strings.HasPrefix(filepath.Base(next), "laravel-") {
			s.file = next
			s.follower = tail.NewFollower(filepath.Join(s.root, filepath.FromSlash(next)), initialTail)
			s.buf.Reset()
			s.exists = false
			s.mu.Unlock()
			s.emit(true)
			s.poke()
			return
		}
	}
	gen := s.gen
	f := s.follower
	s.mu.Unlock()

	data, reset, err := f.Poll()
	if err != nil {
		return
	}
	s.mu.Lock()
	if gen != s.gen {
		s.mu.Unlock()
		return
	}
	_, statErr := os.Stat(filepath.Join(s.root, filepath.FromSlash(s.file)))
	existed := s.exists
	s.exists = statErr == nil
	if reset {
		s.buf.Reset()
	}
	s.buf.Append(data)
	s.mu.Unlock()
	if reset || len(data) > 0 || existed != s.exists {
		s.emit(reset)
	}
}

func (s *Service) emit(reset bool) {
	st := s.Status()
	st.Reset = reset
	s.rt.Emit(EventUpdated, st)
}

// Status returns the followed file and the files to choose from.
func (s *Service) Status() *Status {
	s.mu.Lock()
	defer s.mu.Unlock()
	st := &Status{Available: s.file != "", File: s.file, Exists: s.exists, Files: []string{}}
	if s.root != "" && s.file != "" {
		st.Files = tail.List(s.root)
		if st.Files == nil {
			st.Files = []string{}
		}
	}
	return st
}

// Open follows another .log file in storage/logs.
func (s *Service) Open(file string) (*Status, error) {
	s.mu.Lock()
	if s.root == "" || s.file == "" {
		s.mu.Unlock()
		return nil, errors.New("no Laravel project is open")
	}
	if !strings.HasPrefix(file, tail.LogsDir+"/") || strings.Contains(file, "..") || !strings.HasSuffix(file, ".log") {
		s.mu.Unlock()
		return nil, errors.New("not a log file in storage/logs")
	}
	s.gen++
	s.file, s.chosen, s.exists = file, true, false
	s.follower = tail.NewFollower(filepath.Join(s.root, filepath.FromSlash(file)), initialTail)
	s.buf.Reset()
	s.mu.Unlock()
	s.emit(true)
	s.poll()
	return s.Status(), nil
}

// Query returns a window of the entries matching q.
func (s *Service) Query(q buffer.Query) *buffer.Page {
	return s.buf.Query(q)
}

// Entry returns one entry with its stack frames mapped to project files, or
// nil when it is no longer kept.
func (s *Service) Entry(id int) *Detail {
	e := s.buf.Get(id)
	if e == nil {
		return nil
	}
	s.mu.Lock()
	root := s.root
	s.mu.Unlock()
	d := &Detail{Entry: *e, Frames: []Frame{}}
	for _, f := range parser.Frames(e.Details) {
		p := projectPath(root, f.File)
		d.Frames = append(d.Frames, Frame{Frame: f, Path: p, Vendor: strings.HasPrefix(p, "vendor/")})
	}
	return d
}

// projectPath maps a path printed by PHP (on this machine or in Sail's
// container) to a root-relative path; "" when it is outside the project.
func projectPath(root, p string) string {
	if p == "" || root == "" {
		return ""
	}
	sail := runtime.Runtime{Kind: runtime.Sail}
	local := sail.LocalPath(root, filepath.ToSlash(p))
	rel, err := filepath.Rel(root, local)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || filepath.IsAbs(rel) {
		return ""
	}
	return filepath.ToSlash(rel)
}

// Clear empties the panel; the file is not changed (LOG-010).
func (s *Service) Clear() {
	s.buf.Reset()
	s.emit(true)
}

// Truncate empties the log file itself (LOG-010). The UI confirms first.
func (s *Service) Truncate() error {
	s.mu.Lock()
	root, file := s.root, s.file
	s.mu.Unlock()
	if file == "" {
		return errors.New("no log file")
	}
	if err := os.Truncate(filepath.Join(root, filepath.FromSlash(file)), 0); err != nil {
		return err
	}
	s.poke()
	return nil
}
