// Package claude integrates the Claude Code CLI (CLD-001–CLD-005): finding it,
// running it in a terminal, and the IDE connection it uses for the current
// file, the selection and diff review. Exported methods of Service are bound to the UI.
package claude

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"github.com/google/uuid"

	"phpide/internal/ipc"
	"phpide/internal/lsp"
	"phpide/internal/terminal"
	"phpide/internal/workspace"
)

// Events emitted to the UI.
const (
	EventStatus    = "claude:status"    // *Status
	EventOpenDiff  = "claude:openDiff"  // Diff: show a proposed edit
	EventCloseDiff = "claude:closeDiff" // {id}: the diff was answered elsewhere or abandoned
	EventOpenFile  = "claude:openFile"  // {path, line}
)

// Status is what the Claude panel and status bar show.
type Status struct {
	CLI       CLI    `json:"cli"`
	Detecting bool   `json:"detecting"`
	Port      int    `json:"port"`      // 0 when the IDE connection could not start
	Connected bool   `json:"connected"` // a claude session is connected to phpIDE
	Client    string `json:"client"`    // e.g. "claude-code 2.1.351"
	Error     string `json:"error"`     // why the IDE connection is unavailable
}

// Diff is an edit Claude proposes (CLD-004).
type Diff struct {
	ID       string `json:"id"`
	TabName  string `json:"tabName"`
	Path     string `json:"path"` // absolute
	Rel      string `json:"rel"`  // root-relative, "" outside the folder
	Original string `json:"original"`
	Proposed string `json:"proposed"`
	IsNew    bool   `json:"isNew"` // the file does not exist yet
}

// EditorTab and Selection are reported by the UI.
type EditorTab struct {
	Path   string `json:"path"` // root-relative
	Active bool   `json:"active"`
	Dirty  bool   `json:"dirty"`
}

// Position is 0-based, as in the IDE protocol.
type Position struct {
	Line      int `json:"line"`
	Character int `json:"character"`
}

// Selection is the active editor's selection.
type Selection struct {
	Path  string   `json:"path"` // root-relative
	Text  string   `json:"text"`
	Start Position `json:"start"`
	End   Position `json:"end"`
}

// EditorState is the UI's open tabs and selection.
type EditorState struct {
	Tabs      []EditorTab `json:"tabs"`
	Selection *Selection  `json:"selection"`
}

// findCLI is Find; tests replace it so they never run a real claude.
var findCLI = Find

type answer struct {
	accepted bool
	contents string
}

// Service is the Claude Code integration.
type Service struct {
	rt      *ipc.Runtime
	term    *terminal.Service
	version string

	mu        sync.Mutex
	status    Status
	server    *Server
	root      string
	editors   EditorState
	lastSent  string // last selection_changed payload, to skip repeats
	diffs     map[string]*Diff
	answers   map[string]chan answer
	detecting bool
	diagnose  func() map[string][]lsp.Diagnostic
}

// SetDiagnostics gives Claude's getDiagnostics tool the language server's
// problems, by absolute path. A function, so the UI cannot call it.
func SetDiagnostics(s *Service, fn func() map[string][]lsp.Diagnostic) {
	s.mu.Lock()
	s.diagnose = fn
	s.mu.Unlock()
}

// New starts the IDE connection server and looks for the CLI in the background.
func New(rt *ipc.Runtime, term *terminal.Service, version string) *Service {
	s := &Service{rt: rt, term: term, version: version, diffs: map[string]*Diff{}, answers: map[string]chan answer{}}
	server, err := NewServer(version, s.tools(), func(connected bool, client string) {
		s.mu.Lock()
		s.status.Connected, s.status.Client = connected, client
		s.mu.Unlock()
		if connected {
			s.sendSelection(true)
		}
		s.emit()
	})
	if err != nil {
		log.Printf("claude: %v", err)
		s.status.Error = err.Error()
	} else {
		s.server = server
		s.status.Port = server.Port()
		rt.OnShutdown(server.Close)
		// every terminal can run claude connected to phpIDE, as in VS Code
		terminal.SetEnv(term, server.Env)
	}
	rt.On(workspace.EventOpened, func(d any) {
		if info, ok := d.(*workspace.Info); ok && info != nil {
			s.mu.Lock()
			s.root = info.Root
			s.mu.Unlock()
			if s.server != nil {
				s.server.SetFolders([]string{info.Root})
			}
		}
	})
	go s.detect()
	return s
}

func (s *Service) detect() {
	s.mu.Lock()
	if s.detecting {
		s.mu.Unlock()
		return
	}
	s.detecting, s.status.Detecting = true, true
	s.mu.Unlock()
	s.emit()
	cli := findCLI()
	s.mu.Lock()
	s.status.CLI, s.status.Detecting, s.detecting = cli, false, false
	s.mu.Unlock()
	s.emit()
}

func (s *Service) emit() { s.rt.Emit(EventStatus, s.Status()) }

// Status returns the CLI and connection state.
func (s *Service) Status() *Status {
	s.mu.Lock()
	defer s.mu.Unlock()
	st := s.status
	return &st
}

// Detect looks for the CLI again (after the user installed it).
func (s *Service) Detect() *Status {
	s.detect()
	return s.Status()
}

// Start runs claude in a new terminal in the open folder (CLD-002).
func (s *Service) Start(cols, rows int) (*terminal.StartInfo, error) {
	s.mu.Lock()
	cli, root := s.status.CLI, s.root
	s.mu.Unlock()
	if !cli.Found {
		return nil, errors.New("the Claude Code CLI was not found")
	}
	if root == "" {
		root, _ = os.UserHomeDir()
	}
	info, err := terminal.Launch(s.term, terminal.Spec{Argv: cli.Argv, Dir: root}, cols, rows)
	if err != nil {
		return nil, err
	}
	info.Shell = "claude"
	return info, nil
}

// ReportEditors receives the UI's tabs and selection; selection changes go to
// the connected CLI, so Claude knows what the user is looking at.
func (s *Service) ReportEditors(state EditorState) {
	s.mu.Lock()
	s.editors = state
	s.mu.Unlock()
	s.sendSelection(false)
}

func (s *Service) abs(rel string) string {
	s.mu.Lock()
	root := s.root
	s.mu.Unlock()
	if rel == "" || filepath.IsAbs(rel) {
		return rel
	}
	return filepath.Join(root, filepath.FromSlash(rel))
}

func fileURL(abs string) string {
	p := filepath.ToSlash(abs)
	if !strings.HasPrefix(p, "/") {
		p = "/" + p // C:/x → /C:/x
	}
	return (&url.URL{Scheme: "file", Path: p}).String()
}

// selectionPayload is the "selection_changed" notification's params.
func (s *Service) selectionPayload() map[string]any {
	s.mu.Lock()
	sel := s.editors.Selection
	s.mu.Unlock()
	if sel == nil {
		return map[string]any{"text": "", "filePath": "", "fileUrl": "", "selection": map[string]any{
			"start": Position{}, "end": Position{}, "isEmpty": true,
		}}
	}
	abs := s.abs(sel.Path)
	return map[string]any{
		"text":     sel.Text,
		"filePath": abs,
		"fileUrl":  fileURL(abs),
		"selection": map[string]any{
			"start":   sel.Start,
			"end":     sel.End,
			"isEmpty": sel.Start == sel.End,
		},
	}
}

func (s *Service) sendSelection(force bool) {
	if s.server == nil {
		return
	}
	payload := s.selectionPayload()
	data, _ := json.Marshal(payload)
	s.mu.Lock()
	same := string(data) == s.lastSent
	s.mu.Unlock()
	if same && !force {
		return
	}
	if s.server.Notify("selection_changed", payload) {
		s.mu.Lock()
		s.lastSent = string(data)
		s.mu.Unlock()
	}
}

// Mention adds a file (and 0-based lines; -1 for none) to Claude's prompt ("at_mentioned").
func (s *Service) Mention(path string, lineStart, lineEnd int) error {
	if s.server == nil {
		return errors.New("the Claude Code connection is not available")
	}
	params := map[string]any{"filePath": s.abs(path)}
	if lineStart >= 0 {
		params["lineStart"], params["lineEnd"] = lineStart, lineEnd
	}
	if !s.server.Notify("at_mentioned", params) {
		return errors.New("no Claude Code session is connected: start one in the Claude panel")
	}
	return nil
}

// ResolveDiff answers a proposed edit: accepted with the (possibly edited)
// contents, or rejected.
func (s *Service) ResolveDiff(id string, accepted bool, contents string) error {
	s.mu.Lock()
	ch := s.answers[id]
	s.mu.Unlock()
	if ch == nil {
		return fmt.Errorf("diff %s is no longer open", id)
	}
	select {
	case ch <- answer{accepted, contents}:
	default:
	}
	return nil
}

// openDiff shows a proposed edit and waits for the user (CLD-004). Claude
// writes the file itself after FILE_SAVED.
func (s *Service) openDiff(ctx context.Context, args json.RawMessage) (*ToolResult, error) {
	var a struct {
		OldPath  string `json:"old_file_path"`
		NewPath  string `json:"new_file_path"`
		Contents string `json:"new_file_contents"`
		TabName  string `json:"tab_name"`
	}
	if err := json.Unmarshal(args, &a); err != nil {
		return nil, err
	}
	if a.NewPath == "" {
		a.NewPath = a.OldPath
	}
	if a.TabName == "" {
		a.TabName = filepath.Base(a.NewPath)
	}
	d := &Diff{ID: uuid.NewString(), TabName: a.TabName, Path: a.NewPath, Proposed: a.Contents}
	if data, err := os.ReadFile(a.OldPath); err == nil {
		d.Original = string(data)
	} else {
		d.IsNew = true
	}
	s.mu.Lock()
	if rel, err := filepath.Rel(s.root, a.NewPath); s.root != "" && err == nil && !strings.HasPrefix(rel, "..") {
		d.Rel = filepath.ToSlash(rel)
	}
	// a new proposal for the same tab replaces the old one
	for id, old := range s.diffs {
		if old.TabName == d.TabName {
			s.rejectLocked(id)
		}
	}
	ch := make(chan answer, 1)
	s.diffs[d.ID], s.answers[d.ID] = d, ch
	s.mu.Unlock()
	s.rt.Emit(EventOpenDiff, d)

	defer func() {
		s.mu.Lock()
		delete(s.diffs, d.ID)
		delete(s.answers, d.ID)
		s.mu.Unlock()
	}()
	select {
	case ans := <-ch:
		if ans.accepted {
			return Text("FILE_SAVED", ans.contents), nil
		}
		return Text("DIFF_REJECTED", d.TabName), nil
	case <-ctx.Done():
		s.rt.Emit(EventCloseDiff, map[string]string{"id": d.ID})
		return Text("DIFF_REJECTED", d.TabName), nil
	}
}

// rejectLocked answers a diff with "rejected" and closes its tab. s.mu is held.
func (s *Service) rejectLocked(id string) {
	if ch := s.answers[id]; ch != nil {
		select {
		case ch <- answer{}:
		default:
		}
	}
	s.rt.Emit(EventCloseDiff, map[string]string{"id": id})
}

func jsonText(v any) *ToolResult {
	data, _ := json.Marshal(v)
	return Text(string(data))
}

func schema(props map[string]any, required ...string) map[string]any {
	if props == nil {
		props = map[string]any{}
	}
	return map[string]any{"type": "object", "properties": props, "required": append([]string{}, required...)}
}

func str(desc string) map[string]any { return map[string]any{"type": "string", "description": desc} }

// tools are the IDE tools the CLI can call.
func (s *Service) tools() []Tool {
	return []Tool{
		{
			Name:        "openDiff",
			Description: "Open a diff of a proposed edit for the user to accept or reject. Blocks until they decide.",
			InputSchema: schema(map[string]any{
				"old_file_path":     str("Path of the file before the edit"),
				"new_file_path":     str("Path of the file after the edit"),
				"new_file_contents": str("Proposed contents of the file"),
				"tab_name":          str("Name of the diff tab"),
			}, "old_file_path", "new_file_path", "new_file_contents", "tab_name"),
			Call: s.openDiff,
		},
		{
			Name:        "close_tab",
			Description: "Close a diff tab by name",
			InputSchema: schema(map[string]any{"tab_name": str("Name of the tab")}, "tab_name"),
			Call: func(_ context.Context, args json.RawMessage) (*ToolResult, error) {
				var a struct {
					TabName string `json:"tab_name"`
				}
				_ = json.Unmarshal(args, &a)
				s.mu.Lock()
				for id, d := range s.diffs {
					if d.TabName == a.TabName {
						s.rejectLocked(id)
					}
				}
				s.mu.Unlock()
				return Text("TAB_CLOSED"), nil
			},
		},
		{
			Name:        "closeAllDiffTabs",
			Description: "Close all diff tabs in the editor",
			InputSchema: schema(nil),
			Call: func(context.Context, json.RawMessage) (*ToolResult, error) {
				s.mu.Lock()
				n := len(s.diffs)
				for id := range s.diffs {
					s.rejectLocked(id)
				}
				s.mu.Unlock()
				return Text(fmt.Sprintf("CLOSED_%d_DIFF_TABS", n)), nil
			},
		},
		{
			Name:        "getDiagnostics",
			Description: "Get language diagnostics from the editor",
			InputSchema: schema(map[string]any{"uri": str("Optional file URI")}),
			Call: func(_ context.Context, args json.RawMessage) (*ToolResult, error) {
				var a struct {
					URI string `json:"uri"`
				}
				_ = json.Unmarshal(args, &a)
				return Text(s.diagnosticsJSON(a.URI)), nil
			},
		},
		{
			Name:        "getOpenEditors",
			Description: "List the files the user has open in editor tabs: path, whether it is the active file, and whether it has unsaved changes. No file content.",
			InputSchema: schema(nil),
			Call: func(context.Context, json.RawMessage) (*ToolResult, error) {
				s.mu.Lock()
				tabs := append([]EditorTab{}, s.editors.Tabs...)
				s.mu.Unlock()
				out := []map[string]any{}
				for _, t := range tabs {
					abs := s.abs(t.Path)
					out = append(out, map[string]any{"uri": fileURL(abs), "path": abs, "isActive": t.Active, "isDirty": t.Dirty, "label": filepath.Base(abs)})
				}
				return jsonText(map[string]any{"tabs": out}), nil
			},
		},
		{
			Name:        "getCurrentSelection",
			Description: "Get the current text selection in the active editor",
			InputSchema: schema(nil),
			Call: func(context.Context, json.RawMessage) (*ToolResult, error) {
				p := s.selectionPayload()
				p["success"] = p["filePath"] != ""
				return jsonText(p), nil
			},
		},
		{
			Name:        "getWorkspaceFolders",
			Description: "Get the folders open in the IDE",
			InputSchema: schema(nil),
			Call: func(context.Context, json.RawMessage) (*ToolResult, error) {
				s.mu.Lock()
				root := s.root
				s.mu.Unlock()
				folders := []map[string]string{}
				if root != "" {
					folders = append(folders, map[string]string{"name": filepath.Base(root), "uri": fileURL(root), "path": root})
				}
				return jsonText(map[string]any{"success": true, "folders": folders, "rootPath": root}), nil
			},
		},
		{
			Name:        "openFile",
			Description: "Open a file in the editor, optionally at the line containing startText",
			InputSchema: schema(map[string]any{"filePath": str("Path of the file"), "startText": str("Text to reveal")}, "filePath"),
			Call: func(_ context.Context, args json.RawMessage) (*ToolResult, error) {
				var a struct {
					FilePath  string `json:"filePath"`
					StartText string `json:"startText"`
				}
				_ = json.Unmarshal(args, &a)
				abs := a.FilePath
				if !filepath.IsAbs(abs) {
					abs = s.abs(abs)
				}
				s.mu.Lock()
				rel, err := filepath.Rel(s.root, abs)
				s.mu.Unlock()
				if err != nil || strings.HasPrefix(rel, "..") {
					return nil, fmt.Errorf("%s is outside the open folder", a.FilePath)
				}
				line := 0
				if a.StartText != "" {
					if data, err := os.ReadFile(abs); err == nil {
						if i := strings.Index(string(data), a.StartText); i >= 0 {
							line = strings.Count(string(data[:i]), "\n") + 1
						}
					}
				}
				s.rt.Emit(EventOpenFile, map[string]any{"path": filepath.ToSlash(rel), "line": line})
				return Text("Opened file: " + abs), nil
			},
		},
	}
}

var diagSeverity = map[string]string{"error": "Error", "warning": "Warning", "info": "Information", "hint": "Hint"}

// diagnosticsJSON answers getDiagnostics as the VS Code extension does: a list of
// {uri, diagnostics: [{message, severity, range, source, code}]}, for one file
// when uri is given.
func (s *Service) diagnosticsJSON(uri string) string {
	s.mu.Lock()
	fn := s.diagnose
	s.mu.Unlock()
	type pos struct {
		Line      int `json:"line"`
		Character int `json:"character"`
	}
	type diag struct {
		Message  string `json:"message"`
		Severity string `json:"severity"`
		Range    struct {
			Start pos `json:"start"`
			End   pos `json:"end"`
		} `json:"range"`
		Source string `json:"source,omitempty"`
		Code   string `json:"code,omitempty"`
	}
	type file struct {
		URI         string `json:"uri"`
		Diagnostics []diag `json:"diagnostics"`
	}
	out := []file{}
	if fn != nil {
		want := ""
		if uri != "" {
			want = lsp.URIPath(uri)
			if want == "" {
				want = uri // a plain path
			}
		}
		paths := []string{}
		all := fn()
		for p := range all {
			if want == "" || strings.EqualFold(filepath.Clean(p), filepath.Clean(want)) {
				paths = append(paths, p)
			}
		}
		sort.Strings(paths)
		for _, p := range paths {
			f := file{URI: fileURL(p), Diagnostics: []diag{}}
			for _, d := range all[p] {
				var x diag
				x.Message, x.Severity, x.Source, x.Code = d.Message, diagSeverity[d.Severity], d.Source, d.Code
				x.Range.Start = pos{d.Line, d.Character}
				x.Range.End = pos{d.EndLine, d.EndCharacter}
				f.Diagnostics = append(f.Diagnostics, x)
			}
			out = append(out, f)
		}
	}
	data, _ := json.Marshal(out)
	return string(data)
}
