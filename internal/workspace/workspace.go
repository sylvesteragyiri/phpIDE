package workspace

import (
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	wruntime "github.com/wailsapp/wails/v2/pkg/runtime"

	"phpide/internal/ipc"
)

// ErrNoFolder is returned when no folder is open.
var ErrNoFolder = errors.New("no folder is open")

// ErrOutsideRoot is returned for paths that escape the open folder.
var ErrOutsideRoot = errors.New("path is outside the open folder")

// Info describes the open folder.
type Info struct {
	Root string `json:"root"` // absolute path
	Name string `json:"name"` // folder name
	// Trusted folders may run project code (Artisan, the app); others open in
	// restricted mode (PLAT-009).
	Trusted bool `json:"trusted"`
}

// Entry is one item in a directory listing.
type Entry struct {
	Name  string `json:"name"`
	Path  string `json:"path"` // relative to the root, "/"-separated
	IsDir bool   `json:"isDir"`
}

// EventOpened is emitted with an *Info when a folder is opened.
const EventOpened = "workspace:opened"

// Service manages the open folder and watches it for changes.
// Exported methods are bound to the UI.
type Service struct {
	rt    *ipc.Runtime
	trust *trustStore
	mu    sync.RWMutex
	root  string

	watchMu  sync.Mutex
	watch    *watcher
	watchGen int            // bumped on each Open, so a slow start for an old folder is discarded
	starting sync.WaitGroup // watcher starts in flight
}

// Option configures the service.
type Option func(*Service)

// WithTrustFile stores trusted folders in path instead of the user config folder (tests).
func WithTrustFile(path string) Option { return func(s *Service) { s.trust.path = path } }

// New creates the workspace service.
func New(rt *ipc.Runtime, opts ...Option) *Service {
	s := &Service{rt: rt, trust: &trustStore{path: defaultTrustFile()}}
	for _, o := range opts {
		o(s)
	}
	rt.OnShutdown(s.stopWatching)
	return s
}

// Trusted reports whether the open folder is trusted.
func (s *Service) Trusted() bool {
	s.mu.RLock()
	root := s.root
	s.mu.RUnlock()
	return root != "" && s.trust.trusted(root)
}

// SetTrusted trusts or untrusts the open folder and remembers the choice.
func (s *Service) SetTrusted(trusted bool) (*Info, error) {
	s.mu.RLock()
	root := s.root
	s.mu.RUnlock()
	if root == "" {
		return nil, ErrNoFolder
	}
	if err := s.trust.set(root, trusted); err != nil {
		return nil, err
	}
	info := s.Current()
	s.rt.Emit(EventTrustChanged, info)
	return info, nil
}

// Current returns the open folder, or nil when none is open.
func (s *Service) Current() *Info {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.root == "" {
		return nil
	}
	return &Info{Root: s.root, Name: filepath.Base(s.root), Trusted: s.trust.trusted(s.root)}
}

// Open makes dir the open folder.
func (s *Service) Open(dir string) (*Info, error) {
	abs, err := filepath.Abs(dir)
	if err != nil {
		return nil, err
	}
	st, err := os.Stat(abs)
	if err != nil {
		return nil, err
	}
	if !st.IsDir() {
		return nil, fmt.Errorf("%s is not a folder", abs)
	}
	s.mu.Lock()
	s.root = abs
	s.mu.Unlock()
	s.startWatching(abs)
	info := s.Current()
	s.rt.Emit(EventOpened, info)
	return info, nil
}

// startWatching replaces the watcher in the background: on Linux, setting up a
// recursive watch walks the whole tree, which must not delay opening the folder.
func (s *Service) startWatching(root string) {
	s.watchMu.Lock()
	s.watchGen++
	gen := s.watchGen
	old := s.watch
	s.watch = nil
	s.starting.Add(1)
	s.watchMu.Unlock()
	go func() {
		defer s.starting.Done()
		if old != nil {
			old.stop()
		}
		w, err := startWatcher(root, func(c Changes) { s.rt.Emit(EventChanged, c) })
		if err != nil {
			log.Printf("workspace: watching %s: %v", root, err)
			return
		}
		s.watchMu.Lock()
		current := gen == s.watchGen
		if current {
			s.watch = w
		}
		s.watchMu.Unlock()
		if !current { // another folder was opened, or the app is closing
			w.stop()
		}
	}()
}

// stopWatching stops the watcher, waiting for one that is still starting.
func (s *Service) stopWatching() {
	s.watchMu.Lock()
	s.watchGen++
	w := s.watch
	s.watch = nil
	s.watchMu.Unlock()
	if w != nil {
		w.stop()
	}
	s.starting.Wait()
}

// OpenFolderDialog asks the user for a folder and opens it. Returns nil if cancelled.
func (s *Service) OpenFolderDialog() (*Info, error) {
	ctx := s.rt.Context()
	if ctx == nil {
		return nil, errors.New("window not ready")
	}
	dir, err := wruntime.OpenDirectoryDialog(ctx, wruntime.OpenDialogOptions{Title: "Open Folder"})
	if err != nil || dir == "" {
		return nil, err
	}
	return s.Open(dir)
}

// ListDir lists a directory relative to the root ("" for the root itself).
// Folders come first; names are sorted case-insensitively.
func (s *Service) ListDir(rel string) ([]Entry, error) {
	abs, err := s.Resolve(rel)
	if err != nil {
		return nil, err
	}
	des, err := os.ReadDir(abs)
	if err != nil {
		return nil, err
	}
	out := make([]Entry, 0, len(des))
	for _, de := range des {
		isDir := de.IsDir()
		if de.Type()&os.ModeSymlink != 0 { // follow symlinks for the folder/file decision
			if st, err := os.Stat(filepath.Join(abs, de.Name())); err == nil {
				isDir = st.IsDir()
			}
		}
		out = append(out, Entry{Name: de.Name(), Path: joinRel(rel, de.Name()), IsDir: isDir})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].IsDir != out[j].IsDir {
			return out[i].IsDir
		}
		return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
	})
	return out, nil
}

// Resolve turns a root-relative path into an absolute one, refusing paths
// that escape the root. Not useful from the UI; used by other services.
func (s *Service) Resolve(rel string) (string, error) {
	s.mu.RLock()
	root := s.root
	s.mu.RUnlock()
	if root == "" {
		return "", ErrNoFolder
	}
	abs := filepath.Join(root, filepath.FromSlash(rel))
	r, err := filepath.Rel(root, abs)
	if err != nil || r == ".." || strings.HasPrefix(r, ".."+string(filepath.Separator)) {
		return "", ErrOutsideRoot
	}
	return abs, nil
}

func joinRel(dir, name string) string {
	if dir == "" {
		return name
	}
	return strings.TrimSuffix(dir, "/") + "/" + name
}
