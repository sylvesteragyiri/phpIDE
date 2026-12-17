package project

import (
	"bufio"
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// Info describes the Laravel application in a folder (LAR-001–LAR-003).
type Info struct {
	IsLaravel bool   `json:"isLaravel"`
	Version   string `json:"version"` // exact from composer.lock ("13.48.0"), else the constraint ("^13.17")
	Name      string `json:"name"`    // APP_NAME, else the folder name
	Env       string `json:"env"`     // APP_ENV
	// Packages are well-known Laravel ecosystem packages that are installed.
	Packages []Package `json:"packages"`
	HasSail  bool      `json:"hasSail"` // laravel/sail installed and a compose file present
}

// Package is an installed Composer package.
type Package struct {
	Name    string `json:"name"`  // composer name, e.g. "livewire/livewire"
	Label   string `json:"label"` // display name, e.g. "Livewire"
	Version string `json:"version"`
}

// known are the ecosystem packages other features care about (LAR-003).
var known = map[string]string{
	"livewire/livewire":         "Livewire",
	"inertiajs/inertia-laravel": "Inertia",
	"filament/filament":         "Filament",
	"laravel/sanctum":           "Sanctum",
	"laravel/passport":          "Passport",
	"laravel/horizon":           "Horizon",
	"laravel/pail":              "Pail",
	"laravel/sail":              "Sail",
	"laravel/telescope":         "Telescope",
	"laravel/pulse":             "Pulse",
	"laravel/reverb":            "Reverb",
	"laravel/octane":            "Octane",
	"laravel/breeze":            "Breeze",
	"laravel/jetstream":         "Jetstream",
	"laravel/fortify":           "Fortify",
	"laravel/cashier":           "Cashier",
	"laravel/scout":             "Scout",
	"laravel/socialite":         "Socialite",
	"laravel/pennant":           "Pennant",
	"laravel/dusk":              "Dusk",
	"pestphp/pest":              "Pest",
	"phpunit/phpunit":           "PHPUnit",
	"larastan/larastan":         "Larastan",
	"laravel/pint":              "Pint",
	"spatie/laravel-permission": "Permission",
	"phpide/laravel-bridge":     "phpIDE bridge",
}

// ComposeFiles are the Docker Compose file names Sail and most setups use.
var ComposeFiles = []string{"compose.yaml", "compose.yml", "docker-compose.yaml", "docker-compose.yml"}

// Detect reads composer.json, composer.lock and .env in root. It never runs PHP,
// so it is fast and safe in untrusted folders.
func Detect(root string) *Info {
	info := &Info{Name: filepath.Base(root), Packages: []Package{}}
	var cj struct {
		Require    map[string]string `json:"require"`
		RequireDev map[string]string `json:"require-dev"`
	}
	if data, err := os.ReadFile(filepath.Join(root, "composer.json")); err == nil {
		_ = json.Unmarshal(data, &cj)
	}
	constraint, ok := cj.Require["laravel/framework"]
	if !ok || !exists(filepath.Join(root, "artisan")) {
		return info
	}
	info.IsLaravel = true
	info.Version = constraint

	installed := lockPackages(root)
	if v, ok := installed["laravel/framework"]; ok {
		info.Version = v
	}
	for name, label := range known {
		v, ok := installed[name]
		if !ok {
			// not locked yet (composer install not run): fall back to composer.json
			if c, inJSON := cj.Require[name]; inJSON {
				v, ok = c, true
			} else if c, inDev := cj.RequireDev[name]; inDev {
				v, ok = c, true
			}
		}
		if ok {
			info.Packages = append(info.Packages, Package{Name: name, Label: label, Version: v})
		}
	}
	sort.Slice(info.Packages, func(i, j int) bool { return info.Packages[i].Label < info.Packages[j].Label })

	env := ReadEnv(root)
	if env["APP_NAME"] != "" {
		info.Name = env["APP_NAME"]
	}
	info.Env = env["APP_ENV"]
	if _, sail := installed["laravel/sail"]; sail || cj.RequireDev["laravel/sail"] != "" {
		for _, f := range ComposeFiles {
			if exists(filepath.Join(root, f)) {
				info.HasSail = true
				break
			}
		}
	}
	return info
}

// lockPackages returns installed package versions from composer.lock, without a leading "v".
func lockPackages(root string) map[string]string {
	out := map[string]string{}
	data, err := os.ReadFile(filepath.Join(root, "composer.lock"))
	if err != nil {
		return out
	}
	var lock struct {
		Packages    []struct{ Name, Version string } `json:"packages"`
		PackagesDev []struct{ Name, Version string } `json:"packages-dev"`
	}
	if json.Unmarshal(data, &lock) != nil {
		return out
	}
	for _, p := range append(lock.Packages, lock.PackagesDev...) {
		out[p.Name] = strings.TrimPrefix(p.Version, "v")
	}
	return out
}

// ReadEnv parses root/.env: KEY=VALUE lines, optional "export ", quoted values,
// and trailing comments on unquoted values. Variables are not expanded.
func ReadEnv(root string) map[string]string {
	env := map[string]string{}
	data, err := os.ReadFile(filepath.Join(root, ".env"))
	if err != nil {
		return env
	}
	sc := bufio.NewScanner(bytes.NewReader(data))
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || line[0] == '#' {
			continue
		}
		line = strings.TrimPrefix(line, "export ")
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		k, v = strings.TrimSpace(k), strings.TrimSpace(v)
		if len(v) >= 2 && (v[0] == '"' || v[0] == '\'') {
			if end := strings.IndexByte(v[1:], v[0]); end >= 0 {
				v = v[1 : end+1]
			}
		} else if i := strings.Index(v, " #"); i >= 0 {
			v = strings.TrimSpace(v[:i])
		}
		env[k] = v
	}
	return env
}

func exists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}
