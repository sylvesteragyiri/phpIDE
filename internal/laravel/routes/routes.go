// Package routes reads "artisan route:list --json" and finds the code behind
// each route (ART-010).
package routes

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

// Route is one registered route.
type Route struct {
	Method     string   `json:"method"` // "GET|HEAD", "POST", …
	URI        string   `json:"uri"`    // as Laravel prints it, without a leading "/" except for the root
	Name       string   `json:"name"`
	Action     string   `json:"action"` // "App\Http\Controllers\FlightController@index", "Closure", or an invokable class
	Middleware []string `json:"middleware"`
	Domain     string   `json:"domain"`
	// File and Line locate the action: the controller method, or the closure.
	// File is root-relative ("/"-separated); "" when it could not be found.
	File string `json:"file"`
	Line int    `json:"line"`

	path string // Laravel 11+: "routes/web.php:5" for closures
}

// Parse reads route:list --json output. PHP warnings before the JSON are skipped.
func Parse(data []byte) ([]Route, error) {
	if i := bytes.IndexByte(data, '['); i > 0 {
		data = data[i:]
	}
	var raw []struct {
		Domain     *string         `json:"domain"`
		Method     string          `json:"method"`
		URI        string          `json:"uri"`
		Name       *string         `json:"name"`
		Action     string          `json:"action"`
		Middleware json.RawMessage `json:"middleware"`
		Path       *string         `json:"path"`
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		return nil, errors.New("route:list did not print a JSON route list")
	}
	out := make([]Route, 0, len(raw))
	for _, r := range raw {
		rt := Route{Method: r.Method, URI: r.URI, Action: r.Action, Middleware: middleware(r.Middleware)}
		if r.Name != nil {
			rt.Name = *r.Name
		}
		if r.Domain != nil {
			rt.Domain = *r.Domain
		}
		if r.Path != nil {
			rt.path = *r.Path
		}
		out = append(out, rt)
	}
	return out, nil
}

// middleware accepts a list (Laravel 9+) or a newline-separated string (older).
func middleware(raw json.RawMessage) []string {
	var list []string
	if json.Unmarshal(raw, &list) == nil {
		return list
	}
	var s string
	if json.Unmarshal(raw, &s) == nil && s != "" {
		return strings.Split(strings.TrimSpace(s), "\n")
	}
	return []string{}
}

// Resolver finds the file and line of route actions in one project.
type Resolver struct {
	root     string
	prefixes []prefix // PSR-4, longest namespace first
	lines    map[string][]string
}

type prefix struct {
	ns   string // "App\"
	dirs []string
}

// NewResolver reads the project's PSR-4 autoload map: composer.json, then
// vendor/composer/autoload_psr4.php for packages.
func NewResolver(root string) *Resolver {
	r := &Resolver{root: root, lines: map[string][]string{}}
	seen := map[string]bool{}
	add := func(ns string, dirs []string) {
		if !seen[ns] {
			seen[ns] = true
			r.prefixes = append(r.prefixes, prefix{ns, dirs})
		}
	}
	var cj struct {
		Autoload struct {
			PSR4 map[string]json.RawMessage `json:"psr-4"`
		} `json:"autoload"`
		AutoloadDev struct {
			PSR4 map[string]json.RawMessage `json:"psr-4"`
		} `json:"autoload-dev"`
	}
	if data, err := os.ReadFile(filepath.Join(root, "composer.json")); err == nil && json.Unmarshal(data, &cj) == nil {
		for _, m := range []map[string]json.RawMessage{cj.Autoload.PSR4, cj.AutoloadDev.PSR4} {
			for ns, raw := range m {
				add(ns, stringOrList(raw))
			}
		}
	}
	for ns, dirs := range vendorPSR4(root) {
		add(ns, dirs)
	}
	sort.Slice(r.prefixes, func(i, j int) bool { return len(r.prefixes[i].ns) > len(r.prefixes[j].ns) })
	return r
}

func stringOrList(raw json.RawMessage) []string {
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return []string{s}
	}
	var list []string
	_ = json.Unmarshal(raw, &list)
	return list
}

var psr4Line = regexp.MustCompile(`^\s*'((?:[^'\\]|\\.)*)'\s*=>\s*array\((.*)\),?\s*$`)
var psr4Dir = regexp.MustCompile(`\$(vendorDir|baseDir)\s*\.\s*'([^']*)'`)

// vendorPSR4 reads Composer's generated map without running PHP.
func vendorPSR4(root string) map[string][]string {
	out := map[string][]string{}
	f, err := os.Open(filepath.Join(root, "vendor", "composer", "autoload_psr4.php"))
	if err != nil {
		return out
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		m := psr4Line.FindStringSubmatch(sc.Text())
		if m == nil {
			continue
		}
		ns := strings.ReplaceAll(m[1], `\\`, `\`)
		for _, d := range psr4Dir.FindAllStringSubmatch(m[2], -1) {
			dir := strings.TrimPrefix(d[2], "/")
			if d[1] == "vendorDir" {
				dir = "vendor/" + dir
			}
			out[ns] = append(out[ns], dir)
		}
	}
	return out
}

// Resolve fills File and Line of each route.
func (r *Resolver) Resolve(routes []Route) {
	for i := range routes {
		rt := &routes[i]
		if rt.path != "" {
			file, line := splitPathLine(rt.path)
			rt.File, rt.Line = filepath.ToSlash(file), line
			continue
		}
		if rt.Action == "" || rt.Action == "Closure" {
			continue
		}
		class, method, ok := strings.Cut(rt.Action, "@")
		if !ok {
			method = "__invoke"
		}
		file := r.classFile(class)
		if file == "" {
			continue
		}
		rt.File, rt.Line = file, r.methodLine(file, class, method)
	}
}

func splitPathLine(p string) (string, int) {
	i := strings.LastIndexByte(p, ':')
	if i <= 0 {
		return p, 1
	}
	n, err := strconv.Atoi(p[i+1:])
	if err != nil {
		return p, 1
	}
	return p[:i], n
}

// classFile maps a class to its root-relative file through PSR-4.
func (r *Resolver) classFile(class string) string {
	class = strings.TrimPrefix(class, `\`)
	for _, p := range r.prefixes {
		if !strings.HasPrefix(class, p.ns) {
			continue
		}
		rest := strings.ReplaceAll(strings.TrimPrefix(class, p.ns), `\`, "/") + ".php"
		for _, d := range p.dirs {
			rel := strings.Trim(filepath.ToSlash(filepath.Clean(filepath.Join(d, rest))), "/")
			if _, err := os.Stat(filepath.Join(r.root, filepath.FromSlash(rel))); err == nil {
				return rel
			}
		}
	}
	return ""
}

var classDecl = regexp.MustCompile(`^\s*(?:(?:final|abstract|readonly)\s+)*class\s+(\w+)`)

// methodLine finds "function method(" in the file; else the class line; else 1.
func (r *Resolver) methodLine(file, class, method string) int {
	lines, ok := r.lines[file]
	if !ok {
		data, err := os.ReadFile(filepath.Join(r.root, filepath.FromSlash(file)))
		if err == nil {
			lines = strings.Split(string(data), "\n")
		}
		r.lines[file] = lines
	}
	fn := regexp.MustCompile(`\bfunction\s+&?` + regexp.QuoteMeta(method) + `\s*\(`)
	classLine := 0
	short := class[strings.LastIndexByte(class, '\\')+1:]
	for i, l := range lines {
		if fn.MatchString(l) {
			return i + 1
		}
		if m := classDecl.FindStringSubmatch(l); m != nil && m[1] == short && classLine == 0 {
			classLine = i + 1
		}
	}
	return max(classLine, 1)
}
