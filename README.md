# phpIDE

A fast, native, Laravel-first IDE. Go backend, React UI, packaged with [Wails](https://wails.io). No Electron, no Node.js runtime.

> **Status:** Phase 0 (core editor & Claude Code). See the [roadmap](docs/ROADMAP.md).

## Documentation

| Document | Contents |
|---|---|
| [docs/PRD.md](docs/PRD.md) | Product requirements |
| [docs/TECH-STACK.md](docs/TECH-STACK.md) | Technology choices and performance rules |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Phases and release gates |
| [docs/FEATURES.md](docs/FEATURES.md) | Feature catalog with IDs and acceptance criteria |
| [docs/mockups/](docs/mockups/README.md) | UI mockups |

## Project layout

```
phpIDE/
├── main.go                 Wails entry point
├── wails.json              Wails project config (frontend lives in ui/)
├── go.mod
├── internal/               Go backend — all heavy work happens here
│   ├── app/                Wails-bound App object, lifecycle, UI-callable methods
│   ├── ipc/                Bulk data to the UI (paged MessagePack windows)
│   ├── workspace/          Folders, trusted folders, file watching
│   ├── files/              Document I/O, large files, session / hot exit
│   ├── search/             Quick open, ripgrep workspace search
│   ├── git/                git CLI wrapper
│   ├── terminal/           PTY / ConPTY sessions
│   ├── settings/           Settings, keybindings, themes, VS Code import
│   ├── lsp/                Language Server Protocol client
│   ├── xdebug/             DBGp debugger client
│   ├── claude/             Claude Code CLI integration
│   ├── mcp/                Local MCP server (Laravel context for Claude)
│   ├── perf/               Metrics and pprof (dev builds)
│   ├── laravel/
│   │   ├── project/        Detection, version, packages
│   │   ├── runtime/        Sail / Docker / WSL / Herd / local PHP, path mapping
│   │   ├── index/          tree-sitter analyzer and Laravel index
│   │   ├── metadata/       Optional PHP worker for runtime metadata
│   │   └── artisan/        Artisan discovery, execution, processes
│   ├── db/
│   │   ├── conn/           Connection manager, .env import, keychain
│   │   ├── results/        Paged result sets
│   │   ├── postgres/  sqlite/  redis/  lmdb/
│   └── logs/
│       ├── tail/           Log file discovery and tailing
│       ├── parser/         Monolog parser
│       ├── bridge/         Listener for phpide/laravel-bridge
│       └── buffer/         Log buffer, grouping, filtering
├── ui/                     React + TypeScript + Vite
│   └── src/
│       ├── shell/          Layout, activity bar, panels, status bar, palette
│       ├── editor/         CodeMirror 6 setup
│       ├── terminal/       xterm.js
│       ├── components/     Shared UI (virtual lists, trees, grid)
│       ├── ipc/            Wails bindings and data-window wrappers
│       ├── state/          Zustand stores
│       ├── theme/          Theme tokens, VS Code theme mapping, file icons (Material Icon Theme)
│       └── views/          explorer, search, git, laravel, database, logs, artisan, claude
├── grammars/
│   ├── blade/              Lezer Blade grammar (highlighting)
│   └── queries/            tree-sitter queries (Laravel analysis)
├── rules/                  Declarative Laravel API rules
├── test/
│   ├── fixtures/           Fixture Laravel apps
│   ├── log-corpus/         laravel.log samples for parser tests
│   └── e2e/                End-to-end smoke tests
├── bench/                  Performance harness and budgets
├── scripts/                build.ps1 / build.sh — build, run, dev, test, clean
├── build/                  Wails build assets; output in build/bin/
└── docs/
```

The Laravel bridge Composer package (`phpide/laravel-bridge`) lives in a separate repository.

## Development

Prerequisites:

- Go 1.25+
- Node.js 20+
- Windows: WebView2 runtime (pre-installed on Windows 10/11). macOS: Xcode command-line tools. Linux: `libgtk-3-dev` and `libwebkit2gtk-4.1-dev`.
- For `dev` only: Wails CLI v2 — `go install github.com/wailsapp/wails/v2/cmd/wails@latest`
- A C compiler (cgo) will be needed once tree-sitter, SQLite and LMDB are added.

| Command | Windows (PowerShell) | macOS / Linux / Git Bash |
|---|---|---|
| Release build → `build/bin/phpide` | `.\scripts\build.ps1` | `./scripts/build.sh` |
| Debug build and run (console logs, devtools) | `.\scripts\build.ps1 run` | `./scripts/build.sh run` |
| Hot-reload development | `.\scripts\build.ps1 dev` | `./scripts/build.sh dev` |
| Go and UI tests | `.\scripts\build.ps1 test` | `./scripts/build.sh test` |
| Remove build output | `.\scripts\build.ps1 clean` | `./scripts/build.sh clean` |

End-to-end tests drive the real debug build: `node test/e2e/run.mjs` after `build.ps1 run` (see [test/e2e](test/e2e/README.md)). They need `php` on `PATH`.

Known limitations of the current build are listed in [docs/KNOWN-ISSUES.md](docs/KNOWN-ISSUES.md).

To work on the UI without the Wails CLI, run `npm run dev` in `ui/` and open the printed URL in a browser. With no Go backend, the UI uses an in-memory mock (a sample Laravel project and an echo terminal). `?welcome` starts with no folder open; `?open=routes/web.php,app/Models/Order.php` opens files at startup.

If PowerShell blocks the script, run it as `powershell -ExecutionPolicy Bypass -File .\scripts\build.ps1 run`.

The version defaults to `git describe` (or `0.0.0-dev`); set `PHPIDE_VERSION` to override it.

## File icons

File and folder icons come from [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) by Philipp Kief (MIT). `ui/scripts/icons.mjs` generates the icon files and lookup tables during the UI build; Laravel-specific additions are in `ui/scripts/laravel-icon-associations.json`. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Licence

MIT — see [LICENSE](LICENSE).
