package ignore

import (
	"os"
	"path/filepath"
	"testing"
)

func TestRules(t *testing.T) {
	r := Parse("", []byte(`# Laravel's default .gitignore, plus extra cases
/.phpunit.cache
/node_modules
/public/build
/public/hot
/public/storage
/storage/*.key
/vendor
.env
.env.backup
*.log
!keep.log
logs/
docs/**/draft.md
build/**
\#notes
trailing-space
`))
	cases := []struct {
		path  string
		isDir bool
		want  bool
	}{
		{"vendor", true, true},
		{"app/vendor", true, false}, // anchored to the root
		{"public/build", true, true},
		{"public/index.php", false, false},
		{"storage/oauth-private.key", false, true},
		{"storage/app/x.key", false, false}, // "*" does not cross "/"
		{".env", false, true},
		{"config/.env", false, true}, // unanchored: any depth
		{".env.example", false, false},
		{"storage/logs/laravel.log", false, true},
		{"keep.log", false, false}, // negated later
		{"logs", true, true},
		{"logs", false, false}, // "logs/" only matches folders
		{"docs/draft.md", false, true},
		{"docs/a/b/draft.md", false, true},
		{"build/x/y.js", false, true},
		{"build", true, false}, // "build/**" matches inside, not the folder itself
		{"#notes", false, true},
		{"trailing-space", false, true},
	}
	for _, c := range cases {
		matched, ignored := r.match(c.path, c.isDir)
		if (matched && ignored) != c.want {
			t.Errorf("%s (dir=%v): ignored=%v, want %v", c.path, c.isDir, matched && ignored, c.want)
		}
	}
}

func TestNestedGitignoreAndParentFolders(t *testing.T) {
	root := t.TempDir()
	files := map[string]string{
		".gitignore":                 "/vendor\n*.cache\n",
		"storage/logs/.gitignore":    "*\n!.gitignore\n",
		"storage/app/.gitignore":     "*\n!public/\n!.gitignore\n",
		"app/Cache/.gitignore":       "!keep.cache\n",
		"storage/logs/laravel.log":   "",
		"storage/app/public/a.png":   "",
		"storage/app/private.txt":    "",
		"vendor/laravel/x.php":       "",
		"app/Cache/keep.cache":       "",
		"app/Cache/drop.cache":       "",
		"node_modules/vite/index.js": "",
	}
	for p, content := range files {
		full := filepath.Join(root, filepath.FromSlash(p))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	m := NewMatcher(root)
	for p, want := range map[string]bool{
		"storage/logs/laravel.log":   true,
		"storage/logs/.gitignore":    false,
		"storage/app/public/a.png":   true, // "*" matches below "!public/" too, as in Git
		"storage/app/private.txt":    true,
		"vendor/laravel/x.php":       true, // inside an ignored folder
		"app/Cache/keep.cache":       false,
		"app/Cache/drop.cache":       true,
		"node_modules/vite/index.js": true, // always excluded
		".git/HEAD":                  true,
		"app/Models/User.php":        false,
	} {
		if got := m.Ignored(p, false); got != want {
			t.Errorf("Ignored(%q) = %v, want %v", p, got, want)
		}
	}
	if m.Ignored("storage/app/public", true) {
		t.Error(`"!public/" should keep the folder itself`)
	}
}
