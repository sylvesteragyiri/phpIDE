package git

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"phpide/internal/ipc"
	"phpide/internal/terminal"
	"phpide/internal/workspace"
)

// Events.
const (
	EventStatus     = "git:status"     // *State
	EventRemoteDone = "git:remoteDone" // RemoteDone: a pull/push/fetch finished
)

// ErrUntrusted: a repository's config can run programs (core.fsmonitor,
// hooks), so Git runs only in trusted folders (PLAT-009), as in VS Code.
var ErrUntrusted = errors.New("this folder is not trusted: trust it to use Git")

// State is what the Source Control view and status bar show.
type State struct {
	Available bool    `json:"available"` // git is installed
	Trusted   bool    `json:"trusted"`
	Status    *Status `json:"status"` // nil until read, or when the folder is not a repository
	Error     string  `json:"error"`
	Busy      bool    `json:"busy"` // a remote operation runs
}

// RemoteRequest starts a pull, push, fetch or sync in a terminal tab.
type RemoteRequest struct {
	Op   string `json:"op"` // pull, push, fetch, sync
	Cols int    `json:"cols"`
	Rows int    `json:"rows"`
}

// RemoteResult is the terminal running the operation.
type RemoteResult struct {
	Terminal *terminal.StartInfo `json:"terminal"`
	Command  string              `json:"command"`
}

// RemoteDone is the payload of "git:remoteDone".
type RemoteDone struct {
	TerminalID string `json:"terminalId"`
	Command    string `json:"command"`
	Code       int    `json:"code"`
}

// ShowResult is a file's content at a revision.
type ShowResult struct {
	Text   string `json:"text"`
	Exists bool   `json:"exists"`
}

// Service exposes Git to the UI. Exported methods are bound.
type Service struct {
	rt   *ipc.Runtime
	term *terminal.Service

	mu      sync.Mutex
	root    string
	trusted bool
	repo    *Repo
	state   State
	gen     int
	timer   *time.Timer
}

// New creates the service; it follows the open folder, its trust and its changes.
func New(rt *ipc.Runtime, term *terminal.Service) *Service {
	s := &Service{rt: rt, term: term}
	rt.On(workspace.EventOpened, func(d any) {
		if info, ok := d.(*workspace.Info); ok && info != nil {
			s.open(info.Root, info.Trusted)
		}
	})
	rt.On(workspace.EventTrustChanged, func(d any) {
		if info, ok := d.(*workspace.Info); ok && info != nil {
			s.open(info.Root, info.Trusted)
		}
	})
	rt.On(workspace.EventChanged, func(d any) {
		if _, ok := d.(workspace.Changes); ok {
			s.schedule(300 * time.Millisecond)
		}
	})
	return s
}

func (s *Service) open(root string, trusted bool) {
	s.mu.Lock()
	s.root, s.trusted, s.repo = root, trusted, nil
	s.gen++
	s.state = State{Trusted: trusted}
	s.mu.Unlock()
	go s.refresh()
}

// schedule refreshes after changes stop for d.
func (s *Service) schedule(d time.Duration) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.root == "" || !s.trusted {
		return
	}
	if s.timer != nil {
		s.timer.Stop()
	}
	s.timer = time.AfterFunc(d, s.refresh)
}

// refresh re-reads the status and emits it.
func (s *Service) refresh() {
	s.mu.Lock()
	root, trusted, repo, gen := s.root, s.trusted, s.repo, s.gen
	s.mu.Unlock()
	st := State{Trusted: trusted, Available: true}
	if root != "" && trusted {
		var err error
		if repo == nil {
			repo, err = Open(root)
		}
		switch {
		case errors.Is(err, ErrNoGit):
			st.Available = false
		case err != nil:
			st.Error = err.Error()
		case repo != nil:
			st.Status, err = repo.Status(context.Background())
			if err != nil {
				st.Error = err.Error()
			}
		}
	}
	s.mu.Lock()
	if gen != s.gen {
		s.mu.Unlock()
		return
	}
	s.repo = repo
	st.Busy = s.state.Busy
	s.state = st
	s.mu.Unlock()
	s.rt.Emit(EventStatus, &st)
}

// State returns the last status read.
func (s *Service) State() *State {
	s.mu.Lock()
	defer s.mu.Unlock()
	st := s.state
	return &st
}

// Refresh re-reads the status now.
func (s *Service) Refresh() *State {
	s.refresh()
	return s.State()
}

func (s *Service) repoOrErr() (*Repo, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.trusted {
		return nil, ErrUntrusted
	}
	if s.repo == nil {
		return nil, errors.New("this folder is not in a Git repository")
	}
	return s.repo, nil
}

// do runs a local operation and refreshes the status after it.
func (s *Service) do(op func(r *Repo, ctx context.Context) error) error {
	r, err := s.repoOrErr()
	if err != nil {
		return err
	}
	err = op(r, context.Background())
	s.refresh()
	return err
}

// Stage adds paths to the index.
func (s *Service) Stage(paths []string) error {
	return s.do(func(r *Repo, ctx context.Context) error { return r.Stage(ctx, paths) })
}

// Unstage removes paths from the index.
func (s *Service) Unstage(paths []string) error {
	return s.do(func(r *Repo, ctx context.Context) error { return r.Unstage(ctx, paths) })
}

// Discard throws away working tree changes to tracked paths.
func (s *Service) Discard(paths []string) error {
	return s.do(func(r *Repo, ctx context.Context) error { return r.Discard(ctx, paths) })
}

// Commit commits the staged changes and returns the new commit's short id.
func (s *Service) Commit(message string, amend bool) (string, error) {
	if strings.TrimSpace(message) == "" && !amend {
		return "", errors.New("enter a commit message")
	}
	var id string
	err := s.do(func(r *Repo, ctx context.Context) error {
		var err error
		id, err = r.Commit(ctx, message, amend)
		return err
	})
	return id, err
}

// Show returns path's content at ref: "HEAD", or "" for the staged version.
func (s *Service) Show(path, ref string) (*ShowResult, error) {
	r, err := s.repoOrErr()
	if err != nil {
		return nil, err
	}
	if ref != "" && ref != "HEAD" {
		return nil, fmt.Errorf("unsupported ref %q", ref)
	}
	text, ok, err := r.Show(context.Background(), path, ref)
	if err != nil {
		return nil, err
	}
	return &ShowResult{Text: text, Exists: ok}, nil
}

// Branches lists local and remote branches.
func (s *Service) Branches() ([]Branch, error) {
	r, err := s.repoOrErr()
	if err != nil {
		return nil, err
	}
	b, err := r.Branches(context.Background())
	if b == nil {
		b = []Branch{}
	}
	return b, err
}

// Checkout switches branch.
func (s *Service) Checkout(name string, remote bool) error {
	return s.do(func(r *Repo, ctx context.Context) error { return r.Checkout(ctx, name, remote) })
}

// CreateBranch creates and switches to a branch.
func (s *Service) CreateBranch(name string) error {
	return s.do(func(r *Repo, ctx context.Context) error { return r.CreateBranch(ctx, strings.TrimSpace(name)) })
}

// Stash stashes all changes.
func (s *Service) Stash(message string) error {
	return s.do(func(r *Repo, ctx context.Context) error { return r.Stash(ctx, message) })
}

// StashPop applies and drops the latest stash.
func (s *Service) StashPop() error {
	return s.do(func(r *Repo, ctx context.Context) error { return r.StashPop(ctx) })
}

// Init creates a repository in the open folder.
func (s *Service) Init() error {
	s.mu.Lock()
	root, trusted := s.root, s.trusted
	s.mu.Unlock()
	if !trusted {
		return ErrUntrusted
	}
	if root == "" {
		return errors.New("no folder is open")
	}
	if err := Init(root); err != nil {
		return err
	}
	s.mu.Lock()
	s.repo = nil
	s.mu.Unlock()
	s.refresh()
	return nil
}

// Remote runs pull, push, fetch or sync (pull, then push) in a terminal tab,
// where the user sees the output and can answer credential prompts.
func (s *Service) Remote(req RemoteRequest) (*RemoteResult, error) {
	r, err := s.repoOrErr()
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	st := s.state.Status
	s.mu.Unlock()
	var args [][]string
	switch req.Op {
	case "fetch":
		args = [][]string{{"fetch", "--prune"}}
	case "pull":
		args = [][]string{{"pull", "--no-edit"}}
	case "push", "sync":
		push := []string{"push"}
		if st != nil && st.Upstream == "" && st.Branch != "" {
			// first push of a branch: publish it, as VS Code does
			remotes, _ := r.Remotes(context.Background())
			if len(remotes) == 0 {
				return nil, errors.New("this repository has no remote: add one with git remote add origin <url>")
			}
			remote := remotes[0]
			for _, rm := range remotes {
				if rm == "origin" {
					remote = rm
				}
			}
			push = []string{"push", "--set-upstream", remote, st.Branch}
		} else if req.Op == "sync" {
			args = append(args, []string{"pull", "--no-edit"})
		}
		args = append(args, push)
	default:
		return nil, fmt.Errorf("unknown operation %q", req.Op)
	}
	// one terminal runs the steps in order, stopping at the first failure
	argv, line := chain(r.Git, args)
	s.mu.Lock()
	s.state.Busy = true
	s.mu.Unlock()
	var id string
	var idMu sync.Mutex
	idMu.Lock()
	started, err := terminal.Launch(s.term, terminal.Spec{
		Argv: argv,
		Dir:  r.Dir,
		Env:  []string{"GIT_TERMINAL_PROMPT=1"},
		OnExit: func(code int, _ []byte) {
			idMu.Lock()
			tid := id
			idMu.Unlock()
			s.mu.Lock()
			s.state.Busy = false
			s.mu.Unlock()
			s.refresh()
			s.rt.Emit(EventRemoteDone, RemoteDone{TerminalID: tid, Command: line, Code: code})
		},
	}, req.Cols, req.Rows)
	if err != nil {
		idMu.Unlock()
		s.mu.Lock()
		s.state.Busy = false
		s.mu.Unlock()
		return nil, err
	}
	id = started.ID
	idMu.Unlock()
	started.Shell = line
	s.emitState()
	return &RemoteResult{Terminal: started, Command: line}, nil
}

func (s *Service) emitState() {
	s.rt.Emit(EventStatus, s.State())
}

// chain builds one command line running each git invocation in turn.
func chain(gitPath string, steps [][]string) (argv []string, line string) {
	var shown []string
	for _, st := range steps {
		shown = append(shown, "git "+strings.Join(st, " "))
	}
	line = strings.Join(shown, " && ")
	if len(steps) == 1 {
		return append([]string{gitPath}, steps[0]...), line
	}
	return shellChain(gitPath, steps), line
}

// shellChain runs the steps through a one-off Git alias: Git runs "!" aliases
// with its own sh (bundled with Git for Windows), so no platform shell quoting
// is involved. Each argument is single-quoted for sh.
func shellChain(gitPath string, steps [][]string) []string {
	var cmds []string
	for _, st := range steps {
		q := []string{"git"}
		for _, a := range st {
			q = append(q, "'"+strings.ReplaceAll(a, "'", `'\''`)+"'")
		}
		cmds = append(cmds, strings.Join(q, " "))
	}
	return []string{gitPath, "-c", "alias.phpide-steps=!" + strings.Join(cmds, " && "), "phpide-steps"}
}
