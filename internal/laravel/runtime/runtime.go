package runtime

import (
	"context"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// Kind names a place where PHP runs.
type Kind string

const (
	Local Kind = "local" // php on PATH
	Sail  Kind = "sail"  // Laravel Sail's "laravel.test" container, through docker compose
)

// SailService is the Compose service Sail runs the app in; SailRoot is the
// project's path inside it.
const (
	SailService = "laravel.test"
	SailRoot    = "/var/www/html"
)

// Runtime is one place Artisan can run (LAR-005).
type Runtime struct {
	Kind      Kind   `json:"kind"`
	Label     string `json:"label"`  // e.g. "PHP 8.4.27"
	Detail    string `json:"detail"` // e.g. the php path
	Available bool   `json:"available"`
	Problem   string `json:"problem,omitempty"` // why it is not available, with the fix

	program string // absolute php or docker path
}

// Detect lists the runtimes for a project. Local PHP is always listed (maybe
// unavailable); Sail only when the project uses it.
func Detect(hasSail bool) []Runtime {
	out := []Runtime{detectLocal()}
	if hasSail {
		r := Runtime{Kind: Sail, Label: "Sail", Detail: "docker compose exec " + SailService}
		if docker, err := exec.LookPath("docker"); err == nil {
			r.program, r.Available = docker, true
		} else {
			r.Problem = "Docker is not on PATH. Install Docker Desktop, or pick local PHP."
		}
		out = append(out, r)
	}
	return out
}

func detectLocal() Runtime {
	r := Runtime{Kind: Local, Label: "Local PHP"}
	php, err := exec.LookPath("php")
	if err != nil {
		r.Problem = "php is not on PATH. Install PHP 8.2 or later, or use Sail."
		return r
	}
	php, _ = filepath.Abs(php)
	r.program, r.Detail = php, php
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	out, err := Command(ctx, "", []string{php, "-r", "echo PHP_VERSION;"}).Output()
	if err != nil {
		r.Problem = "php does not run: " + err.Error()
		return r
	}
	r.Label = "PHP " + strings.TrimSpace(string(out))
	r.Available = true
	return r
}

// Default picks the runtime to use when the user has not chosen one: Sail for
// Sail projects (when Docker is there), else local PHP.
func Default(rts []Runtime) Kind {
	for _, r := range rts {
		if r.Kind == Sail && r.Available {
			return Sail
		}
	}
	return Local
}

// Artisan returns the command line for "php artisan args..." in this runtime.
// tty is false for commands whose output is read by phpIDE rather than shown
// in a terminal (docker compose exec needs -T then).
func (r Runtime) Artisan(tty bool, args ...string) []string {
	switch r.Kind {
	case Sail:
		argv := []string{r.program, "compose", "exec"}
		if !tty {
			argv = append(argv, "-T")
		}
		return append(append(argv, SailService, "php", "artisan"), args...)
	default:
		return append([]string{r.program, "artisan"}, args...)
	}
}

// LocalPath maps a path printed by PHP in this runtime (e.g. a stack frame) to
// a local absolute path (LAR-006).
func (r Runtime) LocalPath(root, p string) string {
	if r.Kind == Sail && (p == SailRoot || strings.HasPrefix(p, SailRoot+"/")) {
		return filepath.Join(root, filepath.FromSlash(strings.TrimPrefix(p, SailRoot)))
	}
	return p
}

// Command prepares a program for phpIDE to run and read (not in a terminal),
// without a console window on Windows.
func Command(ctx context.Context, dir string, argv []string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, argv[0], argv[1:]...)
	cmd.Dir = dir
	hideWindow(cmd)
	return cmd
}
