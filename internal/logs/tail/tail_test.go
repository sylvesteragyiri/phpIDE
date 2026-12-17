package tail

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestDiscover(t *testing.T) {
	root := t.TempDir()
	logs := filepath.Join(root, "storage", "logs")
	if err := os.MkdirAll(logs, 0o755); err != nil {
		t.Fatal(err)
	}
	if f, _ := Discover(root, nil); f != "storage/logs/laravel.log" {
		t.Errorf("no files yet: %s", f)
	}
	for _, n := range []string{"laravel-2026-12-16.log", "laravel-2026-12-17.log", "laravel.log", "worker.log", "notes.txt"} {
		if err := os.WriteFile(filepath.Join(logs, n), []byte("x\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	f, all := Discover(root, map[string]string{"LOG_CHANNEL": "daily"})
	if f != "storage/logs/laravel-2026-12-17.log" || len(all) != 4 || slices.Contains(all, "storage/logs/notes.txt") {
		t.Errorf("daily: %s %v", f, all)
	}
	if f, _ := Discover(root, map[string]string{"LOG_CHANNEL": "stack", "LOG_STACK": "single, daily"}); f != "storage/logs/laravel-2026-12-17.log" {
		t.Errorf("stack with daily: %s", f)
	}
	if f, _ := Discover(root, map[string]string{}); f != "storage/logs/laravel.log" {
		t.Errorf("default stack/single: %s", f)
	}
}

func appendTo(t *testing.T, path, text string) {
	t.Helper()
	f, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if _, err := f.WriteString(text); err != nil {
		t.Fatal(err)
	}
}

func TestFollower(t *testing.T) {
	path := filepath.Join(t.TempDir(), "laravel.log")
	f := NewFollower(path, 1<<20)
	if data, reset, err := f.Poll(); data != nil || reset || err != nil {
		t.Fatalf("missing file: %q %v %v", data, reset, err)
	}
	appendTo(t, path, "[2026-12-17 10:00:00] local.INFO: one\n[2026-12-17 10:00:01] local.INFO: tw")
	data, _, _ := f.Poll()
	if string(data) != "[2026-12-17 10:00:00] local.INFO: one\n" {
		t.Fatalf("first poll %q", data)
	}
	appendTo(t, path, "o\n#0 frame\n")
	data, reset, _ := f.Poll()
	if string(data) != "[2026-12-17 10:00:01] local.INFO: two\n#0 frame\n" || reset {
		t.Fatalf("append %q reset=%v", data, reset)
	}
	if data, _, _ := f.Poll(); data != nil {
		t.Fatalf("no change, got %q", data)
	}
	// truncation (e.g. "Truncate log file", or > laravel.log)
	if err := os.WriteFile(path, []byte("[2026-12-17 11:00:00] local.INFO: fresh\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	data, reset, _ = f.Poll()
	if !reset || string(data) != "[2026-12-17 11:00:00] local.INFO: fresh\n" {
		t.Fatalf("truncate %q reset=%v", data, reset)
	}
	// replacement by a bigger file (rotation with copy): identity changes
	tmp := path + ".new"
	big := strings.Repeat("[2026-12-17 12:00:00] local.INFO: replaced\n", 3)
	if err := os.WriteFile(tmp, []byte(big), 0o644); err != nil {
		t.Fatal(err)
	}
	time.Sleep(10 * time.Millisecond)
	if err := os.Rename(tmp, path); err != nil {
		t.Fatal(err)
	}
	data, reset, _ = f.Poll()
	if !reset || string(data) != big {
		t.Fatalf("replace %q reset=%v", data, reset)
	}
	// deletion
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if _, reset, _ := f.Poll(); !reset {
		t.Fatal("deletion should reset")
	}
}

func TestInitialTailStartsAtRecord(t *testing.T) {
	path := filepath.Join(t.TempDir(), "laravel.log")
	var b strings.Builder
	for i := range 200 {
		b.WriteString("[2026-12-17 10:00:00] local.ERROR: boom ")
		b.WriteString(strings.Repeat("x", i%7))
		b.WriteString("\n#0 /app/a.php(1): f()\n#1 {main}\n")
	}
	if err := os.WriteFile(path, []byte(b.String()), 0o644); err != nil {
		t.Fatal(err)
	}
	data, _, _ := NewFollower(path, 1000).Poll()
	if len(data) == 0 || len(data) > 1000 || !strings.HasPrefix(string(data), "[2026-12-17 10:00:00] local.ERROR: boom") {
		t.Fatalf("tail read %d bytes: %q", len(data), string(data[:min(len(data), 80)]))
	}
}
