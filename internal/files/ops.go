package files

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// ErrExists is returned when creating or renaming onto an existing path.
var ErrExists = errors.New("already exists")

// DeleteResult reports how a delete was done.
type DeleteResult struct {
	Trashed bool `json:"trashed"` // moved to the Recycle Bin / Trash, so it can be restored
}

func (s *Service) resolveItem(rel string) (string, error) {
	if strings.Trim(rel, "/") == "" {
		return "", errors.New("the folder itself cannot be changed here")
	}
	return s.ws.Resolve(rel)
}

// CreateFile creates an empty file, and its parent folders when needed.
func (s *Service) CreateFile(rel string) error {
	abs, err := s.resolveItem(rel)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		return err
	}
	f, err := os.OpenFile(abs, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if errors.Is(err, os.ErrExist) {
		return fmt.Errorf("%s: %w", rel, ErrExists)
	}
	if err != nil {
		return err
	}
	return f.Close()
}

// CreateFolder creates a folder, and its parents when needed.
func (s *Service) CreateFolder(rel string) error {
	abs, err := s.resolveItem(rel)
	if err != nil {
		return err
	}
	if _, err := os.Lstat(abs); err == nil {
		return fmt.Errorf("%s: %w", rel, ErrExists)
	}
	return os.MkdirAll(abs, 0o755)
}

// Rename moves a file or folder within the open folder. A change of case only
// (a.php → A.php) works on case-insensitive file systems too.
func (s *Service) Rename(from, to string) error {
	src, err := s.resolveItem(from)
	if err != nil {
		return err
	}
	dst, err := s.resolveItem(to)
	if err != nil {
		return err
	}
	if _, err := os.Lstat(src); err != nil {
		return err
	}
	if st, err := os.Lstat(dst); err == nil {
		srcSt, _ := os.Lstat(src)
		if !os.SameFile(st, srcSt) { // same file = only the case differs
			return fmt.Errorf("%s: %w", to, ErrExists)
		}
	}
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	return os.Rename(src, dst)
}

// Delete moves a file or folder to the Recycle Bin (Windows) or deletes it.
func (s *Service) Delete(rel string) (*DeleteResult, error) {
	abs, err := s.resolveItem(rel)
	if err != nil {
		return nil, err
	}
	if _, err := os.Lstat(abs); err != nil {
		return nil, err
	}
	if ok, err := moveToTrash(abs); ok {
		return &DeleteResult{Trashed: true}, nil
	} else if err != nil {
		return nil, err
	}
	return &DeleteResult{}, os.RemoveAll(abs)
}
