// Package buffer stores log records, filters and searches them, and serves
// visible windows to the UI.
package buffer

import (
	"strings"
	"sync"

	"phpide/internal/logs/parser"
)

// Entry is one stored record.
type Entry struct {
	ID int `json:"id"` // increases with each record; stable while the record is kept
	parser.Record
	lower string // message + details, lower-cased, for search
}

// Row is an entry as shown in the list: the first line only.
type Row struct {
	ID      int    `json:"id"`
	Time    string `json:"time"`
	Level   string `json:"level"`
	Channel string `json:"channel"`
	Message string `json:"message"`
	Multi   bool   `json:"multi"` // has details or context to expand
}

// Query selects entries. Empty Levels means all levels.
type Query struct {
	Levels []string `json:"levels"`
	Text   string   `json:"text"` // case-insensitive substring of message or details
	Offset int      `json:"offset"`
	Limit  int      `json:"limit"`
}

// Page is a window of the matching entries, oldest first.
type Page struct {
	Rows    []Row          `json:"rows"`
	Matches int            `json:"matches"` // entries matching the query
	Total   int            `json:"total"`   // entries kept
	Dropped int            `json:"dropped"` // oldest entries discarded to stay under the limit
	Counts  map[string]int `json:"counts"`  // entries per level, before filtering
}

// maxMessage keeps list rows small; the detail view has the full text.
const maxMessage = 400

// Buffer holds the most recent records of one log file (LOG-008).
type Buffer struct {
	mu      sync.RWMutex
	limit   int
	entries []*Entry
	nextID  int
	dropped int
	counts  map[string]int
	// The last record stays open: stack trace lines may still follow.
	open []string
}

// New creates a buffer keeping at most limit records.
func New(limit int) *Buffer {
	return &Buffer{limit: limit, counts: map[string]int{}}
}

// Reset empties the buffer (file truncated, replaced or switched; "Clear").
func (b *Buffer) Reset() {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.entries, b.open, b.dropped = nil, nil, 0
	b.counts = map[string]int{}
}

// Append adds complete lines read from the file ("\n"-terminated).
func (b *Buffer) Append(data []byte) {
	if len(data) == 0 {
		return
	}
	text := strings.TrimSuffix(string(data), "\n")
	b.mu.Lock()
	defer b.mu.Unlock()
	changedOpen := false
	for _, line := range strings.Split(text, "\n") {
		line = strings.TrimSuffix(line, "\r")
		if parser.IsHeader(line) || len(b.open) == 0 {
			if changedOpen {
				b.setLast()
			}
			b.open = []string{line}
			b.add()
			changedOpen = false
			continue
		}
		b.open = append(b.open, line)
		changedOpen = true
	}
	if changedOpen {
		b.setLast()
	}
}

func makeEntry(id int, lines []string) *Entry {
	r := parser.Parse(strings.Join(lines, "\n"))
	return &Entry{ID: id, Record: r, lower: strings.ToLower(r.Message + "\n" + r.Context + "\n" + r.Details)}
}

func (b *Buffer) add() {
	e := makeEntry(b.nextID, b.open)
	b.nextID++
	b.entries = append(b.entries, e)
	b.counts[e.Level]++
	if over := len(b.entries) - b.limit; over > 0 {
		for _, old := range b.entries[:over] {
			b.counts[old.Level]--
		}
		// copy so the dropped entries can be collected
		b.entries = append([]*Entry(nil), b.entries[over:]...)
		b.dropped += over
	}
}

// setLast re-parses the open record after more lines arrived.
func (b *Buffer) setLast() {
	last := b.entries[len(b.entries)-1]
	e := makeEntry(last.ID, b.open)
	b.counts[last.Level]--
	b.counts[e.Level]++
	b.entries[len(b.entries)-1] = e
}

// Query returns the matching entries in [Offset, Offset+Limit).
func (b *Buffer) Query(q Query) *Page {
	b.mu.RLock()
	defer b.mu.RUnlock()
	levels := map[string]bool{}
	for _, l := range q.Levels {
		levels[strings.ToLower(l)] = true
	}
	text := strings.ToLower(strings.TrimSpace(q.Text))
	page := &Page{Rows: []Row{}, Total: len(b.entries), Dropped: b.dropped, Counts: map[string]int{}}
	for l, n := range b.counts {
		if n > 0 {
			page.Counts[l] = n
		}
	}
	if q.Limit <= 0 {
		q.Limit = 200
	}
	for _, e := range b.entries {
		if len(levels) > 0 && !levels[levelKey(e)] {
			continue
		}
		if text != "" && !strings.Contains(e.lower, text) {
			continue
		}
		if page.Matches >= q.Offset && len(page.Rows) < q.Limit {
			page.Rows = append(page.Rows, row(e))
		}
		page.Matches++
	}
	return page
}

// levelKey files raw lines (no Monolog header) under "raw".
func levelKey(e *Entry) string {
	if e.Raw {
		return "raw"
	}
	return e.Level
}

func row(e *Entry) Row {
	msg := e.Message
	if len(msg) > maxMessage {
		msg = msg[:maxMessage] + "…"
	}
	return Row{ID: e.ID, Time: e.Time, Level: levelKey(e), Channel: e.Channel, Message: msg, Multi: e.Details != "" || e.Context != ""}
}

// Get returns an entry by ID, or nil when it is no longer kept.
func (b *Buffer) Get(id int) *Entry {
	b.mu.RLock()
	defer b.mu.RUnlock()
	// IDs increase, so binary search
	lo, hi := 0, len(b.entries)
	for lo < hi {
		m := (lo + hi) / 2
		if b.entries[m].ID < id {
			lo = m + 1
		} else {
			hi = m
		}
	}
	if lo < len(b.entries) && b.entries[lo].ID == id {
		return b.entries[lo]
	}
	return nil
}
