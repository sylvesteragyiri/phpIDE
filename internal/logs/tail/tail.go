package tail

import (
	"bytes"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"phpide/internal/logs/parser"
)

// LogsDir is where Laravel's file channels write, relative to the project.
const LogsDir = "storage/logs"

var dailyRE = regexp.MustCompile(`^laravel-\d{4}-\d{2}-\d{2}\.log$`)

// Discover picks the log file to follow (LOG-002): laravel.log for the
// "single" channel, the newest laravel-YYYY-MM-DD.log for "daily". It reads
// LOG_CHANNEL and LOG_STACK from env; when the chosen file does not exist it
// falls back to the newest .log file. Returns a root-relative path ("/"-separated)
// and all .log files in the folder, newest first.
func Discover(root string, env map[string]string) (string, []string) {
	files := List(root)
	channel := env["LOG_CHANNEL"]
	if channel == "" {
		channel = "stack"
	}
	stack := env["LOG_STACK"]
	if stack == "" {
		stack = "single"
	}
	daily := channel == "daily" || (channel == "stack" && containsWord(stack, "daily"))
	if daily {
		for _, f := range files {
			if dailyRE.MatchString(filepath.Base(f)) {
				return f, files
			}
		}
	}
	single := LogsDir + "/laravel.log"
	for _, f := range files {
		if f == single {
			return single, files
		}
	}
	if len(files) > 0 {
		return files[0], files
	}
	return single, files // does not exist yet; followed once it appears
}

func containsWord(list, word string) bool {
	for _, w := range strings.Split(list, ",") {
		if strings.TrimSpace(w) == word {
			return true
		}
	}
	return false
}

// List returns the .log files in storage/logs, newest first (by name for daily
// files, which sort by date, then by modification time).
func List(root string) []string {
	entries, err := os.ReadDir(filepath.Join(root, filepath.FromSlash(LogsDir)))
	if err != nil {
		return nil
	}
	type f struct {
		name string
		mod  int64
	}
	var fs []f
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".log") {
			continue
		}
		var mod int64
		if info, err := e.Info(); err == nil {
			mod = info.ModTime().UnixNano()
		}
		fs = append(fs, f{e.Name(), mod})
	}
	sort.Slice(fs, func(i, j int) bool {
		di, dj := dailyRE.MatchString(fs[i].name), dailyRE.MatchString(fs[j].name)
		if di && dj {
			return fs[i].name > fs[j].name
		}
		return fs[i].mod > fs[j].mod
	})
	out := make([]string, len(fs))
	for i, x := range fs {
		out[i] = LogsDir + "/" + x.name
	}
	return out
}

// Follower reads a log file from near its end and then whatever is appended
// (LOG-003, LOG-004, LOG-006). It returns complete lines only.
type Follower struct {
	path    string
	initial int64
	info    os.FileInfo // identity of the file being read
	offset  int64
	partial []byte
}

// maxRead bounds one poll, so a huge burst is read over several polls.
const maxRead = 8 << 20

// NewFollower follows path. The first Poll returns at most the last initial
// bytes, starting at a record boundary.
func NewFollower(path string, initial int64) *Follower {
	return &Follower{path: path, initial: initial}
}

// Poll returns new complete lines (joined, ending in "\n"). reset is true when
// the file was truncated, replaced or created since the last poll: earlier
// lines no longer belong to it. A missing file returns no data and no error.
func (f *Follower) Poll() (data []byte, reset bool, err error) {
	st, err := os.Stat(f.path)
	if errors.Is(err, os.ErrNotExist) {
		if f.info != nil {
			f.info, f.offset, f.partial = nil, 0, nil
			return nil, true, nil
		}
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	first := f.info == nil
	switch {
	case first:
		f.info = st
		f.offset = max(0, st.Size()-f.initial)
	case !os.SameFile(f.info, st) || st.Size() < f.offset:
		// replaced (rotation, editor save) or truncated: start over from the top
		f.info, f.offset, f.partial = st, 0, nil
		reset = true
	default:
		f.info = st
	}
	if st.Size() == f.offset {
		return nil, reset, nil
	}
	file, err := os.Open(f.path)
	if err != nil {
		return nil, reset, err
	}
	defer file.Close()
	n := min(st.Size()-f.offset, maxRead)
	buf := make([]byte, n)
	if _, err := file.ReadAt(buf, f.offset); err != nil && !errors.Is(err, io.EOF) {
		return nil, reset, err
	}
	startedMid := first && f.offset > 0
	f.offset += n
	buf = append(f.partial, buf...)
	end := bytes.LastIndexByte(buf, '\n') + 1
	f.partial = append([]byte(nil), buf[end:]...)
	buf = buf[:end]
	if startedMid {
		buf = fromFirstHeader(buf)
	}
	return buf, reset, nil
}

// fromFirstHeader drops the lines before the first record header, so a tail
// read never starts in the middle of a record.
func fromFirstHeader(buf []byte) []byte {
	for start := 0; start < len(buf); {
		end := bytes.IndexByte(buf[start:], '\n')
		if end < 0 {
			break
		}
		line := strings.TrimSuffix(string(buf[start:start+end]), "\r")
		if parser.IsHeader(line) {
			return buf[start:]
		}
		start += end + 1
	}
	return nil
}
