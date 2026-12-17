package runtime

import (
	"path/filepath"
	"slices"
	"testing"
)

func TestArtisanCommandLines(t *testing.T) {
	local := Runtime{Kind: Local, program: "/usr/bin/php"}
	if got := local.Artisan(true, "migrate", "--force"); !slices.Equal(got, []string{"/usr/bin/php", "artisan", "migrate", "--force"}) {
		t.Errorf("local: %v", got)
	}
	sail := Runtime{Kind: Sail, program: "/usr/bin/docker"}
	if got := sail.Artisan(false, "list", "--format=json"); !slices.Equal(got,
		[]string{"/usr/bin/docker", "compose", "exec", "-T", "laravel.test", "php", "artisan", "list", "--format=json"}) {
		t.Errorf("sail, no tty: %v", got)
	}
	if got := sail.Artisan(true, "tinker"); slices.Contains(got, "-T") {
		t.Errorf("sail with tty must not pass -T: %v", got)
	}
}

func TestLocalPath(t *testing.T) {
	root := filepath.FromSlash("/home/dev/shop")
	sail := Runtime{Kind: Sail}
	if got := sail.LocalPath(root, "/var/www/html/app/Models/User.php"); got != filepath.Join(root, "app", "Models", "User.php") {
		t.Errorf("sail: %s", got)
	}
	if got := sail.LocalPath(root, "/var/www/htmlx/a.php"); got != "/var/www/htmlx/a.php" {
		t.Errorf("prefix without separator must not map: %s", got)
	}
	if got := (Runtime{Kind: Local}).LocalPath(root, "/var/www/html/a.php"); got != "/var/www/html/a.php" {
		t.Errorf("local maps nothing: %s", got)
	}
}

func TestDefault(t *testing.T) {
	if Default([]Runtime{{Kind: Local, Available: true}, {Kind: Sail, Available: true}}) != Sail {
		t.Error("Sail projects default to Sail")
	}
	if Default([]Runtime{{Kind: Local, Available: true}, {Kind: Sail}}) != Local {
		t.Error("unavailable Sail must not be the default")
	}
}

func TestDetectLocalPHP(t *testing.T) {
	r := detectLocal()
	t.Logf("%+v", r) // informational: depends on the machine
	if r.Available && r.program == "" {
		t.Error("available without a program path")
	}
}
