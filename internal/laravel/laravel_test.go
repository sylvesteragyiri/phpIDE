package laravel

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"phpide/internal/ipc"
	"phpide/internal/laravel/artisan"
	"phpide/internal/terminal"
	"phpide/internal/workspace"
)

// fakeArtisan answers "list" with real Laravel 13 output and pretends to make models.
const fakeArtisan = `<?php
$cmd = $argv[1] ?? '';
if ($cmd === 'list') { echo "PHP Warning: noise\n"; readfile(getenv('FAKE_LIST')); exit(0); }
if ($cmd === 'route:list') { readfile(getenv('FAKE_ROUTES')); exit(0); }
if ($cmd === 'make:model') {
    echo "\n   INFO  Model [" . __DIR__ . DIRECTORY_SEPARATOR . "app" . DIRECTORY_SEPARATOR . "Models" . DIRECTORY_SEPARATOR . $argv[2] . ".php] created successfully.\n\n";
    exit(0);
}
echo "unknown command\n";
exit(3);
`

func setup(t *testing.T) (*Service, *workspace.Service, *terminal.Service, *ipc.Runtime, string) {
	t.Helper()
	if _, err := exec.LookPath("php"); err != nil {
		t.Skip("php is not on PATH")
	}
	list, _ := filepath.Abs("artisan/testdata/list-laravel13.json")
	t.Setenv("FAKE_LIST", list)
	routeList, _ := filepath.Abs("routes/testdata/route-list-laravel13.json")
	t.Setenv("FAKE_ROUTES", routeList)
	root := t.TempDir()
	for name, text := range map[string]string{
		"artisan":       fakeArtisan,
		"composer.json": `{"require":{"laravel/framework":"^13.0"},"autoload":{"psr-4":{"App\\":"app/"}}}`,
		".env":          "APP_ENV=local\n",
	} {
		if err := os.WriteFile(filepath.Join(root, name), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	rt := ipc.NewRuntime()
	ws := workspace.New(rt, workspace.WithTrustFile(filepath.Join(t.TempDir(), "trust.json")))
	term := terminal.New(rt, ws)
	rt.OnShutdown(term.CloseAll)
	t.Cleanup(func() { rt.Shutdown(context.Background()) })
	s := New(rt, ws, term)
	if _, err := ws.Open(root); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(10 * time.Second)
	for s.State().Detecting && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	return s, ws, term, rt, root
}

func TestCommandsNeedTrustThenList(t *testing.T) {
	s, ws, _, _, _ := setup(t)
	st := s.State()
	if !st.Project.IsLaravel || st.Detecting || len(st.Runtimes) != 1 || !st.Runtimes[0].Available || st.Trusted {
		t.Fatalf("state %+v", st)
	}
	if _, err := s.Commands(false); !errors.Is(err, ErrUntrusted) {
		t.Fatalf("untrusted: %v", err)
	}
	if _, err := ws.SetTrusted(true); err != nil {
		t.Fatal(err)
	}
	if !s.State().Trusted {
		t.Fatal("trust not followed")
	}
	cmds, err := s.Commands(false)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.ContainsFunc(cmds, func(c artisan.Command) bool { return c.Name == "make:model" }) {
		t.Fatalf("%d commands, no make:model", len(cmds))
	}
	again, _ := s.Commands(false)
	if &again[0] != &cmds[0] {
		t.Error("second call did not use the cache")
	}
}

func TestRunMakeModelReportsFiles(t *testing.T) {
	s, ws, term, rt, _ := setup(t)
	if _, err := ws.SetTrusted(true); err != nil {
		t.Fatal(err)
	}
	finished := make(chan Finished, 1)
	rt.On(EventFinished, func(d any) { finished <- d.(Finished) })

	res, err := s.Run(RunRequest{Args: []string{"migrate:fresh"}})
	if err != nil || res.NeedsConfirm == "" || res.Terminal != nil {
		t.Fatalf("migrate:fresh ran without confirmation: %+v %v", res, err)
	}

	res, err = s.Run(RunRequest{Args: []string{"make:model", "Flight"}, Cols: 300, Rows: 30})
	if err != nil || res.Terminal == nil || res.Command != "php artisan make:model Flight" {
		t.Fatalf("%+v %v", res, err)
	}
	if err := term.Attach(res.Terminal.ID); err != nil {
		t.Fatal(err)
	}
	select {
	case f := <-finished:
		if f.Code != 0 || f.TerminalID != res.Terminal.ID || !slices.Equal(f.Files, []string{"app/Models/Flight.php"}) {
			t.Fatalf("finished %+v", f)
		}
	case <-time.After(20 * time.Second):
		t.Fatal("no artisan:finished")
	}
}

func TestQuoteArgs(t *testing.T) {
	if got := quoteArgs([]string{"tinker", "--execute", `echo "hi"`, ""}); got != `tinker --execute "echo \"hi\"" ""` {
		t.Fatal(got)
	}
}

func TestRoutes(t *testing.T) {
	s, ws, _, _, root := setup(t)
	if _, err := s.Routes(false); !errors.Is(err, ErrUntrusted) {
		t.Fatalf("untrusted: %v", err)
	}
	if _, err := ws.SetTrusted(true); err != nil {
		t.Fatal(err)
	}
	ctrl := filepath.Join(root, "app", "Http", "Controllers")
	if err := os.MkdirAll(ctrl, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(ctrl, "FlightController.php"), []byte("<?php\nclass FlightController\n{\n    public function index() {}\n}\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	list, err := s.Routes(false)
	if err != nil {
		t.Fatal(err)
	}
	var found bool
	for _, r := range list {
		if r.Name == "flights.index" {
			found = r.File == "app/Http/Controllers/FlightController.php" && r.Line == 4
		}
	}
	if len(list) != 9 || !found {
		t.Fatalf("%d routes, flights.index resolved: %v", len(list), found)
	}
}
