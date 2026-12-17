package git

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	lrt "phpide/internal/laravel/runtime"
)

// FileStatus is one changed path. Index and Work are porcelain status letters:
// "." unchanged, M modified, A added, D deleted, R renamed, C copied, T type
// changed, U unmerged; untracked files have Index "?" and Work "?".
type FileStatus struct {
	Path     string `json:"path"`               // relative to the open folder, "/"-separated
	OrigPath string `json:"origPath,omitempty"` // renames: the old path
	Index    string `json:"index"`
	Work     string `json:"work"`
	Conflict bool   `json:"conflict"`
}

// Staged reports whether the file has changes in the index.
func (f FileStatus) Staged() bool { return f.Index != "." && f.Index != "?" && !f.Conflict }

// Unstaged reports whether the working tree differs from the index (or the file is untracked).
func (f FileStatus) Unstaged() bool { return f.Work != "." || f.Conflict }

// Status is the repository state the Source Control view shows.
type Status struct {
	IsRepo   bool         `json:"isRepo"`
	Branch   string       `json:"branch"`   // "" when detached
	Commit   string       `json:"commit"`   // short id of HEAD; "" before the first commit
	Upstream string       `json:"upstream"` // e.g. origin/main
	Ahead    int          `json:"ahead"`
	Behind   int          `json:"behind"`
	Files    []FileStatus `json:"files"`
	// Merging is set while a merge or rebase waits for conflicts to be resolved.
	Merging bool `json:"merging"`
}

// Repo runs git in one folder (possibly a subfolder of the repository).
type Repo struct {
	Git  string // path of the git executable
	Dir  string // the open folder
	top  string // repository top level
	pref string // Dir relative to top, "/"-separated, "" at the top
}

// ErrNoGit is returned when git is not installed.
var ErrNoGit = errors.New("git was not found: install it from https://git-scm.com and restart phpIDE")

// Open finds the repository that contains dir. It returns (nil, nil) when dir
// is not in a Git repository.
func Open(dir string) (*Repo, error) {
	gitPath, err := exec.LookPath("git")
	if err != nil {
		return nil, ErrNoGit
	}
	r := &Repo{Git: gitPath, Dir: dir}
	out, err := r.run(context.Background(), nil, "rev-parse", "--show-toplevel")
	if err != nil {
		if strings.Contains(err.Error(), "not a git repository") {
			return nil, nil
		}
		return nil, err
	}
	r.top = filepath.Clean(strings.TrimSpace(string(out)))
	if rel, err := filepath.Rel(r.top, evalDir(dir)); err == nil && rel != "." {
		r.pref = filepath.ToSlash(rel) + "/"
	}
	return r, nil
}

func evalDir(dir string) string {
	if real, err := filepath.EvalSymlinks(dir); err == nil {
		return real
	}
	return dir
}

// run runs git and returns stdout; the error carries stderr.
func (r *Repo) run(ctx context.Context, stdin []byte, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	// no pager or editor; status must not take the index lock while other git runs
	full := append([]string{r.Git, "-c", "core.quotepath=false", "-c", "color.ui=false"}, args...)
	cmd := lrt.Command(ctx, r.Dir, full)
	cmd.Env = append(cmd.Environ(), "GIT_OPTIONAL_LOCKS=0", "GIT_TERMINAL_PROMPT=0", "GIT_EDITOR=true", "LC_ALL=C")
	if stdin != nil {
		cmd.Stdin = bytes.NewReader(stdin)
	}
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(stderr.String())
		if msg == "" {
			msg = strings.TrimSpace(stdout.String())
		}
		if msg == "" {
			msg = err.Error()
		}
		return stdout.Bytes(), errors.New(msg)
	}
	return stdout.Bytes(), nil
}

// rel turns a repository path into a folder-relative one; ok is false outside the folder.
func (r *Repo) rel(repoPath string) (string, bool) {
	if r.pref == "" {
		return repoPath, true
	}
	if strings.HasPrefix(repoPath, r.pref) {
		return repoPath[len(r.pref):], true
	}
	return "", false
}

// Status reads `git status --porcelain=v2 -z --branch`.
func (r *Repo) Status(ctx context.Context) (*Status, error) {
	out, err := r.run(ctx, nil, "status", "--porcelain=v2", "-z", "--branch", "--untracked-files=all")
	if err != nil {
		return nil, err
	}
	st := ParseStatus(out, r.rel)
	st.IsRepo = true
	if _, err := r.run(ctx, nil, "rev-parse", "-q", "--verify", "MERGE_HEAD"); err == nil {
		st.Merging = true
	}
	return st, nil
}

// ParseStatus parses porcelain v2 output (-z). rel maps repository paths to
// folder paths and drops those outside it.
func ParseStatus(out []byte, rel func(string) (string, bool)) *Status {
	st := &Status{Files: []FileStatus{}}
	recs := strings.Split(string(out), "\x00")
	for i := 0; i < len(recs); i++ {
		rec := recs[i]
		if rec == "" {
			continue
		}
		switch rec[0] {
		case '#':
			f := strings.Fields(rec)
			if len(f) < 3 {
				continue
			}
			switch f[1] {
			case "branch.oid":
				if f[2] != "(initial)" && len(f[2]) >= 7 {
					st.Commit = f[2][:7]
				}
			case "branch.head":
				if f[2] != "(detached)" {
					st.Branch = f[2]
				}
			case "branch.upstream":
				st.Upstream = f[2]
			case "branch.ab":
				if len(f) >= 4 {
					st.Ahead, _ = strconv.Atoi(strings.TrimPrefix(f[2], "+"))
					st.Behind, _ = strconv.Atoi(strings.TrimPrefix(f[3], "-"))
				}
			}
		case '1', '2', 'u':
			// 1 XY sub mH mI mW hH hI path
			// 2 XY sub mH mI mW hH hI Xscore path \0 origPath
			// u XY sub m1 m2 m3 mW h1 h2 h3 path
			fields := map[byte]int{'1': 8, '2': 9, 'u': 10}[rec[0]]
			parts := strings.SplitN(rec, " ", fields+1)
			if len(parts) < fields+1 {
				continue
			}
			xy := parts[1]
			fs := FileStatus{Index: xy[:1], Work: xy[1:2], Conflict: rec[0] == 'u'}
			p, ok := rel(parts[fields])
			if rec[0] == '2' && i+1 < len(recs) {
				i++
				if o, ok := rel(recs[i]); ok {
					fs.OrigPath = o
				}
			}
			if !ok {
				continue
			}
			fs.Path = p
			st.Files = append(st.Files, fs)
		case '?':
			if p, ok := rel(rec[2:]); ok {
				st.Files = append(st.Files, FileStatus{Path: p, Index: "?", Work: "?"})
			}
		}
	}
	return st
}

// repoPaths turns folder-relative paths into pathspecs for git run in Dir.
func pathspecs(paths []string) []string {
	out := make([]string, 0, len(paths)+1)
	out = append(out, "--")
	for _, p := range paths {
		out = append(out, ":(literal)"+p)
	}
	return out
}

// Stage adds the paths (new, changed or deleted) to the index.
func (r *Repo) Stage(ctx context.Context, paths []string) error {
	_, err := r.run(ctx, nil, append([]string{"add", "-A"}, pathspecs(paths)...)...)
	return err
}

// Unstage removes the paths' changes from the index, keeping the working tree.
func (r *Repo) Unstage(ctx context.Context, paths []string) error {
	if _, err := r.run(ctx, nil, "rev-parse", "-q", "--verify", "HEAD"); err != nil {
		// no commit yet: there is nothing to restore from
		_, err := r.run(ctx, nil, append([]string{"rm", "--cached", "-r", "-q"}, pathspecs(paths)...)...)
		return err
	}
	_, err := r.run(ctx, nil, append([]string{"restore", "--staged"}, pathspecs(paths)...)...)
	return err
}

// Discard restores tracked paths in the working tree from the index.
// Untracked files are not touched (the UI deletes them to the trash).
func (r *Repo) Discard(ctx context.Context, paths []string) error {
	_, err := r.run(ctx, nil, append([]string{"restore", "--worktree"}, pathspecs(paths)...)...)
	return err
}

// Commit commits the index with message; amend replaces the last commit.
func (r *Repo) Commit(ctx context.Context, message string, amend bool) (string, error) {
	args := []string{"commit", "--cleanup=strip", "-F", "-"}
	if amend {
		args = append(args, "--amend")
	}
	if _, err := r.run(ctx, []byte(message), args...); err != nil {
		return "", err
	}
	out, err := r.run(ctx, nil, "rev-parse", "--short", "HEAD")
	return strings.TrimSpace(string(out)), err
}

// Show returns a file's content at ref ("HEAD", or "" for the index). exists is
// false when the file is not there (new, or no commit yet).
func (r *Repo) Show(ctx context.Context, path, ref string) (text string, exists bool, err error) {
	out, err := r.run(ctx, nil, "show", ref+":"+r.pref+path)
	if err != nil {
		msg := err.Error()
		if strings.Contains(msg, "does not exist") || strings.Contains(msg, "exists on disk, but not in") ||
			strings.Contains(msg, "invalid object name") || strings.Contains(msg, "bad revision") || strings.Contains(msg, "unknown revision") {
			return "", false, nil
		}
		return "", false, err
	}
	return string(out), true, nil
}

// Branch is a local or remote branch.
type Branch struct {
	Name     string `json:"name"` // main, origin/main
	Remote   bool   `json:"remote"`
	Current  bool   `json:"current"`
	Upstream string `json:"upstream,omitempty"`
	Commit   string `json:"commit"`
	Date     string `json:"date"` // relative, e.g. "2 days ago"
	Subject  string `json:"subject"`
}

// Branches lists branches, most recently committed first.
func (r *Repo) Branches(ctx context.Context) ([]Branch, error) {
	out, err := r.run(ctx, nil, "for-each-ref", "--sort=-committerdate",
		"--format=%(HEAD)%00%(refname)%00%(refname:short)%00%(upstream:short)%00%(objectname:short)%00%(committerdate:relative)%00%(subject)",
		"refs/heads", "refs/remotes")
	if err != nil {
		return nil, err
	}
	var list []Branch
	for _, line := range strings.Split(strings.TrimSpace(string(out)), "\n") {
		f := strings.Split(line, "\x00")
		if len(f) < 7 || strings.HasSuffix(f[1], "/HEAD") {
			continue
		}
		list = append(list, Branch{
			Current: f[0] == "*", Remote: strings.HasPrefix(f[1], "refs/remotes/"),
			Name: f[2], Upstream: f[3], Commit: f[4], Date: f[5], Subject: f[6],
		})
	}
	return list, nil
}

// Checkout switches to a branch. A remote branch ("origin/feature") gets a
// local branch that tracks it, as in VS Code.
func (r *Repo) Checkout(ctx context.Context, name string, remote bool) error {
	if remote {
		local := name[strings.Index(name, "/")+1:]
		if _, err := r.run(ctx, nil, "rev-parse", "-q", "--verify", "refs/heads/"+local); err == nil {
			_, err := r.run(ctx, nil, "switch", local)
			return err
		}
		_, err := r.run(ctx, nil, "switch", "--track", name)
		return err
	}
	_, err := r.run(ctx, nil, "switch", name)
	return err
}

// CreateBranch creates a branch at HEAD and switches to it.
func (r *Repo) CreateBranch(ctx context.Context, name string) error {
	if _, err := r.run(ctx, nil, "check-ref-format", "--branch", name); err != nil {
		return fmt.Errorf("%q is not a valid branch name", name)
	}
	_, err := r.run(ctx, nil, "switch", "-c", name)
	return err
}

// Stash saves and removes the working tree's changes (untracked files too).
func (r *Repo) Stash(ctx context.Context, message string) error {
	args := []string{"stash", "push", "--include-untracked"}
	if message != "" {
		args = append(args, "-m", message)
	}
	_, err := r.run(ctx, nil, args...)
	return err
}

// StashPop applies the latest stash and drops it.
func (r *Repo) StashPop(ctx context.Context) error {
	_, err := r.run(ctx, nil, "stash", "pop")
	return err
}

// Remotes lists the remote names.
func (r *Repo) Remotes(ctx context.Context) ([]string, error) {
	out, err := r.run(ctx, nil, "remote")
	if err != nil {
		return nil, err
	}
	return strings.Fields(string(out)), nil
}

// Init creates a repository in dir.
func Init(dir string) error {
	gitPath, err := exec.LookPath("git")
	if err != nil {
		return ErrNoGit
	}
	r := &Repo{Git: gitPath, Dir: dir}
	_, err = r.run(context.Background(), nil, "init")
	return err
}
