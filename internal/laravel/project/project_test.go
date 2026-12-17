package project

import (
	"os"
	"path/filepath"
	"testing"
)

func write(t *testing.T, root string, files map[string]string) {
	t.Helper()
	for p, c := range files {
		full := filepath.Join(root, filepath.FromSlash(p))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(c), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func TestDetectLaravel(t *testing.T) {
	root := t.TempDir()
	write(t, root, map[string]string{
		"artisan":       "#!/usr/bin/env php",
		"composer.json": `{"require":{"php":"^8.3","laravel/framework":"^13.0","livewire/livewire":"^3.0"},"require-dev":{"laravel/sail":"^1.40","pestphp/pest":"^4.0"}}`,
		"composer.lock": `{"packages":[{"name":"laravel/framework","version":"v13.48.0"}],"packages-dev":[{"name":"laravel/sail","version":"v1.41.0"}]}`,
		"compose.yaml":  "services:\n  laravel.test:\n",
		".env":          "APP_NAME=\"Shop API\"\nAPP_ENV=production # live\n# comment\nexport LOG_CHANNEL=daily\n",
	})
	info := Detect(root)
	if !info.IsLaravel || info.Version != "13.48.0" || info.Name != "Shop API" || info.Env != "production" || !info.HasSail {
		t.Fatalf("%+v", info)
	}
	labels := map[string]string{}
	for _, p := range info.Packages {
		labels[p.Label] = p.Version
	}
	// Livewire and Pest are not locked yet: the composer.json constraint is used
	if labels["Sail"] != "1.41.0" || labels["Livewire"] != "^3.0" || labels["Pest"] != "^4.0" {
		t.Fatalf("packages %v", labels)
	}
	if ReadEnv(root)["LOG_CHANNEL"] != "daily" {
		t.Error(`"export KEY=" not parsed`)
	}
}

func TestDetectNotLaravel(t *testing.T) {
	root := t.TempDir()
	write(t, root, map[string]string{"composer.json": `{"require":{"symfony/console":"^7"}}`})
	if Detect(root).IsLaravel {
		t.Fatal("plain PHP project detected as Laravel")
	}
	// laravel/framework without artisan (a package, not an app)
	write(t, root, map[string]string{"composer.json": `{"require":{"laravel/framework":"^13"}}`})
	if Detect(root).IsLaravel {
		t.Fatal("package without artisan detected as an app")
	}
}
