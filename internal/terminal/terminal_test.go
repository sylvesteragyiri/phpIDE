package terminal

import (
	"os"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestCompleteUTF8(t *testing.T) {
	euro := []byte("€") // e2 82 ac
	cases := []struct {
		name string
		in   []byte
		want int
	}{
		{"empty", nil, 0},
		{"ascii", []byte("abc"), 3},
		{"complete multibyte", append([]byte("a"), euro...), 4},
		{"cut after 1 of 3", append([]byte("a"), euro[:1]...), 1},
		{"cut after 2 of 3", append([]byte("a"), euro[:2]...), 1},
		{"escape sequence", []byte("\x1b[32mok\x1b[0m"), 11},
	}
	for _, c := range cases {
		if got := completeUTF8(c.in); got != c.want {
			t.Errorf("%s: completeUTF8 = %d, want %d", c.name, got, c.want)
		}
	}
}

type recorder struct {
	mu   sync.Mutex
	data strings.Builder
	exit chan ExitEvent
}

func (r *recorder) Emit(event string, data any) {
	switch e := data.(type) {
	case DataEvent:
		r.mu.Lock()
		r.data.WriteString(e.Data)
		r.mu.Unlock()
	case ExitEvent:
		r.exit <- e
	}
}

func (r *recorder) output() string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.data.String()
}

type homeResolver struct{}

func (homeResolver) Resolve(string) (string, error) { return os.TempDir(), nil }

// TestShellRoundTrip starts the real default shell in a pseudo-terminal,
// runs a command and checks its output arrives as events.
func TestShellRoundTrip(t *testing.T) {
	if testing.Short() {
		t.Skip("starts a real shell")
	}
	rec := &recorder{exit: make(chan ExitEvent, 1)}
	s := New(rec, homeResolver{})
	info, err := s.Start(80, 24)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Attach(info.ID); err != nil {
		t.Fatal(err)
	}
	defer s.CloseAll()

	if err := s.Write(info.ID, "echo phpide-$((6*7))-ok\r"); err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS == "windows" { // PowerShell has no $((...)); use its own syntax
		_ = s.Write(info.ID, "echo \"phpide-$(6*7)-ok\"\r")
	}
	deadline := time.Now().Add(20 * time.Second)
	for !strings.Contains(rec.output(), "phpide-42-ok") {
		if time.Now().After(deadline) {
			t.Fatalf("no output from %s within 20s; got %q", info.Shell, rec.output())
		}
		time.Sleep(50 * time.Millisecond)
	}

	if err := s.Kill(info.ID); err != nil {
		t.Fatal(err)
	}
	select {
	case <-rec.exit:
	case <-time.After(10 * time.Second):
		t.Fatal("no exit event after Kill")
	}
}

func TestLaunchHoldsOutputUntilAttachedAndCaptures(t *testing.T) {
	if testing.Short() {
		t.Skip("starts a real process")
	}
	rec := &recorder{exit: make(chan ExitEvent, 1)}
	s := New(rec, homeResolver{})
	exited := make(chan string, 1)
	argv := []string{"/bin/sh", "-c", "echo launched-ok; exit 3"}
	if runtime.GOOS == "windows" {
		argv = []string{`C:\Windows\System32\cmd.exe`, "/c", "echo launched-ok& exit 3"}
	}
	info, err := Launch(s, Spec{Argv: argv, Dir: os.TempDir(), Capture: true, OnExit: func(code int, out []byte) {
		if code != 3 {
			t.Errorf("exit code %d", code)
		}
		exited <- string(out)
	}}, 80, 24)
	if err != nil {
		t.Fatal(err)
	}
	time.Sleep(700 * time.Millisecond) // the process has finished by now
	if strings.Contains(rec.output(), "launched-ok") {
		t.Fatal("output was emitted before Attach")
	}
	if err := s.Attach(info.ID); err != nil {
		t.Fatal(err)
	}
	select {
	case out := <-exited:
		if !strings.Contains(out, "launched-ok") {
			t.Errorf("transcript %q", out)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("no exit")
	}
	if !strings.Contains(rec.output(), "launched-ok") {
		t.Errorf("output not delivered after Attach: %q", rec.output())
	}
}
