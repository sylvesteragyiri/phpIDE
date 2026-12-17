package routes

import (
	"os"
	"path/filepath"
	"testing"
)

func write(t *testing.T, root, rel, text string) {
	t.Helper()
	p := filepath.Join(root, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

// testdata/route-list-laravel13.json is real "route:list --json" output.
func TestParseAndResolveLaravel13(t *testing.T) {
	data, err := os.ReadFile("testdata/route-list-laravel13.json")
	if err != nil {
		t.Fatal(err)
	}
	routes, err := Parse(append([]byte("PHP Warning: noise\n"), data...))
	if err != nil {
		t.Fatal(err)
	}
	if len(routes) != 9 {
		t.Fatalf("%d routes", len(routes))
	}

	root := t.TempDir()
	write(t, root, "composer.json", `{"autoload":{"psr-4":{"App\\":"app/","Database\\Seeders\\":"database/seeders/"}}}`)
	write(t, root, "app/Http/Controllers/FlightController.php", "<?php\n\nnamespace App\\Http\\Controllers;\n\nclass FlightController extends Controller\n{\n    public function index()\n    {\n    }\n\n    public function store(Request $r)\n    {\n    }\n}\n")
	write(t, root, "app/Http/Controllers/ShowDashboard.php", "<?php\n\nnamespace App\\Http\\Controllers;\n\nfinal class ShowDashboard\n{\n    public function __invoke()\n    {\n    }\n}\n")
	write(t, root, "vendor/composer/autoload_psr4.php", "<?php\n\n$vendorDir = dirname(__DIR__);\n$baseDir = dirname($vendorDir);\n\nreturn array(\n    'Illuminate\\\\' => array($vendorDir . '/laravel/framework/src/Illuminate'),\n    'App\\\\' => array($baseDir . '/app', $vendorDir . '/laravel/pint/app'),\n);\n")
	write(t, root, "vendor/laravel/framework/src/Illuminate/Foundation/Http/HealthCheck.php", "<?php\n\nnamespace Illuminate\\Foundation\\Http;\n\nclass HealthCheck\n{\n}\n")
	NewResolver(root).Resolve(routes)

	by := map[string]Route{}
	for _, r := range routes {
		by[r.Method+" "+r.URI] = r
	}
	cases := []struct {
		key, file string
		line      int
	}{
		{"GET|HEAD /", "routes/web.php", 5}, // closure: Laravel prints its place
		{"GET|HEAD flights", "app/Http/Controllers/FlightController.php", 7},
		{"POST flights", "app/Http/Controllers/FlightController.php", 11},
		{"GET|HEAD flights/{flight}", "app/Http/Controllers/FlightController.php", 5}, // method missing: the class
		{"GET|HEAD dashboard", "app/Http/Controllers/ShowDashboard.php", 7},           // invokable
		{"GET|HEAD up", "vendor/laravel/framework/src/Illuminate/Foundation/Http/HealthCheck.php", 5},
		{"POST webhooks/stripe", "", 0}, // controller file not there
	}
	for _, c := range cases {
		r, ok := by[c.key]
		if !ok {
			t.Errorf("no route %s", c.key)
			continue
		}
		if r.File != c.file || r.Line != c.line {
			t.Errorf("%s: %s:%d, want %s:%d", c.key, r.File, r.Line, c.file, c.line)
		}
	}
	d := by["GET|HEAD dashboard"]
	if d.Name != "dashboard" || len(d.Middleware) != 2 || d.Middleware[1] != "auth" {
		t.Errorf("dashboard %+v", d)
	}
}

func TestParseOldMiddlewareAndErrors(t *testing.T) {
	routes, err := Parse([]byte(`[{"domain":"api.test","method":"GET|HEAD","uri":"x","name":null,"action":"Closure","middleware":"web\nauth"}]`))
	if err != nil || routes[0].Domain != "api.test" || len(routes[0].Middleware) != 2 || routes[0].Name != "" {
		t.Fatalf("%+v %v", routes, err)
	}
	if _, err := Parse([]byte("Your application doesn't have any routes.")); err == nil {
		t.Error("garbage accepted")
	}
}
