package logs

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"phpide/internal/ipc"
	"phpide/internal/logs/buffer"
	"phpide/internal/workspace"
)

func laravelFixture(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	write := func(rel, text string) {
		p := filepath.Join(root, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("artisan", "<?php\n")
	write("composer.json", `{"require":{"laravel/framework":"^13.0"}}`)
	write(".env", "APP_ENV=local\nLOG_CHANNEL=stack\n")
	write("storage/logs/laravel.log", "[2026-12-17 10:00:00] local.INFO: started\n")
	return root
}

func waitFor(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); time.Sleep(20 * time.Millisecond) {
		if ok() {
			return
		}
	}
	t.Fatalf("timed out waiting for %s", what)
}

func TestFollowsLaravelLog(t *testing.T) {
	root := laravelFixture(t)
	rt := ipc.NewRuntime()
	t.Cleanup(func() { rt.Shutdown(context.Background()) })
	updates := make(chan *Status, 100)
	rt.On(EventUpdated, func(d any) { updates <- d.(*Status) })
	s := New(rt)
	rt.Emit(workspace.EventOpened, &workspace.Info{Root: root})

	waitFor(t, "first entry", func() bool { return s.Query(buffer.Query{}).Total == 1 })
	st := s.Status()
	if !st.Available || st.File != "storage/logs/laravel.log" || !st.Exists || len(st.Files) != 1 {
		t.Fatalf("status %+v", st)
	}

	f, err := os.OpenFile(filepath.Join(root, "storage", "logs", "laravel.log"), os.O_APPEND|os.O_WRONLY, 0)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = f.WriteString("[2026-12-17 10:00:01] local.ERROR: boom {\"exception\":\"[object] (E(code: 0): boom at /var/www/html/app/Models/User.php:9)\n[stacktrace]\n#0 /var/www/html/vendor/laravel/framework/src/X.php(3): f()\n#1 " +
		filepath.Join(root, "routes", "web.php") + "(5): g()\n#2 {main}\n\"} \n")
	f.Close()
	waitFor(t, "appended entry", func() bool { return s.Query(buffer.Query{}).Total == 2 })

	p := s.Query(buffer.Query{Levels: []string{"error"}})
	d := s.Entry(p.Rows[0].ID)
	if d == nil || len(d.Frames) != 4 {
		t.Fatalf("detail %+v", d)
	}
	if d.Frames[0].Path != "app/Models/User.php" || d.Frames[0].Vendor {
		t.Errorf("thrown at %+v", d.Frames[0])
	}
	if !d.Frames[1].Vendor || d.Frames[2].Path != "routes/web.php" || d.Frames[3].Path != "" {
		t.Errorf("frames %+v", d.Frames)
	}

	if err := s.Truncate(); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "reset after truncate", func() bool { return s.Query(buffer.Query{}).Total == 0 })
	sawReset := false
	for len(updates) > 0 {
		if (<-updates).Reset {
			sawReset = true
		}
	}
	if !sawReset {
		t.Error("no reset event")
	}
	if _, err := s.Open("../../.env"); err == nil {
		t.Error("opened a file outside storage/logs")
	}
}

func TestNotLaravel(t *testing.T) {
	rt := ipc.NewRuntime()
	t.Cleanup(func() { rt.Shutdown(context.Background()) })
	s := New(rt)
	rt.Emit(workspace.EventOpened, &workspace.Info{Root: t.TempDir()})
	if st := s.Status(); st.Available {
		t.Fatalf("%+v", st)
	}
	if err := s.Truncate(); err == nil || !strings.Contains(err.Error(), "no log") {
		t.Fatal(err)
	}
}

func TestProjectPath(t *testing.T) {
	root := t.TempDir()
	cases := map[string]string{
		filepath.ToSlash(filepath.Join(root, "routes", "web.php")): "routes/web.php", // Monolog on Windows writes "/"
		filepath.Join(root, "app", "A.php"):                        "app/A.php",
		"/var/www/html/vendor/x/Y.php":                             "vendor/x/Y.php", // Sail
		filepath.Join(filepath.Dir(root), "elsewhere.php"):         "",
		"": "",
	}
	for in, want := range cases {
		if got := projectPath(root, in); got != want {
			t.Errorf("projectPath(%q) = %q, want %q", in, got, want)
		}
	}
}
