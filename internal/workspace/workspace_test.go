package workspace

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"phpide/internal/ipc"
)

func newWS(t *testing.T) (*Service, string) {
	t.Helper()
	root := t.TempDir()
	for _, d := range []string{"app/Http", "routes", "Vendor"} {
		if err := os.MkdirAll(filepath.Join(root, d), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	for _, f := range []string{"artisan", "composer.json", "app/User.php", "README.md"} {
		if err := os.WriteFile(filepath.Join(root, f), []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	rt := ipc.NewRuntime()
	t.Cleanup(func() { rt.Shutdown(nil) }) // stop the watcher before the temp dir is removed
	s := New(rt, WithTrustFile(filepath.Join(t.TempDir(), "trust.json")))
	if _, err := s.Open(root); err != nil {
		t.Fatal(err)
	}
	return s, root
}

func TestTrust(t *testing.T) {
	s, root := newWS(t)
	if s.Trusted() || s.Current().Trusted {
		t.Fatal("a new folder must start untrusted")
	}
	info, err := s.SetTrusted(true)
	if err != nil || !info.Trusted || !s.Trusted() {
		t.Fatalf("after trust: %+v %v", info, err)
	}
	// a subfolder of a trusted folder is trusted too
	if !s.trust.trusted(filepath.Join(root, "app")) {
		t.Error("subfolder not trusted")
	}
	if s.trust.trusted(root + "-other") {
		t.Error("sibling with the same prefix must not be trusted")
	}
	if _, err := s.SetTrusted(false); err != nil || s.Trusted() {
		t.Fatalf("after untrust: %v trusted=%v", err, s.Trusted())
	}
}

func TestListDirSortsFoldersFirstCaseInsensitive(t *testing.T) {
	s, _ := newWS(t)
	got, err := s.ListDir("")
	if err != nil {
		t.Fatal(err)
	}
	want := []Entry{
		{"app", "app", true}, {"routes", "routes", true}, {"Vendor", "Vendor", true},
		{"artisan", "artisan", false}, {"composer.json", "composer.json", false}, {"README.md", "README.md", false},
	}
	if len(got) != len(want) {
		t.Fatalf("got %d entries, want %d: %+v", len(got), len(want), got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("entry %d = %+v, want %+v", i, got[i], want[i])
		}
	}
}

func TestListDirNestedPaths(t *testing.T) {
	s, _ := newWS(t)
	got, err := s.ListDir("app")
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].Path != "app/Http" || got[1].Path != "app/User.php" {
		t.Fatalf("unexpected listing: %+v", got)
	}
}

func TestResolveRejectsEscapes(t *testing.T) {
	s, root := newWS(t)
	for _, rel := range []string{"..", "../x", "app/../../x", "../" + filepath.Base(root) + "x/secret"} {
		if _, err := s.Resolve(rel); !errors.Is(err, ErrOutsideRoot) {
			t.Errorf("Resolve(%q) error = %v, want ErrOutsideRoot", rel, err)
		}
	}
	for _, rel := range []string{"", "app", "app/../routes", "a..b"} {
		if _, err := s.Resolve(rel); err != nil {
			t.Errorf("Resolve(%q) unexpected error %v", rel, err)
		}
	}
}

func TestNoFolder(t *testing.T) {
	s := New(ipc.NewRuntime())
	if s.Current() != nil {
		t.Fatal("expected no folder")
	}
	if _, err := s.ListDir(""); !errors.Is(err, ErrNoFolder) {
		t.Fatalf("got %v, want ErrNoFolder", err)
	}
}

func TestOpenRejectsFiles(t *testing.T) {
	_, root := newWS(t)
	s := New(ipc.NewRuntime())
	if _, err := s.Open(filepath.Join(root, "artisan")); err == nil {
		t.Fatal("expected error opening a file as folder")
	}
}
