package workspace

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
)

// EventTrustChanged is emitted with an *Info when the open folder's trust changes.
const EventTrustChanged = "workspace:trust"

// trustStore remembers trusted folders (PLAT-009) in a JSON file in the user's
// config folder. A folder is trusted when it or a parent folder is in the list.
type trustStore struct {
	path string
	mu   sync.Mutex
}

func defaultTrustFile() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(dir, "phpide", "trusted-folders.json")
}

func (t *trustStore) load() []string {
	if t.path == "" {
		return nil
	}
	data, err := os.ReadFile(t.path)
	if err != nil {
		return nil
	}
	var list []string
	_ = json.Unmarshal(data, &list)
	return list
}

func sameOrInside(dir, root string) bool {
	norm := func(p string) string {
		p = filepath.Clean(p)
		if runtime.GOOS == "windows" {
			p = strings.ToLower(p)
		}
		return p
	}
	d, r := norm(dir), norm(root)
	return d == r || strings.HasPrefix(d, strings.TrimSuffix(r, string(filepath.Separator))+string(filepath.Separator))
}

func (t *trustStore) trusted(dir string) bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	for _, r := range t.load() {
		if sameOrInside(dir, r) {
			return true
		}
	}
	return false
}

func (t *trustStore) set(dir string, trusted bool) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.path == "" {
		return os.ErrNotExist
	}
	var out []string
	for _, r := range t.load() {
		if filepath.Clean(r) != filepath.Clean(dir) && !(!trusted && sameOrInside(r, dir)) {
			out = append(out, r)
		}
	}
	if trusted {
		out = append(out, dir)
	}
	data, _ := json.MarshalIndent(out, "", "  ")
	if err := os.MkdirAll(filepath.Dir(t.path), 0o700); err != nil {
		return err
	}
	return os.WriteFile(t.path, data, 0o600)
}
