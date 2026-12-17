package workspace

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"phpide/internal/ipc"
)

// recorder collects fs:changed payloads.
type recorder struct {
	mu      sync.Mutex
	batches []Changes
}

func (r *recorder) add(d any) {
	r.mu.Lock()
	r.batches = append(r.batches, d.(Changes))
	r.mu.Unlock()
}

// waitFor waits until every path in want has been reported (in any batch).
func (r *recorder) waitFor(t *testing.T, want ...string) []Changes {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		r.mu.Lock()
		seen := map[string]bool{}
		for _, b := range r.batches {
			for _, p := range b.Paths {
				seen[p] = true
			}
		}
		got := slices.Clone(r.batches)
		r.mu.Unlock()
		ok := true
		for _, w := range want {
			ok = ok && seen[w]
		}
		if ok {
			return got
		}
		time.Sleep(20 * time.Millisecond)
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	t.Fatalf("did not see %v; batches: %+v", want, r.batches)
	return nil
}

func (r *recorder) reset() {
	r.mu.Lock()
	r.batches = nil
	r.mu.Unlock()
}

func watched(t *testing.T) (*recorder, string) {
	t.Helper()
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "app", "Models"), 0o755); err != nil {
		t.Fatal(err)
	}
	rt := ipc.NewRuntime()
	t.Cleanup(func() { rt.Shutdown(nil) })
	rec := &recorder{}
	rt.On(EventChanged, rec.add)
	s := New(rt, WithTrustFile(filepath.Join(t.TempDir(), "trust.json")))
	if _, err := s.Open(root); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		s.watchMu.Lock()
		ready := s.watch != nil
		s.watchMu.Unlock()
		if ready {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("watcher did not start")
		}
		time.Sleep(10 * time.Millisecond)
	}
	return rec, root
}

func write(t *testing.T, root, rel, text string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(root, filepath.FromSlash(rel)), []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestWatcherReportsCreateWriteRenameRemove(t *testing.T) {
	rec, root := watched(t)

	write(t, root, "app/Models/User.php", "<?php")
	batches := rec.waitFor(t, "app/Models/User.php")
	if batches[0].Root != root || batches[0].Overflow {
		t.Fatalf("batch %+v", batches[0])
	}

	rec.reset()
	write(t, root, "app/Models/User.php", "<?php // changed")
	rec.waitFor(t, "app/Models/User.php")

	rec.reset()
	if err := os.Rename(filepath.Join(root, "app", "Models", "User.php"), filepath.Join(root, "app", "Models", "Account.php")); err != nil {
		t.Fatal(err)
	}
	rec.waitFor(t, "app/Models/User.php", "app/Models/Account.php")

	rec.reset()
	if err := os.Remove(filepath.Join(root, "app", "Models", "Account.php")); err != nil {
		t.Fatal(err)
	}
	rec.waitFor(t, "app/Models/Account.php")
}

func TestWatcherBatchesBurstsAndSkipsNoise(t *testing.T) {
	rec, root := watched(t)
	if err := os.MkdirAll(filepath.Join(root, ".git"), 0o755); err != nil {
		t.Fatal(err)
	}
	write(t, root, ".git/index", "x")
	write(t, root, "app/.User.php.phpide-123", "tmp")
	for i := range 20 {
		write(t, root, "f"+string(rune('a'+i))+".txt", "x")
	}
	write(t, root, "done.txt", "x")
	batches := rec.waitFor(t, "fa.txt", "ft.txt", "done.txt")
	if len(batches) > 3 {
		t.Errorf("21 quick writes arrived in %d batches; expected them to be batched", len(batches))
	}
	for _, b := range batches {
		for _, p := range b.Paths {
			if p == ".git" || p == ".git/index" || p == "app/.User.php.phpide-123" {
				t.Errorf("noise path reported: %s", p)
			}
		}
	}
}

func TestIgnoredChange(t *testing.T) {
	for rel, want := range map[string]bool{
		".git":                     true,
		".git/HEAD":                true,
		".github/workflows/ci.yml": false,
		"app/.Order.php.phpide-99": true,
		".env":                     false,
		"routes/web.php":           false,
	} {
		if got := ignoredChange(rel); got != want {
			t.Errorf("ignoredChange(%q) = %v", rel, got)
		}
	}
}

func TestWatcherReportsGitState(t *testing.T) {
	rec, root := watched(t)
	gitDir := filepath.Join(root, ".git", "refs", "heads")
	if err := os.MkdirAll(gitDir, 0o755); err != nil {
		t.Fatal(err)
	}
	time.Sleep(200 * time.Millisecond)
	rec.reset()
	// objects and logs are noise; HEAD and refs are state
	_ = os.MkdirAll(filepath.Join(root, ".git", "objects", "ab"), 0o755)
	_ = os.WriteFile(filepath.Join(root, ".git", "objects", "ab", "cdef"), []byte("x"), 0o644)
	_ = os.WriteFile(filepath.Join(gitDir, "main"), []byte("0123\n"), 0o644)
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		rec.mu.Lock()
		var git bool
		for _, b := range rec.batches {
			git = git || b.Git
			for _, p := range b.Paths {
				if strings.HasPrefix(filepath.ToSlash(p), ".git") {
					rec.mu.Unlock()
					t.Fatalf("git internals reported as paths: %v", b.Paths)
				}
			}
		}
		rec.mu.Unlock()
		if git {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatal("no Git state change reported")
}

func TestGitState(t *testing.T) {
	for p, want := range map[string]bool{
		".git/HEAD": true, ".git/index": true, ".git/refs/heads/main": true, ".git/refs/heads/main.lock": false,
		".git/objects/ab/cd": false, ".git/logs/HEAD": false, ".git/index.lock": false, "app/.git/HEAD": false,
	} {
		if gitState(p) != want {
			t.Errorf("gitState(%q) = %v", p, !want)
		}
	}
}
