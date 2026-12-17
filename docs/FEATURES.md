# phpIDE Feature Catalog

| | |
|---|---|
| **Document version** | 2.0 |
| **Status** | Proposed |
| **Related documents** | [PRD.md](PRD.md), [ROADMAP.md](ROADMAP.md), [TECH-STACK.md](TECH-STACK.md) |

This catalog breaks the [PRD](PRD.md) into individually trackable features. Each feature has a stable ID used in the [Roadmap](ROADMAP.md), issues and pull requests.

**Priority:** P0 = required for 1.0 · P1 = expected for 1.0, otherwise 1.x · P2 = post-1.0
**Phase:** roadmap phase in which the feature is planned (0–6)
**Status values** (to be maintained as work progresses): `Planned` · `In progress` · `Done` · `Deferred`

## Index

1. [Platform (PLAT)](#1-platform-plat)
2. [Core Editor (EDT)](#2-core-editor-edt)
3. [Claude Code (CLD)](#3-claude-code-cld)
4. [Language Tools (TOOL)](#4-language-tools-tool)
5. [Laravel Project & Runtime (LAR)](#5-laravel-project--runtime-lar)
6. [Laravel Logs (LOG)](#6-laravel-logs-log)
7. [Artisan (ART)](#7-artisan-art)
8. [Database — Common (DB)](#8-database--common-db)
9. [PostgreSQL (PG)](#9-postgresql-pg)
10. [SQLite (SQL)](#10-sqlite-sql)
11. [Redis (RED)](#11-redis-red)
12. [LMDB (LMDB)](#12-lmdb-lmdb)
13. [Language Intelligence Infrastructure (INT)](#13-language-intelligence-infrastructure-int)
14. [Routes (RTE)](#14-routes-rte)
15. [Blade (BLD)](#15-blade-bld)
16. [Config (CFG)](#16-config-cfg)
17. [Eloquent (ELO)](#17-eloquent-elo)
18. [Service Container (CON)](#18-service-container-con)
19. [Translations, Facades, Helpers, Validation (TRN, FAC, HLP, VAL)](#19-translations-facades-helpers-validation-trn-fac-hlp-val)
20. [Project Explorer (EXP)](#20-project-explorer-exp)
21. [Refactoring & Quick Fixes (REF)](#21-refactoring--quick-fixes-ref)
22. [Ecosystem (ECO)](#22-ecosystem-eco)
23. [AI Context (AI)](#23-ai-context-ai)
24. [Summary by Priority](#24-summary-by-priority)

---

## 1. Platform (PLAT)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| PLAT-001 | Native app shell | P0 | 0 | Go + Wails binary using the system web view; window, menus, activity bar, sidebar, editor area, panel, secondary sidebar and status bar; no Electron, Chromium or Node.js shipped. |
| PLAT-002 | CLI launcher and single instance | P0 | 0 | `phpide <path>` opens a folder or file; `phpide --goto file:line`; a second launch for the same workspace focuses the existing window. |
| PLAT-003 | Cross-platform signed installers | P0 | 1 | Windows x64/arm64 (installer + portable), macOS x64/arm64 (signed, notarized `.dmg`), Linux x64/arm64 (`.deb`, `.rpm`, AppImage) built in CI; installer < 60 MB. |
| PLAT-004 | Auto-update | P0 | 1 | Checks a signed (ed25519) manifest; downloads, verifies and applies updates; can be disabled; Linux packages can defer to the package manager. |
| PLAT-005 | Import from VS Code | P1 | 0 | With consent, imports mappable settings, keybindings and the active color theme; reports what could not be imported. |
| PLAT-006 | No telemetry by default | P0 | 0 | No network requests except update checks (which can be disabled); product telemetry only with explicit opt-in (verified by network capture test). |
| PLAT-007 | Laravel default layout | P1 | 2 | On a Laravel project: Explorer, Laravel, Database and Logs views; Terminal, Laravel Logs and Artisan panels; Claude panel; fully customizable. |
| PLAT-008 | Resource budgets in CI | P0 | 0 | CI measures startup, idle memory, idle CPU, typing latency and indexing time on the reference project and fails on budget violations or > 10% regressions ([PRD §8](PRD.md#8-performance-requirements)). |
| PLAT-009 | Trusted folders | P0 | 0 | Untrusted folders open in restricted mode: no Artisan, no app boot, no auto DB connection, no bridge listener, no language servers that execute project code; trust is remembered per folder. |

## 2. Core Editor (EDT)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| EDT-001 | Code editor | P0 | 0 | CodeMirror 6 editor; keypress-to-paint < 16 ms on a 10,000-line PHP file on all three web view engines. |
| EDT-002 | Syntax highlighting | P0 | 0 | Lezer-based, incremental: PHP, HTML, JS/TS, Vue, CSS, JSON, YAML, Markdown, SQL, `.env`; **Blade** via a custom grammar with embedded PHP and HTML. |
| EDT-003 | Large-file mode | P0 | 0 | Files up to 50 MB open in < 1 s; above a configurable size, open in a lightweight read-only mode without highlighting. |
| EDT-004 | Tabs, splits, session | P0 | 0 | Tabs with preview mode, pinning, dirty markers; split editors; drag-and-drop; session and unsaved changes restored after restart or crash (hot exit). |
| EDT-005 | Editing features | P0 | 0 | Multi-cursor, column selection, bracket matching, auto-close, indentation rules, code folding, word wrap, comment toggling, line move/duplicate. |
| EDT-006 | Find / replace in file | P0 | 0 | Case, whole word and regex options; replace all with single undo; match count. |
| EDT-007 | Workspace search and replace | P0 | 0 | ripgrep-based; include/exclude globs; respects `.gitignore`; streamed results; first results < 200 ms on the reference project; replace with preview. |
| EDT-008 | Command palette | P0 | 0 | All commands searchable with fuzzy matching and shown keybindings; recently used first. |
| EDT-009 | Quick open and go to symbol | P0 | 0 | Fuzzy file search from an in-memory index, < 50 ms per keystroke; go to symbol in file and in workspace. |
| EDT-010 | File explorer | P0 | 0 | Tree with create/rename/move/delete, reveal active file, file icons, event-based change detection (no polling); `vendor/` and `node_modules/` loaded lazily. |
| EDT-011 | Integrated terminal | P0 | 0 | Multiple and split terminals; shell detection (PowerShell, cmd, bash, zsh, fish, WSL); WebGL rendering; clickable `file:line` links; output batched per frame. |
| EDT-012 | Git | P0 | 0 | Status, file and hunk staging, commit, branch create/switch, pull/push/fetch, stash; changes shown in gutter; uses the `git` CLI. |
| EDT-013 | Git blame and history | P1 | 6 | Inline blame for the current line; file history with diffs. |
| EDT-014 | Diff editor | P0 | 0 | Side-by-side and inline diff; accept/reject per hunk where the source allows it (Git staging, Claude edits). |
| EDT-015 | Problems panel | P0 | 0 | Diagnostics from all sources (language servers, Laravel analysis, PHPStan) grouped by file; filter by severity; click to navigate. |
| EDT-016 | Settings | P0 | 0 | Settings UI and JSON files at user and workspace level; search; changes apply without restart where possible. |
| EDT-017 | Keybindings | P0 | 0 | VS Code-compatible defaults; customizable through UI and JSON; conflict detection. |
| EDT-018 | Themes | P1 | 0 | Built-in dark and light themes; import of VS Code color themes (JSON); editor and UI colours follow the theme. |
| EDT-019 | Multi-root workspaces | P1 | 2 | Several folders in one window, each with its own settings and Laravel features. |
| EDT-020 | Accessibility | P1 | 6 | Full keyboard navigation; screen reader labels on all custom views; high-contrast theme. |
| EDT-021 | Minimap | P1 | 6 | Optional minimap rendered on canvas; no measurable typing-latency cost. |
| EDT-022 | File icon theme | P0 | 0 | Material Icon Theme (Philipp Kief, MIT) icons in the explorer, tabs, quick open, search results and breadcrumbs; VS Code resolution rules (file name → longest extension → language); Laravel folder and file additions; light-theme variants; user associations in settings; icon data loaded lazily so it never delays first paint. |
| EDT-023 | Auto save and external changes | P0 | 0 | Auto save modes off / after delay / on focus change / on window change (VS Code's `files.autoSave`); files changed on disk reload in clean tabs; a change on disk to a tab with unsaved edits is never overwritten silently: saving reports the conflict and offers reload or overwrite; files deleted on disk are marked and not re-created by auto save; line endings and BOM kept on save. |

## 3. Claude Code (CLD)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| CLD-001 | CLI detection | P0 | 0 | Finds `claude` on `PATH` (and in WSL on Windows) or at a configured path; if missing, shows install instructions; never installs it silently. |
| CLD-002 | Claude panel | P0 | 0 | Terminal panel (secondary sidebar by default) running `claude` in the workspace root; restarts on request; keeps running across layout changes. |
| CLD-003 | IDE connection | P0 | 0 | phpIDE implements the connection the Claude Code CLI uses with supported IDEs, so Claude can read the current file and selection, open files and read diagnostics. Exact behaviour verified and documented early in Phase 0; tested against each new CLI release. |
| CLD-004 | Diff review | P0 | 0 | Edits proposed by Claude open in the diff editor (`EDT-014`) to accept or reject. |
| CLD-005 | Fallback mode | P0 | 0 | If the IDE connection is unavailable, Claude still works in the panel, and files it changes reload in open editors (with a conflict prompt if the editor has unsaved changes). |
| CLD-006 | Send to Claude | P1 | 6 | Send the selection, a log entry, a failed query or a diagnostic to the active Claude session as formatted context. |

## 4. Language Tools (TOOL)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| TOOL-001 | LSP client | P0 | 0 | Configurable language servers per file type; completion, hover, signature help, definition, references, rename (with preview), diagnostics, code actions, formatting, document symbols, semantic tokens; servers start on first matching file and stop when idle. |
| TOOL-002 | PHP language server | P0 | 0 | Phpactor bundled and configured by default; Intelephense used if installed; option to run the server inside the Sail/Docker runtime with path mapping. |
| TOOL-003 | Other language servers | P1 | 6 | TypeScript/JavaScript, Vue, CSS, HTML and Tailwind CSS servers downloaded on first use (they need Node.js); none started unless such files are opened. |
| TOOL-004 | Xdebug debugging | P1 | 6 | DBGp client in Go: listen toggle, line and conditional breakpoints, step in/over/out, call stack, variables, watch, evaluate; path mapping for Sail/Docker; works for HTTP requests, Artisan commands and tests. |
| TOOL-005 | DAP client | P2 | 7 | Generic Debug Adapter Protocol client for non-PHP debuggers. |
| TOOL-006 | Laravel Pint | P1 | 6 | Format file or project with Pint in the selected runtime; optional format on save; uses the project's `pint.json`. |
| TOOL-007 | PHPStan / Larastan | P1 | 6 | Runs on save (changed files) or on demand; results in Problems; respects the project's config and baseline. |
| TOOL-008 | Composer | P1 | 6 | Run `require`, `update`, `install`, scripts; list outdated packages; runs in the selected runtime. |
| TOOL-009 | Test runner | P1 | 6 | PHPUnit and Pest test tree; run/debug all, file, or test at cursor; failures linked to source lines; re-run failed. |

## 5. Laravel Project & Runtime (LAR)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| LAR-001 | Laravel project detection | P0 | 2 | Detected when `artisan` exists and `composer.json` requires `laravel/framework`; non-Laravel PHP projects get no Laravel UI. |
| LAR-002 | Version detection | P0 | 2 | Exact framework version read from `composer.lock`; falls back to constraint in `composer.json`. |
| LAR-003 | Package detection | P0 | 2 | Detects Livewire, Inertia, Filament, Sanctum, Horizon, Pail, Sail, Telescope, Pulse, Reverb, etc. from `composer.lock`; exposes list to other features. |
| LAR-004 | Multi-root and monorepo support | P0 | 2 | Each Laravel app in a workspace is detected independently with its own runtime, Artisan, Logs and DB connections. |
| LAR-005 | Runtime detection and picker | P0 | 2 | Detects Sail, Docker Compose service, WSL, Herd/Valet, local PHP; status bar picker overrides; PHP and Composer availability checked in the chosen runtime with fix-it guidance. |
| LAR-006 | Path mapping | P0 | 2 | Container paths (e.g. `/var/www/html`) map to local paths automatically for Sail and configurable for custom Docker setups; used by Logs, Artisan output links and language features. |
| LAR-007 | Status bar indicator | P0 | 2 | Shows Laravel version, runtime and indexing progress; click opens Laravel quick actions. |

## 6. Laravel Logs (LOG)

### 4.1 Panel and file mode

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| LOG-001 | Laravel Logs panel | P0 | 2 | Panel titled "Laravel Logs" in the panel area; app selector in multi-root workspaces; opens automatically on first Laravel project (configurable). |
| LOG-002 | Channel / file discovery | P0 | 2 | Reads `config/logging.php`, `LOG_CHANNEL`, `LOG_STACK`; finds `single`, `daily` and custom file channels; user can add extra log paths. |
| LOG-003 | Initial tail read | P0 | 2 | On open, reads only the last N bytes (default 2 MB, configurable) and starts at a record boundary; never loads a whole multi-GB file. |
| LOG-004 | Live streaming | P0 | 2 | New entries appear within 500 ms of being written, without the file being open in an editor. |
| LOG-005 | Daily rotation | P0 | 2 | With `daily` channel, switches to `laravel-YYYY-MM-DD.log` when a new day's file appears; earlier days selectable. |
| LOG-006 | Truncation / replacement handling | P0 | 2 | If the file shrinks or is replaced, streaming resumes from the start of the new content without duplicates or a crash. |
| LOG-007 | Monolog parser | P0 | 2 | Parses `[timestamp] env.LEVEL: message {context} [extra]`, multi-line messages and `[stacktrace]` blocks into one record each; ≥ 99% accuracy on the log corpus; unparseable lines shown as raw entries, never dropped. |
| LOG-008 | Entry rendering | P0 | 2 | Row shows time, colour-coded level, channel, first message line; expands to full message, pretty-printed context JSON, stack trace. |
| LOG-009 | Clickable stack frames | P0 | 2 | Each frame opens file at line (with path mapping); vendor frames collapsed by default with an expand toggle. |
| LOG-010 | Filtering and search | P0 | 2 | Filter by level, channel, time range; text and regex search with match highlighting; filters persist per workspace. |
| LOG-011 | Scroll and view controls | P0 | 2 | Pause/resume auto-scroll, jump to latest, clear view (file untouched), "Truncate log file" with confirmation. |
| LOG-012 | Copy and large buffers | P0 | 2 | Copy entry as text, JSON or Markdown; virtualized list holds 100,000 entries (configurable) and filters in < 100 ms. |

### 4.2 Enhancements

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| LOG-013 | Source indicator | P0 | 4 | Panel header shows whether entries come from file or bridge, and connection state of the bridge. |
| LOG-014 | Request grouping | P1 | 4 | With bridge data, entries can be grouped by request/correlation id, showing method, URL, route name. |
| LOG-015 | Error notifications | P0 | 4 | Panel tab badge counts unseen `error`+ entries; optional toast notification with "Show" action; configurable minimum level. |
| LOG-016 | Repeated-error grouping | P1 | 4 | Identical consecutive errors collapse into one row with a counter and first/last timestamps. |
| LOG-017 | Problems view integration | P1 | 6 | Optional: `error`+ entries appear in Problems at the top non-vendor frame; cleared with the view. |
| LOG-018 | Secret masking | P1 | 6 | Optional masking of common secret patterns (passwords, tokens, keys, values that match `.env` secrets) in displayed and copied entries. |
| LOG-019 | Container tail source | P1 | 6 | For logs not on a bind mount, streams via `docker compose exec <service> tail -F <path>`. |

### 4.3 Live bridge (`phpide/laravel-bridge`)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| LOG-020 | Bridge package | P0 | 4 | Installable with `composer require --dev phpide/laravel-bridge`; provider auto-discovered; supports Laravel 10–latest and PHP 8.1–latest; MIT. |
| LOG-021 | Safe activation | P0 | 4 | Active only when `APP_ENV` is in an allow-list (default `local`) **and** the IDE discovery file exists; otherwise registers nothing. |
| LOG-022 | Capture all log calls | P0 | 4 | Listens to `Illuminate\Log\Events\MessageLogged`; captures every channel without editing `config/logging.php`. |
| LOG-023 | Structured exceptions | P0 | 4 | Exceptions sent as class, message, code, file, line, and an array of frames (file, line, function, class); previous exceptions included. |
| LOG-024 | Execution context | P0 | 4 | Each entry includes correlation id and, where available: HTTP method, URL, route name, user id; console command; queue job class and id. |
| LOG-025 | Non-blocking, never throws | P0 | 4 | Send timeout ≤ 50 ms; failures swallowed and counted; median overhead < 1 ms per log call when IDE listens, < 0.1 ms when not (CI benchmark). |
| LOG-026 | Docker support | P0 | 4 | Connects to `host.docker.internal` from Sail/Docker; host overridable via `PHPIDE_BRIDGE_HOST`. |
| LOG-027 | IDE listener and discovery file | P0 | 4 | IDE listens on loopback (plus Docker host gateway when enabled) on a random port; writes `{port, token}` to a discovery file that is git-ignored; removes it on close. |
| LOG-028 | Token authentication | P0 | 4 | Messages without the current session token are rejected; token rotates each IDE session. |
| LOG-029 | One-click bridge install | P0 | 4 | "Enable live logs" action runs `composer require --dev phpide/laravel-bridge` in the selected runtime after confirmation; never installs silently. |
| LOG-030 | Live timeline | P2 | 7 | Optional streams for queries (with bindings and time), jobs, events, mail, cache; each toggleable; shown in a timeline view. |

## 7. Artisan (ART)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| ART-001 | Command discovery | P0 | 2 | Reads `artisan list --format=json` in the selected runtime; includes custom and package commands; cached; refreshed on changes to `app/Console`, `routes/console.php`, `composer.lock`. |
| ART-002 | Artisan view | P0 | 2 | Tree grouped by namespace, searchable, with descriptions on hover. |
| ART-003 | Command palette | P0 | 2 | `Artisan: Run Command…` with fuzzy search over all commands. |
| ART-004 | Dynamic forms | P0 | 2 | Form built from each command's argument/option definitions (required, optional, arrays, flags, defaults, help); command-line preview with copy. |
| ART-005 | Execution and output | P0 | 2 | Interactive commands run in a terminal (prompts work); non-interactive in an output channel; exit code and duration shown; cancel supported. |
| ART-006 | History and favourites | P0 | 2 | Recent commands with their arguments can be re-run; commands can be pinned. |
| ART-007 | Destructive-command safety | P0 | 2 | Configurable list (default: `migrate:fresh`, `migrate:reset`, `migrate:refresh`, `migrate:rollback`, `db:wipe`, `db:seed`, `queue:flush`) requires confirmation; all commands require confirmation when `APP_ENV=production`. |
| ART-008 | Trusted folders | P0 | 2 | No Artisan execution or command discovery in untrusted folders (`PLAT-009`). |
| ART-009 | Open generated files | P0 | 2 | After `make:*`, created files (parsed from output) open in the editor. |
| ART-010 | Route list view | P0 | 2 | Table from `route:list --json` with method, URI, name, action, middleware; filter; click opens controller method. |
| ART-011 | Tinker panel | P1 | 6 | REPL panel running `artisan tinker` in the selected runtime with history and multi-line input. |
| ART-012 | Process manager | P1 | 6 | Start/stop/restart `serve`, `queue:work`, `queue:listen`, `schedule:work`, `reverb:start`, `horizon`, `npm run dev`; status icons; per-process output; optional auto-start per project. |

## 8. Database — Common (DB)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| DB-001 | Background execution | P0 | 3 | Queries and scans run in goroutines with cancellation; the UI never blocks; result sets stay in Go and are paged to the UI as MessagePack. |
| DB-002 | Import from `.env` | P0 | 3 | Creates connections from `DB_*`, `DB_URL` and `REDIS_*`; updates when `.env` changes; marks them as "from project". |
| DB-003 | Import from `config/database.php` | P1 | 3 | Lists additional named connections (e.g. multiple databases) for one-click setup. |
| DB-004 | Manual connections | P0 | 3 | Form and connection-string input for each engine; test-connection button with clear error messages. |
| DB-005 | Secret storage | P0 | 3 | Passwords stored in the OS keychain (Windows Credential Manager, macOS Keychain, Linux Secret Service); never in settings files or logs. |
| DB-006 | Environment tags | P0 | 3 | `local` / `staging` / `production` tag; production shows coloured status bar and requires confirmation for any write. |
| DB-007 | Read-only mode | P0 | 3 | Per-connection read-only flag blocks write statements and editing UI. |
| DB-008 | TLS options | P0 | 3 | SSL mode, CA/cert/key files for PostgreSQL and Redis. |
| DB-009 | Sail/Docker host resolution | P0 | 3 | Compose service names (`pgsql`, `redis`, …) in `DB_HOST` resolve to the published host port. |
| DB-010 | SQL editor | P0 | 3 | `.sql` editor bound to a connection; completion of schemas, tables, columns, functions from the live schema. |
| DB-011 | Run statement / selection / file | P0 | 3 | Keyboard shortcuts for each; multiple statements produce multiple result tabs. |
| DB-012 | Query cancellation | P0 | 3 | Running query can be cancelled (server-side cancel for PostgreSQL). |
| DB-013 | Result grid | P0 | 3 | Virtualized, paginated, sortable, filterable; handles 1M-row results via paging without freezing; shows NULL distinctly; JSON/bytea cell viewers. |
| DB-014 | Export | P0 | 3 | Copy/export results as CSV, JSON, Markdown, SQL `INSERT`. |
| DB-015 | Query history | P0 | 3 | Per-connection history with time, duration and row count; searchable. |
| DB-016 | Saved queries | P1 | 3 | Saved to `.phpide/queries/` in the project so they can be committed and shared. |
| DB-017 | SSH tunnels | P1 | 6 | Connect through SSH with key or agent auth. |
| DB-020 | Open table from model | P0 | 5 | Code lens / context action on an Eloquent model opens its table in the active project connection. |
| DB-021 | Show structure from migration/model | P1 | 5 | Action shows the current live table structure beside a migration or model. |
| DB-030 | MySQL / MariaDB | P2 | 7 | Pending product decision (PRD Open Questions). |

## 9. PostgreSQL (PG)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| PG-001 | Object tree | P0 | 3 | Databases, schemas, tables, views, materialized views, functions, sequences, indexes, enums/types, triggers; lazy-loaded. |
| PG-002 | Table structure view | P0 | 3 | Columns (type, nullable, default), indexes, foreign keys, constraints. |
| PG-003 | DDL view | P1 | 3 | Generated `CREATE` statement for tables, views, functions. |
| PG-004 | Data editor | P0 | 3 | Inline edit/insert/delete rows; changes produce a SQL script the user previews, then commits in one transaction; rollback on error. |
| PG-005 | Table data browsing | P0 | 3 | Open table with paging, filters and sort generated as `WHERE`/`ORDER BY`. |
| PG-006 | EXPLAIN plan view | P1 | 6 | `EXPLAIN` / `EXPLAIN ANALYZE` rendered as a readable tree with cost and timing; `ANALYZE` warns that the query executes. |
| PG-007 | psql terminal | P1 | 6 | "Open in psql" starts `psql` in the integrated terminal with connection details, using the runtime's `psql` if local one is missing. |

## 10. SQLite (SQL)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| SQL-001 | Auto-open project database | P0 | 3 | `database/database.sqlite` (or path from `DB_DATABASE`) appears as a connection automatically. |
| SQL-002 | Open from Explorer | P0 | 3 | Right-click `.sqlite`, `.sqlite3`, `.db` files → "Open in Database". |
| SQL-003 | Shared editor features | P0 | 3 | Object tree, SQL editor, result grid, data editor, structure view as for PostgreSQL. |
| SQL-004 | Safe concurrent access | P0 | 3 | Works with WAL-mode DBs while the app is running; busy timeout; read-only open option; never holds a write lock while idle. |
| SQL-005 | PRAGMA helpers | P1 | 6 | One-click integrity check, foreign key check, journal mode display. |

## 11. Redis (RED)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| RED-001 | Connection | P0 | 3 | Standalone Redis with username/password (ACL), TLS, database index selector. |
| RED-002 | SCAN-based key browser | P0 | 3 | Never uses `KEYS`; incremental loading; first page < 300 ms on a 1M-key DB; pattern filter. |
| RED-003 | Namespace tree | P0 | 3 | Keys grouped by `:` (separator configurable) with counts of loaded keys. |
| RED-004 | Type-aware viewers/editors | P0 | 3 | String, hash, list, set, sorted set, stream; edit values and members; large collections paginated. |
| RED-005 | TTL display and edit | P0 | 3 | Shows remaining TTL; set/remove expiry. |
| RED-006 | Redis console | P0 | 3 | Command input with completion and history; results formatted by type. |
| RED-007 | Laravel prefix awareness | P0 | 3 | Understands `REDIS_PREFIX` / default `laravel_database_` and cache prefixes; option to hide prefixes in the tree. |
| RED-008 | Value decoding | P0 | 3 | Auto-detects and decodes PHP `serialize()`, JSON, MessagePack, and compressed values; raw view always available. |
| RED-009 | Laravel queue inspection | P0 | 3 | Shows `queues:*` lists, `:delayed` and `:reserved` sorted sets; decodes job payload (job class, attempts, data). |
| RED-010 | Destructive-command protection | P0 | 3 | `FLUSHDB`, `FLUSHALL`, pattern deletes require confirmation; blocked on production-tagged connections unless unlocked for the session. |
| RED-011 | Server info dashboard | P1 | 6 | Memory, clients, keyspace, hit rate, uptime from `INFO`. |
| RED-012 | Pub/Sub viewer | P1 | 6 | Subscribe to channels/patterns and view messages live; publish test messages. |
| RED-013 | Cluster / Sentinel | P2 | 7 | Connect to Redis Cluster and Sentinel setups. |
| RED-014 | MONITOR view | P2 | 7 | Live command stream with a performance warning and auto-stop timeout. |

## 12. LMDB (LMDB)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| LMDB-001 | Open environment | P0 | 3 | Open an LMDB environment directory (or `.mdb` file with `NOSUBDIR`) from the Database view or Explorer. |
| LMDB-002 | Sub-databases | P0 | 3 | Lists main DB and named sub-databases with entry counts. |
| LMDB-003 | Cursor-based key browser | P0 | 3 | Prefix search, range scan, page forward/back; memory use independent of DB size. |
| LMDB-004 | Value decoders | P0 | 3 | UTF-8, JSON, hex, MessagePack, PHP `serialize()`; key decoding (UTF-8/hex/integer); manual override per view. |
| LMDB-005 | Environment stats, read-only access | P0 | 3 | Shows map size, page size, depth, entries, readers, last txn id; uses read-only transactions so a running writer is not blocked. |
| LMDB-006 | Write mode | P1 | 6 | Add/edit/delete keys within an explicit write transaction with confirmation; warns about LMDB's single-writer limit; read-only remains default. |

## 13. Language Intelligence Infrastructure (INT)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| INT-001 | Laravel analyzer | P0 | 4 | Go service using tree-sitter; provides completion, hover, definition, references, symbols, diagnostics and rename for Laravel concepts through the same editor features as LSP results. |
| INT-002 | Laravel index | P0 | 4 | In-memory index (structs with integer IDs, interned strings) with a MessagePack snapshot on disk; files hashed with xxhash and re-parsed only when changed; re-index < 200 ms after a typical save; < 80 MB for the reference project. |
| INT-003 | Merge with PHP language server | P0 | 4 | Laravel results and PHP language server results (`TOOL-002`) are merged without duplicates; Laravel features keep working if no PHP language server is running. |
| INT-004 | Runtime metadata (optional) | P1 | 5 | With user permission in a trusted folder, boots the app via the PHP helper to read routes/bindings/config; always falls back to static analysis. |

## 14. Routes (RTE)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| RTE-001 | Route name completion | P0 | 4 | In `route()`, `to_route()`, `redirect()->route()`, `URL::route()`, `@route`-style Blade usage; shows URI and method in detail. |
| RTE-002 | Go to route definition | P0 | 4 | From a route name string to its `->name()` / resource definition. |
| RTE-003 | Route usages | P0 | 4 | Find all references to a route name across PHP and Blade. |
| RTE-004 | Resource expansion | P0 | 4 | `Route::resource()` / `apiResource()` produce the correct names, including `only`/`except`, `names`, nested and shallow resources. |
| RTE-005 | Group awareness | P0 | 4 | Name prefixes, URI prefixes, middleware, domains and controllers from groups applied to contained routes. |
| RTE-006 | Missing-route diagnostics | P0 | 4 | Warning on unknown route names; quick fix suggests nearest matches. |
| RTE-007 | Route parameter awareness | P1 | 5 | Completion/diagnostics for required route parameters in `route('name', [...])`. |

## 15. Blade (BLD)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| BLD-001 | View navigation | P0 | 4 | `view()`, `View::make()`, `@extends`, `@include*`, `@each`, `@component` go to the Blade file; namespaced (`package::view`) views supported. |
| BLD-002 | View name completion | P0 | 4 | Dot-notation view names completed in all the above positions. |
| BLD-003 | Directive completion | P0 | 4 | All built-in directives with snippets (e.g. `@foreach…@endforeach`); custom directives from `Blade::directive()`. |
| BLD-004 | Component completion and navigation | P0 | 5 | `<x-...>` for class and anonymous components, including nested and package components; go to class or template. |
| BLD-005 | Component attributes / props | P0 | 5 | Completion of constructor parameters and `@props` names as attributes. |
| BLD-006 | Slots | P1 | 5 | `<x-slot:name>` completion from component usage of `$name`. |
| BLD-007 | View variables | P0 | 5 | Variables passed via `view(..., [...])`, `->with()`, `compact()` available in the template with their types. |
| BLD-008 | Blade diagnostics | P1 | 5 | Unknown component, unknown view, unclosed directive. |

## 16. Config (CFG)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| CFG-001 | Config key completion | P0 | 4 | Nested keys in `config()`, `Config::get()`, including package configs published in `config/`; hover shows the default value expression (not `.env` values). |
| CFG-002 | Go to config definition | P0 | 4 | Opens the config file at the key. |
| CFG-003 | Invalid-key diagnostics | P1 | 4 | Warning for unknown keys where the config structure is static. |

## 17. Eloquent (ELO)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| ELO-001 | Model discovery | P0 | 5 | Classes extending `Model` (directly or indirectly), including `Authenticatable` and pivots. |
| ELO-002 | Model attributes | P0 | 5 | `$fillable`, `$guarded`, `$hidden`, `$appends`, `$casts` and `casts()` method understood. |
| ELO-003 | Table and key detection | P0 | 5 | Custom `$table`, `$primaryKey`, `$keyType`, `$connection`; conventions applied otherwise. |
| ELO-004 | Relationship detection | P0 | 5 | `hasOne`, `hasMany`, `belongsTo`, `belongsToMany`, `hasOneThrough`, `hasManyThrough`, `morphOne`, `morphMany`, `morphTo`, `morphToMany`, `morphedByMany`. |
| ELO-005 | Relationship navigation and types | P0 | 5 | `$user->posts` resolves to a collection of `Post`; `$user->posts()` to the relation; go to definition works. |
| ELO-006 | Relationship-string completion | P0 | 5 | In `with()`, `load()`, `has()`, `whereHas()`, `withCount()`, including dot-nested relations. |
| ELO-007 | Column completion | P0 | 5 | In `where*()`, `orderBy()`, `select()`, `pluck()`, `create()`, `update()`, `firstOrCreate()` and property access. |
| ELO-008 | Schema source | P0 | 5 | Live DB schema from the project connection when available; otherwise migrations (including modified columns and drops); source shown in hover. |
| ELO-009 | Column hover | P0 | 5 | Shows type, nullable, default, cast. |
| ELO-010 | Scopes | P0 | 5 | Local scopes (`scopeX` and `#[Scope]`) completed as builder methods; global scopes listed on hover. |
| ELO-011 | Accessors and mutators | P0 | 5 | Classic `getXAttribute` and `Attribute` return-type styles become virtual properties. |
| ELO-012 | Custom builders and collections | P1 | 5 | `newEloquentBuilder`, `newCollection`, and attribute-based equivalents honoured for types. |
| ELO-013 | Factories | P1 | 5 | `Model::factory()` resolves to the right factory; state methods completed. |

## 18. Service Container (CON)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| CON-001 | Binding discovery | P0 | 5 | `bind`, `singleton`, `scoped`, `instance`, `$bindings`/`$singletons` properties in service providers. |
| CON-002 | Interface → implementation | P0 | 5 | Go to Implementation on an interface shows bound concrete classes. |
| CON-003 | Resolution navigation | P0 | 5 | `app(X::class)`, `resolve()`, `App::make()` and constructor/method injection navigate to binding and implementation. |
| CON-004 | Provider discovery | P0 | 5 | Providers from `bootstrap/providers.php`, `config/app.php`, and package auto-discovery. |

## 19. Translations, Facades, Helpers, Validation (TRN, FAC, HLP, VAL)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| TRN-001 | Translation key completion | P1 | 5 | In `__()`, `trans()`, `trans_choice()`, `@lang`, `Lang::get()`; PHP and JSON files. |
| TRN-002 | Go to translation | P1 | 5 | Opens the key in each locale file. |
| TRN-003 | Missing-translation diagnostics | P1 | 5 | Warns when a key is missing in the default locale; info for other locales. |
| TRN-004 | Locale switching | P1 | 5 | Hover shows value in the selected locale; status bar locale picker. |
| FAC-001 | Facade method completion | P1 | 5 | Methods of the underlying class for built-in and custom facades. |
| FAC-002 | Facade hover docs | P1 | 5 | Signature and docblock of the resolved method. |
| FAC-003 | Facade → class navigation | P1 | 5 | Go to definition lands on the real method in the underlying class. |
| HLP-001 | Helper intelligence | P1 | 5 | Return types and parameter completion for `app()`, `auth()`, `cache()`, `config()`, `request()`, `response()`, `route()`, `session()`, `view()`, path helpers, etc. |
| VAL-001 | Rule completion | P1 | 5 | Built-in rules in string and array syntax, with parameters (e.g. `unique:table,column` completes tables and columns). |
| VAL-002 | Custom rules | P1 | 5 | Rule classes and `Validator::extend` rules discovered and completed. |
| VAL-003 | Form Requests | P1 | 5 | `rules()` keys recognised; `$request->validated('key')` completion. |

## 20. Project Explorer (EXP)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| EXP-001 | Laravel Explorer tree | P1 | 6 | Sections: Routes, Models, Controllers, Middleware, Providers, Events, Listeners, Jobs, Notifications, Policies, Requests, Resources, Views, Components, Migrations, Commands. |
| EXP-002 | Search and filter | P1 | 6 | Filter box across all sections. |
| EXP-003 | Context actions | P1 | 6 | Open, reveal in Explorer, run related Artisan command (e.g. `make:*` sibling), open table for model, run migration. |

## 21. Refactoring & Quick Fixes (REF)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| REF-001 | Rename route name | P1 | 6 | Updates definition and all usages; previewable; single undo. |
| REF-002 | Rename view | P1 | 6 | Moves the file and updates all references. |
| REF-003 | Rename Blade component | P1 | 6 | Renames class/template and updates `<x-...>` usages. |
| REF-004 | Rename translation key | P1 | 6 | Updates all locale files and usages. |
| REF-005 | Quick fixes | P1 | 6 | Create missing view, translation key, config key; suggest similar route name. |

## 22. Ecosystem (ECO)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| ECO-001 | Livewire | P2 | 7 | Component discovery, `<livewire:...>`/`@livewire` navigation, property and action completion in templates. |
| ECO-002 | Inertia.js | P2 | 7 | `Inertia::render()`/`inertia()` page name completion and navigation to Vue/React/Svelte pages; prop awareness. |
| ECO-003 | Filament | P2 | 7 | Resources, forms, tables, relation managers, widgets discovery and navigation. |
| ECO-004 | Other packages | P2 | 7 | Horizon, Pulse, Telescope, Sanctum, Passport, Scout, Cashier, Octane, Reverb: relevant navigation, commands, process-manager presets. |

## 23. AI Context (AI)

| ID | Feature | Pri | Phase | Acceptance criteria |
|---|---|---|---|---|
| AI-001 | Local MCP server | P1 | 6 | Off by default; enabled per project; loopback only; registered in the project's `.mcp.json` with the user's consent so the Claude Code CLI can use it. |
| AI-002 | Read-only project context tools | P1 | 6 | Route list, models and relationships, DB schema (no rows), config keys (no `.env` values), recent log errors. |
| AI-003 | Sensitive-data opt-in | P1 | 6 | Tools that could expose row data or log contents require a separate explicit opt-in; secrets are never exposed. |

---

## 24. Summary by Priority

| Area | P0 | P1 | P2 |
|---|---|---|---|
| Platform (PLAT) | 7 | 2 | – |
| Core editor (EDT) | 18 | 5 | – |
| Claude Code (CLD) | 5 | 1 | – |
| Language tools (TOOL) | 2 | 6 | 1 |
| Laravel project & runtime (LAR) | 7 | – | – |
| Laravel Logs (LOG) | 24 | 5 | 1 |
| Artisan (ART) | 10 | 2 | – |
| Database common (DB) | 15 | 4 | 1 |
| PostgreSQL (PG) | 4 | 3 | – |
| SQLite (SQL) | 4 | 1 | – |
| Redis (RED) | 10 | 2 | 2 |
| LMDB | 5 | 1 | – |
| Intelligence infra (INT) | 3 | 1 | – |
| Routes (RTE) | 6 | 1 | – |
| Blade (BLD) | 6 | 2 | – |
| Config (CFG) | 2 | 1 | – |
| Eloquent (ELO) | 11 | 2 | – |
| Container (CON) | 4 | – | – |
| Translations / facades / helpers / validation | – | 11 | – |
| Explorer (EXP) | – | 3 | – |
| Refactoring (REF) | – | 5 | – |
| Ecosystem (ECO) | – | – | 4 |
| AI context (AI) | – | 3 | – |
| **Total** | **143** | **61** | **9** |
