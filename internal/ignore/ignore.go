// Package ignore matches paths against .gitignore files, including nested ones,
// with Git's rules: "!" negation, trailing "/" for folders, leading or middle "/"
// anchoring, "*", "?", "[...]" and "**". The last matching pattern wins, and
// deeper .gitignore files come after shallower ones. A path inside an ignored
// folder is ignored whatever its own patterns say, as in Git.
package ignore

import (
	"bufio"
	"bytes"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
)

// AlwaysExcluded are names skipped at any depth, whatever .gitignore says
// (VS Code's files.exclude and search.exclude defaults).
var AlwaysExcluded = map[string]bool{
	".git": true, ".svn": true, ".hg": true, "CVS": true,
	".DS_Store": true, "Thumbs.db": true, "node_modules": true,
}

type rule struct {
	segs     []string // anchored: pattern split on "/"; else a single basename pattern
	negate   bool
	dirOnly  bool
	anchored bool
}

// Rules are the patterns of one .gitignore file.
type Rules struct {
	base  string // folder of the .gitignore, root-relative ("" for the root)
	rules []rule
}

// Parse reads .gitignore content found in the root-relative folder base.
func Parse(base string, data []byte) *Rules {
	r := &Rules{base: base}
	sc := bufio.NewScanner(bytes.NewReader(data))
	for sc.Scan() {
		line := strings.TrimSuffix(sc.Text(), "\r")
		if line == "" || line[0] == '#' {
			continue
		}
		// trailing spaces are ignored unless escaped
		for strings.HasSuffix(line, " ") && !strings.HasSuffix(line, "\\ ") {
			line = line[:len(line)-1]
		}
		line = strings.ReplaceAll(line, "\\ ", " ")
		var ru rule
		if line[0] == '!' {
			ru.negate = true
			line = line[1:]
		} else if strings.HasPrefix(line, "\\!") || strings.HasPrefix(line, "\\#") {
			line = line[1:]
		}
		if strings.HasSuffix(line, "/") {
			ru.dirOnly = true
			line = strings.TrimRight(line, "/")
		}
		if line == "" {
			continue
		}
		if strings.Contains(line, "/") {
			ru.anchored = true
			ru.segs = strings.Split(strings.TrimPrefix(line, "/"), "/")
		} else {
			ru.segs = []string{line}
		}
		r.rules = append(r.rules, ru)
	}
	return r
}

// match reports whether a pattern matched rel (root-relative) and, if so,
// whether the last matching pattern ignores it.
func (r *Rules) match(rel string, isDir bool) (matched, ignored bool) {
	if r.base != "" {
		if !strings.HasPrefix(rel, r.base+"/") {
			return false, false
		}
		rel = rel[len(r.base)+1:]
	}
	name := rel[strings.LastIndexByte(rel, '/')+1:]
	for i := len(r.rules) - 1; i >= 0; i-- {
		ru := r.rules[i]
		if ru.dirOnly && !isDir {
			continue
		}
		var ok bool
		if ru.anchored {
			ok = matchSegs(ru.segs, strings.Split(rel, "/"))
		} else {
			ok, _ = path.Match(ru.segs[0], name)
		}
		if ok {
			return true, !ru.negate
		}
	}
	return false, false
}

// matchSegs matches path segments against pattern segments, where "**"
// matches any number of segments (at least one when it ends the pattern).
func matchSegs(pat, segs []string) bool {
	for len(pat) > 0 {
		if pat[0] == "**" {
			if len(pat) == 1 {
				return len(segs) > 0
			}
			for i := 0; i <= len(segs); i++ {
				if matchSegs(pat[1:], segs[i:]) {
					return true
				}
			}
			return false
		}
		if len(segs) == 0 {
			return false
		}
		if ok, _ := path.Match(pat[0], segs[0]); !ok {
			return false
		}
		pat, segs = pat[1:], segs[1:]
	}
	return len(segs) == 0
}

// Matcher answers ignore questions for one folder tree, loading .gitignore
// files on first use. It is safe for concurrent use.
type Matcher struct {
	root  string
	mu    sync.Mutex
	files map[string]*Rules // by root-relative folder; nil when it has no .gitignore
}

// NewMatcher creates a matcher for the tree at root (absolute path).
func NewMatcher(root string) *Matcher {
	return &Matcher{root: root, files: map[string]*Rules{}}
}

func (m *Matcher) rulesFor(dir string) *Rules {
	m.mu.Lock()
	defer m.mu.Unlock()
	if r, ok := m.files[dir]; ok {
		return r
	}
	var r *Rules
	if data, err := os.ReadFile(filepath.Join(m.root, filepath.FromSlash(dir), ".gitignore")); err == nil {
		r = Parse(dir, data)
	}
	m.files[dir] = r
	return r
}

// IgnoredHere reports whether rel is excluded by its own name or by the
// .gitignore files of its ancestors, assuming its parent folder is not ignored.
// Walkers use this, since they never descend into an ignored folder.
func (m *Matcher) IgnoredHere(rel string, isDir bool) bool {
	name := rel[strings.LastIndexByte(rel, '/')+1:]
	if AlwaysExcluded[name] {
		return true
	}
	ignored := false
	// The .gitignore of the root, then of each ancestor folder, shallow to deep:
	// a deeper file overrides a shallower one.
	for end := -1; ; {
		dir := ""
		if end >= 0 {
			dir = rel[:end]
		}
		if r := m.rulesFor(dir); r != nil {
			if matched, ign := r.match(rel, isDir); matched {
				ignored = ign
			}
		}
		j := strings.IndexByte(rel[end+1:], '/')
		if j < 0 {
			return ignored
		}
		end += 1 + j
	}
}

// Ignored reports whether rel is excluded, including because a folder above it is.
func (m *Matcher) Ignored(rel string, isDir bool) bool {
	for i := 0; i < len(rel); i++ {
		if rel[i] == '/' && m.IgnoredHere(rel[:i], true) {
			return true
		}
	}
	return m.IgnoredHere(rel, isDir)
}
