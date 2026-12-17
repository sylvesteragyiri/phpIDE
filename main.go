// Command phpide is the phpIDE desktop application.
package main

import (
	"embed"
	"log"
	"os"
	"strings"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"

	"phpide/internal/app"
	"phpide/internal/claude"
	"phpide/internal/files"
	"phpide/internal/git"
	"phpide/internal/ipc"
	"phpide/internal/laravel"
	"phpide/internal/logs"
	"phpide/internal/lsp"
	"phpide/internal/search"
	"phpide/internal/terminal"
	"phpide/internal/workspace"
)

//go:embed all:ui/dist
var assets embed.FS

func main() {
	rt := ipc.NewRuntime()
	ws := workspace.New(rt, e2eWorkspaceOptions()...)
	fs := files.New(ws)
	term := terminal.New(rt, ws)
	rt.OnShutdown(term.CloseAll)
	// created before a folder opens: they listen for workspace events
	quick := search.New(rt)
	lar := laravel.New(rt, ws, term)
	logView := logs.New(rt)
	cl := claude.New(rt, term, app.Version)
	scm := git.New(rt, term)
	php := lsp.New(rt)
	claude.SetDiagnostics(cl, func() map[string][]lsp.Diagnostic { return lsp.AllDiagnostics(php) })
	application := app.New(rt)

	// `phpide <folder>` opens a folder at startup (PLAT-002).
	if dir := firstPathArg(os.Args[1:]); dir != "" {
		if _, err := ws.Open(dir); err != nil {
			log.Printf("open %s: %v", dir, err)
		}
	}

	err := wails.Run(&options.App{
		Title:            "phpIDE",
		Width:            1440,
		Height:           900,
		MinWidth:         800,
		MinHeight:        500,
		BackgroundColour: &options.RGBA{R: 21, G: 23, B: 28, A: 255},
		AssetServer:      &assetserver.Options{Assets: assets},
		OnStartup:        rt.Startup,
		OnDomReady:       e2eOnDomReady(),              // debug builds: runs PHPIDE_E2E_SCRIPT
		OnBeforeClose:    app.BeforeClose(application), // asks about unsaved changes
		OnShutdown:       rt.Shutdown,                  // stops terminals, the file watcher and log polling
		Bind:             []interface{}{application, ws, fs, term, quick, lar, logView, cl, scm, php},
	})
	if err != nil {
		log.Fatal(err)
	}
}

func firstPathArg(args []string) string {
	for _, a := range args {
		if !strings.HasPrefix(a, "-") {
			return a
		}
	}
	return ""
}
