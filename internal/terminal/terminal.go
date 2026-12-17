package terminal

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"runtime"
	"sync"
	"time"
	"unicode/utf8"

	pty "github.com/aymanbagabas/go-pty"
)

// flushInterval batches terminal output into one UI event per frame.
const flushInterval = 16 * time.Millisecond

// maxBatch flushes early when this much output is waiting.
const maxBatch = 64 << 10

// Emitter sends events to the UI (ipc.Runtime in the app, a recorder in tests).
type Emitter interface {
	Emit(event string, data any)
}

// Resolver gives the working directory for new terminals (the workspace service).
type Resolver interface {
	Resolve(rel string) (string, error)
}

// DataEvent carries terminal output to the UI ("terminal:data").
type DataEvent struct {
	ID   string `json:"id"`
	Data string `json:"data"`
}

// ExitEvent reports that a terminal's shell exited ("terminal:exit").
type ExitEvent struct {
	ID   string `json:"id"`
	Code int    `json:"code"`
}

// StartInfo describes a started terminal.
type StartInfo struct {
	ID    string `json:"id"`
	Shell string `json:"shell"`
	Cwd   string `json:"cwd"`
}

type session struct {
	pty pty.Pty
	cmd *pty.Cmd

	// Output is held until the UI attaches, so nothing printed before it has
	// subscribed to "terminal:data" is lost.
	attached   chan struct{}
	attachOnce sync.Once

	capture bool // keep a transcript for OnExit
	onExit  func(code int, transcript []byte)

	mu         sync.Mutex
	pending    []byte
	transcript []byte
	closed     bool
}

// maxTranscript is the tail of the output kept for OnExit.
const maxTranscript = 256 << 10

// attachTimeout bounds how long an exited process waits for the UI to attach.
const attachTimeout = 30 * time.Second

// Spec describes a process to run in a terminal (Go callers only; see Launch).
type Spec struct {
	Argv []string // absolute program path, then arguments
	Dir  string
	Env  []string // added to the inherited environment
	// OnExit runs after the process exits, with the tail of its output when
	// Capture is set.
	Capture bool
	OnExit  func(code int, transcript []byte)
}

// Service runs shells in pseudo-terminals. Exported methods are bound to the UI.
type Service struct {
	rt Emitter
	ws Resolver

	mu       sync.Mutex
	sessions map[string]*session
	next     int
	extraEnv func() []string // added to every terminal (Claude Code's connection port)
}

// SetEnv adds variables to every terminal started from now on. A function
// rather than a method, so the UI cannot call it.
func SetEnv(s *Service, fn func() []string) {
	s.mu.Lock()
	s.extraEnv = fn
	s.mu.Unlock()
}

// New creates the terminal service.
func New(rt Emitter, ws Resolver) *Service {
	return &Service{rt: rt, ws: ws, sessions: map[string]*session{}}
}

// Start launches the default shell in the open folder (or the home folder).
// Call Attach once subscribed to the terminal's events.
func (s *Service) Start(cols, rows int) (*StartInfo, error) {
	shell, args := defaultShell()
	cwd, err := s.ws.Resolve("")
	if err != nil {
		cwd, _ = os.UserHomeDir()
	}
	return Launch(s, Spec{Argv: append([]string{shell}, args...), Dir: cwd}, cols, rows)
}

// Attach starts delivering a terminal's output to the UI.
func (s *Service) Attach(id string) error {
	sess := s.get(id)
	if sess == nil {
		return fmt.Errorf("terminal %s not found", id)
	}
	sess.attachOnce.Do(func() { close(sess.attached) })
	return nil
}

// Launch runs a process in a new terminal. It is a function rather than a
// method so the UI cannot call it: Wails binds every exported method.
func Launch(s *Service, spec Spec, cols, rows int) (*StartInfo, error) {
	if len(spec.Argv) == 0 {
		return nil, errors.New("no program")
	}
	p, err := pty.New()
	if err != nil {
		return nil, fmt.Errorf("open pty: %w", err)
	}
	if cols > 0 && rows > 0 {
		_ = p.Resize(cols, rows)
	}
	cmd := p.Command(spec.Argv[0], spec.Argv[1:]...)
	cmd.Dir = spec.Dir
	cmd.Env = append(os.Environ(), "TERM=xterm-256color", "COLORTERM=truecolor", "TERM_PROGRAM=phpide")
	s.mu.Lock()
	extra := s.extraEnv
	s.mu.Unlock()
	if extra != nil {
		cmd.Env = append(cmd.Env, extra()...)
	}
	cmd.Env = append(cmd.Env, spec.Env...)
	if err := cmd.Start(); err != nil {
		p.Close()
		return nil, fmt.Errorf("start %s: %w", spec.Argv[0], err)
	}

	s.mu.Lock()
	s.next++
	id := fmt.Sprintf("t%d", s.next)
	sess := &session{pty: p, cmd: cmd, attached: make(chan struct{}), capture: spec.Capture, onExit: spec.OnExit}
	s.sessions[id] = sess
	s.mu.Unlock()

	go s.readLoop(id, sess)
	go s.flushLoop(id, sess)
	go func() {
		err := cmd.Wait()
		code := 0
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) {
			code = exitErr.ExitCode()
		} else if cmd.ProcessState != nil {
			code = cmd.ProcessState.ExitCode()
		}
		// ConPTY may deliver the last output after the process has exited.
		time.Sleep(50 * time.Millisecond)
		select {
		case <-sess.attached:
		case <-time.After(attachTimeout):
		}
		s.close(id)
		s.rt.Emit("terminal:exit", ExitEvent{ID: id, Code: code})
		if sess.onExit != nil {
			sess.mu.Lock()
			t := sess.transcript
			sess.mu.Unlock()
			sess.onExit(code, t)
		}
	}()
	return &StartInfo{ID: id, Shell: spec.Argv[0], Cwd: spec.Dir}, nil
}

// Write sends keyboard input to a terminal.
func (s *Service) Write(id, data string) error {
	sess := s.get(id)
	if sess == nil {
		return fmt.Errorf("terminal %s not found", id)
	}
	_, err := sess.pty.Write([]byte(data))
	return err
}

// Resize changes a terminal's size in character cells.
func (s *Service) Resize(id string, cols, rows int) error {
	sess := s.get(id)
	if sess == nil || cols <= 0 || rows <= 0 {
		return nil
	}
	return sess.pty.Resize(cols, rows)
}

// Kill stops a terminal's shell.
func (s *Service) Kill(id string) error {
	if sess := s.get(id); sess != nil {
		sess.attachOnce.Do(func() { close(sess.attached) }) // nobody will attach now
		if sess.cmd.Process != nil {
			_ = sess.cmd.Process.Kill()
		}
	}
	s.close(id)
	return nil
}

// CloseAll stops every terminal; called on application shutdown.
func (s *Service) CloseAll() {
	s.mu.Lock()
	ids := make([]string, 0, len(s.sessions))
	for id := range s.sessions {
		ids = append(ids, id)
	}
	s.mu.Unlock()
	for _, id := range ids {
		_ = s.Kill(id)
	}
}

func (s *Service) get(id string) *session {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.sessions[id]
}

func (s *Service) close(id string) {
	s.mu.Lock()
	sess := s.sessions[id]
	delete(s.sessions, id)
	s.mu.Unlock()
	if sess == nil {
		return
	}
	sess.mu.Lock()
	already := sess.closed
	sess.closed = true
	sess.mu.Unlock()
	if !already {
		s.flush(id, sess, true)
		sess.pty.Close()
	}
}

func (s *Service) readLoop(id string, sess *session) {
	buf := make([]byte, 32<<10)
	for {
		n, err := sess.pty.Read(buf)
		if n > 0 {
			sess.mu.Lock()
			sess.pending = append(sess.pending, buf[:n]...)
			if sess.capture {
				sess.transcript = append(sess.transcript, buf[:n]...)
				if over := len(sess.transcript) - maxTranscript; over > 0 {
					sess.transcript = append([]byte(nil), sess.transcript[over:]...)
				}
			}
			big := len(sess.pending) >= maxBatch
			sess.mu.Unlock()
			if big {
				s.flush(id, sess, false)
			}
		}
		if err != nil {
			return
		}
	}
}

func (s *Service) flushLoop(id string, sess *session) {
	t := time.NewTicker(flushInterval)
	defer t.Stop()
	for range t.C {
		sess.mu.Lock()
		closed := sess.closed
		sess.mu.Unlock()
		if closed {
			return
		}
		s.flush(id, sess, false)
	}
}

// flush emits pending output. Unless final, an incomplete UTF-8 sequence at the
// end is kept for the next flush so characters are never split across events.
// Nothing is emitted before the UI has attached.
func (s *Service) flush(id string, sess *session, final bool) {
	if !final {
		select {
		case <-sess.attached:
		default:
			return
		}
	}
	sess.mu.Lock()
	data := sess.pending
	cut := len(data)
	if !final {
		cut = completeUTF8(data)
	}
	out := string(data[:cut])
	sess.pending = append([]byte(nil), data[cut:]...)
	sess.mu.Unlock()
	if out != "" {
		s.rt.Emit("terminal:data", DataEvent{ID: id, Data: out})
	}
}

// completeUTF8 returns the length of the longest prefix of b that does not end
// in the middle of a UTF-8 sequence.
func completeUTF8(b []byte) int {
	for i := len(b) - 1; i >= 0 && i >= len(b)-utf8.UTFMax; i-- {
		if utf8.RuneStart(b[i]) {
			if utf8.FullRune(b[i:]) {
				return len(b)
			}
			return i
		}
	}
	return len(b)
}

// defaultShell returns an absolute shell path. It must be absolute: go-pty on
// Windows resolves a bare name against the working directory, not PATH.
func defaultShell() (string, []string) {
	if runtime.GOOS == "windows" {
		for _, name := range []string{"pwsh.exe", "powershell.exe", "cmd.exe"} {
			if p, err := exec.LookPath(name); err == nil {
				if name == "cmd.exe" {
					return p, nil
				}
				return p, []string{"-NoLogo"}
			}
		}
		return `C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe`, []string{"-NoLogo"}
	}
	if sh := os.Getenv("SHELL"); sh != "" {
		if p, err := exec.LookPath(sh); err == nil {
			return p, []string{"-l"}
		}
	}
	return "/bin/bash", []string{"-l"}
}
