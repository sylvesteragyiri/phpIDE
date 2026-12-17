package search

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

var laravelPaths = []string{
	"app/Http/Controllers/Controller.php",
	"app/Http/Controllers/OrderController.php",
	"app/Http/Controllers/Admin/OrderController.php",
	"app/Http/Requests/StoreOrderRequest.php",
	"app/Models/Order.php",
	"app/Models/OrderItem.php",
	"app/Models/User.php",
	"app/Providers/AppServiceProvider.php",
	"config/app.php",
	"config/database.php",
	"database/migrations/2026_12_01_000000_create_orders_table.php",
	"resources/views/orders/index.blade.php",
	"resources/views/orders/show.blade.php",
	"routes/web.php",
	"routes/api.php",
	"tests/Feature/OrderTest.php",
	"composer.json",
	"artisan",
}

func ranked(q string, limit int) []string {
	lower := make([]string, len(laravelPaths))
	for i, p := range laravelPaths {
		lower[i] = strings.ToLower(p)
	}
	items, _ := rank(laravelPaths, lower, parseQuery(q), limit)
	out := make([]string, len(items))
	for i, m := range items {
		out[i] = m.Path
	}
	return out
}

func TestRanking(t *testing.T) {
	cases := []struct{ query, first string }{
		{"order.php", "app/Models/Order.php"},                           // exact name beats longer names
		{"ordercontroller", "app/Http/Controllers/OrderController.php"}, // shorter path wins the tie
		{"web", "routes/web.php"},
		{"oc", "app/Http/Controllers/OrderController.php"}, // camelCase initials
		{"admin order", "app/Http/Controllers/Admin/OrderController.php"},
		{"views/orders/show", "resources/views/orders/show.blade.php"},
		{"views\\orders\\show", "resources/views/orders/show.blade.php"}, // Windows separators
		{"ART", "artisan"},
		{"create orders", "database/migrations/2026_12_01_000000_create_orders_table.php"},
	}
	for _, c := range cases {
		got := ranked(c.query, 5)
		if len(got) == 0 || got[0] != c.first {
			t.Errorf("%q: got %v, want %s first", c.query, got, c.first)
		}
	}
	if got := ranked("zzz", 5); len(got) != 0 {
		t.Errorf("zzz matched %v", got)
	}
	if got := ranked("php order", 50); len(got) == 0 {
		t.Error("pieces in any order should match")
	}
}

func TestPositions(t *testing.T) {
	lower := strings.ToLower("app/Models/OrderItem.php")
	var pos []int
	score("app/Models/OrderItem.php", lower, parseQuery("oitem"), &pos)
	// "o" and "item" in the name: O(11) then I-t-e-m (16..19)
	if !slices.Equal(pos, []int{11, 16, 17, 18, 19}) {
		t.Errorf("positions %v", pos)
	}
	pos = nil
	score("routes/web.php", "routes/web.php", parseQuery("web"), &pos)
	if !slices.Equal(pos, []int{7, 8, 9}) {
		t.Errorf("positions %v", pos)
	}
}

func makeTree(t *testing.T, files map[string]string) string {
	t.Helper()
	root := t.TempDir()
	for p, content := range files {
		full := filepath.Join(root, filepath.FromSlash(p))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return root
}

func waitReady(t *testing.T, x *Index) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		x.mu.RLock()
		ready := x.ready && !x.building && x.debounce == nil
		x.mu.RUnlock()
		if ready {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("index not ready")
}

func indexed(x *Index) []string {
	x.mu.RLock()
	defer x.mu.RUnlock()
	out := slices.Clone(x.paths)
	slices.Sort(out)
	return out
}

func TestIndexBuildRespectsGitignore(t *testing.T) {
	root := makeTree(t, map[string]string{
		".gitignore":               "/vendor\n.env\n",
		".env":                     "",
		".env.example":             "",
		"app/Models/User.php":      "",
		"vendor/laravel/x.php":     "",
		"node_modules/vite/a.js":   "",
		"storage/logs/.gitignore":  "*\n!.gitignore\n",
		"storage/logs/laravel.log": "",
		".git/HEAD":                "",
	})
	x := NewIndex()
	x.Rebuild(root)
	waitReady(t, x)
	want := []string{".env.example", ".gitignore", "app/Models/User.php", "storage/logs/.gitignore"}
	if got := indexed(x); !slices.Equal(got, want) {
		t.Fatalf("indexed %v\nwant    %v", got, want)
	}
	items, total, files, indexing := x.Query("user", 10)
	if total != 1 || files != 4 || indexing || items[0].Path != "app/Models/User.php" {
		t.Fatalf("query: %+v total=%d files=%d indexing=%v", items, total, files, indexing)
	}
}

func TestIndexApplyIncremental(t *testing.T) {
	root := makeTree(t, map[string]string{
		".gitignore":          "/vendor\n",
		"app/Models/User.php": "",
		"app/Models/Post.php": "",
	})
	x := NewIndex()
	x.Rebuild(root)
	waitReady(t, x)

	// new file, new folder with files, an ignored file, a removed file
	must(t, os.WriteFile(filepath.Join(root, "routes.php"), nil, 0o644))
	must(t, os.MkdirAll(filepath.Join(root, "app", "Enums"), 0o755))
	must(t, os.WriteFile(filepath.Join(root, "app", "Enums", "Status.php"), nil, 0o644))
	must(t, os.MkdirAll(filepath.Join(root, "vendor"), 0o755))
	must(t, os.WriteFile(filepath.Join(root, "vendor", "x.php"), nil, 0o644))
	must(t, os.Remove(filepath.Join(root, "app", "Models", "Post.php")))
	x.Apply(root, []string{"routes.php", "app/Enums", "vendor/x.php", "app/Models/Post.php"}, false)

	want := []string{".gitignore", "app/Enums/Status.php", "app/Models/User.php", "routes.php"}
	if got := indexed(x); !slices.Equal(got, want) {
		t.Fatalf("after apply %v\nwant        %v", got, want)
	}

	// a removed folder takes its files with it
	must(t, os.RemoveAll(filepath.Join(root, "app")))
	x.Apply(root, []string{"app"}, false)
	if got := indexed(x); !slices.Equal(got, []string{".gitignore", "routes.php"}) {
		t.Fatalf("after folder removal %v", got)
	}

	// changes to .gitignore rebuild
	must(t, os.WriteFile(filepath.Join(root, ".gitignore"), []byte("/vendor\nroutes.php\n"), 0o644))
	x.Apply(root, []string{".gitignore"}, false)
	time.Sleep(rebuildDelay + 50*time.Millisecond)
	x.mu.Lock()
	x.debounce = nil
	x.mu.Unlock()
	waitReady(t, x)
	if got := indexed(x); !slices.Equal(got, []string{".gitignore"}) {
		t.Fatalf("after .gitignore change %v", got)
	}

	// changes for another folder are ignored
	x.Apply(t.TempDir(), []string{"x"}, false)
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

// BenchmarkQuery100k measures one keystroke against 100,000 paths (EDT-009: < 50 ms).
func BenchmarkQuery100k(b *testing.B) {
	paths := make([]string, 0, 100_000)
	for i := 0; len(paths) < 100_000; i++ {
		for _, p := range laravelPaths {
			paths = append(paths, fmt.Sprintf("packages/pkg%d/%s", i, p))
		}
	}
	paths = paths[:100_000]
	lower := make([]string, len(paths))
	for i, p := range paths {
		lower[i] = strings.ToLower(p)
	}
	for _, q := range []string{"o", "ordcon", "pkg42 order"} {
		b.Run(q, func(b *testing.B) {
			pq := parseQuery(q)
			for b.Loop() {
				rank(paths, lower, pq, 50)
			}
		})
	}
}
