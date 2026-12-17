package git

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"phpide/internal/ipc"
	"phpide/internal/terminal"
	"phpide/internal/workspace"
)

// isolate keeps the user's Git config (signing, hooks, aliases) out of the tests.
func isolate(t *testing.T) {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git not installed")
	}
	empty := filepath.Join(t.TempDir(), "gitconfig")
	_ = os.WriteFile(empty, nil, 0o644)
	t.Setenv("GIT_CONFIG_GLOBAL", empty)
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	for _, k := range []string{"GIT_AUTHOR_NAME", "GIT_COMMITTER_NAME"} {
		t.Setenv(k, "phpIDE Test")
	}
	for _, k := range []string{"GIT_AUTHOR_EMAIL", "GIT_COMMITTER_EMAIL"} {
		t.Setenv(k, "test@example.invalid")
	}
}

func write(t *testing.T, root, rel, text string) {
	t.Helper()
	p := filepath.Join(root, filepath.FromSlash(rel))
	_ = os.MkdirAll(filepath.Dir(p), 0o755)
	if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func git(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
	return string(out)
}

func byPath(st *Status) map[string]FileStatus {
	m := map[string]FileStatus{}
	for _, f := range st.Files {
		m[f.Path] = f
	}
	return m
}

func TestParseStatus(t *testing.T) {
	out := strings.Join([]string{
		"# branch.oid 1234567890abcdef",
		"# branch.head main",
		"# branch.upstream origin/main",
		"# branch.ab +2 -1",
		"1 .M N... 100644 100644 100644 aaa bbb web/app/a.php",
		"2 R. N... 100644 100644 100644 aaa bbb R100 web/app/new name.php",
		"web/app/old name.php",
		"u UU N... 100644 100644 100644 100644 aaa bbb ccc web/c.php",
		"? web/d.php",
		"? other/e.php",
		"",
	}, "\x00")
	rel := func(p string) (string, bool) {
		if strings.HasPrefix(p, "web/") {
			return p[4:], true
		}
		return "", false
	}
	st := ParseStatus([]byte(out), rel)
	if st.Branch != "main" || st.Commit != "1234567" || st.Upstream != "origin/main" || st.Ahead != 2 || st.Behind != 1 {
		t.Fatalf("%+v", st)
	}
	m := byPath(st)
	if len(st.Files) != 4 || m["app/a.php"].Work != "M" || !m["app/a.php"].Unstaged() || m["app/a.php"].Staged() {
		t.Fatalf("%+v", st.Files)
	}
	if r := m["app/new name.php"]; r.Index != "R" || r.OrigPath != "app/old name.php" || !r.Staged() {
		t.Fatalf("rename %+v", r)
	}
	if c := m["c.php"]; !c.Conflict || c.Staged() || !c.Unstaged() {
		t.Fatalf("conflict %+v", c)
	}
	if u := m["d.php"]; u.Index != "?" || u.Staged() || !u.Unstaged() {
		t.Fatalf("untracked %+v", u)
	}
}

func TestRepoFlow(t *testing.T) {
	isolate(t)
	ctx := context.Background()
	root := t.TempDir()
	if r, err := Open(root); r != nil || err != nil {
		t.Fatalf("not a repo: %v %v", r, err)
	}
	if err := Init(root); err != nil {
		t.Fatal(err)
	}
	git(t, root, "symbolic-ref", "HEAD", "refs/heads/main")
	write(t, root, "app/a.php", "<?php // a\n")
	write(t, root, "b.txt", "b\n")
	r, err := Open(root)
	if err != nil || r == nil {
		t.Fatal(err)
	}
	st, err := r.Status(ctx)
	if err != nil || st.Branch != "main" || st.Commit != "" || len(st.Files) != 2 || byPath(st)["app/a.php"].Index != "?" {
		t.Fatalf("initial %+v %v", st, err)
	}
	// unstaging before the first commit
	if err := r.Stage(ctx, []string{"app/a.php", "b.txt"}); err != nil {
		t.Fatal(err)
	}
	if err := r.Unstage(ctx, []string{"b.txt"}); err != nil {
		t.Fatal(err)
	}
	st, _ = r.Status(ctx)
	if byPath(st)["app/a.php"].Index != "A" || byPath(st)["b.txt"].Index != "?" {
		t.Fatalf("staged %+v", st.Files)
	}
	if _, err := r.Commit(ctx, "  ", false); err == nil {
		// --cleanup=strip leaves an empty message, which git refuses
		t.Fatal("empty message accepted")
	}
	id, err := r.Commit(ctx, "First\n\nwith body", false)
	if err != nil || len(id) < 7 {
		t.Fatal(id, err)
	}
	if text, ok, err := r.Show(ctx, "app/a.php", "HEAD"); err != nil || !ok || text != "<?php // a\n" {
		t.Fatalf("show %q %v %v", text, ok, err)
	}
	if _, ok, err := r.Show(ctx, "b.txt", "HEAD"); err != nil || ok {
		t.Fatalf("show untracked: %v %v", ok, err)
	}

	write(t, root, "app/a.php", "<?php // changed\n")
	st, _ = r.Status(ctx)
	if f := byPath(st)["app/a.php"]; f.Work != "M" || f.Index != "." {
		t.Fatalf("modified %+v", f)
	}
	if err := r.Stage(ctx, []string{"app/a.php"}); err != nil {
		t.Fatal(err)
	}
	if text, _, _ := r.Show(ctx, "app/a.php", ""); text != "<?php // changed\n" {
		t.Fatalf("index %q", text)
	}
	if err := r.Unstage(ctx, []string{"app/a.php"}); err != nil {
		t.Fatal(err)
	}
	if err := r.Discard(ctx, []string{"app/a.php"}); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(filepath.Join(root, "app", "a.php")); string(b) != "<?php // a\n" {
		t.Fatalf("discard %q", b)
	}

	// branches
	if err := r.CreateBranch(ctx, "bad name"); err == nil {
		t.Fatal("invalid name accepted")
	}
	if err := r.CreateBranch(ctx, "feature/x"); err != nil {
		t.Fatal(err)
	}
	st, _ = r.Status(ctx)
	if st.Branch != "feature/x" {
		t.Fatal(st.Branch)
	}
	if err := r.Checkout(ctx, "main", false); err != nil {
		t.Fatal(err)
	}
	bs, err := r.Branches(ctx)
	if err != nil || len(bs) != 2 {
		t.Fatalf("%+v %v", bs, err)
	}
	for _, b := range bs {
		if b.Current != (b.Name == "main") || b.Subject != "First" {
			t.Fatalf("%+v", b)
		}
	}

	// stash takes untracked files too
	write(t, root, "app/a.php", "<?php // wip\n")
	if err := r.Stash(ctx, "wip"); err != nil {
		t.Fatal(err)
	}
	if st, _ = r.Status(ctx); len(st.Files) != 0 {
		t.Fatalf("after stash %+v", st.Files)
	}
	if err := r.StashPop(ctx); err != nil {
		t.Fatal(err)
	}
	if st, _ = r.Status(ctx); len(st.Files) != 2 {
		t.Fatalf("after pop %+v", st.Files)
	}

	// a subfolder sees its own paths only
	sub, err := Open(filepath.Join(root, "app"))
	if err != nil || sub == nil {
		t.Fatal(err)
	}
	st, _ = sub.Status(ctx)
	if len(st.Files) != 1 || st.Files[0].Path != "a.php" {
		t.Fatalf("subfolder %+v", st.Files)
	}
	if text, ok, _ := sub.Show(ctx, "a.php", "HEAD"); !ok || text != "<?php // a\n" {
		t.Fatalf("subfolder show %q", text)
	}
	if err := sub.Stage(ctx, []string{"a.php"}); err != nil {
		t.Fatal(err)
	}
}

type resolver struct{ root string }

func (r resolver) Resolve(string) (string, error) { return r.root, nil }

func TestServiceTrustStatusAndRemote(t *testing.T) {
	isolate(t)
	root := t.TempDir()
	remote := t.TempDir()
	git(t, remote, "init", "--bare", "-q")
	git(t, root, "init", "-q")
	git(t, root, "symbolic-ref", "HEAD", "refs/heads/main")
	write(t, root, "a.txt", "a\n")

	rt := ipc.NewRuntime()
	term := terminal.New(rt, resolver{root})
	rt.OnShutdown(term.CloseAll)
	defer rt.Shutdown(context.Background())
	s := New(rt, term)
	states := make(chan *State, 50)
	rt.On(EventStatus, func(d any) { states <- d.(*State) })
	done := make(chan RemoteDone, 5)
	rt.On(EventRemoteDone, func(d any) { done <- d.(RemoteDone) })
	wait := func(what string, ok func(*State) bool) *State {
		t.Helper()
		deadline := time.After(10 * time.Second)
		for {
			select {
			case st := <-states:
				if ok(st) {
					return st
				}
			case <-deadline:
				t.Fatalf("timed out waiting for %s; last %+v", what, s.State())
			}
		}
	}

	rt.Emit(workspace.EventOpened, &workspace.Info{Root: root, Trusted: false})
	wait("untrusted state", func(st *State) bool { return !st.Trusted && st.Status == nil })
	if err := s.Stage([]string{"a.txt"}); err != ErrUntrusted {
		t.Fatalf("untrusted stage: %v", err)
	}
	rt.Emit(workspace.EventTrustChanged, &workspace.Info{Root: root, Trusted: true})
	st := wait("status", func(st *State) bool { return st.Status != nil && len(st.Status.Files) == 1 })
	if !st.Available || st.Status.Branch != "main" {
		t.Fatalf("%+v", st)
	}
	if err := s.Stage([]string{"a.txt"}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Commit("", false); err == nil {
		t.Fatal("empty message")
	}
	if _, err := s.Commit("Add a", false); err != nil {
		t.Fatal(err)
	}
	if res, _ := s.Show("a.txt", "HEAD"); res == nil || res.Text != "a\n" {
		t.Fatalf("show %+v", res)
	}
	// a change on disk refreshes the status (through the watcher's event)
	write(t, root, "a.txt", "b\n")
	rt.Emit(workspace.EventChanged, workspace.Changes{Root: root, Paths: []string{"a.txt"}})
	wait("modified", func(st *State) bool {
		return st.Status != nil && len(st.Status.Files) == 1 && st.Status.Files[0].Work == "M"
	})

	if _, err := s.Remote(RemoteRequest{Op: "push", Cols: 80, Rows: 24}); err == nil || !strings.Contains(err.Error(), "no remote") {
		t.Fatalf("push without remote: %v", err)
	}
	git(t, root, "remote", "add", "origin", remote)
	res, err := s.Remote(RemoteRequest{Op: "push", Cols: 80, Rows: 24})
	if err != nil || res.Command != "git push --set-upstream origin main" {
		t.Fatalf("%+v %v", res, err)
	}
	_ = term.Attach(res.Terminal.ID)
	select {
	case d := <-done:
		if d.Code != 0 {
			t.Fatalf("push failed: %+v", d)
		}
	case <-time.After(30 * time.Second):
		t.Fatal("push did not finish")
	}
	wait("upstream", func(st *State) bool { return st.Status != nil && st.Status.Upstream == "origin/main" && !st.Busy })

	// sync = pull then push, chained through a git alias
	res, err = s.Remote(RemoteRequest{Op: "sync", Cols: 80, Rows: 24})
	if err != nil || res.Command != "git pull --no-edit && git push" {
		t.Fatalf("%+v %v", res, err)
	}
	_ = term.Attach(res.Terminal.ID)
	select {
	case d := <-done:
		if d.Code != 0 {
			t.Fatalf("sync failed: %+v", d)
		}
	case <-time.After(30 * time.Second):
		t.Fatal("sync did not finish")
	}
}

func TestShellChainQuotes(t *testing.T) {
	argv := shellChain("/usr/bin/git", [][]string{{"pull", "--no-edit"}, {"push", "it's"}})
	if argv[2] != `alias.phpide-steps=!git 'pull' '--no-edit' && git 'push' 'it'\''s'` || argv[3] != "phpide-steps" {
		t.Fatalf("%q", argv)
	}
}
