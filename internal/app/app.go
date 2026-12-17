package app

import (
	"context"
	"runtime"
	"sync"

	wruntime "github.com/wailsapp/wails/v2/pkg/runtime"

	"phpide/internal/ipc"
)

// Version is set at build time with -ldflags "-X phpide/internal/app.Version=...".
var Version = "0.0.0-dev"

// EventCloseRequested asks the UI to resolve unsaved changes before the window
// closes; the UI then calls Quit, or does nothing to stay open.
const EventCloseRequested = "app:closeRequested"

// App is bound to the UI through Wails. Its exported methods are callable from React.
type App struct {
	rt *ipc.Runtime

	mu       sync.Mutex
	dirty    int  // unsaved editors, as reported by the UI
	quitting bool // Quit was called: close without asking
}

// New creates the application object.
func New(rt *ipc.Runtime) *App { return &App{rt: rt} }

// Info describes the running application.
type Info struct {
	Version string `json:"version"`
	OS      string `json:"os"`
	Arch    string `json:"arch"`
}

// GetInfo returns the application version and platform.
func (a *App) GetInfo() Info {
	return Info{Version: Version, OS: runtime.GOOS, Arch: runtime.GOARCH}
}

// SetDirtyCount tells the app how many editors have unsaved changes.
func (a *App) SetDirtyCount(n int) {
	a.mu.Lock()
	a.dirty = n
	a.mu.Unlock()
}

// Quit closes the window without asking about unsaved changes.
func (a *App) Quit() {
	a.mu.Lock()
	a.quitting = true
	a.mu.Unlock()
	if ctx := a.rt.Context(); ctx != nil {
		wruntime.Quit(ctx)
	}
}

// BeforeClose returns the Wails OnBeforeClose hook. It keeps the window open
// and asks the UI when there are unsaved changes (EDT-004). It is a function
// rather than a method so the UI cannot call it: Wails binds every exported method.
func BeforeClose(a *App) func(context.Context) bool { return a.beforeClose }

func (a *App) beforeClose(context.Context) (prevent bool) {
	a.mu.Lock()
	ask := a.dirty > 0 && !a.quitting
	a.mu.Unlock()
	if ask {
		a.rt.Emit(EventCloseRequested, nil)
	}
	return ask
}
