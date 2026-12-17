package claude

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"time"

	lrt "phpide/internal/laravel/runtime"
)

// CLI describes the Claude Code CLI phpIDE found (CLD-001).
type CLI struct {
	Found   bool     `json:"found"`
	Path    string   `json:"path"`
	Source  string   `json:"source"`  // "configured", "PATH", "native installer", "npm", "VS Code extension"
	Version string   `json:"version"` // e.g. "2.1.351 (Claude Code)"; "" when --version failed
	Argv    []string `json:"-"`       // how to start it (cmd.exe /c for .cmd files)
}

// PathEnv names a configured CLI path (until the settings file exists, EDT-016).
const PathEnv = "PHPIDE_CLAUDE_PATH"

// Find looks for the CLI: the configured path, PATH, the native installer's
// and npm's install folders, then the binary bundled with the VS Code extension.
// It never installs anything.
func Find() CLI {
	home, _ := os.UserHomeDir()
	exe := ""
	if runtime.GOOS == "windows" {
		exe = ".exe"
	}
	type cand struct{ path, source string }
	var cands []cand
	if p := os.Getenv(PathEnv); p != "" {
		cands = append(cands, cand{p, "configured"})
	}
	if p, err := exec.LookPath("claude"); err == nil {
		cands = append(cands, cand{p, "PATH"})
	}
	cands = append(cands,
		cand{filepath.Join(home, ".local", "bin", "claude"+exe), "native installer"},
		cand{filepath.Join(home, ".claude", "local", "claude"+exe), "native installer"},
	)
	if runtime.GOOS == "windows" {
		cands = append(cands, cand{filepath.Join(os.Getenv("APPDATA"), "npm", "claude.cmd"), "npm"})
	} else {
		cands = append(cands, cand{"/usr/local/bin/claude", "npm"}, cand{"/opt/homebrew/bin/claude", "npm"})
	}
	if p := vscodeBundled(home, exe); p != "" {
		cands = append(cands, cand{p, "VS Code extension"})
	}
	for _, c := range cands {
		if st, err := os.Stat(c.path); err == nil && !st.IsDir() {
			abs, _ := filepath.Abs(c.path)
			cli := CLI{Found: true, Path: abs, Source: c.source, Argv: argvFor(abs)}
			cli.Version = version(cli.Argv)
			return cli
		}
	}
	return CLI{}
}

// argvFor runs batch files through cmd.exe: a pty cannot start them directly.
func argvFor(path string) []string {
	ext := strings.ToLower(filepath.Ext(path))
	if runtime.GOOS == "windows" && (ext == ".cmd" || ext == ".bat") {
		comspec := os.Getenv("ComSpec")
		if comspec == "" {
			comspec = `C:\Windows\System32\cmd.exe`
		}
		return []string{comspec, "/c", path}
	}
	return []string{path}
}

// vscodeBundled returns the newest claude binary bundled with the Claude Code
// VS Code extension, which is the same CLI.
func vscodeBundled(home, exe string) string {
	dirs, _ := filepath.Glob(filepath.Join(home, ".vscode", "extensions", "anthropic.claude-code-*"))
	sort.Slice(dirs, func(i, j int) bool { return newerVersion(filepath.Base(dirs[i]), filepath.Base(dirs[j])) })
	for _, d := range dirs {
		p := filepath.Join(d, "resources", "native-binary", "claude"+exe)
		if _, err := os.Stat(p); err == nil {
			return p
		}
	}
	return ""
}

// newerVersion compares "anthropic.claude-code-2.1.351-win32-x64" names by version.
func newerVersion(a, b string) bool {
	va, vb := versionParts(a), versionParts(b)
	for i := 0; i < len(va) && i < len(vb); i++ {
		if va[i] != vb[i] {
			return va[i] > vb[i]
		}
	}
	return len(va) > len(vb)
}

func versionParts(name string) []int {
	name = strings.TrimPrefix(name, "anthropic.claude-code-")
	v, _, _ := strings.Cut(name, "-")
	var out []int
	for _, p := range strings.Split(v, ".") {
		n, _ := strconv.Atoi(p)
		out = append(out, n)
	}
	return out
}

func version(argv []string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	out, err := lrt.Command(ctx, "", append(append([]string{}, argv...), "--version")).Output()
	if err != nil {
		return ""
	}
	return strings.TrimSpace(strings.SplitN(string(out), "\n", 2)[0])
}
