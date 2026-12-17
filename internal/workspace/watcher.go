package workspace

import (
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/rjeczalik/notify"
)

// EventChanged is emitted (to the UI and Go listeners) with a Changes payload.
const EventChanged = "fs:changed"

// Changes lists paths that were created, written, removed or renamed. It does not
// say which: receivers stat the paths they care about, which also absorbs the
// different event orders of each OS.
type Changes struct {
	Root     string   `json:"root"`
	Paths    []string `json:"paths"`    // root-relative, "/"-separated
	Overflow bool     `json:"overflow"` // too many changes to list: treat everything as changed
	// Git is set when Git's own state changed (HEAD, index, refs): a commit,
	// checkout or stage, which changes no working file. Paths may then be empty.
	Git bool `json:"git,omitempty"`
}

const (
	// batchWindow bounds the delay between a change and its event; changes in
	// the same window are sent together.
	batchWindow = 75 * time.Millisecond
	// maxBatch is the most paths sent in one event before it becomes an overflow.
	maxBatch = 2000
)

// watcher watches a folder tree recursively with the OS's native API
// (ReadDirectoryChangesW, FSEvents, inotify) and batches what it reports.
type watcher struct {
	events chan notify.EventInfo
	done   chan struct{}
	wg     sync.WaitGroup
}

func startWatcher(root string, emit func(Changes)) (*watcher, error) {
	w := &watcher{events: make(chan notify.EventInfo, 8192), done: make(chan struct{})}
	if err := notify.Watch(filepath.Join(root, "..."), w.events, notify.All); err != nil {
		return nil, err
	}
	roots := []string{root}
	// macOS reports /private/var/... for /var/...; accept the resolved root too.
	if real, err := filepath.EvalSymlinks(root); err == nil && real != root {
		roots = append(roots, real)
	}
	w.wg.Add(1)
	go w.loop(root, roots, emit)
	return w, nil
}

func (w *watcher) stop() {
	notify.Stop(w.events)
	close(w.done)
	w.wg.Wait()
}

func (w *watcher) loop(root string, roots []string, emit func(Changes)) {
	defer w.wg.Done()
	pending := map[string]struct{}{}
	overflow, gitChanged := false, false
	var timer <-chan time.Time
	for {
		select {
		case <-w.done:
			return
		case ev := <-w.events:
			rel, ok := relativeTo(roots, ev.Path())
			if !ok {
				continue
			}
			if gitState(rel) {
				gitChanged = true
				if timer == nil {
					timer = time.After(batchWindow)
				}
				continue
			}
			if ignoredChange(rel) {
				continue
			}
			if !overflow {
				pending[rel] = struct{}{}
				if len(pending) > maxBatch {
					overflow = true
					pending = map[string]struct{}{}
				}
			}
			if timer == nil {
				timer = time.After(batchWindow)
			}
		case <-timer:
			timer = nil
			c := Changes{Root: root, Overflow: overflow, Git: gitChanged}
			if !overflow {
				c.Paths = make([]string, 0, len(pending))
				for p := range pending {
					c.Paths = append(c.Paths, p)
				}
			}
			pending = map[string]struct{}{}
			overflow, gitChanged = false, false
			emit(c)
		}
	}
}

// relativeTo returns p relative to the first root that contains it, "/"-separated.
func relativeTo(roots []string, p string) (string, bool) {
	for _, root := range roots {
		r, err := filepath.Rel(root, p)
		if err != nil || r == "." || r == ".." || strings.HasPrefix(r, ".."+string(filepath.Separator)) {
			continue
		}
		return filepath.ToSlash(r), true
	}
	return "", false
}

// gitState reports whether rel is one of the files that hold Git's state
// (branch, staging area, refs), as opposed to its objects and logs.
func gitState(rel string) bool {
	switch rel {
	case ".git/HEAD", ".git/index", ".git/packed-refs", ".git/MERGE_HEAD", ".git/REBASE_HEAD", ".git/CHERRY_PICK_HEAD":
		return true
	}
	return strings.HasPrefix(rel, ".git/refs/") && !strings.HasSuffix(rel, ".lock")
}

// ignoredChange drops noise nobody shows: Git's internal files and the temporary
// files of phpIDE's own atomic saves (".name.phpide-123").
func ignoredChange(rel string) bool {
	if rel == ".git" || strings.HasPrefix(rel, ".git/") {
		return true
	}
	base := rel[strings.LastIndexByte(rel, '/')+1:]
	return strings.HasPrefix(base, ".") && strings.Contains(base, ".phpide-")
}
