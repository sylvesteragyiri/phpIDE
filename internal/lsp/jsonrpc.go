package lsp

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
	"sync"
)

// Conn is a JSON-RPC 2.0 connection with LSP's Content-Length framing.
type Conn struct {
	w   io.Writer
	wmu sync.Mutex

	mu      sync.Mutex
	nextID  int64
	pending map[int64]chan *wireMsg
	closed  error

	// OnNotify handles notifications from the server.
	OnNotify func(method string, params json.RawMessage)
	// OnRequest answers requests from the server; a nil result is sent as null.
	OnRequest func(method string, params json.RawMessage) (any, error)
}

type wireMsg struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  json.RawMessage `json:"params,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *RPCError       `json:"error,omitempty"`
}

// RPCError is a JSON-RPC error response.
type RPCError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

func (e *RPCError) Error() string { return fmt.Sprintf("%s (%d)", e.Message, e.Code) }

// ErrClosed is returned for calls on a closed connection.
var ErrClosed = errors.New("the language server stopped")

// NewConn starts reading r in the background; done is closed when r ends.
func NewConn(r io.Reader, w io.Writer) (*Conn, <-chan struct{}) {
	c := &Conn{w: w, pending: map[int64]chan *wireMsg{}}
	done := make(chan struct{})
	go func() {
		defer close(done)
		err := c.read(bufio.NewReaderSize(r, 64<<10))
		c.fail(err)
	}()
	return c, done
}

func (c *Conn) fail(err error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.closed != nil {
		return
	}
	if err == nil || errors.Is(err, io.EOF) {
		err = ErrClosed
	}
	c.closed = err
	for id, ch := range c.pending {
		close(ch)
		delete(c.pending, id)
	}
}

func (c *Conn) read(r *bufio.Reader) error {
	for {
		length := -1
		for {
			line, err := r.ReadString('\n')
			if err != nil {
				return err
			}
			line = strings.TrimRight(line, "\r\n")
			if line == "" {
				break
			}
			if k, v, ok := strings.Cut(line, ":"); ok && strings.EqualFold(strings.TrimSpace(k), "Content-Length") {
				length, _ = strconv.Atoi(strings.TrimSpace(v))
			}
		}
		if length < 0 || length > 256<<20 {
			return fmt.Errorf("bad Content-Length %d", length)
		}
		body := make([]byte, length)
		if _, err := io.ReadFull(r, body); err != nil {
			return err
		}
		var m wireMsg
		if err := json.Unmarshal(body, &m); err != nil {
			continue // skip garbage, keep the connection
		}
		c.dispatch(&m)
	}
}

func (c *Conn) dispatch(m *wireMsg) {
	switch {
	case m.Method != "" && len(m.ID) > 0: // request from the server
		go func() {
			var result any
			var err error
			if c.OnRequest != nil {
				result, err = c.OnRequest(m.Method, m.Params)
			}
			resp := map[string]any{"jsonrpc": "2.0", "id": m.ID}
			if err != nil {
				resp["error"] = RPCError{Code: -32601, Message: err.Error()}
			} else {
				resp["result"] = result
			}
			_ = c.write(resp)
		}()
	case m.Method != "": // notification
		if c.OnNotify != nil {
			c.OnNotify(m.Method, m.Params)
		}
	default: // response
		id, err := strconv.ParseInt(string(m.ID), 10, 64)
		if err != nil {
			return
		}
		c.mu.Lock()
		ch := c.pending[id]
		delete(c.pending, id)
		c.mu.Unlock()
		if ch != nil {
			ch <- m
		}
	}
}

func (c *Conn) write(v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	c.wmu.Lock()
	defer c.wmu.Unlock()
	if _, err := fmt.Fprintf(c.w, "Content-Length: %d\r\n\r\n", len(data)); err != nil {
		return err
	}
	_, err = c.w.Write(data)
	return err
}

// Call sends a request and decodes the result into result (if not nil). If
// ctx ends first, the server is told to cancel.
func (c *Conn) Call(ctx context.Context, method string, params, result any) error {
	c.mu.Lock()
	if c.closed != nil {
		c.mu.Unlock()
		return c.closed
	}
	c.nextID++
	id := c.nextID
	ch := make(chan *wireMsg, 1)
	c.pending[id] = ch
	c.mu.Unlock()
	if err := c.write(map[string]any{"jsonrpc": "2.0", "id": id, "method": method, "params": params}); err != nil {
		c.mu.Lock()
		delete(c.pending, id)
		c.mu.Unlock()
		return err
	}
	select {
	case m, ok := <-ch:
		if !ok {
			return ErrClosed
		}
		if m.Error != nil {
			return m.Error
		}
		if result != nil && len(m.Result) > 0 {
			return json.Unmarshal(m.Result, result)
		}
		return nil
	case <-ctx.Done():
		c.mu.Lock()
		delete(c.pending, id)
		c.mu.Unlock()
		_ = c.Notify("$/cancelRequest", map[string]any{"id": id})
		return ctx.Err()
	}
}

// Notify sends a notification.
func (c *Conn) Notify(method string, params any) error {
	c.mu.Lock()
	closed := c.closed
	c.mu.Unlock()
	if closed != nil {
		return closed
	}
	return c.write(map[string]any{"jsonrpc": "2.0", "method": method, "params": params})
}
