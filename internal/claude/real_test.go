package claude

import (
	"context"
	"os"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"phpide/internal/ipc"
	"phpide/internal/terminal"
	"phpide/internal/workspace"
)

// TestRealCLIConnects starts the installed Claude Code CLI in a terminal and
// checks that it connects to phpIDE (CLD-003). Opt-in: PHPIDE_TEST_REAL_CLAUDE=1.
// No prompt is sent; the CLI is killed once connected.
func TestRealCLIConnects(t *testing.T) {
	if os.Getenv("PHPIDE_TEST_REAL_CLAUDE") != "1" {
		t.Skip("set PHPIDE_TEST_REAL_CLAUDE=1 to run against the installed claude")
	}
	cli := Find()
	if !cli.Found {
		t.Skip("claude not found")
	}
	t.Logf("CLI: %s (%s) %s", cli.Version, cli.Source, cli.Path)
	findCLI = func() CLI { return cli }
	root := t.TempDir()
	rt := ipc.NewRuntime()
	term := terminal.New(rt, fakeResolver{root})
	rt.OnShutdown(term.CloseAll)
	var mu sync.Mutex
	var out strings.Builder
	rt.On("terminal:data", func(d any) {
		mu.Lock()
		out.WriteString(d.(terminal.DataEvent).Data)
		mu.Unlock()
	})
	s := New(rt, term, "test")
	defer rt.Shutdown(context.Background())
	rt.Emit(workspace.EventOpened, &workspace.Info{Root: root})
	for s.Status().Detecting || !s.Status().CLI.Found {
		time.Sleep(50 * time.Millisecond)
	}
	info, err := s.Start(120, 40)
	if err != nil {
		t.Fatal(err)
	}
	_ = term.Attach(info.ID)
	deadline := time.Now().Add(60 * time.Second)
	for time.Now().Before(deadline) && !s.Status().Connected {
		time.Sleep(200 * time.Millisecond)
	}
	st := s.Status()
	_ = term.Kill(info.ID)
	mu.Lock()
	screen := regexp.MustCompile(`\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07`).ReplaceAllString(out.String(), "")
	mu.Unlock()
	if !st.Connected {
		t.Fatalf("claude did not connect within 60 s; its screen:\n%s", tail(screen, 3000))
	}
	t.Logf("connected: %s", st.Client)
}

func tail(s string, n int) string {
	if len(s) > n {
		return s[len(s)-n:]
	}
	return s
}
