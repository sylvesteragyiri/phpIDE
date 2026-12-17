package ipc

import (
	"context"
	"sync"

	wruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

// Runtime holds the Wails runtime context once the window has started, delivers
// events to the UI and to Go listeners, and runs shutdown hooks. It is not bound
// to the UI itself, so none of its methods are callable from JavaScript.
type Runtime struct {
	mu        sync.RWMutex
	ctx       context.Context
	listeners map[string][]func(data any)
	onStop    []func()
}

// NewRuntime creates an empty runtime holder.
func NewRuntime() *Runtime { return &Runtime{listeners: map[string][]func(any){}} }

// Startup is passed to Wails as OnStartup.
func (r *Runtime) Startup(ctx context.Context) {
	r.mu.Lock()
	r.ctx = ctx
	r.mu.Unlock()
}

// Shutdown is passed to Wails as OnShutdown. It runs the hooks in reverse order.
func (r *Runtime) Shutdown(context.Context) {
	r.mu.Lock()
	hooks := r.onStop
	r.onStop = nil
	r.mu.Unlock()
	for i := len(hooks) - 1; i >= 0; i-- {
		hooks[i]()
	}
}

// OnShutdown registers fn to run when the app closes.
func (r *Runtime) OnShutdown(fn func()) {
	r.mu.Lock()
	r.onStop = append(r.onStop, fn)
	r.mu.Unlock()
}

// Context returns the Wails context, or nil before startup.
func (r *Runtime) Context() context.Context {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.ctx
}

// On registers a Go listener for an event. Listeners run synchronously on the
// emitting goroutine, so they must return quickly.
func (r *Runtime) On(event string, fn func(data any)) {
	r.mu.Lock()
	r.listeners[event] = append(r.listeners[event], fn)
	r.mu.Unlock()
}

// Emit delivers an event to Go listeners and, once the window has started, to the UI.
func (r *Runtime) Emit(event string, data any) {
	r.mu.RLock()
	ctx := r.ctx
	ls := r.listeners[event]
	r.mu.RUnlock()
	for _, fn := range ls {
		fn(data)
	}
	if ctx != nil {
		wruntime.EventsEmit(ctx, event, data)
	}
}
