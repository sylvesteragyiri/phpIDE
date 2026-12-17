package lsp

import (
	"context"
	"encoding/json"
	"sort"
	"strings"
)

// UI-facing results. Lines and characters are 0-based (UTF-16), as in LSP.

// CompletionItem is one completion.
type CompletionItem struct {
	Label  string `json:"label"`
	Kind   string `json:"kind"` // method, function, class, variable, …
	Detail string `json:"detail,omitempty"`
	Doc    string `json:"doc,omitempty"`
	// Insert is the text to insert; Edit, when set, replaces a range instead.
	Insert string    `json:"insert"`
	Edit   *TextEdit `json:"edit,omitempty"`
	Sort   string    `json:"sort,omitempty"`
	Filter string    `json:"filter,omitempty"`
}

// TextEdit replaces Range with NewText.
type TextEdit struct {
	Range   Range  `json:"range"`
	NewText string `json:"newText"`
}

// Location is a place in a file; Path is folder-relative ("/"-separated) or absolute outside it.
type Location struct {
	Path      string `json:"path"`
	Line      int    `json:"line"`
	Character int    `json:"character"`
}

// Symbol is a class, method, function, … in a document or the workspace.
type Symbol struct {
	Name      string `json:"name"`
	Kind      string `json:"kind"`
	Detail    string `json:"detail,omitempty"`
	Container string `json:"container,omitempty"`
	Path      string `json:"path,omitempty"`
	Line      int    `json:"line"`
	Character int    `json:"character"`
	Depth     int    `json:"depth"`
}

// Diagnostic is a problem the server found.
type Diagnostic struct {
	Line         int    `json:"line"`
	Character    int    `json:"character"`
	EndLine      int    `json:"endLine"`
	EndCharacter int    `json:"endCharacter"`
	Severity     string `json:"severity"` // error, warning, info, hint
	Message      string `json:"message"`
	Source       string `json:"source,omitempty"`
	Code         string `json:"code,omitempty"`
}

var completionKinds = []string{"", "text", "method", "function", "constructor", "field", "variable", "class", "interface", "module",
	"property", "unit", "value", "enum", "keyword", "snippet", "color", "file", "reference", "folder", "enumMember", "constant",
	"struct", "event", "operator", "typeParameter"}

var symbolKinds = []string{"", "file", "module", "namespace", "package", "class", "method", "property", "field", "constructor",
	"enum", "interface", "function", "variable", "constant", "string", "number", "boolean", "array", "object", "key", "null",
	"enumMember", "struct", "event", "operator", "typeParameter"}

func kindName(names []string, k int) string {
	if k > 0 && k < len(names) {
		return names[k]
	}
	return ""
}

var severities = []string{"error", "error", "warning", "info", "hint"}

func severity(s int) string {
	if s >= 1 && s <= 4 {
		return severities[s]
	}
	return "error"
}

// markupText flattens MarkupContent, MarkedString or []MarkedString to markdown.
func markupText(raw json.RawMessage) string {
	if len(raw) == 0 || string(raw) == "null" {
		return ""
	}
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return s
	}
	var mc struct {
		Kind     string `json:"kind"`
		Value    string `json:"value"`
		Language string `json:"language"`
	}
	if json.Unmarshal(raw, &mc) == nil && (mc.Kind != "" || mc.Language != "") {
		if mc.Language != "" {
			return "```" + mc.Language + "\n" + mc.Value + "\n```"
		}
		return mc.Value
	}
	var list []json.RawMessage
	if json.Unmarshal(raw, &list) == nil {
		var parts []string
		for _, item := range list {
			if t := markupText(item); t != "" {
				parts = append(parts, t)
			}
		}
		return strings.Join(parts, "\n\n")
	}
	return ""
}

func (c *Client) completion(ctx context.Context, uri string, pos Position) ([]CompletionItem, error) {
	raw, err := c.rawCall(ctx, "textDocument/completion", posParams(uri, pos))
	if err != nil {
		return nil, err
	}
	type item struct {
		Label         string          `json:"label"`
		Kind          int             `json:"kind"`
		Detail        string          `json:"detail"`
		Documentation json.RawMessage `json:"documentation"`
		InsertText    string          `json:"insertText"`
		TextEdit      *struct {
			Range   *Range `json:"range"`
			Insert  *Range `json:"insert"` // InsertReplaceEdit
			NewText string `json:"newText"`
		} `json:"textEdit"`
		SortText   string `json:"sortText"`
		FilterText string `json:"filterText"`
	}
	var items []item
	if json.Unmarshal(raw, &items) != nil {
		var list struct {
			Items []item `json:"items"`
		}
		_ = json.Unmarshal(raw, &list)
		items = list.Items
	}
	out := make([]CompletionItem, 0, len(items))
	for _, it := range items {
		ci := CompletionItem{
			Label: it.Label, Kind: kindName(completionKinds, it.Kind), Detail: it.Detail,
			Doc: markupText(it.Documentation), Insert: it.InsertText, Sort: it.SortText, Filter: it.FilterText,
		}
		if ci.Insert == "" {
			ci.Insert = it.Label
		}
		if te := it.TextEdit; te != nil {
			r := te.Range
			if r == nil {
				r = te.Insert
			}
			if r != nil {
				ci.Edit = &TextEdit{Range: *r, NewText: te.NewText}
			}
		}
		out = append(out, ci)
	}
	return out, nil
}

func (c *Client) hover(ctx context.Context, uri string, pos Position) (string, error) {
	var res struct {
		Contents json.RawMessage `json:"contents"`
	}
	raw, err := c.rawCall(ctx, "textDocument/hover", posParams(uri, pos))
	if err != nil || len(raw) == 0 || string(raw) == "null" {
		return "", err
	}
	if err := json.Unmarshal(raw, &res); err != nil {
		return "", err
	}
	return markupText(res.Contents), nil
}

// locations reads Location, []Location or []LocationLink.
func locations(raw json.RawMessage) []protoLocation {
	if len(raw) == 0 || string(raw) == "null" {
		return nil
	}
	var list []protoLocation
	if json.Unmarshal(raw, &list) != nil {
		var one protoLocation
		if json.Unmarshal(raw, &one) != nil {
			return nil
		}
		list = []protoLocation{one}
	}
	for i, l := range list {
		if l.URI == "" && l.TargetURI != "" {
			list[i].URI = l.TargetURI
			if l.TargetSelectionRange != nil {
				list[i].Range = *l.TargetSelectionRange
			}
		}
	}
	return list
}

func (c *Client) definition(ctx context.Context, uri string, pos Position) ([]protoLocation, error) {
	raw, err := c.rawCall(ctx, "textDocument/definition", posParams(uri, pos))
	return locations(raw), err
}

func (c *Client) references(ctx context.Context, uri string, pos Position) ([]protoLocation, error) {
	p := posParams(uri, pos)
	p["context"] = map[string]any{"includeDeclaration": true}
	raw, err := c.rawCall(ctx, "textDocument/references", p)
	return locations(raw), err
}

type docSymbol struct {
	Name           string      `json:"name"`
	Detail         string      `json:"detail"`
	Kind           int         `json:"kind"`
	SelectionRange *Range      `json:"selectionRange"`
	Range          *Range      `json:"range"`
	Children       []docSymbol `json:"children"`
	// SymbolInformation
	Location      *protoLocation `json:"location"`
	ContainerName string         `json:"containerName"`
}

func flattenSymbols(list []docSymbol, container string, depth int, out *[]Symbol) {
	for _, s := range list {
		sym := Symbol{Name: s.Name, Kind: kindName(symbolKinds, s.Kind), Detail: s.Detail, Container: container, Depth: depth}
		switch {
		case s.SelectionRange != nil:
			sym.Line, sym.Character = s.SelectionRange.Start.Line, s.SelectionRange.Start.Character
		case s.Range != nil:
			sym.Line, sym.Character = s.Range.Start.Line, s.Range.Start.Character
		case s.Location != nil:
			sym.Line, sym.Character = s.Location.Range.Start.Line, s.Location.Range.Start.Character
			sym.Container = s.ContainerName
		}
		*out = append(*out, sym)
		flattenSymbols(s.Children, s.Name, depth+1, out)
	}
}

func (c *Client) documentSymbols(ctx context.Context, uri string) ([]Symbol, error) {
	raw, err := c.rawCall(ctx, "textDocument/documentSymbol", map[string]any{"textDocument": textDoc(uri)})
	if err != nil {
		return nil, err
	}
	var list []docSymbol
	_ = json.Unmarshal(raw, &list)
	out := []Symbol{}
	flattenSymbols(list, "", 0, &out)
	if len(list) > 0 && list[0].Location != nil {
		// flat SymbolInformation: order by position
		sort.SliceStable(out, func(i, j int) bool { return out[i].Line < out[j].Line })
	}
	return out, nil
}

func (c *Client) workspaceSymbols(ctx context.Context, query string) ([]docSymbol, error) {
	raw, err := c.rawCall(ctx, "workspace/symbol", map[string]any{"query": query})
	if err != nil {
		return nil, err
	}
	var list []docSymbol
	_ = json.Unmarshal(raw, &list)
	return list, nil
}

func convertDiagnostics(list []protoDiagnostic) []Diagnostic {
	out := make([]Diagnostic, 0, len(list))
	for _, d := range list {
		code := strings.Trim(string(d.Code), `"`)
		if code == "null" {
			code = ""
		}
		out = append(out, Diagnostic{
			Line: d.Range.Start.Line, Character: d.Range.Start.Character,
			EndLine: d.Range.End.Line, EndCharacter: d.Range.End.Character,
			Severity: severity(d.Severity), Message: d.Message, Source: d.Source, Code: code,
		})
	}
	return out
}
