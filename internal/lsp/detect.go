package lsp

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

// PathEnv names a PHP language server to use instead of the detected one: a
// phpactor(.phar) or intelephense path, or any program that speaks LSP on stdio.
const PathEnv = "PHPIDE_PHP_LSP"

// FindPHP looks for a PHP language server (TOOL-002): the configured one,
// Intelephense, Phpactor on PATH, then the Phpactor bundled next to phpIDE
// (tools/phpactor.phar). It never installs anything.
func FindPHP() (Spec, bool) {
	if p := os.Getenv(PathEnv); p != "" {
		return specFor(p, "configured"), true
	}
	if p, err := exec.LookPath("intelephense"); err == nil {
		return specFor(p, "PATH"), true
	}
	if runtime.GOOS == "windows" {
		if p := filepath.Join(os.Getenv("APPDATA"), "npm", "intelephense.cmd"); fileExists(p) {
			return specFor(p, "npm"), true
		}
	}
	for _, name := range []string{"phpactor", "phpactor.phar"} {
		if p, err := exec.LookPath(name); err == nil {
			return specFor(p, "PATH"), true
		}
	}
	if exe, err := os.Executable(); err == nil {
		if p := filepath.Join(filepath.Dir(exe), "tools", "phpactor.phar"); fileExists(p) {
			return specFor(p, "bundled"), true
		}
	}
	return Spec{}, false
}

func fileExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}

// specFor builds the command line for a server path.
func specFor(p, source string) Spec {
	base := strings.ToLower(filepath.Base(p))
	argv := wrap(p)
	switch {
	case strings.HasSuffix(base, ".phar"):
		php := "php"
		if found, err := exec.LookPath("php"); err == nil {
			php = found
		}
		return Spec{Name: "Phpactor", Source: source, Argv: []string{php, p, "language-server"}}
	case strings.Contains(base, "intelephense"):
		return Spec{Name: "Intelephense", Source: source, Argv: append(argv, "--stdio")}
	case strings.Contains(base, "phpactor"):
		return Spec{Name: "Phpactor", Source: source, Argv: append(argv, "language-server")}
	}
	return Spec{Name: strings.TrimSuffix(filepath.Base(p), filepath.Ext(p)), Source: source, Argv: argv}
}

// wrap runs .cmd/.bat files through cmd.exe on Windows.
func wrap(p string) []string {
	ext := strings.ToLower(filepath.Ext(p))
	if runtime.GOOS == "windows" && (ext == ".cmd" || ext == ".bat") {
		comspec := os.Getenv("ComSpec")
		if comspec == "" {
			comspec = `C:\Windows\System32\cmd.exe`
		}
		return []string{comspec, "/c", p}
	}
	return []string{p}
}

// languageID returns the LSP language of a path handled by the PHP server, or "".
func languageID(path string) string {
	lower := strings.ToLower(path)
	if strings.HasSuffix(lower, ".php") && !strings.HasSuffix(lower, ".blade.php") {
		return "php"
	}
	return ""
}
