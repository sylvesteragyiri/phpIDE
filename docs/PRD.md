# Product Requirements Document (PRD)
# phpIDE — A Fast, Native, Laravel-First IDE

| | |
|---|---|
| **Product name** | phpIDE (working title) |
| **Product type** | Standalone, open-source native desktop IDE (Go + Wails + React) |
| **Category** | Developer Tools / PHP / Laravel |
| **Document version** | 3.0 |
| **Status** | Proposed |
| **Platforms** | Windows 10/11 (x64, arm64), macOS 12+ (Intel, Apple Silicon), Linux (x64, arm64; .deb, .rpm, AppImage) |
| **Business model** | Free and open-source (MIT) |
| **Related documents** | [TECH-STACK.md](TECH-STACK.md), [ROADMAP.md](ROADMAP.md), [FEATURES.md](FEATURES.md), [mockups](mockups/README.md) |

> **Version history.**
> v1.0 described a VS Code extension. v2.0 described a fork of VS Code (Code-OSS, Electron) that runs VS Code extensions.
> **v3.0 replaces both with a native IDE written in Go**, because VS Code's and Electron's memory and CPU use are the main problem the product must solve. VS Code extensions are no longer supported. Claude Code is integrated through its CLI, and other languages through the LSP and DAP standards.

---

## 1. Product Overview

### 1.1 Vision

A fast, light Laravel IDE that looks and feels familiar to VS Code users, understands Laravel applications as deeply as PhpStorm, and uses a fraction of the memory and CPU of either.

### 1.2 Why a native IDE

| Need | VS Code + extensions (Electron) | phpIDE (Go + system web view) |
|---|---|---|
| Memory and CPU | Bundled Chromium, a Node.js extension host, and a process per heavy extension. Memory grows with each extension; background CPU from extensions and file watchers. | One Go process plus the operating system's web view. No Node.js, no extension host. Idle CPU near zero. |
| Laravel intelligence | Spread across several extensions with different authors and quality | Built in and consistent |
| Database tools | Separate extension or separate app | Built in, connected from `.env` |
| Laravel logs | Open `laravel.log` as a text file | Built-in live Logs panel |
| Setup | Find and configure many extensions | One download |

### 1.3 Mission

Make professional Laravel development fast and accessible to every developer in a single, free, open-source tool.

### 1.4 Core value proposition

Download one small application, open a Laravel project, and immediately get Laravel-aware completion and navigation, a database client connected from `.env`, a live stream of `laravel.log`, an Artisan runner, and Claude Code integrated in the editor, while using far less memory and CPU than VS Code.

---

## 2. Problem Statement

1. **Heavy tools.** VS Code (Electron) and PhpStorm (JVM) use a lot of memory and CPU, especially with many extensions or plugins on large projects. Developers on laptops feel this as fan noise, battery drain and slow typing.
2. **Incomplete Laravel intelligence in VS Code.** Existing extensions offer basic completion but little understanding of routes, Eloquent models, the service container or Blade data flow.
3. **Fragmented tooling.** A typical setup combines a PHP language server, Blade support, a separate database GUI, a terminal for Artisan, and `tail -f` for logs.
4. **Logs are read as files.** Multi-line stack traces in large, rotating log files, often inside Docker/Sail containers.
5. **Database access needs a separate tool,** and the editor never learns the schema the database client already knows.
6. **Cost.** PhpStorm's subscription is a barrier for students, freelancers and independent developers.
7. **AI assistants.** Developers want Claude Code available inside their editor, with access to what they are looking at.

---

## 3. Goals and Non-Goals

### 3.1 Primary goals

1. Ship a native desktop IDE for Windows, macOS and Linux that uses **at most half the memory of VS Code** in an equivalent Laravel setup, with **near-zero idle CPU** (see §8).
2. Provide a complete core editor: editing, search, Git, terminal, settings, themes and keybindings familiar to VS Code users.
3. Integrate **Claude Code**: the CLI runs inside the IDE and connects to the editor for context and diff review.
4. Provide built-in database tooling for **PostgreSQL, SQLite, LMDB and Redis**.
5. Provide a built-in **Laravel Logs** panel that streams entries live, from log files or directly from Laravel through a bridge package.
6. Provide first-class **Artisan** integration.
7. Provide deep Laravel intelligence: routes, Eloquent, Blade, config, translations, service container, facades, validation.
8. Remain free and open-source.

### 3.2 Secondary goals

- Livewire, Inertia.js and Filament support.
- Laravel project explorer and a process manager (`serve`, `queue:work`, `npm run dev`, …).
- Xdebug debugging, test runner, Pint and PHPStan/Larastan integration.
- A local MCP server that gives Claude Code accurate Laravel context.

### 3.3 Non-goals

- Running VS Code extensions or implementing the VS Code extension API.
- Using Electron, Code-OSS or a Node.js extension host.
- A general plugin marketplace in 1.0 (see Open Questions for a later plugin system).
- Replacing the PHP runtime, Composer or Artisan.
- Being a general-purpose database administration suite.
- Reproducing proprietary JetBrains or Microsoft code, assets or branding.

---

## 4. Target Audience

| Persona | Needs |
|---|---|
| **A. Freelance Laravel developer** | One fast tool for code, DB, logs and Artisan; runs well on a laptop. |
| **B. Professional / team developer** | Deep Eloquent intelligence, refactoring, diagnostics, Docker/Sail workflows, large projects without slowdowns. |
| **C. Laravel beginner / student** | Helpful completion, visible errors in the Logs panel, guided Artisan forms; works on modest hardware. |
| **D. AI-assisted developer** | Uses Claude Code daily and wants it connected to the editor. |
| **E. Open-source contributor** | A clear Go + React codebase with modular Laravel features. |

---

## 5. Product Strategy and Platform Decision

### 5.1 Decision

phpIDE is a native application with a **Go** backend and a **React** UI, packaged with **Wails**, which uses the operating system's own web view (WebView2, WKWebView, WebKitGTK) instead of bundling Chromium. The code editor is **CodeMirror 6**. Full details and reasons are in [TECH-STACK.md](TECH-STACK.md).

### 5.2 Consequences

- **The core editor is ours to build.** Editing, search, Git, terminal, settings, keybindings and diff views are product work (roadmap Phases 0–1), not inherited from VS Code.
- **Familiar to VS Code users by design.** Same layout (activity bar, sidebar, editor, panel, status bar), VS Code-compatible default keybindings, import of VS Code settings, keybindings and color themes.
- **Language support through standards.** Any language with an LSP server can be added by configuration. Debugging uses Xdebug's DBGp protocol directly, and DAP for other debuggers later.
- **Claude Code through its CLI,** not the VS Code extension (§6.3).

### 5.3 Alternatives considered

| Option | Why not chosen |
|---|---|
| VS Code extension (PRD v1.0) | Keeps VS Code's memory and CPU cost; fragmented experience. |
| Code-OSS fork (PRD v2.0) | Electron's memory and CPU cost is the problem we are solving. |
| Eclipse Theia | Also browser/Node-based; similar resource profile. |
| Gio (pure Go UI) | Lightest, but the code editor, text input and accessibility would be built from scratch. |
| C++ (e.g. Qt) | Higher development cost. |

---

## 6. Functional Requirements

Priorities: **P0** = required for 1.0, **P1** = expected for 1.0 if possible, otherwise 1.x, **P2** = after 1.0.
Detailed, testable features with IDs are listed in [FEATURES.md](FEATURES.md).

### 6.1 Application Platform

**Priority: P0**

- Native installers for all target platforms; signed and notarized; auto-update from a signed feed.
- `phpide <path>` command-line launcher; single running instance per workspace.
- **Resource budgets enforced in CI** (§8).
- No telemetry by default; opt-in only.
- **Trusted folders:** untrusted folders open in restricted mode (no Artisan, no booting the app, no auto-connecting to databases, no bridge listener).
- First-run import from VS Code: settings that map to phpIDE, keybindings, and color themes (P1).
- Laravel default layout: Explorer, Laravel, Database, Logs views; Terminal, Laravel Logs and Artisan panels; Claude panel.

### 6.2 Core Editor

**Priority: P0** unless noted

- **Code editor** (CodeMirror 6): syntax highlighting for PHP, Blade, JS/TS, Vue, CSS, JSON, YAML, Markdown, SQL, `.env`; multi-cursor, column selection, bracket matching, auto-close, folding, indentation, word wrap, minimap (P1).
- **Large files:** files up to 50 MB open without freezing; above a threshold, open in a lightweight read-only mode.
- **Tabs and layout:** tabs, preview tabs, split editors, drag-and-drop, restore session and unsaved changes after restart (hot exit).
- **Find and replace** in file with regex; **workspace search and replace** (ripgrep) with include/exclude globs.
- **Command palette** and **quick open** (fuzzy file search), **Go to symbol**.
- **File explorer** with create/rename/move/delete, reveal active file, external change detection.
- **File icons:** Material Icon Theme by Philipp Kief (MIT) by default, with Laravel-specific folder and file additions and user-configurable associations.
- **Integrated terminal:** multiple terminals, split, shell detection (PowerShell, cmd, bash, zsh, fish, WSL), clickable file paths.
- **Git:** status, diff, stage/unstage hunks, commit, branches, pull/push, stash; blame and file history (P1).
- **Diff editor:** side-by-side and inline; used by Git and by Claude Code edit review.
- **Problems panel:** diagnostics from all language servers and Laravel analysis.
- **Settings:** UI and JSON (user and workspace); **keybindings:** VS Code-compatible defaults, customizable.
- **Themes:** built-in dark and light; VS Code color theme import (P1).
- **Multi-root workspaces** (P1).
- **Accessibility:** full keyboard navigation and screen reader support for all views (P1).

### 6.3 Claude Code Integration

**Priority: P0** (unless noted)

phpIDE does not run the Claude Code VS Code extension. It integrates the Claude Code **CLI**, which is the same engine the editor extensions use.

- **Detection:** find the `claude` CLI on `PATH` (and in WSL on Windows); if missing, show install instructions. phpIDE never installs it silently.
- **Claude panel:** a dedicated terminal panel (secondary sidebar by default) that runs `claude` in the workspace root; can be opened per project; survives layout changes.
- **IDE connection:** phpIDE implements the IDE connection the Claude Code CLI uses with supported editors, so Claude can see the current file and selection, open files in the editor, read diagnostics, and propose edits as diffs.
  - This connection mechanism is not a formally published API. **Phase 0 must verify it** with a prototype and document the exact behaviour. If it cannot be supported or changes, the fallback below still applies.
- **Diff review:** edits proposed by Claude open in phpIDE's diff editor to accept or reject.
- **Fallback (always available):** Claude runs in the terminal; files it changes reload automatically in open editors.
- **Send to Claude** (P1): send the selection, a log entry, a failed query or a diagnostic to the active Claude session.
- **Laravel context via MCP** (P1, §6.11): phpIDE registers a local MCP server in the project's `.mcp.json` (with the user's consent) so Claude can query routes, models, schema and recent errors.

### 6.4 Language Tools

**Priority: P0/P1**

- **LSP client** (P0) for any configured language server: completion, hover, definition, references, rename, diagnostics, code actions, formatting, signature help, semantic tokens, document symbols.
- **PHP language server** (P0): Phpactor (MIT) bundled as default; Intelephense supported if the user installs it. Option to run the server inside the Sail/Docker runtime with path mapping.
- **Other language servers** (P1): TypeScript/JavaScript, Vue, CSS, HTML, Tailwind CSS. They need Node.js, so they are optional and downloaded on first use.
- **Xdebug debugging** (P1): breakpoints (line, conditional), step in/over/out, call stack, variables, watch expressions, evaluate; path mapping for Sail/Docker; "listen for Xdebug" toggle in the status bar.
- **Formatting and static analysis** (P1): Laravel Pint on save; PHPStan/Larastan diagnostics in Problems.
- **Test runner** (P1): PHPUnit and Pest test tree; run or debug test at cursor; failures linked to source.
- **Composer** (P1): run `require`, `update`, scripts; show outdated packages.

### 6.5 Laravel Project Detection and Environment

**Priority: P0**

- Detect Laravel by `artisan` + `composer.json` requiring `laravel/framework`; read the version from `composer.lock`; detect installed ecosystem packages.
- Multi-root workspaces and monorepos with several Laravel apps.
- **Runtime detection** with a status bar picker: Laravel Sail, Docker Compose service, WSL, Laravel Herd/Valet, local PHP.
- **Path mapping** between container paths (e.g. `/var/www/html`) and local paths, used by logs, Artisan output, language servers and Xdebug.
- Non-Laravel PHP projects get generic PHP support only.

### 6.6 Laravel Intelligence

**Priority: P0/P1**

Built into the Go backend (tree-sitter parsing + Laravel index) and shown through the same editor features as LSP results:

- **Routes** (P0): name completion in `route()`, `to_route()`, `redirect()->route()`; go to definition; find usages; resource and API resource expansion; group awareness; missing-route diagnostics; code lenses on controller actions.
- **Eloquent** (P0): model discovery, attributes and casts, all relationship types, scopes, accessors/mutators, factories, custom builders and collections.
- **Database-backed columns** (P0): column completion and hover from the live database connection (§6.7) when available, otherwise from migrations.
- **Blade** (P0): directives, components (class and anonymous), `@props`, slots, view navigation, variables passed from controllers.
- **Config** (P0) and **translations** (P1): key completion, navigation, missing-key diagnostics.
- **Service container** (P0): bindings, interface → implementation, `app()` / injection navigation.
- **Facades, helpers, validation rules** (P1).
- **Refactoring** (P1): rename routes, views, components, translation keys with preview.

### 6.7 Database Tools

**Priority: P0** (PostgreSQL, SQLite, Redis), **P0 read-only / P1 write** (LMDB)

A **Database** view with a connection tree, query editors and data viewers. All database work runs in background goroutines with cancellation; the UI is never blocked, and result sets stay in Go and are paged to the UI.

#### 6.7.1 Connection management (all engines)

- Auto-import from `.env` (`DB_*`, `DB_URL`, `REDIS_*`) and `config/database.php`; update when `.env` changes.
- Manual connections with a form and connection-string input; test-connection button.
- Passwords in the operating system keychain, never in settings files.
- Environment tags (`local`, `staging`, `production`); production connections show a coloured status bar and require confirmation for any write.
- Per-connection read-only mode; TLS options; SSH tunnels (P1).
- Sail/Docker awareness: Compose service names (`pgsql`, `redis`, …) resolve to published host ports.

#### 6.7.2 PostgreSQL

- Object tree: databases, schemas, tables, views, materialized views, functions, sequences, indexes, types, triggers.
- SQL editor with completion from the live schema; run statement / selection / file; multiple result sets; cancel on the server.
- Result grid: virtualized, sortable, filterable; export and copy as CSV / JSON / Markdown / SQL `INSERT`.
- Data editor: inline edits become a previewed SQL script committed in one transaction.
- Structure view and DDL; `EXPLAIN` / `EXPLAIN ANALYZE` plan view (P1); open in `psql` terminal (P1).
- Query history; saved queries in `.phpide/queries/`.

#### 6.7.3 SQLite

- Auto-open `database/database.sqlite` (or `DB_DATABASE`); open `.sqlite`/`.db` files from the Explorer.
- Same editor, grid, data editor and structure view as PostgreSQL.
- Safe alongside a running app: WAL support, busy timeout, no lock held while idle, read-only open option.
- `PRAGMA` helpers (integrity check, foreign key check, journal mode) (P1).

#### 6.7.4 LMDB

- Open an environment directory; list main and named sub-databases with entry counts.
- Cursor-based key browser with prefix and range filters; memory use independent of database size.
- Value decoders: UTF-8, JSON, hex, MessagePack, PHP `serialize()`; hex dump of raw bytes.
- Environment statistics: map size and usage, page size, depth, entries, readers, last transaction.
- Read-only by default (read transactions never block the app's writer). Write mode (P1) in an explicit write transaction with confirmation.

#### 6.7.5 Redis

- Standalone Redis with ACL auth and TLS; database selector. Cluster and Sentinel (P2).
- Key browser using `SCAN` (never `KEYS`), pattern filter, tree grouped by `:`.
- Laravel awareness: `REDIS_PREFIX` / `laravel_database_` prefix, PHP-serialized cache values, queue lists and job payload decoding.
- Type-aware viewers/editors (string, hash, list, set, sorted set, stream); TTL view/edit; console with completion.
- Info dashboard and Pub/Sub viewer (P1); `MONITOR` (P2).
- Destructive commands require confirmation; blocked on production connections unless unlocked for the session.

#### 6.7.6 Integration with Laravel intelligence

- The live schema feeds Eloquent column completion, hover and diagnostics.
- From a model: open table, show structure. From a migration: compare with the live table.

### 6.8 Laravel Logs Panel

**Priority: P0**

A built-in panel that shows log entries as they are written, so developers never open `laravel.log` as a file.

**Mode A — File watching (default, no setup):**
- Discover log files from `config/logging.php`, `LOG_CHANNEL`, `LOG_STACK` (`single`, `daily`, custom paths).
- Read only the end of the file on open (default 2 MB), then stream new lines; follow daily rotation; handle truncation and replacement.
- Logs inside containers: through the bind-mounted project folder, or `docker compose exec … tail -F` (P1).

**Mode B — Live bridge from Laravel (opt-in):**
- Composer dev package `phpide/laravel-bridge`, offered with one click, never installed silently.
- Active only when `APP_ENV` is allowed (default `local`) and the IDE's discovery file exists.
- Listens to `Illuminate\Log\Events\MessageLogged`, so every channel is captured without editing `config/logging.php`.
- Sends structured entries (context as JSON, exceptions with structured stack frames, request/command/job context, correlation id) to phpIDE over a token-authenticated local TCP connection; works from Docker via `host.docker.internal`.
- Never slows or breaks the app: entries are buffered and sent after the response; failures are silent and counted.
- Optional extra streams (P2): queries, jobs, events, mail, cache.

**Display and interaction:**
- One structured row per log record (time, level, channel, message), expandable to full message, pretty-printed context and stack trace.
- Stack frames open the file at the line, with path mapping; vendor frames collapsed.
- Group by request/job/command; filter by level, channel, time; text and regex search; pause, jump to latest, clear view; copy as text/JSON/Markdown; "send to Claude" (P1).
- Panel badge and optional notification for new errors; optional Problems integration (P1).
- Stays responsive with 100,000+ buffered entries (buffer and filtering live in Go).

### 6.9 Artisan Integration

**Priority: P0**

- Command discovery from `php artisan list --format=json` in the selected runtime; includes custom and package commands; cached and refreshed on change.
- Artisan view (grouped, searchable, favourites, recent) and command palette entry.
- Dynamic forms built from each command's argument and option definitions, with a command-line preview.
- Execution in a terminal (interactive prompts work) or output panel; exit code and duration; cancel.
- Created files open automatically after `make:*`.
- Destructive commands (`migrate:fresh`, `db:wipe`, …) require confirmation naming the affected database; all commands confirm when `APP_ENV=production`; nothing runs in untrusted folders.
- Route list view from `route:list --json`.
- Tinker panel (P1); process manager for `serve`, `queue:work`, `schedule:work`, `reverb:start`, `horizon`, `npm run dev` (P1).

### 6.10 Laravel Project Explorer

**Priority: P1**

Tree with Routes, Models, Controllers, Middleware, Providers, Events, Listeners, Jobs, Notifications, Policies, Requests, Resources, Views, Components, Migrations, Commands; search, filter and context actions.

### 6.11 Laravel Context for AI (MCP)

**Priority: P1**

- A local, read-only MCP server inside phpIDE, registered in the project's `.mcp.json` with the user's consent, so the Claude Code CLI can query: route list, models and relationships, database schema (no row data), config keys (no `.env` values), recent log errors.
- Off by default; enabled per project. Tools that could expose row data or log contents need a separate opt-in. Secrets are never exposed.

### 6.12 Ecosystem Integrations

**Priority: P2**

Livewire, Inertia.js, Filament, and Horizon / Pulse / Telescope / Sanctum / Passport / Scout / Cashier / Octane / Reverb, activated only when the package is installed.

---

## 7. Technical Architecture

Summary below; libraries and reasons in [TECH-STACK.md](TECH-STACK.md).

```
┌────────────────────────────────────────────────────────────────────────┐
│ phpIDE (one Go binary, Wails)                                          │
│                                                                        │
│  React UI in the system web view                                       │
│   CodeMirror 6 editors · xterm.js terminals · Glide grid · panels      │
│        ▲  commands/events (JSON)     ▲  bulk data (MessagePack, paged)  │
│        ▼                             ▼                                 │
│  Go core services (goroutines)                                         │
│   workspace & watcher · search · Git · PTY terminals                   │
│   Laravel index (tree-sitter) · LSP client · Xdebug (DBGp)             │
│   DB: pgx · sqlite · lmdb · go-redis · log tailing & parser            │
│   bridge listener · Artisan runner · Claude connection · MCP server    │
└────────────────────────────────────────────────────────────────────────┘
      │ child processes, on demand
      ├─ phpactor / intelephense (LSP)     ├─ rg (search)     ├─ git
      ├─ php (metadata worker, artisan)    ├─ claude (CLI)    └─ docker compose
      ▼
┌────────────────────────────┐   JSON over TCP (localhost / host.docker.internal)
│ Laravel app                │ ─────────────────────────────────► bridge listener
│  └─ phpide/laravel-bridge  │   token-authenticated, dev only
└────────────────────────────┘
```

**Key rules**

1. All heavy work is in Go; the UI only renders. Large data stays in Go and is sent in visible windows.
2. Everything optional starts on first use.
3. File watching is event-driven and excludes `vendor/`, `node_modules/`, `storage/` (except log files).
4. Runtime metadata (booting the Laravel app through a long-running PHP worker) is optional and always falls back to static analysis.

---

## 8. Performance Requirements

Engineering targets, validated by CI benchmarks on a reference project (≈ 5,000 PHP files, 300 routes, 150 models) and compared with VS Code + typical Laravel extensions on the same machine. The Phase 1 performance gate confirms or adjusts them; CI tracks them from Phase 0.

### 8.1 Resource use

| Measure | Target |
|---|---|
| Memory, reference project open, idle (phpIDE + web view, excluding external language servers) | **< 300 MB**, and ≤ 50% of the VS Code comparison |
| Memory added by the Laravel index | < 80 MB for the reference project |
| Idle CPU (no input, Logs panel open, no new entries) | **< 1%** average over 5 minutes |
| Installer size | < 60 MB (excluding optional language servers) |

### 8.2 Responsiveness

| Operation | Target |
|---|---|
| Cold start to usable editor | < 1 s |
| Keypress to screen (10,000-line PHP file) | < 16 ms (one frame) |
| Open a 50 MB file | < 1 s |
| Laravel features ready (cached index) | < 1 s after open |
| Initial index (background) | < 30 s for the reference project |
| Laravel completion / navigation | < 50 ms / < 100 ms |
| Incremental re-index after save | < 200 ms |
| Quick open results | < 50 ms per keystroke |
| Log entry visible after being written | < 300 ms (file), < 100 ms (bridge) |
| Logs panel with 100,000 entries | Filter in < 100 ms; smooth scroll |
| Database grid first page | < 300 ms after the query returns |
| Redis key browser first page (1M keys) | < 300 ms |

---

## 9. Security and Privacy

- **Local-first.** No source code, schema, query results or log contents leave the machine, except what the user sends to Claude Code through the Claude CLI.
- **No telemetry by default.**
- **Secrets** in the OS keychain; `.env` values never in logs, diagnostics or the MCP server; optional masking of secrets in the Logs panel.
- **Trusted folders.** Untrusted folders: no Artisan, no booting the app, no auto DB connections, no bridge listener, no language servers that execute project code.
- **Local servers** (bridge listener, Claude IDE connection, MCP server) bind to loopback only (plus the Docker host gateway when enabled), on random ports, with per-session tokens.
- **Destructive operations** (Artisan, SQL writes, Redis flush, LMDB writes, truncating logs) require confirmation, with stronger confirmation on production.
- **Supply chain.** Signed installers and updates; dependency audit (`govulncheck`, `npm audit`) in CI.

---

## 10. User Experience Requirements

### 10.1 First-run experience

1. Optional import of VS Code settings, keybindings and color theme.
2. Open a folder; trust prompt; detect Laravel version and runtime ("Laravel 12 · Sail").
3. Check PHP, Composer and the `claude` CLI; explain how to fix anything missing.
4. Start background indexing with progress in the status bar.
5. Offer: import database connections from `.env`, open the Laravel Logs panel, enable live logs (bridge), open the Claude panel.

### 10.2 Settings

PHP runtime and path mappings, language servers, indexing exclusions, schema source, destructive-command list, Logs buffer and initial read size, bridge host/port, DB defaults, Claude CLI path, theme, keybindings, telemetry.

### 10.3 UI principles

- Looks and behaves like VS Code where that helps: layout, keybindings, command palette.
- Laravel features appear where developers already look: completion, hover, Go to Definition, panels, status bar.
- Long operations show progress and can be cancelled. Nothing blocks typing.

See the [mockups](mockups/README.md).

---

## 11. MVP / 1.0 Scope

| Area | Feature | Priority |
|---|---|---|
| Platform | Native app, installers, auto-update, resource budgets, trusted folders | P0 |
| Editor | Editor, tabs/splits, search, quick open, palette, explorer, terminal, Git, diff, settings, keybindings | P0 |
| Claude Code | CLI panel, IDE connection, diff review, fallback | P0 |
| Language tools | LSP client, Phpactor | P0 |
| Laravel | Detection, runtime, path mapping | P0 |
| Logs | Logs panel (file mode and live bridge) | P0 |
| Artisan | Discovery, forms, execution, safety, route list | P0 |
| Database | Connections, PostgreSQL, SQLite, Redis, LMDB (read-only) | P0 |
| Intelligence | Routes, models/relationships, DB-backed columns, Blade, config, container | P0 |
| Language tools | Xdebug, test runner, Pint, PHPStan, other language servers | P1 |
| Intelligence | Facades, helpers, translations, validation, refactoring | P1 |
| Laravel | Explorer, Tinker, process manager | P1 |
| AI | MCP server for Laravel context, "send to Claude" | P1 |
| Database | LMDB writes, SSH tunnels, EXPLAIN, Redis info/Pub-Sub | P1 |
| Ecosystem | Livewire, Inertia, Filament | P2 |

**1.0 success:** a developer installs one small application and does daily Laravel work — code, database, Redis, logs, Artisan, Git and Claude Code — without another tool, while using at most half the memory of VS Code.

---

## 12. Success Metrics

**Adoption:** downloads per release, weekly active installs (update checks), GitHub stars, contributors, bridge package installs.

**Performance:** memory and idle CPU vs. VS Code on the reference project (published each release); typing latency; startup time; crash-free sessions (≥ 99.5%).

**Quality:** completion and navigation accuracy on fixture projects (≥ 95% for routes/views/config); false diagnostic rate; log parsing accuracy (≥ 99%); Claude Code connection works with each new CLI release.

**Product:** % of users who connect a database in the first session, keep the Logs panel open, use the Claude panel; Artisan commands per active user per week.

**Primary success criterion:** Laravel developers make phpIDE their main tool because it is both faster and more Laravel-aware than what they used before.

---

## 13. Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Building a full editor takes longer than planned | Late 1.0 | Use CodeMirror 6 and proven libraries; Phases 0–1 focus only on the core editor; scope cuts listed per phase |
| Claude Code's IDE connection is undocumented or changes | Weaker integration | Verify in Phase 0; terminal + auto-reload fallback always works; MCP server for context uses a documented path; test each new CLI release |
| Users expect VS Code extensions | Adoption friction | Clear messaging; cover the most-used needs natively (Laravel, DB, Git, Docker commands, themes, keybindings); LSP for other languages |
| WebKitGTK on Linux performs worse | Slower Linux experience | Benchmark in Phase 0; canvas grid and WebGL terminal; keep DOM small |
| Web view differences between OSes | UI bugs | Test matrix on all three engines |
| cgo cross-platform builds | Slower releases | Native CI runners; cached toolchains |
| Performance targets missed | Core promise broken | Budgets measured in CI from Phase 0; go/no-go review at end of Phase 1 |
| Log bridge affects app performance | Distrust | Buffered sends after response, timeouts, dev-only activation, phpbench in CI |
| Phpactor accuracy/speed on huge projects | Weaker generic PHP | Support Intelephense; Laravel features don't depend on either |
| Laravel version differences | Wrong suggestions | Version-aware rules; fixture apps per major version |

---

## 14. Open Source and Licensing

- phpIDE and `phpide/laravel-bridge`: **MIT**.
- Main dependencies are permissively licensed (Wails, CodeMirror, xterm.js, tree-sitter, React, Material Icon Theme: MIT; pgx, go-redis: MIT/BSD; Phpactor: MIT; ripgrep: MIT/Unlicense). All bundled licences are listed in `THIRD_PARTY_NOTICES.md`.
- Repository layout:
  - `main.go`, `wails.json` — Wails entry point and project config
  - `internal/` — Go services (`app`, `workspace`, `files`, `search`, `git`, `terminal`, `settings`, `lsp`, `xdebug`, `claude`, `mcp`, `laravel/*`, `db/*`, `logs/*`)
  - `ui/` — React + TypeScript
  - `grammars/` — Lezer Blade grammar, tree-sitter queries
  - `rules/` — declarative Laravel rules (helpers that take route/view/config names, etc.) that contributors can extend without deep Go knowledge
  - separate repo — `phpide/laravel-bridge`
  - `docs/`

---

## 15. Open Questions

1. **Final product name.**
2. **Claude Code IDE connection:** confirm in Phase 0 exactly what the CLI expects from an IDE (discovery, transport, supported actions) and how stable it is.
3. **Plugin system after 1.0:** should third parties extend phpIDE? Options: external processes over a documented protocol (like LSP), or WebAssembly plugins. Not needed for 1.0.
4. **MySQL/MariaDB:** not in the requested scope but Laravel's most common database. Add in 1.0 or 1.x?
5. **Phpactor vs. Intelephense as default experience,** and whether to run the PHP language server inside the Sail container by default.
6. **Settings sync:** file-based export/import only, or a self-hostable sync?
7. **Wails v2 vs. v3** at project start, depending on v3's stability.
