package search

import (
	"container/heap"
	"strings"
)

// Match is one quick open result.
type Match struct {
	Path      string `json:"path"`
	Positions []int  `json:"positions"` // byte offsets in Path of the matched characters
}

// query is a prepared quick open query: lowercase pieces separated by spaces,
// each of which must match.
type query []string

func parseQuery(q string) query {
	q = strings.ToLower(strings.ReplaceAll(q, "\\", "/"))
	return strings.Fields(q)
}

// Scores. A piece found in the file name beats one found only in the folders,
// a contiguous match beats a scattered one, and a match at the start of a word
// beats one in the middle.
const (
	inName       = 1000
	inPath       = 100
	contiguous   = 400
	namePrefix   = 300
	exactName    = 200 // the piece is the whole name, or the name without its extension
	wordStart    = 8
	consecutive  = 6
	gapPenalty   = 1
	maxGapCharge = 30
)

// score returns the score of path for q, or -1 when it does not match. lower
// is strings.ToLower(path). With pos non-nil it also collects match positions.
func score(path, lower string, q query, pos *[]int) int {
	nameStart := strings.LastIndexByte(lower, '/') + 1
	total := 0
	for _, piece := range q {
		s := scorePiece(path, lower, nameStart, piece, pos)
		if s < 0 {
			return -1
		}
		total += s
	}
	return total
}

func scorePiece(path, lower string, nameStart int, piece string, pos *[]int) int {
	if !strings.Contains(piece, "/") {
		name := lower[nameStart:]
		if i := strings.Index(name, piece); i >= 0 {
			s := inName + contiguous + wordBonus(path, nameStart+i)
			if i == 0 {
				s += namePrefix
				if len(piece) == len(name) || strings.HasPrefix(name[len(piece):], ".") {
					s += exactName
				}
			}
			addRange(pos, nameStart+i, len(piece))
			return s
		}
		if s, ok := subsequence(path, lower, nameStart, piece, pos); ok {
			return inName + s
		}
	}
	if i := strings.Index(lower, piece); i >= 0 {
		addRange(pos, i, len(piece))
		return inPath + contiguous/2 + wordBonus(path, i)
	}
	if s, ok := subsequence(path, lower, 0, piece, pos); ok {
		return inPath + s
	}
	return -1
}

// subsequence matches the piece's characters in order within lower[from:].
func subsequence(path, lower string, from int, piece string, pos *[]int) (int, bool) {
	s, last := 0, -1
	start := 0
	if pos != nil {
		start = len(*pos)
	}
	j := from
	for k := 0; k < len(piece); k++ {
		c := piece[k]
		i := strings.IndexByte(lower[j:], c)
		if i < 0 {
			if pos != nil {
				*pos = (*pos)[:start]
			}
			return 0, false
		}
		i += j
		switch {
		case last >= 0 && i == last+1:
			s += consecutive
		case last >= 0:
			s -= min(i-last-1, maxGapCharge) * gapPenalty
		}
		s += wordBonus(path, i)
		if pos != nil {
			*pos = append(*pos, i)
		}
		last, j = i, i+1
	}
	return s, true
}

// wordBonus rewards a match at the start of a word: after a separator, or an
// upper-case letter after a lower-case one (camelCase).
func wordBonus(path string, i int) int {
	if i == 0 {
		return wordStart
	}
	prev, cur := path[i-1], path[i]
	switch prev {
	case '/', '.', '_', '-', ' ':
		return wordStart
	}
	if cur >= 'A' && cur <= 'Z' && prev >= 'a' && prev <= 'z' {
		return wordStart
	}
	return 0
}

func addRange(pos *[]int, from, n int) {
	if pos == nil {
		return
	}
	for i := range n {
		*pos = append(*pos, from+i)
	}
}

// scored is a candidate during selection.
type scored struct {
	i     int // index in the index's slices
	score int
}

// better orders results: higher score, then shorter path, then by path.
func better(a, b scored, paths []string) bool {
	if a.score != b.score {
		return a.score > b.score
	}
	if len(paths[a.i]) != len(paths[b.i]) {
		return len(paths[a.i]) < len(paths[b.i])
	}
	return paths[a.i] < paths[b.i]
}

// topK keeps the best k candidates in a min-heap (worst on top).
type topK struct {
	items []scored
	paths []string
}

func (h *topK) Len() int           { return len(h.items) }
func (h *topK) Less(i, j int) bool { return better(h.items[j], h.items[i], h.paths) }
func (h *topK) Swap(i, j int)      { h.items[i], h.items[j] = h.items[j], h.items[i] }
func (h *topK) Push(x any)         { h.items = append(h.items, x.(scored)) }
func (h *topK) Pop() any {
	x := h.items[len(h.items)-1]
	h.items = h.items[:len(h.items)-1]
	return x
}

// rank scores every path and returns the best limit matches, best first,
// with match positions, plus the total number of matches.
func rank(paths, lower []string, q query, limit int) ([]Match, int) {
	h := &topK{paths: paths, items: make([]scored, 0, limit+1)}
	total := 0
	for i := range paths {
		s := score(paths[i], lower[i], q, nil)
		if s < 0 {
			continue
		}
		total++
		c := scored{i, s}
		if h.Len() < limit {
			heap.Push(h, c)
		} else if better(c, h.items[0], paths) {
			h.items[0] = c
			heap.Fix(h, 0)
		}
	}
	out := make([]Match, h.Len())
	for k := len(out) - 1; k >= 0; k-- {
		c := heap.Pop(h).(scored)
		var pos []int
		score(paths[c.i], lower[c.i], q, &pos)
		out[k] = Match{Path: paths[c.i], Positions: pos}
	}
	return out, total
}
