package lsp

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	lrt "phpide/internal/laravel/runtime"
)

// Protocol types (the parts phpIDE uses). Positions are 0-based, characters
// in UTF-16 code units, which is also how the UI counts.
type Position struct {
	Line      int `json:"line"`
	Character int `json:"character"`
}

type Range struct {
	Start Position `json:"start"`
	End   Position `json:"end"`
}

type protoLocation struct {
	URI   string `json:"uri"`
	Range Range  `json:"range"`
	// LocationLink fields
	TargetURI            string `json:"targetUri"`
	TargetSelectionRange *Range `json:"targetSelectionRange"`
}

type protoDiagnostic struct {
	Range    Range           `json:"range"`
	Severity int             `json:"severity"`
	Code     json.RawMessage `json:"code"`
	Source   string          `json:"source"`
	Message  string          `json:"message"`
}

// Spec says how to start a language server.
type Spec struct {
	Name   string   `json:"name"`   // "Phpactor", "Intelephense"
	Source string   `json:"source"` // where it was found
	Argv   []string `json:"-"`
}

// Client is one running language server for one folder.
type Client struct {
	spec  Spec
	root  string
	cmd   *exec.Cmd
	conn  *Conn
	done  <-chan struct{}
	stdin io.Closer

	mu      sync.Mutex
	stderr  bytes.Buffer // the last part of the server's stderr, for error messages
	closing bool
}

// FileURI turns an absolute path into a file URI.
func FileURI(abs string) string {
	p := filepath.ToSlash(abs)
	if !strings.HasPrefix(p, "/") {
		p = "/" + p // C:/x → /C:/x
	}
	return (&url.URL{Scheme: "file", Path: p}).String()
}

// URIPath turns a file URI into an absolute path ("" for other schemes).
func URIPath(uri string) string {
	u, err := url.Parse(uri)
	if err != nil || u.Scheme != "file" {
		return ""
	}
	p := u.Path
	if runtime.GOOS == "windows" {
		p = strings.TrimPrefix(p, "/")
		if u.Host != "" { // UNC: file://server/share/x
			p = "//" + u.Host + "/" + p
		}
	}
	return filepath.FromSlash(p)
}

type tailWriter struct{ c *Client }

func (t tailWriter) Write(b []byte) (int, error) {
	t.c.mu.Lock()
	defer t.c.mu.Unlock()
	t.c.stderr.Write(b)
	if n := t.c.stderr.Len(); n > 8<<10 {
		rest := append([]byte(nil), t.c.stderr.Bytes()[n-4<<10:]...)
		t.c.stderr.Reset()
		t.c.stderr.Write(rest)
	}
	return len(b), nil
}

// StartClient starts the server in root and initializes it. onNotify receives
// the server's notifications (diagnostics, messages).
func StartClient(ctx context.Context, spec Spec, root string, onNotify func(method string, params json.RawMessage)) (*Client, error) {
	c := &Client{spec: spec, root: root}
	cmd := lrt.Command(context.Background(), root, spec.Argv)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	cmd.Stderr = tailWriter{c}
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	c.cmd, c.stdin = cmd, stdin
	c.conn, c.done = NewConn(stdout, stdin)
	c.conn.OnNotify = onNotify
	c.conn.OnRequest = c.answer
	go func() { _ = cmd.Wait() }()

	rootURI := FileURI(root)
	init := map[string]any{
		"processId":  os.Getpid(),
		"clientInfo": map[string]any{"name": "phpIDE"},
		"rootUri":    rootURI,
		"rootPath":   root,
		"workspaceFolders": []map[string]any{
			{"uri": rootURI, "name": filepath.Base(root)},
		},
		"capabilities": map[string]any{
			"general": map[string]any{"positionEncodings": []string{"utf-16"}},
			"workspace": map[string]any{
				"workspaceFolders": true,
				"configuration":    true,
				"symbol":           map[string]any{},
			},
			"textDocument": map[string]any{
				"synchronization": map[string]any{"didSave": true, "dynamicRegistration": false},
				"completion": map[string]any{
					"completionItem": map[string]any{"snippetSupport": false, "documentationFormat": []string{"markdown", "plaintext"}},
				},
				"hover":              map[string]any{"contentFormat": []string{"markdown", "plaintext"}},
				"definition":         map[string]any{"linkSupport": true},
				"references":         map[string]any{},
				"documentSymbol":     map[string]any{"hierarchicalDocumentSymbolSupport": true},
				"publishDiagnostics": map[string]any{"relatedInformation": false},
			},
			"window": map[string]any{"workDoneProgress": false},
		},
	}
	ictx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	if err := c.conn.Call(ictx, "initialize", init, nil); err != nil {
		c.Close()
		return nil, c.explain(err)
	}
	if err := c.conn.Notify("initialized", map[string]any{}); err != nil {
		c.Close()
		return nil, c.explain(err)
	}
	return c, nil
}

// explain adds the server's last error output to err.
func (c *Client) explain(err error) error {
	c.mu.Lock()
	tail := strings.TrimSpace(c.stderr.String())
	c.mu.Unlock()
	if tail == "" {
		return err
	}
	if i := strings.LastIndex(tail[:max(0, len(tail)-1)], "\n"); i >= 0 && len(tail)-i > 300 {
		tail = tail[i+1:]
	}
	if len(tail) > 600 {
		tail = tail[len(tail)-600:]
	}
	return errors.New(err.Error() + ": " + tail)
}

// answer replies to the server's requests with "nothing configured".
func (c *Client) answer(method string, params json.RawMessage) (any, error) {
	switch method {
	case "workspace/configuration":
		var p struct {
			Items []json.RawMessage `json:"items"`
		}
		_ = json.Unmarshal(params, &p)
		return make([]any, len(p.Items)), nil
	case "workspace/workspaceFolders":
		return []map[string]any{{"uri": FileURI(c.root), "name": filepath.Base(c.root)}}, nil
	case "workspace/applyEdit":
		return map[string]any{"applied": false, "failureReason": "phpIDE does not apply server edits yet"}, nil
	default: // client/registerCapability, window/workDoneProgress/create, window/showMessageRequest, …
		return nil, nil
	}
}

// Done is closed when the server's output ends (it exited or crashed).
func (c *Client) Done() <-chan struct{} { return c.done }

// Close shuts the server down, politely first.
func (c *Client) Close() {
	c.mu.Lock()
	if c.closing {
		c.mu.Unlock()
		return
	}
	c.closing = true
	c.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if c.conn.Call(ctx, "shutdown", nil, nil) == nil {
		_ = c.conn.Notify("exit", nil)
	}
	_ = c.stdin.Close()
	select {
	case <-c.done:
	case <-time.After(2 * time.Second):
	}
	if c.cmd.Process != nil && c.cmd.ProcessState == nil {
		_ = c.cmd.Process.Kill()
	}
}

func textDoc(uri string) map[string]any { return map[string]any{"uri": uri} }

func (c *Client) didOpen(uri, lang string, version int, text string) error {
	return c.conn.Notify("textDocument/didOpen", map[string]any{
		"textDocument": map[string]any{"uri": uri, "languageId": lang, "version": version, "text": text},
	})
}

func (c *Client) didChange(uri string, version int, text string) error {
	return c.conn.Notify("textDocument/didChange", map[string]any{
		"textDocument":   map[string]any{"uri": uri, "version": version},
		"contentChanges": []map[string]any{{"text": text}},
	})
}

func (c *Client) didClose(uri string) error {
	return c.conn.Notify("textDocument/didClose", map[string]any{"textDocument": textDoc(uri)})
}

func (c *Client) didSave(uri string) error {
	return c.conn.Notify("textDocument/didSave", map[string]any{"textDocument": textDoc(uri)})
}

func posParams(uri string, pos Position) map[string]any {
	return map[string]any{"textDocument": textDoc(uri), "position": pos}
}

// rawCall returns the raw result of a request.
func (c *Client) rawCall(ctx context.Context, method string, params any) (json.RawMessage, error) {
	var raw json.RawMessage
	err := c.conn.Call(ctx, method, params, &raw)
	return raw, err
}
