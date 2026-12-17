//go:build !debug

package main

import (
	"context"

	"phpide/internal/workspace"
)

// e2eOnDomReady does nothing in release builds; see e2e_debug.go.
func e2eOnDomReady() func(context.Context) { return nil }

// e2eWorkspaceOptions adds nothing in release builds; see e2e_debug.go.
func e2eWorkspaceOptions() []workspace.Option { return nil }
