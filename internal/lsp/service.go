package lsp

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"phpide/internal/ipc"
	"phpide/internal/workspace"
)

// Events.
const (
	EventStatus      = "lsp:status"      // *Status
	EventDiagnostics = "lsp:diagnostics" // FileDiagnostics
)

// ErrUntrusted: language servers can run project code (Composer plugins,
// project config), so they start only in trusted folders (PLAT-009).
var ErrUntrusted = errors.New("this folder is not trusted: trust it to start the PHP language server")

// Status is shown in the status bar.
type Status struct {
	Found    bool   `json:"found"`
	Server   string `json:"server"` // "Phpactor"
	Source   string `json:"source"`
	Running  bool   `json:"running"`
	Starting bool   `json:"starting"`
	Trusted  bool   `json:"trusted"`
	Error    string `json:"error"`
}

// FileDiagnostics are the problems in one file (Path folder-relative, or absolute outside it).
type FileDiagnostics struct {
	Path  string       `json:"path"`
	Items []Diagnostic `json:"items"`
}

type openDoc struct {
	text    string
	version int
}

// Service runs the PHP language server for the open folder. Exported methods are bound.
type Service struct {
	rt   *ipc.Runtime
	find func() (Spec, bool)

	mu       sync.Mutex
	root     string
	trusted  bool
	client   *Client
	starting chan struct{} // closed when the current start attempt ends
	status   Status
	docs     map[string]*openDoc // by folder-relative path
	diags    map[string][]Diagnostic
	crashes  []time.Time
	gen      int
}

// New creates the service; it follows the open folder and its trust.
func New(rt *ipc.Runtime) *Service {
	s := &Service{rt: rt, find: FindPHP, docs: map[string]*openDoc{}, diags: map[string][]Diagnostic{}}
	rt.On(workspace.EventOpened, func(d any) {
		if info, ok := d.(*workspace.Info); ok && info != nil {
			s.reset(info.Root, info.Trusted, true)
		}
	})
	rt.On(workspace.EventTrustChanged, func(d any) {
		if info, ok := d.(*workspace.Info); ok && info != nil {
			s.reset(info.Root, info.Trusted, false)
		}
	})
	rt.OnShutdown(s.stop)
	return s
}

// SetFinder replaces server detection (tests). A function, so the UI cannot call it.
func SetFinder(s *Service, find func() (Spec, bool)) {
	s.mu.Lock()
	s.find = find
	s.mu.Unlock()
}

// reset stops the server; a new folder also forgets its documents.
func (s *Service) reset(root string, trusted, newFolder bool) {
	s.stop()
	s.mu.Lock()
	s.root, s.trusted = root, trusted
	s.gen++
	if newFolder {
		s.docs = map[string]*openDoc{}
	}
	cleared := s.diags
	s.diags = map[string][]Diagnostic{}
	spec, found := s.find()
	s.status = Status{Found: found, Server: spec.Name, Source: spec.Source, Trusted: trusted}
	reopen := len(s.docs) > 0 && trusted
	s.mu.Unlock()
	for p := range cleared {
		s.rt.Emit(EventDiagnostics, FileDiagnostics{Path: p, Items: []Diagnostic{}})
	}
	s.emitStatus()
	if reopen {
		go func() { _, _ = s.ensure() }()
	}
}

func (s *Service) stop() {
	s.mu.Lock()
	c := s.client
	s.client = nil
	s.gen++
	s.mu.Unlock()
	if c != nil {
		c.Close()
	}
}

func (s *Service) emitStatus() { s.rt.Emit(EventStatus, s.Status()) }

// Status returns the server state.
func (s *Service) Status() *Status {
	s.mu.Lock()
	defer s.mu.Unlock()
	st := s.status
	return &st
}

// Restart stops the server; the next request starts it again.
func (s *Service) Restart() *Status {
	s.mu.Lock()
	root, trusted := s.root, s.trusted
	s.crashes = nil
	s.mu.Unlock()
	s.reset(root, trusted, false)
	go func() { _, _ = s.ensure() }()
	return s.Status()
}

// ensure returns the running client, starting the server if needed.
func (s *Service) ensure() (*Client, error) {
	s.mu.Lock()
	for {
		if s.client != nil {
			c := s.client
			s.mu.Unlock()
			return c, nil
		}
		if !s.trusted {
			s.mu.Unlock()
			return nil, ErrUntrusted
		}
		if s.root == "" {
			s.mu.Unlock()
			return nil, errors.New("no folder is open")
		}
		if s.starting == nil {
			break
		}
		wait := s.starting
		s.mu.Unlock()
		<-wait
		s.mu.Lock()
		if s.client == nil && s.status.Error != "" {
			err := errors.New(s.status.Error)
			s.mu.Unlock()
			return nil, err
		}
	}
	spec, found := s.find()
	if !found {
		s.status = Status{Trusted: true, Error: "no PHP language server found"}
		s.mu.Unlock()
		s.emitStatus()
		return nil, errors.New("no PHP language server found: install Phpactor or Intelephense, or set " + PathEnv)
	}
	s.starting = make(chan struct{})
	starting := s.starting
	root, gen := s.root, s.gen
	s.status = Status{Found: true, Server: spec.Name, Source: spec.Source, Trusted: true, Starting: true}
	s.mu.Unlock()
	s.emitStatus()

	c, err := StartClient(context.Background(), spec, root, func(method string, params json.RawMessage) {
		s.notified(root, method, params)
	})

	s.mu.Lock()
	s.starting = nil
	close(starting)
	if err != nil {
		s.status = Status{Found: true, Server: spec.Name, Source: spec.Source, Trusted: true, Error: err.Error()}
		s.mu.Unlock()
		s.emitStatus()
		return nil, err
	}
	if gen != s.gen { // the folder changed meanwhile
		s.mu.Unlock()
		c.Close()
		return nil, errors.New("the folder changed")
	}
	s.client = c
	s.status = Status{Found: true, Server: spec.Name, Source: spec.Source, Trusted: true, Running: true}
	docs := make(map[string]openDoc, len(s.docs))
	for p, d := range s.docs {
		docs[p] = *d
	}
	s.mu.Unlock()
	s.emitStatus()
	for p, d := range docs {
		_ = c.didOpen(FileURI(s.abs(root, p)), languageID(p), d.version, d.text)
	}
	go s.watch(c, gen)
	return c, nil
}

// watch restarts a server that dies, up to 3 times a minute.
func (s *Service) watch(c *Client, gen int) {
	<-c.Done()
	s.mu.Lock()
	if s.client != c || gen != s.gen {
		s.mu.Unlock()
		return // stopped on purpose
	}
	s.client = nil
	now := time.Now()
	var recent []time.Time
	for _, t := range s.crashes {
		if now.Sub(t) < time.Minute {
			recent = append(recent, t)
		}
	}
	s.crashes = append(recent, now)
	again := len(s.crashes) <= 3
	msg := c.explain(errors.New("the language server stopped")).Error()
	s.status.Running, s.status.Error = false, msg
	s.mu.Unlock()
	log.Printf("lsp: %s", msg)
	s.emitStatus()
	if again {
		time.Sleep(500 * time.Millisecond)
		_, _ = s.ensure()
	}
}

func (s *Service) abs(root, rel string) string {
	if filepath.IsAbs(rel) {
		return rel
	}
	return filepath.Join(root, filepath.FromSlash(rel))
}

// rel turns a URI into a folder-relative path, or an absolute one outside the folder.
func (s *Service) rel(root, uri string) string {
	p := URIPath(uri)
	if p == "" {
		return ""
	}
	if r, err := filepath.Rel(root, p); err == nil && !strings.HasPrefix(r, "..") && !filepath.IsAbs(r) {
		return filepath.ToSlash(r)
	}
	return p
}

func (s *Service) notified(root, method string, params json.RawMessage) {
	switch method {
	case "textDocument/publishDiagnostics":
		var p struct {
			URI         string            `json:"uri"`
			Diagnostics []protoDiagnostic `json:"diagnostics"`
		}
		if json.Unmarshal(params, &p) != nil {
			return
		}
		path := s.rel(root, p.URI)
		if path == "" {
			return
		}
		items := convertDiagnostics(p.Diagnostics)
		s.mu.Lock()
		if s.root != root {
			s.mu.Unlock()
			return
		}
		if len(items) == 0 {
			delete(s.diags, path)
		} else {
			s.diags[path] = items
		}
		s.mu.Unlock()
		s.rt.Emit(EventDiagnostics, FileDiagnostics{Path: path, Items: items})
	case "window/logMessage", "window/showMessage":
		var p struct {
			Type    int    `json:"type"`
			Message string `json:"message"`
		}
		if json.Unmarshal(params, &p) == nil && p.Type == 1 {
			log.Printf("lsp: %s", p.Message)
		}
	}
}

// handles reports whether the PHP server handles path.
func handles(path string) bool { return languageID(path) != "" }

// DidOpen tells the server a file was opened (starting the server on first use).
func (s *Service) DidOpen(path, text string) error {
	if !handles(path) {
		return nil
	}
	s.mu.Lock()
	d := &openDoc{text: text, version: 1}
	if old := s.docs[path]; old != nil {
		d.version = old.version + 1
	}
	s.docs[path] = d
	trusted, root := s.trusted, s.root
	s.mu.Unlock()
	if !trusted {
		return nil
	}
	c, err := s.ensure()
	if err != nil {
		return nil // reported in the status; editing goes on without the server
	}
	return c.didOpen(FileURI(s.abs(root, path)), languageID(path), d.version, text)
}

// DidChange sends a file's full new text.
func (s *Service) DidChange(path, text string) error {
	if !handles(path) {
		return nil
	}
	s.mu.Lock()
	d := s.docs[path]
	if d == nil {
		s.mu.Unlock()
		return s.DidOpen(path, text)
	}
	d.version++
	d.text = text
	version, c, root := d.version, s.client, s.root
	s.mu.Unlock()
	if c == nil {
		return nil
	}
	return c.didChange(FileURI(s.abs(root, path)), version, text)
}

// DidClose tells the server a file was closed.
func (s *Service) DidClose(path string) error {
	s.mu.Lock()
	_, ok := s.docs[path]
	delete(s.docs, path)
	c, root := s.client, s.root
	s.mu.Unlock()
	if !ok || c == nil {
		return nil
	}
	return c.didClose(FileURI(s.abs(root, path)))
}

// DidSave tells the server a file was saved (servers re-check on save).
func (s *Service) DidSave(path string) error {
	s.mu.Lock()
	_, ok := s.docs[path]
	c, root := s.client, s.root
	s.mu.Unlock()
	if !ok || c == nil {
		return nil
	}
	return c.didSave(FileURI(s.abs(root, path)))
}

// request runs a request for an open PHP file with a timeout.
func (s *Service) request(path string, fn func(ctx context.Context, c *Client, uri, root string) error) error {
	if !handles(path) {
		return nil
	}
	c, err := s.ensure()
	if err != nil {
		return err
	}
	s.mu.Lock()
	root := s.root
	s.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return fn(ctx, c, FileURI(s.abs(root, path)), root)
}

// Completion returns completions at a position (0-based, UTF-16).
func (s *Service) Completion(path string, line, character int) ([]CompletionItem, error) {
	out := []CompletionItem{}
	err := s.request(path, func(ctx context.Context, c *Client, uri, _ string) error {
		items, err := c.completion(ctx, uri, Position{line, character})
		if items != nil {
			out = items
		}
		return err
	})
	return out, err
}

// Hover returns markdown about the symbol at a position.
func (s *Service) Hover(path string, line, character int) (string, error) {
	var out string
	err := s.request(path, func(ctx context.Context, c *Client, uri, _ string) error {
		var err error
		out, err = c.hover(ctx, uri, Position{line, character})
		return err
	})
	return out, err
}

func (s *Service) toLocations(root string, list []protoLocation) []Location {
	out := []Location{}
	for _, l := range list {
		if p := s.rel(root, l.URI); p != "" {
			out = append(out, Location{Path: p, Line: l.Range.Start.Line, Character: l.Range.Start.Character})
		}
	}
	return out
}

// Definition returns where the symbol at a position is defined.
func (s *Service) Definition(path string, line, character int) ([]Location, error) {
	out := []Location{}
	err := s.request(path, func(ctx context.Context, c *Client, uri, root string) error {
		list, err := c.definition(ctx, uri, Position{line, character})
		out = s.toLocations(root, list)
		return err
	})
	return out, err
}

// References returns the uses of the symbol at a position.
func (s *Service) References(path string, line, character int) ([]Location, error) {
	out := []Location{}
	err := s.request(path, func(ctx context.Context, c *Client, uri, root string) error {
		list, err := c.references(ctx, uri, Position{line, character})
		out = s.toLocations(root, list)
		return err
	})
	return out, err
}

// DocumentSymbols lists a file's symbols in order, nested ones with their depth.
func (s *Service) DocumentSymbols(path string) ([]Symbol, error) {
	out := []Symbol{}
	err := s.request(path, func(ctx context.Context, c *Client, uri, _ string) error {
		list, err := c.documentSymbols(ctx, uri)
		if list != nil {
			out = list
		}
		return err
	})
	return out, err
}

// WorkspaceSymbols searches the project's symbols.
func (s *Service) WorkspaceSymbols(query string) ([]Symbol, error) {
	c, err := s.ensure()
	if err != nil {
		return []Symbol{}, err
	}
	s.mu.Lock()
	root := s.root
	s.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	list, err := c.workspaceSymbols(ctx, query)
	out := []Symbol{}
	for _, sym := range list {
		if sym.Location == nil {
			continue
		}
		out = append(out, Symbol{
			Name: sym.Name, Kind: kindName(symbolKinds, sym.Kind), Container: sym.ContainerName,
			Path: s.rel(root, sym.Location.URI), Line: sym.Location.Range.Start.Line, Character: sym.Location.Range.Start.Character,
		})
	}
	return out, err
}

// Diagnostics returns all current problems, by file.
func (s *Service) Diagnostics() []FileDiagnostics {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]FileDiagnostics, 0, len(s.diags))
	for p, items := range s.diags {
		out = append(out, FileDiagnostics{Path: p, Items: items})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Path < out[j].Path })
	return out
}

// DiagnosticsFor returns one file's problems, by absolute path (for Claude's getDiagnostics).
func DiagnosticsFor(s *Service, abs string) []Diagnostic {
	s.mu.Lock()
	defer s.mu.Unlock()
	for p, items := range s.diags {
		if strings.EqualFold(s.abs(s.root, p), abs) {
			return items
		}
	}
	return nil
}

// AllDiagnostics returns every file's problems with absolute paths (for Claude).
func AllDiagnostics(s *Service) map[string][]Diagnostic {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make(map[string][]Diagnostic, len(s.diags))
	for p, items := range s.diags {
		out[s.abs(s.root, p)] = items
	}
	return out
}
