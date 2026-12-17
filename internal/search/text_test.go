package search

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"phpide/internal/ipc"
	"phpide/internal/workspace"
)

func writeTree(t testing.TB, root string, files map[string]string) []string {
	t.Helper()
	var paths []string
	for rel, text := range files {
		p := filepath.Join(root, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
		paths = append(paths, rel)
	}
	sort.Strings(paths)
	return paths
}

func collect(t *testing.T, root string, paths []string, q TextQuery) (map[string]FileMatches, int, bool) {
	t.Helper()
	out := map[string]FileMatches{}
	var mu sync.Mutex
	n, trunc, err := SearchFiles(context.Background(), root, paths, q, func(fm FileMatches) {
		mu.Lock()
		out[fm.Path] = fm
		mu.Unlock()
	})
	if err != nil {
		t.Fatal(err)
	}
	return out, n, trunc
}

func TestSearchFiles(t *testing.T) {
	root := t.TempDir()
	paths := writeTree(t, root, map[string]string{
		"app/Order.php":                    "<?php\n\nclass Order\n{\n    // order total: Order::total()\n}\n",
		"app/Http/OrderController.php":     "<?php\r\nclass OrderController\r\n{\r\n}\r\n",
		"resources/views/orders.blade.php": "<h1>Orders</h1>\n",
		"public/logo.png":                  "\x89PNG\x00\x00order",
		"docs/é.md":                        "café — Order ✓ order\n",
	})

	got, n, _ := collect(t, root, paths, TextQuery{Pattern: "order"})
	if len(got) != 4 || n != 7 {
		t.Fatalf("case-insensitive: %d files, %d matches: %+v", len(got), n, got)
	}
	if _, ok := got["public/logo.png"]; ok {
		t.Error("binary file searched")
	}
	o := got["app/Order.php"].Matches
	if len(o) != 2 || o[0].Line != 3 || o[0].Col != 7 || o[1].Line != 5 || len(o[1].Ranges) != 2 {
		t.Fatalf("Order.php %+v", o)
	}
	// indentation is trimmed from the preview, ranges follow
	if o[1].Text != "// order total: Order::total()" || o[1].Ranges[0] != [2]int{3, 8} {
		t.Fatalf("preview %+v", o[1])
	}
	// CRLF lines lose their \r; UTF-16 offsets after non-ASCII text
	if c := got["app/Http/OrderController.php"].Matches[0]; c.Line != 2 || strings.HasSuffix(c.Text, "\r") {
		t.Fatalf("crlf %+v", c)
	}
	if e := got["docs/é.md"].Matches[0]; e.Ranges[0] != [2]int{7, 12} || e.Ranges[1] != [2]int{15, 20} || e.Col != 8 {
		t.Fatalf("utf16 %+v", e)
	}

	got, n, _ = collect(t, root, paths, TextQuery{Pattern: "Order", CaseSensitive: true, WholeWord: true})
	if n != 3 || len(got) != 2 {
		t.Fatalf("whole word, case: %d %v", n, got)
	}
	got, _, _ = collect(t, root, paths, TextQuery{Pattern: `class (\w+)Controller`, Regex: true})
	if len(got) != 1 {
		t.Fatalf("regex %v", got)
	}
	got, _, _ = collect(t, root, paths, TextQuery{Pattern: "order", Include: "*.php", Exclude: "app/Http"})
	if len(got) != 2 || got["app/Order.php"].Path == "" || got["resources/views/orders.blade.php"].Path == "" {
		t.Fatalf("globs %v", keys(got))
	}
	got, _, _ = collect(t, root, paths, TextQuery{Pattern: "order", Include: "resources/**/*.blade.php"})
	if len(got) != 1 {
		t.Fatalf("** glob %v", keys(got))
	}
	if _, err := (TextQuery{Pattern: "(", Regex: true}).Compile(); err == nil || !strings.Contains(err.Error(), "invalid regular expression") {
		t.Fatal(err)
	}
}

func keys(m map[string]FileMatches) []string {
	var out []string
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

func TestSearchLimitAndLongLines(t *testing.T) {
	root := t.TempDir()
	long := strings.Repeat("x", 1000) + "needle" + strings.Repeat("y", 1000)
	files := map[string]string{"long.txt": long + "\n"}
	for i := 0; i < 30; i++ {
		files[fmt.Sprintf("f%02d.txt", i)] = strings.Repeat("needle\n", 1000)
	}
	paths := writeTree(t, root, files)
	got, n, trunc := collect(t, root, paths, TextQuery{Pattern: "needle"})
	if !trunc || n != maxResults {
		t.Fatalf("limit: %d %v", n, trunc)
	}
	_ = got
	long1, _, _ := collect(t, root, []string{"long.txt"}, TextQuery{Pattern: "needle"})
	{
		m := long1["long.txt"].Matches[0]
		if len([]rune(m.Text)) > previewMax+1 || !strings.HasPrefix(m.Text, "…") {
			t.Fatalf("long line preview %d", len(m.Text))
		}
		if seen := string([]rune(m.Text)[m.Ranges[0][0]:m.Ranges[0][1]]); seen != "needle" {
			t.Fatalf("range shows %q", seen)
		}
		if m.Col != 1001 {
			t.Fatalf("col %d", m.Col)
		}
	}
}

func TestReplaceInFile(t *testing.T) {
	root := t.TempDir()
	writeTree(t, root, map[string]string{"a.php": "$order = new Order();\r\n$orders = Order::all();\r\n"})
	p := filepath.Join(root, "a.php")
	n, err := ReplaceInFile(p, TextQuery{Pattern: "Order", CaseSensitive: true, WholeWord: true}, "Invoice")
	if err != nil || n != 2 {
		t.Fatal(n, err)
	}
	b, _ := os.ReadFile(p)
	if string(b) != "$order = new Invoice();\r\n$orders = Invoice::all();\r\n" {
		t.Fatalf("%q", b)
	}
	n, _ = ReplaceInFile(p, TextQuery{Pattern: `\$(\w+)s =`, Regex: true}, "$$${1}List =")
	b, _ = os.ReadFile(p)
	if n != 1 || !strings.Contains(string(b), "$orderList = Invoice::all()") {
		t.Fatalf("regex groups %d %q", n, b)
	}
	// literal mode does not expand $1
	n, _ = ReplaceInFile(p, TextQuery{Pattern: "new"}, "$1")
	b, _ = os.ReadFile(p)
	if n != 1 || !strings.Contains(string(b), "= $1 Invoice") {
		t.Fatalf("literal %q", b)
	}
}

func TestServiceSearchStreamsAndReplaces(t *testing.T) {
	root := t.TempDir()
	writeTree(t, root, map[string]string{
		"a.php":        "Order\n",
		"b.php":        "Order Order\n",
		"vendor/x.php": "Order\n",
		".gitignore":   "/vendor\n",
	})
	rt := ipc.NewRuntime()
	s := New(rt)
	results := make(chan TextResults, 100)
	done := make(chan TextDone, 10)
	rt.On(EventResults, func(d any) { results <- d.(TextResults) })
	rt.On(EventDone, func(d any) { done <- d.(TextDone) })
	rt.Emit(workspace.EventOpened, &workspace.Info{Root: root})

	id := s.Search(TextQuery{Pattern: "order"})
	var d TextDone
	select {
	case d = <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("no done event")
	}
	files := map[string]int{}
	for len(results) > 0 {
		r := <-results
		for _, f := range r.Files {
			files[f.Path] = len(f.Matches[0].Ranges)
			if r.ID != id {
				t.Fatal("wrong id")
			}
		}
	}
	if d.ID != id || d.Matches != 3 || d.Files != 2 || files["b.php"] != 2 || files["vendor/x.php"] != 0 {
		t.Fatalf("done %+v files %v", d, files)
	}

	// a newer search silences the older one
	first := s.Search(TextQuery{Pattern: "order"})
	second := s.Search(TextQuery{Pattern: "zzz"})
	select {
	case d = <-done:
		if d.ID != second && d.ID != first {
			t.Fatalf("done %+v", d)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("no done event")
	}

	res, err := s.Replace(ReplaceRequest{Query: TextQuery{Pattern: "Order", CaseSensitive: true}, Replacement: "Invoice", Paths: []string{"b.php", "../outside.php"}})
	if err != nil || res.Replaced != 2 || res.Files != 1 || res.Errors["../outside.php"] == "" {
		t.Fatalf("%+v %v", res, err)
	}
	b, _ := os.ReadFile(filepath.Join(root, "b.php"))
	if string(b) != "Invoice Invoice\n" {
		t.Fatalf("%q", b)
	}
}

func BenchmarkSearch5k(b *testing.B) {
	root := b.TempDir()
	files := map[string]string{}
	body := strings.Repeat("<?php\nnamespace App\\Models;\nclass Thing extends Model { protected $fillable = ['name']; }\n", 40)
	for i := 0; i < 5000; i++ {
		files[fmt.Sprintf("app/D%02d/F%04d.php", i%50, i)] = body
	}
	paths := writeTree(b, root, files)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_, _, _ = SearchFiles(context.Background(), root, paths, TextQuery{Pattern: "fillAble"}, func(FileMatches) {})
	}
}
