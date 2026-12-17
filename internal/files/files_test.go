package files

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type dirResolver string

// Resolve refuses paths outside the folder, like the workspace service.
func (d dirResolver) Resolve(rel string) (string, error) {
	abs := filepath.Join(string(d), filepath.FromSlash(rel))
	if r, err := filepath.Rel(string(d), abs); err != nil || strings.HasPrefix(r, "..") {
		return "", errors.New("outside")
	}
	return abs, nil
}

func setup(t *testing.T, name string, content []byte) (*Service, string) {
	t.Helper()
	dir := t.TempDir()
	if content != nil {
		if err := os.WriteFile(filepath.Join(dir, name), content, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return New(dirResolver(dir)), dir
}

func TestReadNormalisesCRLFAndWritesItBack(t *testing.T) {
	s, dir := setup(t, "a.php", []byte("<?php\r\necho 1;\r\n"))
	doc, err := s.Read("a.php")
	if err != nil {
		t.Fatal(err)
	}
	if doc.EOL != "crlf" || doc.Text != "<?php\necho 1;\n" {
		t.Fatalf("got eol=%q text=%q", doc.EOL, doc.Text)
	}
	res, err := s.Write(WriteRequest{Path: "a.php", Text: doc.Text + "echo 2;\n", EOL: doc.EOL, BaseModTime: doc.ModTime})
	if err != nil || res.Conflict || res.ModTime == 0 {
		t.Fatalf("write: %+v %v", res, err)
	}
	got, _ := os.ReadFile(filepath.Join(dir, "a.php"))
	if string(got) != "<?php\r\necho 1;\r\necho 2;\r\n" {
		t.Fatalf("written %q", got)
	}
}

func TestReadLF(t *testing.T) {
	s, _ := setup(t, "a.txt", []byte("one\ntwo"))
	doc, err := s.Read("a.txt")
	if err != nil {
		t.Fatal(err)
	}
	if doc.EOL != "lf" || doc.Text != "one\ntwo" || doc.Binary {
		t.Fatalf("unexpected %+v", doc)
	}
}

func TestBOMIsStrippedAndWrittenBack(t *testing.T) {
	s, dir := setup(t, "a.txt", []byte("\xef\xbb\xbfhello"))
	doc, _ := s.Read("a.txt")
	if doc.Text != "hello" || !doc.BOM {
		t.Fatalf("got %q bom=%v", doc.Text, doc.BOM)
	}
	if _, err := s.Write(WriteRequest{Path: "a.txt", Text: "bye", BOM: doc.BOM}); err != nil {
		t.Fatal(err)
	}
	got, _ := os.ReadFile(filepath.Join(dir, "a.txt"))
	if string(got) != "\xef\xbb\xbfbye" {
		t.Fatalf("written %q", got)
	}
}

func TestWriteRefusesWhenChangedOnDisk(t *testing.T) {
	s, dir := setup(t, "a.php", []byte("<?php\n"))
	doc, _ := s.Read("a.php")
	path := filepath.Join(dir, "a.php")
	// someone else edits the file (e.g. git checkout)
	if err := os.WriteFile(path, []byte("<?php // theirs\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	later := time.UnixMicro(doc.ModTime).Add(2 * time.Second)
	if err := os.Chtimes(path, later, later); err != nil {
		t.Fatal(err)
	}

	res, err := s.Write(WriteRequest{Path: "a.php", Text: "<?php // mine\n", BaseModTime: doc.ModTime})
	if err != nil || !res.Conflict {
		t.Fatalf("expected a conflict, got %+v %v", res, err)
	}
	if got, _ := os.ReadFile(path); string(got) != "<?php // theirs\n" {
		t.Fatalf("their change was overwritten: %q", got)
	}

	// overwrite after the user confirmed
	res, err = s.Write(WriteRequest{Path: "a.php", Text: "<?php // mine\n"})
	if err != nil || res.Conflict {
		t.Fatalf("overwrite: %+v %v", res, err)
	}
	doc2, _ := s.Read("a.php")
	if doc2.Text != "<?php // mine\n" || doc2.ModTime != res.ModTime {
		t.Fatalf("after overwrite: %+v (write said modTime %d)", doc2, res.ModTime)
	}
}

func TestReadMissingFile(t *testing.T) {
	s, _ := setup(t, "", nil)
	_, err := s.Read("gone.php")
	if !errors.Is(err, ErrNotFound) || err.Error() != "gone.php: file not found" {
		t.Fatalf("got %v", err)
	}
}

func TestWriteRecreatesDeletedFile(t *testing.T) {
	s, dir := setup(t, "a.php", []byte("x"))
	doc, _ := s.Read("a.php")
	os.Remove(filepath.Join(dir, "a.php"))
	res, err := s.Write(WriteRequest{Path: "a.php", Text: "y", BaseModTime: doc.ModTime})
	if err != nil || res.Conflict {
		t.Fatalf("%+v %v", res, err)
	}
}

func TestReadDetectsBinary(t *testing.T) {
	s, _ := setup(t, "a.png", []byte{0x89, 'P', 'N', 'G', 0, 0, 0, 1})
	doc, err := s.Read("a.png")
	if err != nil {
		t.Fatal(err)
	}
	if !doc.Binary || doc.Text != "" {
		t.Fatalf("expected binary, got %+v", doc)
	}
}

func TestUTF8CutAtBoundaryIsNotBinary(t *testing.T) {
	// 8191 ASCII bytes then a 3-byte character crossing the 8 KB boundary.
	data := []byte(strings.Repeat("a", 8191) + "€ rest")
	if isBinary(data) {
		t.Fatal("valid UTF-8 cut at 8 KB was reported as binary")
	}
}

func TestWriteCreatesNewFileAndLeavesNoTemp(t *testing.T) {
	s, dir := setup(t, "", nil)
	if _, err := s.Write(WriteRequest{Path: "new.php", Text: "<?php\n", EOL: "lf"}); err != nil {
		t.Fatal(err)
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != 1 || entries[0].Name() != "new.php" {
		t.Fatalf("unexpected files: %v", entries)
	}
}
