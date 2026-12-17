// Package laravel is the Laravel side of phpIDE: project detection, PHP
// runtimes and Artisan (LAR-*, ART-*). Exported methods of Service are bound to the UI.
package laravel

import (
	"context"
	"errors"
	"fmt"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"phpide/internal/ipc"
	"phpide/internal/laravel/artisan"
	"phpide/internal/laravel/project"
	"phpide/internal/laravel/routes"
	"phpide/internal/laravel/runtime"
	"phpide/internal/terminal"
	"phpide/internal/workspace"
)

// Events emitted to the UI.
const (
	EventChanged  = "laravel:changed"  // *State: project, runtimes or trust changed
	EventFinished = "artisan:finished" // Finished: an Artisan run exited
	// EventRoutesStale: files that define routes changed; the cached list was dropped.
	EventRoutesStale = "laravel:routesStale"
)

// ErrUntrusted is returned for anything that runs project code in a folder
// that is not trusted (PLAT-009).
var ErrUntrusted = errors.New("this folder is not trusted: trust it to run Artisan")

// listTimeout bounds "artisan list"; booting a big app in Docker can be slow.
const listTimeout = 90 * time.Second

// State is what the Laravel view and status bar show.
type State struct {
	Root      string            `json:"root"`
	Project   *project.Info     `json:"project"`
	Runtimes  []runtime.Runtime `json:"runtimes"`
	Runtime   runtime.Kind      `json:"runtime"`   // the selected runtime
	Detecting bool              `json:"detecting"` // runtimes are still being probed
	Trusted   bool              `json:"trusted"`
}

// RunRequest asks to run "artisan args..." in a terminal.
type RunRequest struct {
	Args      []string `json:"args"` // command name first, e.g. ["make:model", "Flight", "-m"]
	Cols      int      `json:"cols"`
	Rows      int      `json:"rows"`
	Confirmed bool     `json:"confirmed"` // the user accepted NeedsConfirm
}

// RunResult is a started run, or the reason it needs confirmation first.
type RunResult struct {
	Terminal     *terminal.StartInfo `json:"terminal,omitempty"`
	Command      string              `json:"command"` // the command line, for display and history
	NeedsConfirm string              `json:"needsConfirm,omitempty"`
}

// Finished reports an Artisan run's exit (ART-009).
type Finished struct {
	TerminalID string   `json:"terminalId"`
	Command    string   `json:"command"`
	Code       int      `json:"code"`
	DurationMs int64    `json:"durationMs"`
	Files      []string `json:"files"` // generated files, root-relative
}

// Service tracks the open Laravel project.
type Service struct {
	rt   *ipc.Runtime
	ws   *workspace.Service
	term *terminal.Service

	mu       sync.Mutex
	gen      int
	state    State
	chosen   map[string]runtime.Kind // per project root
	commands []artisan.Command       // cached "artisan list"
	routes   []routes.Route          // cached "artisan route:list"
	listing  chan struct{}           // closed when the running list finishes
	listErr  error
}

// New creates the service; it follows the open folder.
func New(rt *ipc.Runtime, ws *workspace.Service, term *terminal.Service) *Service {
	s := &Service{rt: rt, ws: ws, term: term, chosen: map[string]runtime.Kind{}}
	s.state.Runtimes = []runtime.Runtime{}
	rt.On(workspace.EventOpened, func(d any) {
		if info, ok := d.(*workspace.Info); ok && info != nil {
			s.open(info.Root, info.Trusted)
		}
	})
	rt.On(workspace.EventTrustChanged, func(d any) {
		if info, ok := d.(*workspace.Info); ok && info != nil {
			s.mu.Lock()
			s.state.Trusted = info.Trusted
			s.mu.Unlock()
			s.emit()
		}
	})
	rt.On(workspace.EventChanged, func(d any) {
		if c, ok := d.(workspace.Changes); ok {
			s.changed(c)
		}
	})
	return s
}

func (s *Service) open(root string, trusted bool) {
	info := project.Detect(root)
	s.mu.Lock()
	s.gen++
	gen := s.gen
	s.state = State{Root: root, Project: info, Runtimes: []runtime.Runtime{}, Runtime: runtime.Local, Detecting: info.IsLaravel, Trusted: trusted}
	s.commands, s.listErr, s.routes = nil, nil, nil
	s.mu.Unlock()
	s.emit()
	if info.IsLaravel {
		// probing runs php (up to seconds): off the caller's goroutine
		go s.detectRuntimes(gen, root, info.HasSail)
	}
}

func (s *Service) detectRuntimes(gen int, root string, hasSail bool) {
	rts := runtime.Detect(hasSail)
	s.mu.Lock()
	if gen != s.gen {
		s.mu.Unlock()
		return
	}
	s.state.Runtimes = rts
	s.state.Detecting = false
	s.state.Runtime = runtime.Default(rts)
	if k, ok := s.chosen[root]; ok {
		s.state.Runtime = k
	}
	s.mu.Unlock()
	s.emit()
}

// changed re-reads project files and drops the cached command list when files
// that define commands change.
func (s *Service) changed(c workspace.Changes) {
	s.mu.Lock()
	root := s.state.Root
	isLaravel := s.state.Project != nil && s.state.Project.IsLaravel
	s.mu.Unlock()
	if root == "" || c.Root != root {
		return
	}
	redetect, relist, reroute := c.Overflow, c.Overflow, c.Overflow
	for _, p := range c.Paths {
		switch {
		case p == "composer.json" || p == "composer.lock" || p == ".env" || p == "artisan":
			redetect, relist, reroute = true, true, true
		case strings.HasPrefix(p, "app/Console/") || p == "routes/console.php" || strings.HasPrefix(p, "bootstrap/"):
			relist, reroute = true, true
		}
		if strings.HasPrefix(p, "routes/") || strings.HasPrefix(p, "app/") || strings.HasPrefix(p, "config/") {
			reroute = true // controllers move lines too
		}
	}
	s.mu.Lock()
	if relist {
		s.commands, s.listErr = nil, nil
	}
	hadRoutes := s.routes != nil
	if reroute {
		s.routes = nil
	}
	s.mu.Unlock()
	if reroute && hadRoutes {
		s.rt.Emit(EventRoutesStale, nil)
	}
	if redetect {
		info := project.Detect(root)
		s.mu.Lock()
		s.state.Project = info
		s.mu.Unlock()
		if info.IsLaravel && !isLaravel {
			s.open(root, s.ws.Trusted()) // became a Laravel project (e.g. composer create-project)
			return
		}
		s.emit()
	}
}

func (s *Service) emit() { s.rt.Emit(EventChanged, s.State()) }

// State returns the open project's state.
func (s *Service) State() *State {
	s.mu.Lock()
	defer s.mu.Unlock()
	st := s.state
	st.Runtimes = append([]runtime.Runtime{}, s.state.Runtimes...)
	return &st
}

// SetRuntime selects where Artisan runs (LAR-005).
func (s *Service) SetRuntime(kind runtime.Kind) (*State, error) {
	s.mu.Lock()
	found := false
	for _, r := range s.state.Runtimes {
		found = found || r.Kind == kind
	}
	if !found {
		s.mu.Unlock()
		return nil, fmt.Errorf("runtime %q is not available here", kind)
	}
	s.state.Runtime = kind
	s.chosen[s.state.Root] = kind
	s.commands, s.listErr = nil, nil
	s.mu.Unlock()
	s.emit()
	return s.State(), nil
}

// ready returns the project root and the selected runtime, or why Artisan cannot run.
func (s *Service) ready() (string, runtime.Runtime, *project.Info, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	st := s.state
	if st.Project == nil || !st.Project.IsLaravel {
		return "", runtime.Runtime{}, nil, errors.New("the open folder is not a Laravel project")
	}
	if !st.Trusted {
		return "", runtime.Runtime{}, nil, ErrUntrusted
	}
	if st.Detecting {
		return "", runtime.Runtime{}, nil, errors.New("still looking for PHP; try again in a moment")
	}
	for _, r := range st.Runtimes {
		if r.Kind == st.Runtime {
			if !r.Available {
				return "", r, nil, errors.New(r.Problem)
			}
			return st.Root, r, st.Project, nil
		}
	}
	return "", runtime.Runtime{}, nil, errors.New("no PHP runtime selected")
}

// Commands returns the project's Artisan commands (ART-001), running
// "artisan list" the first time and after refresh or relevant file changes.
func (s *Service) Commands(refresh bool) ([]artisan.Command, error) {
	root, rt, _, err := s.ready()
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	if refresh {
		s.commands, s.listErr = nil, nil
	}
	if s.commands != nil {
		cmds := s.commands
		s.mu.Unlock()
		return cmds, nil
	}
	wait := s.listing
	if wait == nil {
		wait = make(chan struct{})
		s.listing = wait
		gen := s.gen
		go s.list(gen, wait, root, rt)
	}
	s.mu.Unlock()
	<-wait
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.listErr != nil {
		return nil, s.listErr
	}
	return s.commands, nil
}

func (s *Service) list(gen int, done chan struct{}, root string, rt runtime.Runtime) {
	ctx, cancel := context.WithTimeout(context.Background(), listTimeout)
	defer cancel()
	out, err := runtime.Command(ctx, root, rt.Artisan(false, "list", "--format=json", "--no-interaction")).Output()
	var cmds []artisan.Command
	if err != nil {
		err = runError(ctx, "artisan list", err, out)
	} else {
		cmds, err = artisan.ParseList(out)
	}
	s.mu.Lock()
	if gen == s.gen {
		s.commands, s.listErr = cmds, err
		if err != nil {
			s.commands = nil
		}
	}
	s.listing = nil
	s.mu.Unlock()
	close(done)
}

// runError explains a failed Artisan run with the end of what PHP printed.
func runError(ctx context.Context, what string, err error, stdout []byte) error {
	if ctx.Err() != nil {
		return fmt.Errorf("%s took longer than %s", what, listTimeout)
	}
	var ee *exec.ExitError
	if !errors.As(err, &ee) {
		return fmt.Errorf("%s could not start: %w", what, err)
	}
	out := strings.TrimSpace(string(ee.Stderr))
	if out == "" {
		out = strings.TrimSpace(string(stdout))
	}
	if len(out) > 600 {
		out = "…" + out[len(out)-600:]
	}
	return fmt.Errorf("%s failed (exit code %d): %s", what, ee.ExitCode(), out)
}

// Routes returns the route list (ART-010), from "artisan route:list --json",
// with each action's file and line. Cached until route files change.
func (s *Service) Routes(refresh bool) ([]routes.Route, error) {
	root, rt, _, err := s.ready()
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	if !refresh && s.routes != nil {
		r := s.routes
		s.mu.Unlock()
		return r, nil
	}
	gen := s.gen
	s.mu.Unlock()

	ctx, cancel := context.WithTimeout(context.Background(), listTimeout)
	defer cancel()
	out, err := runtime.Command(ctx, root, rt.Artisan(false, "route:list", "--json", "--no-interaction")).Output()
	if err != nil {
		return nil, runError(ctx, "artisan route:list", err, out)
	}
	list, err := routes.Parse(out)
	if err != nil {
		return nil, err
	}
	routes.NewResolver(root).Resolve(list)
	s.mu.Lock()
	if gen == s.gen {
		s.routes = list
	}
	s.mu.Unlock()
	return list, nil
}

// Run starts "artisan args..." in a new terminal (ART-004, ART-007).
func (s *Service) Run(req RunRequest) (*RunResult, error) {
	if len(req.Args) == 0 || strings.TrimSpace(req.Args[0]) == "" {
		return nil, errors.New("no command")
	}
	root, rt, info, err := s.ready()
	if err != nil {
		return nil, err
	}
	line := "php artisan " + quoteArgs(req.Args)
	res := &RunResult{Command: line}
	if reason := artisan.ConfirmReason(req.Args[0], info.Env); reason != "" && !req.Confirmed {
		res.NeedsConfirm = reason
		return res, nil
	}
	start := time.Now()
	var id string
	var idMu sync.Mutex
	idMu.Lock() // OnExit may run before Launch returns the ID
	started, err := terminal.Launch(s.term, terminal.Spec{
		Argv:    rt.Artisan(true, req.Args...),
		Dir:     root,
		Capture: true,
		OnExit: func(code int, transcript []byte) {
			idMu.Lock()
			tid := id
			idMu.Unlock()
			files := []string{}
			for _, p := range artisan.GeneratedFiles(transcript) {
				if rel := relPath(root, rt.LocalPath(root, p)); rel != "" {
					files = append(files, rel)
				}
			}
			s.rt.Emit(EventFinished, Finished{TerminalID: tid, Command: line, Code: code, DurationMs: time.Since(start).Milliseconds(), Files: files})
		},
	}, req.Cols, req.Rows)
	if err != nil {
		idMu.Unlock()
		return nil, err
	}
	id = started.ID
	idMu.Unlock()
	started.Shell = line
	res.Terminal = started
	return res, nil
}

func relPath(root, p string) string {
	if !filepath.IsAbs(p) {
		return ""
	}
	rel, err := filepath.Rel(root, p)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return ""
	}
	return filepath.ToSlash(rel)
}

// quoteArgs renders arguments for display.
func quoteArgs(args []string) string {
	out := make([]string, len(args))
	for i, a := range args {
		if a == "" || strings.ContainsAny(a, " \t\"'") {
			a = `"` + strings.ReplaceAll(a, `"`, `\"`) + `"`
		}
		out[i] = a
	}
	return strings.Join(out, " ")
}
