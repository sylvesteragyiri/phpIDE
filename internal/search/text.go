package search

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"sync"
	"unicode/utf16"
	"unicode/utf8"
)

// Workspace text search (EDT-007). It searches the files of the quick open
// index, so it follows .gitignore and the watcher like quick open does. It is
// plain Go: regexp is linear-time, and a Laravel app without vendor/ is a few
// thousand files, which a worker per CPU reads well within the 200 ms budget.

// TextQuery is what the Search view asks for.
type TextQuery struct {
	Pattern       string `json:"pattern"`
	Regex         bool   `json:"regex"`
	CaseSensitive bool   `json:"caseSensitive"`
	WholeWord     bool   `json:"wholeWord"`
	// Include and Exclude are comma-separated globs: "*.php", "app/**",
	// "resources/views". A glob without "/" matches a name at any depth.
	Include string `json:"include"`
	Exclude string `json:"exclude"`
}

// LineMatch is one line with matches. Ranges are UTF-16 offsets into Text, the
// way the UI indexes strings; Col is the 1-based UTF-16 column of the first match.
type LineMatch struct {
	Line   int      `json:"line"`
	Col    int      `json:"col"`
	Text   string   `json:"text"`
	Ranges [][2]int `json:"ranges"`
}

// FileMatches are the matches in one file.
type FileMatches struct {
	Path    string      `json:"path"`
	Matches []LineMatch `json:"matches"`
}

const (
	maxSearchFile = 8 << 20 // larger files are skipped (logs, dumps)
	maxResults    = 20000   // matches; the search stops with Truncated set
	previewMax    = 240     // characters of a long line shown around the match
)

// Compile turns a query into a regexp.
func (q TextQuery) Compile() (*regexp.Regexp, error) {
	if q.Pattern == "" {
		return nil, errors.New("empty search")
	}
	p := q.Pattern
	if !q.Regex {
		p = regexp.QuoteMeta(p)
	}
	if q.WholeWord {
		p = `\b(?:` + p + `)\b`
	}
	if !q.CaseSensitive {
		p = "(?i)" + p
	}
	// a line at a time, as in VS Code: ^ and $ match at line ends
	re, err := regexp.Compile("(?m)" + p)
	if err != nil {
		return nil, fmt.Errorf("invalid regular expression: %s", strings.TrimPrefix(err.Error(), "error parsing regexp: "))
	}
	return re, nil
}

// globSet matches root-relative paths against comma-separated globs.
type globSet []*regexp.Regexp

func compileGlobs(list string) globSet {
	var out globSet
	for _, g := range strings.Split(list, ",") {
		g = strings.Trim(strings.TrimSpace(strings.ReplaceAll(g, `\`, "/")), "/")
		g = strings.TrimPrefix(g, "./")
		if g == "" {
			continue
		}
		var b strings.Builder
		if !strings.Contains(g, "/") {
			b.WriteString("(?:^|.*/)") // a name at any depth
		} else {
			b.WriteString("^")
		}
		for i := 0; i < len(g); i++ {
			switch c := g[i]; c {
			case '*':
				if i+1 < len(g) && g[i+1] == '*' {
					i++
					if i+1 < len(g) && g[i+1] == '/' {
						i++
						b.WriteString("(?:.*/)?")
					} else {
						b.WriteString(".*")
					}
				} else {
					b.WriteString("[^/]*")
				}
			case '?':
				b.WriteString("[^/]")
			default:
				b.WriteString(regexp.QuoteMeta(string(c)))
			}
		}
		b.WriteString("(?:/.*)?$") // a folder matches what is inside it
		if re, err := regexp.Compile("(?i)" + b.String()); err == nil {
			out = append(out, re)
		}
	}
	return out
}

func (g globSet) match(rel string) bool {
	for _, re := range g {
		if re.MatchString(rel) {
			return true
		}
	}
	return false
}

// SearchFiles searches paths (root-relative) and calls emit for each file with
// matches, from several goroutines' results but one call at a time. It returns
// the number of matches and whether it stopped at maxResults.
func SearchFiles(ctx context.Context, root string, paths []string, q TextQuery, emit func(FileMatches)) (int, bool, error) {
	re, err := q.Compile()
	if err != nil {
		return 0, false, err
	}
	include, exclude := compileGlobs(q.Include), compileGlobs(q.Exclude)
	var todo []string
	for _, p := range paths {
		if (len(include) == 0 || include.match(p)) && !exclude.match(p) {
			todo = append(todo, p)
		}
	}
	// a literal, case-sensitive pattern lets most files be rejected by bytes.Contains
	var literal []byte
	if !q.Regex && q.CaseSensitive {
		literal = []byte(q.Pattern)
	}

	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	jobs := make(chan string)
	var mu sync.Mutex
	total, truncated := 0, false
	var wg sync.WaitGroup
	for w := 0; w < runtime.NumCPU(); w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for rel := range jobs {
				fm, n := searchFile(filepath.Join(root, filepath.FromSlash(rel)), rel, re, literal)
				if n == 0 {
					continue
				}
				mu.Lock()
				if ctx.Err() == nil {
					if total+n > maxResults {
						fm.Matches, truncated = trimMatches(fm.Matches, maxResults-total), true
						n = maxResults - total
						cancel()
					}
					total += n
					if n > 0 {
						emit(fm)
					}
				}
				mu.Unlock()
			}
		}()
	}
feed:
	for _, rel := range todo {
		select {
		case jobs <- rel:
		case <-ctx.Done():
			break feed
		}
	}
	close(jobs)
	wg.Wait()
	return total, truncated, nil
}

func trimMatches(ms []LineMatch, n int) []LineMatch {
	var out []LineMatch
	for _, m := range ms {
		if n <= 0 {
			break
		}
		if len(m.Ranges) > n {
			m.Ranges = m.Ranges[:n]
		}
		n -= len(m.Ranges)
		out = append(out, m)
	}
	return out
}

func searchFile(abs, rel string, re *regexp.Regexp, literal []byte) (FileMatches, int) {
	fm := FileMatches{Path: rel}
	info, err := os.Stat(abs)
	if err != nil || info.IsDir() || info.Size() > maxSearchFile || info.Size() == 0 {
		return fm, 0
	}
	data, err := os.ReadFile(abs)
	if err != nil || bytes.IndexByte(data[:min(len(data), 8000)], 0) >= 0 { // binary
		return fm, 0
	}
	if literal != nil && !bytes.Contains(data, literal) {
		return fm, 0
	}
	locs := re.FindAllIndex(data, -1)
	if len(locs) == 0 {
		return fm, 0
	}
	n := 0
	line, lineStart := 1, 0
	scanned := 0 // data[:scanned] has been counted for line numbers
	for i := 0; i < len(locs); {
		start := locs[i][0]
		// advance to the line holding start
		for {
			nl := bytes.IndexByte(data[scanned:start], '\n')
			if nl < 0 {
				break
			}
			line++
			scanned += nl + 1
			lineStart = scanned
		}
		scanned = start
		lineEnd := len(data)
		if e := bytes.IndexByte(data[lineStart:], '\n'); e >= 0 {
			lineEnd = lineStart + e
		}
		text := strings.TrimRight(string(data[lineStart:lineEnd]), "\r")
		// all matches starting on this line (an empty match counts once)
		var spans [][2]int
		for ; i < len(locs) && locs[i][0] <= lineEnd; i++ {
			a, b := locs[i][0]-lineStart, min(locs[i][1], lineEnd)-lineStart
			if b > len(text) {
				b = len(text)
			}
			if a > len(text) {
				a = len(text)
			}
			spans = append(spans, [2]int{a, b})
		}
		lm := preview(text, spans)
		lm.Line = line
		n += len(lm.Ranges)
		fm.Matches = append(fm.Matches, lm)
	}
	return fm, n
}

// preview cuts a long line around its first match and converts byte spans to
// UTF-16 offsets into the shown text.
func preview(text string, spans [][2]int) LineMatch {
	first := spans[0][0]
	col := utf16Len(text[:first]) + 1
	from := 0
	if len(text) > previewMax {
		// keep some context before the first match, on a rune boundary
		from = max(0, first-40)
		for from > 0 && !utf8.RuneStart(text[from]) {
			from--
		}
	}
	to := len(text)
	if to-from > previewMax {
		to = from + previewMax
		for to < len(text) && !utf8.RuneStart(text[to]) {
			to++
		}
	}
	shown := text[from:to]
	prefix := ""
	if from > 0 {
		prefix = "…"
	}
	// leading indentation is noise in a result list
	trimmed := strings.TrimLeft(shown, " \t")
	cut := len(shown) - len(trimmed)
	if from > 0 {
		cut = 0
		trimmed = shown
	}
	lm := LineMatch{Col: col, Text: prefix + trimmed}
	base := from + cut
	off := utf16Len(prefix)
	for _, s := range spans {
		a, b := s[0]-base, s[1]-base
		if a < 0 || a > len(trimmed) {
			continue
		}
		b = min(max(b, a), len(trimmed))
		lm.Ranges = append(lm.Ranges, [2]int{off + utf16Len(trimmed[:a]), off + utf16Len(trimmed[:b])})
	}
	if len(lm.Ranges) == 0 { // the match is past the shown part
		lm.Ranges = [][2]int{{0, 0}}
	}
	return lm
}

func utf16Len(s string) int {
	n := 0
	for _, r := range s {
		n += len(utf16.Encode([]rune{r}))
	}
	return n
}

// ReplaceInFile replaces every match of q in one file with replacement ($1
// groups expand in regex mode) and returns the number of replacements.
func ReplaceInFile(abs string, q TextQuery, replacement string) (int, error) {
	re, err := q.Compile()
	if err != nil {
		return 0, err
	}
	info, err := os.Stat(abs)
	if err != nil {
		return 0, err
	}
	data, err := os.ReadFile(abs)
	if err != nil {
		return 0, err
	}
	n := len(re.FindAllIndex(data, -1))
	if n == 0 {
		return 0, nil
	}
	var out []byte
	if q.Regex {
		out = re.ReplaceAll(data, []byte(replacement))
	} else {
		out = re.ReplaceAllLiteral(data, []byte(replacement))
	}
	if err := os.WriteFile(abs, out, info.Mode().Perm()); err != nil {
		return 0, err
	}
	return n, nil
}

// sortedCopy returns paths in a stable order, so results arrive roughly sorted.
func sortedCopy(paths []string) []string {
	out := append([]string(nil), paths...)
	sort.Strings(out)
	return out
}
