package claude

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math/rand/v2"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"
)

// The Claude Code CLI connects to an IDE the way it does to VS Code (CLD-003),
// as the VS Code extension 2.1.351 implements it (see docs/CLAUDE-CODE-IDE.md):
//
//   - the IDE serves MCP (JSON-RPC 2.0) over a WebSocket on 127.0.0.1, on a
//     port between 10000 and 65535;
//   - it writes <config>/ide/<port>.lock with its pid, workspace folders, name,
//     transport "ws" and a random auth token; <config> is $CLAUDE_CONFIG_DIR or ~/.claude;
//   - terminals it starts get CLAUDE_CODE_SSE_PORT=<port>, so a claude started
//     there connects to it, sending the token in x-claude-code-ide-authorization;
//   - the IDE sends "selection_changed" and "at_mentioned" notifications and
//     answers tool calls (openDiff, getDiagnostics, getOpenEditors, close_tab, …).

// AuthHeader carries the lock file's token.
const AuthHeader = "x-claude-code-ide-authorization"

// Tool is one MCP tool the IDE offers.
type Tool struct {
	Name        string                                                               `json:"name"`
	Description string                                                               `json:"description"`
	InputSchema map[string]any                                                       `json:"inputSchema"`
	Call        func(ctx context.Context, args json.RawMessage) (*ToolResult, error) `json:"-"`
}

// ToolResult is an MCP tool result.
type ToolResult struct {
	Content []TextContent `json:"content"`
	IsError bool          `json:"isError,omitempty"`
}

// TextContent is an MCP text content block.
type TextContent struct {
	Type string `json:"type"`
	Text string `json:"text"`
}

// Text builds a result from text blocks.
func Text(texts ...string) *ToolResult {
	r := &ToolResult{}
	for _, t := range texts {
		r.Content = append(r.Content, TextContent{Type: "text", Text: t})
	}
	return r
}

// LockFile is the discovery file the CLI reads.
type LockFile struct {
	PID              int      `json:"pid"`
	WorkspaceFolders []string `json:"workspaceFolders"`
	IDEName          string   `json:"ideName"`
	Transport        string   `json:"transport"`
	RunningInWindows bool     `json:"runningInWindows"`
	AuthToken        string   `json:"authToken"`
}

// IDEName is how phpIDE introduces itself to the CLI.
const IDEName = "phpIDE"

// Server is the IDE side of the connection.
type Server struct {
	version string
	tools   []Tool
	token   string
	port    int
	lock    string
	ln      net.Listener
	http    *http.Server
	onState func(connected bool, client string)

	mu      sync.Mutex
	conn    *peer
	folders []string
}

type peer struct {
	ws      *websocket.Conn
	writeMu sync.Mutex
	client  string

	mu      sync.Mutex
	cancels map[string]context.CancelFunc // running tool calls by request id
}

// ConfigDir is where the CLI keeps its settings and the ide/ folder.
func ConfigDir() string {
	if d := os.Getenv("CLAUDE_CONFIG_DIR"); d != "" {
		return d
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".claude")
}

// NewServer starts listening on a free loopback port and writes the lock file.
// onState reports connections (it may be nil).
func NewServer(version string, tools []Tool, onState func(connected bool, client string)) (*Server, error) {
	s := &Server{version: version, tools: tools, token: uuid.NewString(), onState: onState}
	var err error
	for range 50 {
		port := 10000 + rand.IntN(55536)
		if s.ln, err = net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port)); err == nil {
			s.port = port
			break
		}
	}
	if s.ln == nil {
		return nil, fmt.Errorf("no free port for the Claude Code connection: %w", err)
	}
	s.http = &http.Server{Handler: http.HandlerFunc(s.serveWS), ReadHeaderTimeout: 10 * time.Second}
	go func() { _ = s.http.Serve(s.ln) }()
	if err := s.writeLock(); err != nil {
		s.Close()
		return nil, err
	}
	return s, nil
}

// Port is the port terminals get in CLAUDE_CODE_SSE_PORT.
func (s *Server) Port() int { return s.port }

// Env is what a terminal needs so that claude started in it connects here.
func (s *Server) Env() []string {
	return []string{fmt.Sprintf("CLAUDE_CODE_SSE_PORT=%d", s.port), "ENABLE_IDE_INTEGRATION=true"}
}

// SetFolders updates the workspace folders in the lock file.
func (s *Server) SetFolders(folders []string) {
	s.mu.Lock()
	s.folders = folders
	s.mu.Unlock()
	if err := s.writeLock(); err != nil {
		log.Printf("claude: %v", err)
	}
}

func (s *Server) writeLock() error {
	s.mu.Lock()
	folders := append([]string{}, s.folders...)
	s.mu.Unlock()
	dir := filepath.Join(ConfigDir(), "ide")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	data, _ := json.Marshal(LockFile{
		PID:              os.Getpid(),
		WorkspaceFolders: folders,
		IDEName:          IDEName,
		Transport:        "ws",
		RunningInWindows: runtime.GOOS == "windows",
		AuthToken:        s.token,
	})
	s.lock = filepath.Join(dir, fmt.Sprintf("%d.lock", s.port))
	return os.WriteFile(s.lock, data, 0o600)
}

// Close stops the server and removes the lock file.
func (s *Server) Close() {
	if s.lock != "" {
		_ = os.Remove(s.lock)
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	_ = s.http.Shutdown(ctx)
	s.mu.Lock()
	c := s.conn
	s.mu.Unlock()
	if c != nil {
		_ = c.ws.Close()
	}
}

// Connected reports whether a CLI is connected, and its name and version.
func (s *Server) Connected() (bool, string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn == nil {
		return false, ""
	}
	return true, s.conn.client
}

var upgrader = websocket.Upgrader{
	// The CLI sends no Origin; a web page always does. Refusing those keeps
	// pages in any browser from talking to the IDE (the token is needed too).
	CheckOrigin: func(r *http.Request) bool { return r.Header.Get("Origin") == "" },
}

func (s *Server) serveWS(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get(AuthHeader) != s.token {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	ws, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	ws.SetReadLimit(64 << 20)
	p := &peer{ws: ws, cancels: map[string]context.CancelFunc{}}
	s.mu.Lock()
	old := s.conn
	s.conn = p // a newer session replaces the older one, as in VS Code
	s.mu.Unlock()
	if old != nil {
		_ = old.ws.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseNormalClosure, "a newer Claude Code session connected"), time.Now().Add(time.Second))
		_ = old.ws.Close()
	}
	s.state()
	s.readLoop(p)
	p.cancelAll()
	s.mu.Lock()
	if s.conn == p {
		s.conn = nil
	}
	s.mu.Unlock()
	s.state()
}

func (s *Server) state() {
	if s.onState != nil {
		ok, client := s.Connected()
		s.onState(ok, client)
	}
}

type message struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  json.RawMessage `json:"params,omitempty"`
	Result  any             `json:"result,omitempty"`
	Error   *rpcError       `json:"error,omitempty"`
}

type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

func (s *Server) readLoop(p *peer) {
	for {
		_, data, err := p.ws.ReadMessage()
		if err != nil {
			return
		}
		var m message
		if json.Unmarshal(data, &m) != nil {
			p.send(message{JSONRPC: "2.0", ID: json.RawMessage("null"), Error: &rpcError{-32700, "parse error"}})
			continue
		}
		if m.Method == "" {
			continue // a response; the IDE sends no requests
		}
		if len(m.ID) == 0 {
			s.notification(p, m)
			continue
		}
		s.request(p, m)
	}
}

func (s *Server) notification(p *peer, m message) {
	if m.Method == "notifications/cancelled" {
		var params struct {
			RequestID json.RawMessage `json:"requestId"`
		}
		if json.Unmarshal(m.Params, &params) == nil {
			p.cancel(string(params.RequestID))
		}
	}
	// notifications/initialized, ide_connected and others need no answer
}

func (s *Server) request(p *peer, m message) {
	reply := func(result any, err *rpcError) {
		p.send(message{JSONRPC: "2.0", ID: m.ID, Result: result, Error: err})
	}
	switch m.Method {
	case "initialize":
		var params struct {
			ProtocolVersion string `json:"protocolVersion"`
			ClientInfo      struct {
				Name    string `json:"name"`
				Version string `json:"version"`
			} `json:"clientInfo"`
		}
		_ = json.Unmarshal(m.Params, &params)
		version := params.ProtocolVersion
		if version == "" {
			version = "2025-06-18"
		}
		p.client = params.ClientInfo.Name + " " + params.ClientInfo.Version
		s.state()
		reply(map[string]any{
			"protocolVersion": version,
			"capabilities":    map[string]any{"tools": map[string]any{"listChanged": true}},
			"serverInfo":      map[string]any{"name": IDEName, "version": s.version},
		}, nil)
	case "ping":
		reply(map[string]any{}, nil)
	case "tools/list":
		reply(map[string]any{"tools": s.tools}, nil)
	case "resources/list":
		reply(map[string]any{"resources": []any{}}, nil)
	case "prompts/list":
		reply(map[string]any{"prompts": []any{}}, nil)
	case "tools/call":
		var params struct {
			Name      string          `json:"name"`
			Arguments json.RawMessage `json:"arguments"`
		}
		if err := json.Unmarshal(m.Params, &params); err != nil {
			reply(nil, &rpcError{-32602, "invalid params"})
			return
		}
		var tool *Tool
		for i := range s.tools {
			if s.tools[i].Name == params.Name {
				tool = &s.tools[i]
			}
		}
		if tool == nil {
			reply(nil, &rpcError{-32602, "unknown tool " + params.Name})
			return
		}
		ctx, cancel := context.WithCancel(context.Background())
		p.track(string(m.ID), cancel)
		// openDiff waits for the user: never block the read loop
		go func() {
			defer p.cancel(string(m.ID))
			res, err := tool.Call(ctx, params.Arguments)
			if err != nil {
				res = Text(err.Error())
				res.IsError = true
			}
			reply(res, nil)
		}()
	default:
		reply(nil, &rpcError{-32601, "method not found: " + m.Method})
	}
}

// Notify sends a notification ("selection_changed", "at_mentioned") to the
// connected CLI. It reports false when none is connected.
func (s *Server) Notify(method string, params any) bool {
	s.mu.Lock()
	p := s.conn
	s.mu.Unlock()
	if p == nil {
		return false
	}
	raw, _ := json.Marshal(params)
	return p.send(message{JSONRPC: "2.0", Method: method, Params: raw}) == nil
}

func (p *peer) send(m message) error {
	data, err := json.Marshal(m)
	if err != nil {
		return err
	}
	p.writeMu.Lock()
	defer p.writeMu.Unlock()
	_ = p.ws.SetWriteDeadline(time.Now().Add(10 * time.Second))
	return p.ws.WriteMessage(websocket.TextMessage, data)
}

func (p *peer) track(id string, cancel context.CancelFunc) {
	p.mu.Lock()
	p.cancels[id] = cancel
	p.mu.Unlock()
}

func (p *peer) cancel(id string) {
	p.mu.Lock()
	c := p.cancels[id]
	delete(p.cancels, id)
	p.mu.Unlock()
	if c != nil {
		c()
	}
}

func (p *peer) cancelAll() {
	p.mu.Lock()
	cs := p.cancels
	p.cancels = map[string]context.CancelFunc{}
	p.mu.Unlock()
	for _, c := range cs {
		c()
	}
}

// ErrNoFolder is returned by tools that need an open folder.
var ErrNoFolder = errors.New("no folder is open in phpIDE")
