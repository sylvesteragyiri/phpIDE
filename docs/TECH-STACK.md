# phpIDE Technology Stack

| | |
|---|---|
| **Document version** | 1.0 |
| **Status** | Proposed |
| **Related documents** | [PRD.md](PRD.md), [ROADMAP.md](ROADMAP.md), [FEATURES.md](FEATURES.md) |

phpIDE is a native desktop IDE: a **Go** backend with a **React** UI, packaged with **Wails**. It does not use Electron, VS Code or Node.js. The main reason for this choice is performance: low memory use, near-zero CPU when idle, and fast response on large Laravel projects.

---

## 1. Performance Principles

Every technical decision below follows these rules.

1. **One Go process does the work. The UI only displays it.** Parsing, indexing, search, database access, log parsing and Git all run in Go. React draws what Go sends.
2. **Large data stays in Go.** Query results, log buffers, Redis keys and search hits are held in Go. The UI asks for the visible window (around 100 rows) and receives only that.
3. **Nothing runs until it is needed.** Language servers, the PHP metadata worker, database connections and the log bridge listener start on first use.
4. **Idle means idle.** File changes are detected through OS events, not polling. With no user activity, CPU use should be about 0%.
5. **Every keystroke path is local and incremental.** Syntax highlighting and parsing only redo the part of the file that changed.
6. **Measure in CI.** Startup time, memory, typing latency and indexing time are benchmarked on every change, against the budgets in [PRD §8](PRD.md#8-performance-requirements).

---

## 2. Process Model

```
phpIDE  (one Go binary)
│
├── Wails runtime ──► system web view ──► React UI
│                     (WebView2 on Windows, WKWebView on macOS, WebKitGTK on Linux)
│
├── Core services (goroutines, same process)
│     workspace + file watcher · quick open · Git · terminals (PTY)
│     Laravel index (tree-sitter) · LSP client · Xdebug client
│     databases (PostgreSQL, SQLite, Redis, LMDB) · log tailing
│     live-log bridge listener · Artisan runner · Claude Code connection · MCP server
│
└── Child processes (started only when needed)
      php            runtime metadata worker, artisan commands
      phpactor       PHP language server (or Intelephense, if the user installs it)
      rg             ripgrep, workspace text search
      git            Git operations
      claude         Claude Code CLI, in a terminal
      docker         Sail / Docker Compose commands
```

Compared with VS Code, there is no Electron main process, no bundled Chromium, no Node.js extension host, and no separate process per extension.

---

## 3. Stack by Layer

### 3.1 Desktop shell

| Tool | Use | Why |
|---|---|---|
| **Wails** (v2; move to v3 once it is stable) | Window, menus, Go↔UI bindings, packaging | Uses the operating system's own web view instead of shipping Chromium. Produces one binary per platform. |
| **WebView2 Evergreen runtime** (Windows) | Web view engine on Windows | Pre-installed on Windows 10 and 11 and shared with other apps, so it is not duplicated per application. |

### 3.2 UI

| Tool | Use | Why |
|---|---|---|
| **React 19 + TypeScript**, built with **Vite** | All UI | Team's existing skill. Vite produces small, fast bundles. |
| **CodeMirror 6** | Code editor | Renders only the visible lines and handles very large files. Modular, so we ship only what we use. Has built-in accessibility support. |
| **Lezer** grammars (`@lezer/php`, html, javascript, css, json, markdown, sql, yaml) | Syntax highlighting | Incremental parsing inside the UI, so highlighting never waits on Go. A **Blade grammar must be written** (mixed HTML + PHP + Blade directives). |
| **@codemirror/merge** | Diff editor (Git, Claude Code edits) | Same editor engine, no second component. |
| **xterm.js** with the WebGL renderer | Integrated terminal | GPU rendering keeps fast output (e.g. `npm install`, test runs) smooth. |
| **Glide Data Grid** | Database result grids | Canvas-based; stays smooth with millions of rows and wide tables. |
| **TanStack Virtual** | Lists whose rows vary in height (Redis/LMDB values, grids) | Only renders the visible rows. The explorer tree and the log list have fixed-height rows and use a few lines of own windowing instead; the log list asks Go for 200-row chunks of the visible window. |
| **Zustand** | UI state | Very small; avoids unnecessary re-renders. |
| **Material Icon Theme** (`material-icon-theme`, MIT) | File and folder icons | The same icon set as the popular VS Code extension. A build step (`ui/scripts/icons.mjs`) copies the SVGs into the app and writes compact lookup tables (≈35 KB gzipped), which load lazily after first paint. Icons are `<img>` files, so each one is fetched and decoded once, then cached. |

### 3.3 Go ↔ UI communication

| Path | Use | Why |
|---|---|---|
| Wails bindings and events (JSON) | Commands and small messages | Simple and typed. |
| Wails AssetServer custom handler serving **MessagePack** | Bulk data: grid pages, log windows, search results | Binary encoding avoids JSON cost for large payloads. |
| Batched terminal output (one event per animation frame, ~16 ms) | PTY output | Avoids flooding the UI with thousands of tiny messages. |

### 3.4 Go core libraries

| Area | Library | Notes |
|---|---|---|
| PHP / Blade parsing | `tree-sitter/go-tree-sitter` + `tree-sitter-php` | Incremental and error-tolerant. Parsing runs in C. Walk each tree in one batch to limit Go→C call overhead. |
| Recursive file watching | `rjeczalik/notify` | Uses FSEvents (macOS), ReadDirectoryChangesW (Windows) and inotify (Linux). Avoids `fsnotify` on macOS, which needs one file handle per watched file. Events are batched (one `fs:changed` per 75 ms, "overflow" above 2,000 paths) and `.git/` internals are dropped. On Linux, inotify needs one watch per folder, `vendor/` and `node_modules/` included. Debug builds print notify's own debug log, because both use the `debug` build tag. |
| Following log files | Own follower (`internal/logs/tail`): stat poll every 500 ms plus the workspace watcher's events | Handles truncation, replacement and rotation by comparing file identity and size; reads at most the last 2 MB on open. No extra watcher library. |
| Workspace text search | Own Go searcher (`internal/search/text.go`) over the quick open index, one worker per CPU, Go `regexp` | Changed from the plan to bundle **ripgrep**: the index already follows `.gitignore` and the watcher, nothing extra ships, and 5,000 PHP files search in about 35 ms. Bundle ripgrep later if benchmarks on large repositories ask for it. |
| Quick open (fuzzy file match) | Own scorer (`internal/search`) over an in-memory file list kept current by the watcher | Name matches beat folder matches, contiguous beats scattered, word starts and camelCase count. 2–7 ms per keystroke on 100,000 paths. |
| `.gitignore` matching | Own matcher (`internal/ignore`) | Nested files, negation, `**`, folder-only patterns. Quick open leaves out what Git ignores, as VS Code does. |
| Git | `git` CLI with `--porcelain=v2` | Fast and respects the user's Git config. Pure-Go Git libraries are too slow for `status` on large repos. |
| Terminal | `creack/pty` (macOS/Linux) + ConPTY (Windows), e.g. via `aymanbagabas/go-pty` | |
| LSP client | Own JSON-RPC client over stdio (`internal/lsp`) with only the protocol types phpIDE uses; `@codemirror/autocomplete` and `@codemirror/lint` in the editor | Changed from `go.lsp.dev/protocol`: the client needs a few dozen fields, not the whole protocol, and no dependency comes with it. Talks to Phpactor and Intelephense now; the TypeScript, Vue, CSS and Tailwind servers later. The editor side loads with the first PHP file. |
| Xdebug | Own DBGp client (`encoding/xml`) | DBGp is a small protocol; no Node debug adapter needed. |
| PostgreSQL | `jackc/pgx` v5 | Fastest Go driver. Streams rows; context cancellation cancels the query on the server. |
| SQLite | `mattn/go-sqlite3` | |
| LMDB | `PowerDNS/lmdb-go` | Read-only transactions; zero-copy reads. |
| Redis | `redis/go-redis` v9 | Pipelined `SCAN`. |
| Secrets | `zalando/go-keyring` | Windows Credential Manager, macOS Keychain, Linux Secret Service. |
| Index snapshot on disk | `tinylib/msgp` (generated MessagePack) | Fast save/load of the Laravel index between sessions. |
| Change detection | `cespare/xxhash/v2` | Skips unchanged files on restart and branch switch. |
| Claude Code IDE connection | `gorilla/websocket` (server), `google/uuid` (auth token) | The CLI connects over WebSocket; see [CLAUDE-CODE-IDE.md](CLAUDE-CODE-IDE.md). |
| Concurrency | goroutines, `errgroup`, `context` | Every long operation is cancellable. |
| Logging | `log/slog` | |

### 3.5 Laravel bridge (Composer package)

| Tool | Use |
|---|---|
| PHP 8.1+, no extra dependencies | `phpide/laravel-bridge`, installed as a dev dependency |
| `phpbench` | Overhead benchmarks in the package's CI |

Performance rules for the bridge: buffer entries during a request and send them once in Laravel's `terminating()` callback. Under PHP-FPM that runs after the response is sent. In queue workers and Octane, send after each job or every few hundred milliseconds. Use a persistent, non-blocking socket with a hard timeout.

### 3.6 Build, release, test

| Area | Tool |
|---|---|
| Build | `scripts/build.ps1` (Windows) and `scripts/build.sh` (macOS, Linux, Git Bash): `build`, `run`, `dev`, `test`, `clean`. Underneath: Go, Vite, and the Wails CLI for `dev`. |
| CI | GitHub Actions, using native runners for Windows / macOS / Linux on x64 and arm64 (cgo makes cross-compiling painful) |
| Signing | Authenticode (Windows), Apple notarization (macOS) |
| Auto-update | Signed update manifest (ed25519). Binary replacement on Windows/Linux, app-bundle replacement on macOS. |
| Go tests | `go test`, with fixture Laravel apps (10.x, 11.x, 12.x, latest) |
| UI tests | Vitest + React Testing Library. UI also runs in a normal browser against mocked Go bindings during development. |
| End-to-end | `test/e2e`: debug builds run a script named by `PHPIDE_E2E_SCRIPT` in the page, which drives the UI with in-page events (Wails' WebView2 loader rules out a DevTools port). The same approach works on all three platforms; window captures are Windows-only for now. |

---

## 4. Measuring Performance

| What | Tool |
|---|---|
| Go CPU, memory, goroutines | `pprof` (enabled in dev builds), `go tool trace` |
| Go benchmarks and regressions | `go test -bench` + `benchstat`; CI fails on a regression larger than about 10% |
| UI rendering | React Profiler; WebView2 DevTools (Windows) and Safari Web Inspector (macOS) |
| Typing latency | Instrumented keypress-to-paint timing in dev builds |
| Whole-app memory and CPU | Scripted runs on the reference project, comparing phpIDE with VS Code + typical Laravel extensions on the same machine |
| Reference projects | A large open-source Laravel app (e.g. Firefly III or Monica), a generated 5,000-file project, and 1 GB log files |

Go-specific rules:

- Store the index as slices of structs with integer IDs and interned strings, not millions of small linked objects. That keeps garbage-collection pauses well under a millisecond.
- Set `GOMEMLIMIT` so memory stays bounded on very large projects.
- Go's `regexp` is safe but slower than some engines: check a literal substring first (`bytes.Contains`), then run the regex only on candidate lines.

---

## 5. Alternatives Considered

| Option | Decision |
|---|---|
| Fork VS Code (Code-OSS, Electron) | **Rejected.** Memory and CPU use are the main reason for building phpIDE. |
| Gio (pure Go, GPU-drawn UI) | **Rejected for now.** Lightest option, but the code editor, text input for all languages and accessibility would all be built from scratch. |
| Flutter desktop | **Rejected.** Code-editor widgets are immature, and a Dart↔Go bridge adds a layer. |
| C++ for the backend | **Rejected.** Higher development cost and memory-safety risk; Go is fast enough for the targets. |
| Rust for the backend | **Rejected.** Not a team skill. |
| Node.js database drivers or language server | **Rejected.** Would bring back a Node process and its memory use. |

## 6. Known Risks

| Risk | Mitigation |
|---|---|
| WebKitGTK on Linux is slower than WebView2 / WKWebView | Benchmark early (Phase 0); keep DOM small; canvas grid and WebGL terminal reduce DOM load |
| Web view engines behave differently per OS | UI test matrix on all three engines each release |
| cgo complicates builds | Native CI runners per platform; prebuilt, cached toolchains |
| Wails v3 is not yet stable | Start on v2; isolate Wails-specific code behind a small interface |
| Phpactor needs PHP on the host (Sail users may not have it) | Option to run the language server inside the runtime container, with path mapping |
| The TypeScript/Vue/Tailwind language servers need Node.js | Optional, downloaded on first use only for users who open those file types |
