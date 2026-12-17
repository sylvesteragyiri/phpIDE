package parser

import (
	"bytes"
	"encoding/json"
	"regexp"
	"strconv"
	"strings"
)

// Record is one log entry (LOG-007). A record starts with a Monolog header line
// and runs until the next header, so multi-line messages and stack traces stay
// together. Text that does not start with a header becomes a raw record.
type Record struct {
	Time    string `json:"time"`    // as written, e.g. "2026-12-17 14:32:07"
	Channel string `json:"channel"` // Monolog channel; Laravel writes APP_ENV here ("local")
	Level   string `json:"level"`   // lower case: debug, info, notice, warning, error, critical, alert, emergency
	Message string `json:"message"` // first line, without context and extra
	Context string `json:"context"` // context JSON, indented, for single-line records
	Details string `json:"details"` // everything after the first line (exception, stack trace)
	Raw     bool   `json:"raw"`     // no Monolog header
}

var headerRE = regexp.MustCompile(`^\[(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[+-]\d{2}:?\d{2}|Z)?)\] ([^\s.:\]][^\s:]*?)\.([A-Za-z]+): ?(.*)$`)

// IsHeader reports whether line starts a new record.
func IsHeader(line string) bool {
	return len(line) > 22 && line[0] == '[' && headerRE.MatchString(line)
}

// Parse parses the full text of one record ("\n"-separated lines).
func Parse(text string) Record {
	first, rest, _ := strings.Cut(text, "\n")
	first = strings.TrimSuffix(first, "\r")
	m := headerRE.FindStringSubmatch(first)
	if m == nil {
		return Record{Message: first, Details: strings.TrimRight(rest, "\r\n"), Raw: true}
	}
	r := Record{Time: m[1], Channel: m[2], Level: strings.ToLower(m[3])}
	msg := strings.TrimRight(m[4], " \r")
	rest = strings.TrimRight(rest, "\r\n ")
	// Monolog appends "%context% %extra%"; empty ones print as "[]".
	for range 2 {
		msg = strings.TrimSuffix(strings.TrimSuffix(msg, " []"), "[]")
		msg = strings.TrimRight(msg, " ")
	}
	if rest == "" {
		r.Message, r.Context = splitContext(msg)
		return r
	}
	// Multi-line: an exception's context starts on the first line and runs on.
	// Monolog's JSON has no spaces, so the context starts at the last " {"
	// before the "exception" key.
	if e := strings.Index(msg, `"exception":`); e >= 0 && strings.LastIndex(msg[:e], " {") >= 0 {
		i := strings.LastIndex(msg[:e], " {")
		r.Message = msg[:i]
		r.Details = msg[i+1:] + "\n" + rest
	} else {
		r.Message = msg
		r.Details = rest
	}
	return r
}

// splitContext separates a trailing JSON object (the context) from the message.
func splitContext(s string) (msg, context string) {
	if !strings.HasSuffix(s, "}") {
		return s, ""
	}
	for i := 0; i < len(s); i++ {
		if s[i] != '{' || (i > 0 && s[i-1] != ' ') {
			continue
		}
		candidate := s[i:]
		if json.Valid([]byte(candidate)) {
			var buf bytes.Buffer
			if json.Indent(&buf, []byte(candidate), "", "  ") == nil {
				return strings.TrimRight(s[:i], " "), buf.String()
			}
		}
	}
	return s, ""
}

// Frame is one stack frame, or the place an exception was thrown (Index -1).
type Frame struct {
	Index int    `json:"index"`
	File  string `json:"file"` // as printed; "" for internal functions and {main}
	Line  int    `json:"line"`
	Call  string `json:"call"`
}

var (
	frameRE = regexp.MustCompile(`^#(\d+) (.+?)\((\d+)\): (.*)$`)
	otherRE = regexp.MustCompile(`^#(\d+) (\{main\}|\[internal function\]: .*)$`)
	atRE    = regexp.MustCompile(` at (\S.*?):(\d+)\)?$`)
)

// Frames extracts the thrown-at location and the stack frames from a record's details.
func Frames(details string) []Frame {
	var out []Frame
	for _, line := range strings.Split(details, "\n") {
		line = strings.TrimRight(line, "\r")
		if m := frameRE.FindStringSubmatch(line); m != nil {
			idx, _ := strconv.Atoi(m[1])
			ln, _ := strconv.Atoi(m[3])
			out = append(out, Frame{Index: idx, File: m[2], Line: ln, Call: m[4]})
		} else if m := otherRE.FindStringSubmatch(line); m != nil {
			idx, _ := strconv.Atoi(m[1])
			out = append(out, Frame{Index: idx, Call: m[2]})
		} else if len(out) == 0 {
			if m := atRE.FindStringSubmatch(line); m != nil {
				ln, _ := strconv.Atoi(m[2])
				out = append(out, Frame{Index: -1, File: m[1], Line: ln, Call: "thrown"})
			}
		}
	}
	return out
}
