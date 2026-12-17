package artisan

import (
	"bytes"
	"encoding/json"
	"errors"
	"regexp"
	"sort"
	"strings"
)

// Command is one Artisan command with its definition (ART-001).
type Command struct {
	Name        string     `json:"name"`
	Namespace   string     `json:"namespace"` // "make" for make:model; "" for top-level commands
	Description string     `json:"description"`
	Help        string     `json:"help"`
	Usage       string     `json:"usage"`
	Arguments   []Argument `json:"arguments"`
	Options     []Option   `json:"options"`
}

// Argument is a positional argument, in order.
type Argument struct {
	Name        string `json:"name"`
	Required    bool   `json:"required"`
	Array       bool   `json:"array"`
	Description string `json:"description"`
	Default     any    `json:"default"`
}

// Option is a --option; Name has no dashes.
type Option struct {
	Name          string `json:"name"`
	Shortcut      string `json:"shortcut"`
	AcceptValue   bool   `json:"acceptValue"`
	ValueRequired bool   `json:"valueRequired"`
	Multiple      bool   `json:"multiple"`
	Description   string `json:"description"`
	Default       any    `json:"default"`
}

// GlobalOptions are Symfony Console's application options, left out of forms.
var GlobalOptions = map[string]bool{
	"help": true, "silent": true, "quiet": true, "verbose": true, "version": true,
	"ansi": true, "no-ansi": true, "no-interaction": true, "env": true,
}

// ParseList reads the output of "artisan list --format=json". Hidden commands
// are dropped; arguments and options keep their declared order.
func ParseList(data []byte) ([]Command, error) {
	// PHP may print warnings before the JSON
	if i := bytes.IndexByte(data, '{'); i > 0 {
		data = data[i:]
	}
	var raw struct {
		Commands []struct {
			Name        string   `json:"name"`
			Description string   `json:"description"`
			Help        string   `json:"help"`
			Usage       []string `json:"usage"`
			Hidden      bool     `json:"hidden"`
			Definition  struct {
				Arguments json.RawMessage `json:"arguments"`
				Options   json.RawMessage `json:"options"`
			} `json:"definition"`
		} `json:"commands"`
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		return nil, err
	}
	if raw.Commands == nil {
		return nil, errors.New("no commands in artisan output")
	}
	out := make([]Command, 0, len(raw.Commands))
	for _, c := range raw.Commands {
		if c.Hidden || c.Name == "" || c.Name == "_complete" {
			continue
		}
		cmd := Command{Name: c.Name, Description: c.Description, Help: c.Help, Arguments: []Argument{}, Options: []Option{}}
		if i := strings.LastIndexByte(c.Name, ':'); i > 0 {
			cmd.Namespace = c.Name[:i]
		}
		if len(c.Usage) > 0 {
			cmd.Usage = c.Usage[0]
		}
		args, err := orderedValues(c.Definition.Arguments)
		if err != nil {
			return nil, err
		}
		for _, a := range args {
			var v struct {
				Name        string `json:"name"`
				IsRequired  bool   `json:"is_required"`
				IsArray     bool   `json:"is_array"`
				Description string `json:"description"`
				Default     any    `json:"default"`
			}
			if json.Unmarshal(a, &v) == nil {
				cmd.Arguments = append(cmd.Arguments, Argument{v.Name, v.IsRequired, v.IsArray, v.Description, v.Default})
			}
		}
		opts, err := orderedValues(c.Definition.Options)
		if err != nil {
			return nil, err
		}
		for _, o := range opts {
			var v struct {
				Name            string `json:"name"`
				Shortcut        string `json:"shortcut"`
				AcceptValue     bool   `json:"accept_value"`
				IsValueRequired bool   `json:"is_value_required"`
				IsMultiple      bool   `json:"is_multiple"`
				IsHidden        bool   `json:"is_hidden"`
				Description     string `json:"description"`
				Default         any    `json:"default"`
			}
			if json.Unmarshal(o, &v) != nil || v.IsHidden {
				continue
			}
			name := strings.TrimPrefix(v.Name, "--")
			if GlobalOptions[name] {
				continue
			}
			cmd.Options = append(cmd.Options, Option{name, v.Shortcut, v.AcceptValue, v.IsValueRequired, v.IsMultiple, v.Description, v.Default})
		}
		out = append(out, cmd)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

// orderedValues returns a JSON object's values in document order. PHP encodes
// an empty definition as [] instead of {}.
func orderedValues(raw json.RawMessage) ([]json.RawMessage, error) {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 || raw[0] == '[' || string(raw) == "null" {
		return nil, nil
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	if _, err := dec.Token(); err != nil { // {
		return nil, err
	}
	var out []json.RawMessage
	for dec.More() {
		if _, err := dec.Token(); err != nil { // key
			return nil, err
		}
		var v json.RawMessage
		if err := dec.Decode(&v); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, nil
}

// Destructive are the commands that need confirmation by default (ART-007).
var Destructive = []string{
	"migrate:fresh", "migrate:reset", "migrate:refresh", "migrate:rollback",
	"db:wipe", "db:seed", "queue:flush",
}

// ConfirmReason returns why running name needs the user's confirmation, or "".
// Every command needs it when APP_ENV is production.
func ConfirmReason(name, appEnv string) string {
	if strings.EqualFold(appEnv, "production") {
		return "APP_ENV is production"
	}
	for _, d := range Destructive {
		if name == d {
			return name + " can delete or change data"
		}
	}
	return ""
}

var (
	ansiRE    = regexp.MustCompile(`\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07`)
	bracketRE = regexp.MustCompile(`\[([^\[\]]+)\]\s+created successfully`)
	wrapRE    = regexp.MustCompile(`\s*\r?\n\s*`)
)

// GeneratedFiles finds files a make:* command reports as created, e.g.
// "INFO  Model [/var/www/html/app/Models/Flight.php] created successfully."
// (ART-009). Paths are returned as printed; long ones may be wrapped by the
// terminal, so line breaks inside the brackets are removed.
func GeneratedFiles(transcript []byte) []string {
	text := ansiRE.ReplaceAllString(string(transcript), "")
	var out []string
	seen := map[string]bool{}
	for _, m := range bracketRE.FindAllStringSubmatch(text, -1) {
		p := wrapRE.ReplaceAllString(strings.TrimSpace(m[1]), "")
		if p != "" && !seen[p] {
			seen[p] = true
			out = append(out, p)
		}
	}
	return out
}
