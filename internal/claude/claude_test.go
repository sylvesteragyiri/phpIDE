package claude

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"phpide/internal/ipc"
	"phpide/internal/lsp"
	"phpide/internal/terminal"
	"phpide/internal/workspace"
)

type fakeResolver struct{ root string }

func (f fakeResolver) Resolve(string) (string, error) { return f.root, nil }

// client plays the CLI's side of the connection.
type client struct {
	t    *testing.T
	ws   *websocket.Conn
	next int
	in   chan message
	kept []message // received but not waited for yet
}

func setup(t *testing.T) (*Service, *ipc.Runtime, string, LockFile) {
	t.Helper()
	findCLI = func() CLI { return CLI{} }
	t.Setenv("CLAUDE_CONFIG_DIR", t.TempDir())
	root := t.TempDir()
	rt := ipc.NewRuntime()
	term := terminal.New(rt, fakeResolver{root})
	s := New(rt, term, "test")
	t.Cleanup(func() { rt.Shutdown(context.Background()) })
	rt.Emit(workspace.EventOpened, &workspace.Info{Root: root})
	data, err := os.ReadFile(filepath.Join(ConfigDir(), "ide", fmt.Sprintf("%d.lock", s.Status().Port)))
	if err != nil {
		t.Fatal(err)
	}
	var lock LockFile
	if err := json.Unmarshal(data, &lock); err != nil {
		t.Fatal(err)
	}
	return s, rt, root, lock
}

func dial(t *testing.T, port int, header http.Header) (*client, *http.Response, error) {
	ws, resp, err := websocket.DefaultDialer.Dial(fmt.Sprintf("ws://127.0.0.1:%d", port), header)
	if err != nil {
		return nil, resp, err
	}
	c := &client{t: t, ws: ws, in: make(chan message, 50)}
	go func() {
		for {
			var m message
			if ws.ReadJSON(&m) != nil {
				close(c.in)
				return
			}
			c.in <- m
		}
	}()
	t.Cleanup(func() { ws.Close() })
	return c, resp, nil
}

func (c *client) call(method string, params any) int {
	c.next++
	raw, _ := json.Marshal(params)
	if err := c.ws.WriteJSON(message{JSONRPC: "2.0", ID: json.RawMessage(fmt.Sprint(c.next)), Method: method, Params: raw}); err != nil {
		c.t.Fatal(err)
	}
	return c.next
}

// wait returns the next message matching ok.
func (c *client) wait(what string, ok func(message) bool) message {
	c.t.Helper()
	for i, m := range c.kept {
		if ok(m) {
			c.kept = append(c.kept[:i], c.kept[i+1:]...)
			return m
		}
	}
	timeout := time.After(5 * time.Second)
	for {
		select {
		case m, open := <-c.in:
			if !open {
				c.t.Fatalf("connection closed waiting for %s", what)
			}
			if ok(m) {
				return m
			}
			c.kept = append(c.kept, m)
		case <-timeout:
			c.t.Fatalf("timed out waiting for %s", what)
		}
	}
}

func (c *client) result(id int) map[string]any {
	c.t.Helper()
	m := c.wait(fmt.Sprintf("response %d", id), func(m message) bool { return string(m.ID) == fmt.Sprint(id) })
	if m.Error != nil {
		c.t.Fatalf("error %+v", m.Error)
	}
	data, _ := json.Marshal(m.Result)
	var out map[string]any
	_ = json.Unmarshal(data, &out)
	return out
}

func texts(r map[string]any) []string {
	var out []string
	for _, c := range r["content"].([]any) {
		out = append(out, c.(map[string]any)["text"].(string))
	}
	return out
}

func TestLockFileAndAuth(t *testing.T) {
	s, _, root, lock := setup(t)
	if lock.PID != os.Getpid() || lock.IDEName != IDEName || lock.Transport != "ws" || len(lock.AuthToken) != 36 ||
		len(lock.WorkspaceFolders) != 1 || lock.WorkspaceFolders[0] != root {
		t.Fatalf("lock %+v", lock)
	}
	if _, resp, err := dial(t, s.Status().Port, http.Header{AuthHeader: {"wrong"}}); err == nil || resp.StatusCode != http.StatusUnauthorized {
		t.Fatal("wrong token accepted")
	}
	// a web page cannot connect, even with the token
	if _, _, err := dial(t, s.Status().Port, http.Header{AuthHeader: {lock.AuthToken}, "Origin": {"https://example.com"}}); err == nil {
		t.Fatal("browser origin accepted")
	}
	env := strings.Join(s.server.Env(), " ")
	if !strings.Contains(env, fmt.Sprintf("CLAUDE_CODE_SSE_PORT=%d", s.Status().Port)) {
		t.Fatal(env)
	}
}

func TestSessionToolsAndSelection(t *testing.T) {
	s, rt, root, lock := setup(t)
	statuses := make(chan *Status, 20)
	rt.On(EventStatus, func(d any) { statuses <- d.(*Status) })
	c, _, err := dial(t, s.Status().Port, http.Header{AuthHeader: {lock.AuthToken}})
	if err != nil {
		t.Fatal(err)
	}
	init := c.result(c.call("initialize", map[string]any{"protocolVersion": "2025-06-18", "clientInfo": map[string]any{"name": "claude-code", "version": "9.9.9"}}))
	if init["protocolVersion"] != "2025-06-18" || init["serverInfo"].(map[string]any)["name"] != IDEName {
		t.Fatalf("initialize %v", init)
	}
	if st := s.Status(); !st.Connected || st.Client != "claude-code 9.9.9" {
		t.Fatalf("status %+v", st)
	}
	tools := c.result(c.call("tools/list", nil))["tools"].([]any)
	names := map[string]bool{}
	for _, tl := range tools {
		names[tl.(map[string]any)["name"].(string)] = true
	}
	for _, want := range []string{"openDiff", "getDiagnostics", "getOpenEditors", "close_tab", "closeAllDiffTabs"} {
		if !names[want] {
			t.Errorf("tool %s missing", want)
		}
	}

	s.ReportEditors(EditorState{
		Tabs:      []EditorTab{{Path: "app/A.php", Active: true, Dirty: true}},
		Selection: &Selection{Path: "app/A.php", Text: "foo", Start: Position{2, 4}, End: Position{2, 7}},
	})
	n := c.wait("selection_changed", func(m message) bool {
		return m.Method == "selection_changed" && strings.Contains(string(m.Params), `"foo"`)
	})
	var sel struct {
		Text      string `json:"text"`
		FilePath  string `json:"filePath"`
		FileURL   string `json:"fileUrl"`
		Selection struct {
			Start   Position `json:"start"`
			IsEmpty bool     `json:"isEmpty"`
		} `json:"selection"`
	}
	_ = json.Unmarshal(n.Params, &sel)
	if sel.Text != "foo" || sel.FilePath != filepath.Join(root, "app", "A.php") || !strings.HasPrefix(sel.FileURL, "file:///") ||
		sel.Selection.Start != (Position{2, 4}) || sel.Selection.IsEmpty {
		t.Fatalf("selection %s", n.Params)
	}
	editors := texts(c.result(c.call("tools/call", map[string]any{"name": "getOpenEditors", "arguments": map[string]any{}})))
	if !strings.Contains(editors[0], `"isActive":true`) || !strings.Contains(editors[0], `"isDirty":true`) {
		t.Fatalf("editors %v", editors)
	}
	// getDiagnostics: none without a language server, then the server's problems
	diagCall := func(uri string) string {
		args := map[string]any{}
		if uri != "" {
			args["uri"] = uri
		}
		return texts(c.result(c.call("tools/call", map[string]any{"name": "getDiagnostics", "arguments": args})))[0]
	}
	if got := diagCall(""); got != "[]" {
		t.Fatalf("diagnostics without a server %s", got)
	}
	aPath, bPath := filepath.Join(root, "app", "A.php"), filepath.Join(root, "app", "B.php")
	SetDiagnostics(s, func() map[string][]lsp.Diagnostic {
		return map[string][]lsp.Diagnostic{
			aPath: {{Line: 3, Character: 1, EndLine: 3, EndCharacter: 4, Severity: "warning", Message: "Unused", Source: "phpactor", Code: "x1"}},
			bPath: {{Severity: "error", Message: "Syntax"}},
		}
	})
	var files []struct {
		URI         string `json:"uri"`
		Diagnostics []struct {
			Message  string `json:"message"`
			Severity string `json:"severity"`
			Range    struct {
				Start, End Position
			} `json:"range"`
			Source string `json:"source"`
		} `json:"diagnostics"`
	}
	_ = json.Unmarshal([]byte(diagCall("")), &files)
	if len(files) != 2 || files[0].URI != fileURL(aPath) || files[0].Diagnostics[0].Severity != "Warning" ||
		files[0].Diagnostics[0].Range.End != (Position{3, 4}) || files[1].Diagnostics[0].Severity != "Error" {
		t.Fatalf("all diagnostics %+v", files)
	}
	_ = json.Unmarshal([]byte(diagCall(fileURL(bPath))), &files)
	if len(files) != 1 || files[0].Diagnostics[0].Message != "Syntax" {
		t.Fatalf("one file's diagnostics %+v", files)
	}
	if got := diagCall(fileURL(filepath.Join(root, "none.php"))); got != "[]" {
		t.Fatalf("clean file %s", got)
	}

	if err := s.Mention("app/A.php", 1, 3); err != nil {
		t.Fatal(err)
	}
	c.wait("at_mentioned", func(m message) bool {
		return m.Method == "at_mentioned" && strings.Contains(string(m.Params), `"lineStart":1`)
	})
	if r := c.result(c.call("ping", nil)); r == nil {
		t.Fatal("ping")
	}
	c.next++
	_ = c.ws.WriteJSON(message{JSONRPC: "2.0", ID: json.RawMessage(fmt.Sprint(c.next)), Method: "nope"})
	if m := c.wait("error", func(m message) bool { return string(m.ID) == fmt.Sprint(c.next) }); m.Error == nil || m.Error.Code != -32601 {
		t.Fatalf("unknown method %+v", m)
	}
}

func TestOpenDiffAcceptRejectCancel(t *testing.T) {
	s, rt, root, lock := setup(t)
	diffs := make(chan *Diff, 5)
	closed := make(chan string, 5)
	rt.On(EventOpenDiff, func(d any) { diffs <- d.(*Diff) })
	rt.On(EventCloseDiff, func(d any) { closed <- d.(map[string]string)["id"] })
	target := filepath.Join(root, "app", "A.php")
	_ = os.MkdirAll(filepath.Dir(target), 0o755)
	_ = os.WriteFile(target, []byte("<?php // old\n"), 0o644)

	c, _, err := dial(t, s.Status().Port, http.Header{AuthHeader: {lock.AuthToken}})
	if err != nil {
		t.Fatal(err)
	}
	c.result(c.call("initialize", map[string]any{}))
	open := func(tab string) (int, *Diff) {
		id := c.call("tools/call", map[string]any{"name": "openDiff", "arguments": map[string]any{
			"old_file_path": target, "new_file_path": target, "new_file_contents": "<?php // new\n", "tab_name": tab,
		}})
		select {
		case d := <-diffs:
			return id, d
		case <-time.After(5 * time.Second):
			t.Fatal("no openDiff event")
			return 0, nil
		}
	}

	// accept, with the user's own change to the proposal
	id, d := open("✻ [Claude Code] A.php")
	if d.Rel != "app/A.php" || d.Original != "<?php // old\n" || d.Proposed != "<?php // new\n" || d.IsNew {
		t.Fatalf("diff %+v", d)
	}
	_ = s.ResolveDiff(d.ID, true, "<?php // new, edited\n")
	if got := texts(c.result(id)); got[0] != "FILE_SAVED" || got[1] != "<?php // new, edited\n" {
		t.Fatalf("accept %v", got)
	}

	// reject
	id, d = open("tab2")
	_ = s.ResolveDiff(d.ID, false, "")
	if got := texts(c.result(id)); got[0] != "DIFF_REJECTED" || got[1] != "tab2" {
		t.Fatalf("reject %v", got)
	}

	// close_tab from the CLI rejects and closes it in the UI
	id, d = open("tab3")
	if got := texts(c.result(c.call("tools/call", map[string]any{"name": "close_tab", "arguments": map[string]any{"tab_name": "tab3"}}))); got[0] != "TAB_CLOSED" {
		t.Fatal(got)
	}
	if got := texts(c.result(id)); got[0] != "DIFF_REJECTED" || <-closed != d.ID {
		t.Fatalf("close_tab %v", got)
	}

	// the CLI cancels the call (the user interrupted Claude)
	id, d = open("tab4")
	_ = c.ws.WriteJSON(message{JSONRPC: "2.0", Method: "notifications/cancelled", Params: json.RawMessage(fmt.Sprintf(`{"requestId":%d}`, id))})
	if got := texts(c.result(id)); got[0] != "DIFF_REJECTED" || <-closed != d.ID {
		t.Fatalf("cancel %v", got)
	}
	if err := s.ResolveDiff(d.ID, true, ""); err == nil {
		t.Fatal("answered a closed diff")
	}
}

func TestNewSessionReplacesOld(t *testing.T) {
	s, _, _, lock := setup(t)
	h := http.Header{AuthHeader: {lock.AuthToken}}
	a, _, _ := dial(t, s.Status().Port, h)
	a.result(a.call("initialize", map[string]any{"clientInfo": map[string]any{"name": "a"}}))
	b, _, _ := dial(t, s.Status().Port, h)
	b.result(b.call("initialize", map[string]any{"clientInfo": map[string]any{"name": "b"}}))
	select {
	case _, open := <-a.in:
		for open {
			_, open = <-a.in
		}
	case <-time.After(3 * time.Second):
		t.Fatal("old session not closed")
	}
	if st := s.Status(); !st.Connected || !strings.HasPrefix(st.Client, "b") {
		t.Fatalf("%+v", st)
	}
}

func TestFindHelpers(t *testing.T) {
	if !newerVersion("anthropic.claude-code-2.1.351-win32-x64", "anthropic.claude-code-2.1.348-win32-x64") ||
		newerVersion("anthropic.claude-code-2.0.9-x", "anthropic.claude-code-2.1.0-x") {
		t.Fatal("version order")
	}
	if fileURL(`C:\proj\a b.php`) != "file:///C:/proj/a%20b.php" && fileURL("/proj/a b.php") != "file:///proj/a%20b.php" {
		t.Fatal(fileURL(`C:\proj\a b.php`))
	}
}
