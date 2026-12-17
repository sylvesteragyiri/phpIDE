//go:build debug

package main

import (
	"context"
	"log"
	"os"
	"sync"

	wruntime "github.com/wailsapp/wails/v2/pkg/runtime"

	"phpide/internal/workspace"
)

// e2eWorkspaceOptions keeps tests out of the user's trusted-folder list:
// PHPIDE_TRUST_FILE names another file (debug builds only).
func e2eWorkspaceOptions() []workspace.Option {
	if f := os.Getenv("PHPIDE_TRUST_FILE"); f != "" {
		return []workspace.Option{workspace.WithTrustFile(f)}
	}
	return nil
}

// e2eOnDomReady runs the JavaScript file named by PHPIDE_E2E_SCRIPT in the page
// once it has loaded (debug builds only). End-to-end tests use it to drive the
// real app with in-page events: nothing is sent to the desktop, and Wails'
// WebView2 loader does not allow a DevTools port.
func e2eOnDomReady() func(context.Context) {
	script := os.Getenv("PHPIDE_E2E_SCRIPT")
	if script == "" {
		return nil
	}
	var once sync.Once
	return func(ctx context.Context) {
		once.Do(func() {
			js, err := os.ReadFile(script)
			if err != nil {
				log.Printf("e2e: %v", err)
				return
			}
			wruntime.WindowExecJS(ctx, string(js))
		})
	}
}
