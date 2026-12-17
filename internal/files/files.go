package files

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"
)

// MaxEditableSize is the largest file opened for editing. Larger files get
// the large-file mode (EDT-003) later; for now they are refused.
const MaxEditableSize = 50 << 20

// ErrNotFound is returned by Read for a missing file. Its text ends the error
// message the UI receives, so the UI can tell a deleted file from other errors.
var ErrNotFound = errors.New("file not found")

// Resolver maps root-relative paths to absolute ones (the workspace service).
type Resolver interface {
	Resolve(rel string) (string, error)
}

// Document is a file's content as sent to the editor.
type Document struct {
	Path     string `json:"path"`
	Text     string `json:"text"` // always "\n" line endings
	EOL      string `json:"eol"`  // "lf" or "crlf": what the file uses on disk
	Size     int64  `json:"size"`
	BOM      bool   `json:"bom"`     // the file starts with a UTF-8 byte order mark (kept on save)
	ModTime  int64  `json:"modTime"` // Unix microseconds (exact as a JS number) when read; pass back as WriteRequest.BaseModTime
	Binary   bool   `json:"binary"`
	TooLarge bool   `json:"tooLarge"`
}

// WriteRequest is a save from the editor.
type WriteRequest struct {
	Path string `json:"path"`
	Text string `json:"text"` // "\n" line endings
	EOL  string `json:"eol"`  // "lf" or "crlf"
	BOM  bool   `json:"bom"`
	// BaseModTime is the file's ModTime when the editor last read or wrote it.
	// If the file has changed since, nothing is written and Conflict is set.
	// 0 writes unconditionally (overwrite after the user confirmed).
	BaseModTime int64 `json:"baseModTime"`
}

// WriteResult reports a save.
type WriteResult struct {
	Conflict bool  `json:"conflict"` // the file changed on disk since BaseModTime; not written
	ModTime  int64 `json:"modTime"`  // the new modification time (when written)
}

// Service reads and writes files in the open folder. Exported methods are bound to the UI.
type Service struct {
	ws Resolver
}

// New creates the files service.
func New(ws Resolver) *Service { return &Service{ws: ws} }

// Read loads a file for editing.
func (s *Service) Read(rel string) (*Document, error) {
	abs, err := s.ws.Resolve(rel)
	if err != nil {
		return nil, err
	}
	st, err := os.Stat(abs)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, fmt.Errorf("%s: %w", rel, ErrNotFound)
	}
	if err != nil {
		return nil, err
	}
	if st.IsDir() {
		return nil, fmt.Errorf("%s is a folder", rel)
	}
	doc := &Document{Path: rel, Size: st.Size(), EOL: "lf", ModTime: st.ModTime().UnixMicro()}
	if st.Size() > MaxEditableSize {
		doc.TooLarge = true
		return doc, nil
	}
	data, err := os.ReadFile(abs)
	if err != nil {
		return nil, err
	}
	if isBinary(data) {
		doc.Binary = true
		return doc, nil
	}
	if bytes.HasPrefix(data, bom) {
		doc.BOM = true
		data = data[len(bom):]
	}
	if bytes.Contains(data, []byte("\r\n")) {
		doc.EOL = "crlf"
		data = bytes.ReplaceAll(data, []byte("\r\n"), []byte("\n"))
	}
	doc.Text = string(data)
	return doc, nil
}

var bom = []byte("\xef\xbb\xbf")

// Write saves a document with its line endings and byte order mark. The text is
// written to a temporary file first and then renamed, so a crash never leaves a
// half-written file. A file deleted since it was read is created again.
func (s *Service) Write(req WriteRequest) (*WriteResult, error) {
	abs, err := s.ws.Resolve(req.Path)
	if err != nil {
		return nil, err
	}
	text := req.Text
	if req.EOL == "crlf" {
		text = strings.ReplaceAll(text, "\n", "\r\n")
	}
	mode := os.FileMode(0o644)
	if st, err := os.Stat(abs); err == nil {
		if req.BaseModTime != 0 && st.ModTime().UnixMicro() != req.BaseModTime {
			return &WriteResult{Conflict: true}, nil
		}
		mode = st.Mode().Perm()
	}
	tmp, err := os.CreateTemp(filepath.Dir(abs), "."+filepath.Base(abs)+".phpide-*")
	if err != nil {
		return nil, err
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName) // no-op after a successful rename
	if req.BOM {
		_, err = tmp.Write(bom)
	}
	if err == nil {
		_, err = tmp.WriteString(text)
	}
	if err != nil {
		tmp.Close()
		return nil, err
	}
	if err := tmp.Close(); err != nil {
		return nil, err
	}
	if err := os.Chmod(tmpName, mode); err != nil {
		return nil, err
	}
	if err := os.Rename(tmpName, abs); err != nil {
		return nil, err
	}
	st, err := os.Stat(abs)
	if err != nil {
		return nil, err
	}
	return &WriteResult{ModTime: st.ModTime().UnixMicro()}, nil
}

// isBinary reports whether data looks like a binary file: a NUL byte or
// invalid UTF-8 in the first 8 KB.
func isBinary(data []byte) bool {
	head := data
	if len(head) > 8192 {
		head = head[:8192]
		// don't judge a multi-byte character cut at the boundary
		for i := 0; i < 3 && len(head) > 0 && !utf8.Valid(head); i++ {
			head = head[:len(head)-1]
		}
	}
	return bytes.IndexByte(head, 0) >= 0 || !utf8.Valid(head)
}
