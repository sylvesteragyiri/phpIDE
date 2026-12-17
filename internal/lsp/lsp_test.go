package lsp

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"phpide/internal/ipc"
	"phpide/internal/workspace"
)

// The test binary doubles as a stand-in language server when this is set.
const fakeEnv = "PHPIDE_FAKE_LSP"

func TestMain(m *testing.M) {
	if os.Getenv(fakeEnv) == "1" {
		runFakeServer()
		os.Exit(0)
	}
	os.Exit(m.Run())
}

// runFakeServer speaks just enough LSP on stdio: every line containing BAD is
// an error, WARN a warning; a change containing CRASH kills the server.
func runFakeServer() {
	conn, done := NewConn(os.Stdin, os.Stdout)
	var mu sync.Mutex
	cfgItems := -1
	publish := func(uri, text string) {
		diags := []map[string]any{}
		for i, line := range strings.Split(text, "\n") {
			for _, w := range []struct {
				word string
				sev  int
			}{{"BAD", 1}, {"WARN", 2}} {
				if c := strings.Index(line, w.word); c >= 0 {
					diags = append(diags, map[string]any{
						"range":    map[string]any{"start": map[string]int{"line": i, "character": c}, "end": map[string]int{"line": i, "character": c + len(w.word)}},
						"severity": w.sev, "source": "fake", "code": 42, "message": w.word + " found",
					})
				}
			}
		}
		_ = conn.Notify("textDocument/publishDiagnostics", map[string]any{"uri": uri, "diagnostics": diags})
	}
	type docParams struct {
		TextDocument struct {
			URI  string `json:"uri"`
			Text string `json:"text"`
		} `json:"textDocument"`
		ContentChanges []struct {
			Text string `json:"text"`
		} `json:"contentChanges"`
		Position Position `json:"position"`
	}
	conn.OnNotify = func(method string, params json.RawMessage) {
		var p docParams
		_ = json.Unmarshal(params, &p)
		switch method {
		case "initialized":
			go func() {
				var res []json.RawMessage
				err := conn.Call(context.Background(), "workspace/configuration", map[string]any{"items": []map[string]string{{"section": "php"}, {"section": "files"}}}, &res)
				mu.Lock()
				if err == nil {
					cfgItems = len(res)
				}
				mu.Unlock()
			}()
		case "textDocument/didOpen":
			publish(p.TextDocument.URI, p.TextDocument.Text)
		case "textDocument/didChange":
			text := p.ContentChanges[0].Text
			if strings.Contains(text, "CRASH") {
				os.Exit(3)
			}
			publish(p.TextDocument.URI, text)
		case "exit":
			os.Exit(0)
		}
	}
	conn.OnRequest = func(method string, params json.RawMessage) (any, error) {
		var p docParams
		_ = json.Unmarshal(params, &p)
		uri := p.TextDocument.URI
		at := func(line, ch int) map[string]any {
			return map[string]any{"start": map[string]int{"line": line, "character": ch}, "end": map[string]int{"line": line, "character": ch + 3}}
		}
		switch method {
		case "initialize":
			return map[string]any{"capabilities": map[string]any{"textDocumentSync": 1}}, nil
		case "shutdown":
			return nil, nil
		case "textDocument/completion":
			return map[string]any{"isIncomplete": false, "items": []map[string]any{
				{"label": "save", "kind": 2, "detail": "public function save(): bool", "documentation": map[string]string{"kind": "markdown", "value": "Saves the *model*."}},
				{"label": "$name", "kind": 6, "textEdit": map[string]any{"range": at(p.Position.Line, p.Position.Character-1), "newText": "$name"}},
			}}, nil
		case "textDocument/hover":
			mu.Lock()
			n := cfgItems
			mu.Unlock()
			return map[string]any{"contents": []any{map[string]string{"language": "php", "value": "class Flight"}, "cfg=" + string(rune('0'+n))}}, nil
		case "textDocument/definition":
			return []map[string]any{{"targetUri": uri, "targetRange": at(0, 0), "targetSelectionRange": at(2, 6)}}, nil
		case "textDocument/references":
			return []map[string]any{{"uri": uri, "range": at(2, 6)}, {"uri": FileURI(filepath.Join(filepath.Dir(os.Getenv("FAKE_ROOT")), "Other.php")), "range": at(9, 1)}}, nil
		case "textDocument/documentSymbol":
			return []map[string]any{{
				"name": "Flight", "kind": 5, "range": at(2, 0), "selectionRange": at(2, 6),
				"children": []map[string]any{{"name": "save", "kind": 6, "detail": "(): bool", "range": at(4, 4), "selectionRange": at(4, 20)}},
			}}, nil
		case "workspace/symbol":
			return []map[string]any{{"name": "Flight", "kind": 5, "containerName": "App\\Models",
				"location": map[string]any{"uri": FileURI(filepath.Join(os.Getenv("FAKE_ROOT"), "app", "Flight.php")), "range": at(2, 6)}}}, nil
		}
		return nil, &RPCError{Code: -32601, Message: "method not found: " + method}
	}
	<-done
}

type events struct {
	mu    sync.Mutex
	diags map[string][]Diagnostic
	stats []Status
}

func newHarness(t *testing.T) (*Service, *ipc.Runtime, *events, string) {
	t.Helper()
	root := t.TempDir()
	t.Setenv(fakeEnv, "1")
	t.Setenv("FAKE_ROOT", root)
	rt := ipc.NewRuntime()
	ev := &events{diags: map[string][]Diagnostic{}}
	rt.On(EventDiagnostics, func(d any) {
		fd := d.(FileDiagnostics)
		ev.mu.Lock()
		ev.diags[fd.Path] = fd.Items
		ev.mu.Unlock()
	})
	rt.On(EventStatus, func(d any) {
		ev.mu.Lock()
		ev.stats = append(ev.stats, *d.(*Status))
		ev.mu.Unlock()
	})
	s := New(rt)
	exe, _ := os.Executable()
	SetFinder(s, func() (Spec, bool) {
		return Spec{Name: "Fake", Source: "test", Argv: []string{exe, "-test.run=^$"}}, true
	})
	t.Cleanup(func() { rt.Shutdown(context.Background()) })
	return s, rt, ev, root
}

func waitFor(t *testing.T, what string, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func (ev *events) count(path string) int {
	ev.mu.Lock()
	defer ev.mu.Unlock()
	return len(ev.diags[path])
}

func TestServiceFlow(t *testing.T) {
	s, rt, ev, root := newHarness(t)
	rt.Emit(workspace.EventOpened, &workspace.Info{Root: root, Trusted: true})

	if err := s.DidOpen("app/Flight.php", "<?php\n\nclass Flight\nBAD\nWARN\n"); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "diagnostics", func() bool { return ev.count("app/Flight.php") == 2 })
	if st := s.Status(); !st.Running || st.Server != "Fake" {
		t.Fatalf("status %+v", st)
	}
	d := s.Diagnostics()
	if len(d) != 1 || d[0].Items[0].Severity != "error" || d[0].Items[1].Severity != "warning" ||
		d[0].Items[0].Line != 3 || d[0].Items[0].EndCharacter != 3 || d[0].Items[0].Code != "42" {
		t.Fatalf("diagnostics %+v", d)
	}
	abs := filepath.Join(root, "app", "Flight.php")
	if got := DiagnosticsFor(s, abs); len(got) != 2 {
		t.Fatalf("DiagnosticsFor %v", got)
	}
	if all := AllDiagnostics(s); len(all[abs]) != 2 {
		t.Fatalf("AllDiagnostics %v", all)
	}

	// changes are synced; fixing the problems clears them
	if err := s.DidChange("app/Flight.php", "<?php\nWARN\n"); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "changed diagnostics", func() bool { return ev.count("app/Flight.php") == 1 })
	_ = s.DidChange("app/Flight.php", "<?php\n")
	waitFor(t, "cleared diagnostics", func() bool { return ev.count("app/Flight.php") == 0 })
	if len(s.Diagnostics()) != 0 {
		t.Fatal("diagnostics not cleared")
	}

	items, err := s.Completion("app/Flight.php", 1, 2)
	if err != nil || len(items) != 2 || items[0].Kind != "method" || items[0].Doc != "Saves the *model*." ||
		items[0].Insert != "save" || items[1].Edit == nil || items[1].Edit.Range.Start.Character != 1 {
		t.Fatalf("completion %+v %v", items, err)
	}
	hover, err := s.Hover("app/Flight.php", 2, 7)
	if err != nil || hover != "```php\nclass Flight\n```\n\ncfg=2" {
		t.Fatalf("hover %q %v (cfg=2 means workspace/configuration was answered with 2 items)", hover, err)
	}
	defs, err := s.Definition("app/Flight.php", 5, 1)
	if err != nil || len(defs) != 1 || defs[0].Path != "app/Flight.php" || defs[0].Line != 2 || defs[0].Character != 6 {
		t.Fatalf("definition %+v %v", defs, err)
	}
	refs, err := s.References("app/Flight.php", 2, 6)
	if err != nil || len(refs) != 2 || refs[0].Path != "app/Flight.php" || !filepath.IsAbs(refs[1].Path) {
		t.Fatalf("references %+v %v", refs, err)
	}
	syms, err := s.DocumentSymbols("app/Flight.php")
	if err != nil || len(syms) != 2 || syms[0].Kind != "class" || syms[1].Name != "save" || syms[1].Depth != 1 ||
		syms[1].Container != "Flight" || syms[1].Line != 4 || syms[1].Character != 20 {
		t.Fatalf("symbols %+v %v", syms, err)
	}
	ws, err := s.WorkspaceSymbols("Fli")
	if err != nil || len(ws) != 1 || ws[0].Path != "app/Flight.php" || ws[0].Container != `App\Models` {
		t.Fatalf("workspace symbols %+v %v", ws, err)
	}

	// files the PHP server does not handle are ignored
	if err := s.DidOpen("resources/views/home.blade.php", "BAD"); err != nil {
		t.Fatal(err)
	}
	if out, err := s.Completion("README.md", 0, 0); err != nil || len(out) != 0 {
		t.Fatalf("non-php completion %v %v", out, err)
	}
	_ = s.DidSave("app/Flight.php")
	_ = s.DidClose("app/Flight.php")
}

func TestServiceRestartsAfterCrash(t *testing.T) {
	s, rt, ev, root := newHarness(t)
	rt.Emit(workspace.EventOpened, &workspace.Info{Root: root, Trusted: true})
	_ = s.DidOpen("a.php", "BAD")
	waitFor(t, "first diagnostics", func() bool { return ev.count("a.php") == 1 })
	_ = s.DidChange("a.php", "CRASH")
	waitFor(t, "a stop to be reported", func() bool {
		ev.mu.Lock()
		defer ev.mu.Unlock()
		for _, st := range ev.stats {
			if strings.Contains(st.Error, "stopped") {
				return true
			}
		}
		return false
	})
	// the restarted server gets the open file again (its last text was CRASH)
	waitFor(t, "restart", func() bool { st := s.Status(); return st.Running })
	_ = s.DidChange("a.php", "BAD\nBAD")
	waitFor(t, "diagnostics after restart", func() bool { return ev.count("a.php") == 2 })
}

func TestServiceNeedsTrust(t *testing.T) {
	s, rt, ev, root := newHarness(t)
	rt.Emit(workspace.EventOpened, &workspace.Info{Root: root, Trusted: false})
	if err := s.DidOpen("a.php", "BAD"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Hover("a.php", 0, 0); err != ErrUntrusted {
		t.Fatalf("hover in untrusted folder: %v", err)
	}
	if s.Status().Running {
		t.Fatal("server started in an untrusted folder")
	}
	// trusting the folder starts the server and opens the file that was waiting
	rt.Emit(workspace.EventTrustChanged, &workspace.Info{Root: root, Trusted: true})
	waitFor(t, "diagnostics after trust", func() bool { return ev.count("a.php") == 1 })
	// distrust stops it and clears the problems
	rt.Emit(workspace.EventTrustChanged, &workspace.Info{Root: root, Trusted: false})
	if s.Status().Running || len(s.Diagnostics()) != 0 || ev.count("a.php") != 0 {
		t.Fatal("distrust did not stop the server")
	}
}

func TestNoServer(t *testing.T) {
	s, rt, _, root := newHarness(t)
	SetFinder(s, func() (Spec, bool) { return Spec{}, false })
	rt.Emit(workspace.EventOpened, &workspace.Info{Root: root, Trusted: true})
	if s.Status().Found {
		t.Fatal("found a server")
	}
	if _, err := s.Hover("a.php", 0, 0); err == nil || !strings.Contains(err.Error(), PathEnv) {
		t.Fatalf("want install hint, got %v", err)
	}
}

func TestURIs(t *testing.T) {
	abs := filepath.Join(t.TempDir(), "dir with space", "Ünï.php")
	uri := FileURI(abs)
	if !strings.HasPrefix(uri, "file:///") || strings.Contains(uri, " ") {
		t.Fatalf("uri %q", uri)
	}
	if back := URIPath(uri); back != abs {
		t.Fatalf("round trip %q → %q → %q", abs, uri, back)
	}
	if URIPath("untitled:Untitled-1") != "" {
		t.Fatal("non-file uri")
	}
}

func TestSpecFor(t *testing.T) {
	if s := specFor("/x/phpactor.phar", "t"); s.Name != "Phpactor" || s.Argv[len(s.Argv)-1] != "language-server" || s.Argv[1] != "/x/phpactor.phar" {
		t.Fatalf("phar %+v", s)
	}
	if s := specFor("/x/intelephense", "t"); s.Name != "Intelephense" || s.Argv[len(s.Argv)-1] != "--stdio" {
		t.Fatalf("intelephense %+v", s)
	}
	if s := specFor("/x/my-server", "t"); s.Name != "my-server" || len(s.Argv) != 1 {
		t.Fatalf("other %+v", s)
	}
	if languageID("a.blade.php") != "" || languageID("A.PHP") != "php" || languageID("a.js") != "" {
		t.Fatal("languageID")
	}
}

func TestMarkupText(t *testing.T) {
	for in, want := range map[string]string{
		`"plain"`:                                  "plain",
		`{"kind":"markdown","value":"*x*"}`:        "*x*",
		`[{"language":"php","value":"f()"},"doc"]`: "```php\nf()\n```\n\ndoc",
		`null`: "",
	} {
		if got := markupText(json.RawMessage(in)); got != want {
			t.Errorf("markupText(%s) = %q, want %q", in, got, want)
		}
	}
}
