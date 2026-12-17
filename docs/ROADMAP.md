# phpIDE Roadmap

| | |
|---|---|
| **Document version** | 2.1 |
| **Status** | Proposed |
| **Related documents** | [PRD.md](PRD.md), [TECH-STACK.md](TECH-STACK.md), [FEATURES.md](FEATURES.md) |

This roadmap orders the work in [PRD.md](PRD.md) into phases. Each phase ends with something real developers can use. Feature IDs (e.g. `LOG-001`) refer to [FEATURES.md](FEATURES.md).

> **v2.0 change:** phpIDE is now a native Go + Wails + React application instead of a VS Code fork, so the core editor is product work.
>
> **v2.1 change:** the core editor and Claude Code are built **first** (Phase 0). Release infrastructure and the formal performance go/no-go follow in Phase 1. To keep the early warning the go/no-go gave, the benchmark harness is part of Phase 0 and runs in CI on all three operating systems from the first weeks.

> **Durations are estimates** for a core team of 3–5 engineers plus community contributions. The total to 1.0 is roughly **15–19 months**. Re-estimate at the end of Phase 1.

---

## Overview

| Phase | Name | Indicative duration | Release | Theme |
|---|---|---|---|---|
| 0 | Core Editor & Claude Code | 16–18 weeks | internal builds | A fast, everyday PHP editor with Git, search, LSP and Claude Code; benchmarks in CI from the start |
| 1 | Release Foundation & Performance Gate | 4–6 weeks | `0.1` alpha | Installers, auto-update, cross-platform performance validation, logs spike; go/no-go |
| 2 | Laravel Core: Runtime, Artisan, Logs | 6–8 weeks | `0.2` alpha | Detect Laravel, run Artisan, watch logs in a panel |
| 3 | Database Tools | 8–10 weeks | `0.3` alpha | PostgreSQL, SQLite, Redis, LMDB |
| 4 | Live Logs Bridge & Laravel Navigation | 6–8 weeks | `0.5` beta | Logs streamed from Laravel; routes, views, config |
| 5 | Eloquent & Language Intelligence | 8–10 weeks | `0.8` beta | Models, relationships, schema-backed columns, container, Blade data |
| 6 | Productivity, Debugging & 1.0 | 10–12 weeks | **`1.0`** | Xdebug, tests, Pint/PHPStan, refactoring, MCP, hardening |
| 7 | Ecosystem | ongoing | `1.x` | Livewire, Inertia, Filament, more |

```
Phase:   0 ──────────────── 1 ─────── 2 ─────── 3 ─────── 4 ─────── 5 ─────── 6 ─────── 7 ──►
Release: internal           0.1 α     0.2 α     0.3 α     0.5 β     0.8 β     1.0       1.x
         Shell, Editor      Install   Artisan   Postgres  Bridge    Eloquent  Xdebug    Livewire
         Git, Search, LSP   Update    Logs      SQLite    Routes    Columns   Tests     Inertia
         Claude, Benchmarks Go/no-go  Runtime   Redis     Views     Container MCP       Filament
```

**Continuous across all phases:** performance budgets checked in CI on every change (from Phase 0); Claude Code CLI compatibility check on each CLI release; UI test matrix on WebView2, WKWebView and WebKitGTK; security review of features touching secrets, processes or network.

---

## Phase 0 — Core Editor & Claude Code

**Goal:** phpIDE is usable as a daily PHP editor, with Claude Code built in, and its performance is measured from the first weeks.

### Deliverables

**Foundation (first weeks)**

- Repository, MIT licence, contribution guide; Go + Wails + React project layout ([PRD §14](PRD.md#14-open-source-and-licensing)). *(done: skeleton, build scripts)*
- App shell: window, menus, activity bar, sidebar, panel, status bar, command palette. (`PLAT-001`, `EDT-008`) *(done: shell layout, palette, keybindings, dialogs, context menus; pending: native menus, recently used commands)*
- CLI launcher. (`PLAT-002`) *(done: `phpide <folder>`; pending: files, `--goto`, single instance)*
- No telemetry. (`PLAT-006`)
- **Benchmark harness** in CI on Windows, macOS and Linux: startup, memory, idle CPU, typing latency, on the reference project, with a VS Code comparison run. Budgets warn from day one and fail the build once the editor core is in place. (`PLAT-008`)

**Editor core**

- CodeMirror 6 editor with PHP highlighting and core editing features; Blade highlighting (custom Lezer grammar). (`EDT-001`, `EDT-002`, `EDT-005`) *(done: editor, lazy-loaded languages, save keeping line endings; pending: Blade grammar, comment toggling, latency benchmark)*
- File explorer with event-based file watching and Material Icon Theme file icons. (`EDT-010`, `EDT-022`) *(done: icons, windowed tree with keyboard navigation, recursive file watching, new file/folder, rename (F2), delete to the Recycle Bin on Windows, copy path; pending: move by drag and drop, trash on macOS/Linux)*
- Integrated terminal (PTY + xterm.js WebGL). (`EDT-011`) *(done: multiple terminals as panel tabs; pending: split terminals, shell picker, `file:line` links)*
- Large-file mode; tabs, splits, session restore and hot exit. (`EDT-003`, `EDT-004`) *(done: tabs with dirty markers, save prompt when closing the window with unsaved changes; pending: splits, session restore, hot exit, large-file mode)*
- Auto save; reload on external change with conflict handling. (`EDT-023`) *(done)*
- Find/replace in file; workspace search and replace with ripgrep. (`EDT-006`, `EDT-007`) *(done: find/replace in file via CodeMirror's search panel; workspace search (Ctrl+Shift+F) with case, whole word, regex, include/exclude globs, streamed results that follow `.gitignore`, and replace (Ctrl+Shift+H) per file or all with a preview; pending: match count in the file search panel, replacing single matches, searching ignored files)*
- Quick open and go to symbol. (`EDT-009`) *(done: quick open from a Go index that follows `.gitignore` and the watcher, `file:line`, go to line; go to symbol in the file (`Ctrl+Shift+O`, `@`) and in the project (`Ctrl+T`, `#`) from the language server)*
- Git: status, diff, stage hunks, commit, branches, pull/push, stash. (`EDT-012`) *(done: Source Control view (Ctrl+Shift+G) with staged, working tree and conflicted files; diffs; stage, unstage and discard per file or all; commit with Ctrl+Enter, amend, and "stage all and commit" when nothing is staged; change markers in the editor gutter; branch and sync in the status bar; checkout (local and remote branches) and create branch; pull, push (publishing new branches), sync and fetch in terminal tabs; stash and pop; initialize repository. Git runs only in trusted folders. Pending: hunk and line staging, inline diff, merge conflict editor)*
- Diff editor. (`EDT-014`) *(done: side-by-side diff tabs shared by Git changes and Claude Code proposals; pending: inline mode, per-hunk accept/reject)*
- Problems panel. (`EDT-015`) *(done: Problems tab (`Ctrl+Shift+M`) grouped by file with filter, error and warning counts in the status bar, squiggles and hover messages in the editor, `F8`/`Shift+F8` to move between problems; pending: problems from sources other than the PHP language server)*
- Settings UI + JSON, VS Code-compatible keybindings, themes and VS Code color theme import. (`EDT-016`, `EDT-017`, `EDT-018`)
- Import from VS Code. (`PLAT-005`)
- Trusted folders. (`PLAT-009`) *(done: trust and stop trusting, remembered per folder; untrusted folders run no Artisan, Git or language server; pending: the same rule for the bridge and database auto-connect as they arrive)*
- LSP client; Phpactor bundled; Intelephense supported. (`TOOL-001`, `TOOL-002`) *(done: LSP client in Go (JSON-RPC over stdio, document sync, restart after a crash); server detection: `PHPIDE_PHP_LSP`, Intelephense, Phpactor on `PATH`, or `tools/phpactor.phar` next to phpIDE; completion, hover, go to definition (`F12`, `Ctrl+Click`), find references (`Shift+F12`), symbols and diagnostics; the editor side loads with the first PHP file. Pending: bundling Phpactor in release builds, rename, code actions, signature help, formatting, see KI-21)*

**Claude Code**

- Verify and document the Claude Code CLI's IDE connection early, before building on it. *(done: [CLAUDE-CODE-IDE.md](CLAUDE-CODE-IDE.md), from the VS Code extension and CLI 2.1.351; pending: a live session with the real CLI, see KI-17)*
- CLI detection, Claude panel, IDE connection, diff review, auto-reload fallback. (`CLD-001`–`CLD-005`) *(done: detection (configured path, `PATH`, native installer, npm, the VS Code extension's bundled binary) with install instructions; panel in the secondary side bar that keeps running while hidden, with restart; IDE connection (lock file, WebSocket, MCP tools `openDiff`, `getOpenEditors`, `getCurrentSelection`, `getWorkspaceFolders`, `openFile`, `close_tab`, `closeAllDiffTabs`, `getDiagnostics`); selection and `Ctrl+Alt+K` @-mentions; diff tabs to edit, accept or reject proposals; open files reload after Claude writes them. `getDiagnostics` reports the language server's problems. Pending: WSL detection)*

### Exit criteria

- Team members use phpIDE (development builds from `scripts/build`) for their own daily work for two weeks without falling back to another editor for core editing.
- Benchmarks run in CI on all three operating systems; typing latency < 16 ms on a 10,000-line file on Windows.
- The Claude Code IDE connection works, or the fallback plan is accepted.

---

## Phase 1 — Release Foundation & Performance Gate

**Goal:** Ship the first installable release, and confirm on every platform that phpIDE keeps its performance promise before the Laravel work begins.

### Deliverables

- Signed installers for all 6 targets. (`PLAT-003`)
- Auto-update from a signed feed. (`PLAT-004`)
- **Logs spike:** tail a 1 GB `laravel.log`, parse in Go, show 100,000 entries in a virtualized list. Validates the design for Phase 2.
- Performance pass on all three web view engines; published comparison with VS Code on the reference project.

### Exit criteria (go / no-go)

- Memory and idle CPU meet [PRD §8.1](PRD.md#81-resource-use) on Windows, macOS and Linux, or a documented plan exists to close the gap.
- Typing latency < 16 ms on a 10,000-line file on all three web view engines.
- **If WebKitGTK cannot meet targets on Linux,** decide between accepting a Linux-specific budget or evaluating an alternative renderer for Linux.
- **Release `0.1` alpha.**

---

## Phase 2 — Laravel Core: Runtime, Artisan, Logs

**Goal:** Open a Laravel project and immediately get Artisan and a live log panel.

### Deliverables

**Status:** a basic version works end to end (Phase 0 continues alongside). See [KNOWN-ISSUES.md](KNOWN-ISSUES.md) for what is still missing.

- Laravel detection: framework, version, packages, multi-root. (`LAR-001`–`LAR-004`, `EDT-019`) *(done: detection, exact version from `composer.lock`, ecosystem packages, re-detected when `composer.*` or `.env` change; pending: multi-root)*
- Runtime detection and picker (Sail, Docker Compose, WSL, Herd/Valet, local PHP); path mapping; status bar. (`LAR-005`–`LAR-007`) *(done: local PHP and Sail, picker in the Laravel view and status bar, `/var/www/html` mapping; pending: other Docker Compose services, WSL, Herd/Valet, configurable mapping, starting Sail)*
- Laravel default layout. (`PLAT-007`) *(pending)*
- Artisan: discovery, view, palette, dynamic forms, execution, history, safety, trusted-folder rules, open generated files, route list. (`ART-001`–`ART-010`) *(done: discovery with cache and refresh on change, namespace tree with filter, `Artisan: Run Command…` (Ctrl+Shift+A), forms with command-line preview, runs in terminal tabs with exit status, history, confirmation for destructive commands and `APP_ENV=production`, trusted-folder rule, open generated files, route list as a panel tab (filter, rows open the closure or controller method, reloads when `routes/`, `app/` or `config/` change); pending: pinning, configurable destructive list, copy button for the command line)*
- Laravel Logs panel, file mode: discovery, tail, rotation, truncation, Monolog parser, rendering, clickable stack frames, filters, controls, copy, 100k-entry buffer. (`LOG-001`–`LOG-012`) *(done: `single`/`daily` discovery from `.env`, 2 MB tail read from a record start, live follow, daily rotation, truncation and replacement, Monolog parser (tested on real Laravel 13 output), virtualized list, level filter, search, pause, clear, truncate, stack frames that open files with vendor frames collapsed, copy as text, 100,000-entry buffer filtering in ~3 ms; pending: `config/logging.php` and custom channels, channel/time filters, regex, highlighting, persisted filters, JSON/Markdown copy, opening automatically)*

### Exit criteria

- Artisan runs in the correct runtime on every fixture app and on Sail.
- Log entries appear within 300 ms; ≥ 99% of the log corpus parses correctly; 100,000 entries filter in < 100 ms.
- **Release `0.2` alpha.**

---

## Phase 3 — Database Tools

**Goal:** No separate database client needed for PostgreSQL, SQLite, Redis or LMDB.

### Deliverables

- Background execution with cancellation; results paged from Go. (`DB-001`)
- Connection manager: `.env` import, manual connections, keychain, environment tags, read-only, TLS, Sail resolution. (`DB-002`–`DB-009`)
- SQL editor, result grid, export, history, saved queries. (`DB-010`–`DB-016`)
- PostgreSQL. (`PG-001`–`PG-005`)
- SQLite. (`SQL-001`–`SQL-004`)
- Redis. (`RED-001`–`RED-010`)
- LMDB (read-only). (`LMDB-001`–`LMDB-005`)

### Exit criteria

- All four engines work on Windows, macOS and Linux (x64 and arm64).
- Redis key browser first page < 300 ms on a 1M-key database; grid scrolls smoothly through 1M rows.
- No write reaches a production-tagged connection without confirmation (automated test).
- **Release `0.3` alpha.**

---

## Phase 4 — Live Logs Bridge & Laravel Navigation

**Goal:** Logs stream straight from Laravel; core Laravel references are navigable.

### Deliverables

- `phpide/laravel-bridge` package and IDE listener. (`LOG-020`–`LOG-029`)
- Logs panel enhancements: source indicator, request grouping, error notifications, repeated-error grouping. (`LOG-013`–`LOG-016`)
- Laravel analyzer in Go (tree-sitter), index snapshot, merged with PHP language server results. (`INT-001`–`INT-003`)
- Routes, views, Blade directives, config. (`RTE-001`–`RTE-006`, `BLD-001`–`BLD-003`, `CFG-001`–`CFG-003`)

### Exit criteria

- Bridge overhead < 1 ms median per log call when phpIDE listens, < 0.1 ms when not.
- Bridge works from Sail on Windows (WSL2), macOS and Linux.
- Route/view/config completion and navigation ≥ 95% accurate; completion < 50 ms.
- **Release `0.5` beta**, public announcement.

---

## Phase 5 — Eloquent & Language Intelligence

**Goal:** phpIDE understands models, the schema and the service container.

### Deliverables

- Models, relationships, schema-backed columns, scopes, accessors, builders, factories. (`ELO-001`–`ELO-013`)
- Service container. (`CON-001`–`CON-004`)
- Blade components, props, slots, variables, diagnostics. (`BLD-004`–`BLD-008`)
- Translations, facades, helpers, validation. (`TRN-001`–`TRN-004`, `FAC-001`–`FAC-003`, `HLP-001`, `VAL-001`–`VAL-003`)
- Route parameters; optional runtime metadata. (`RTE-007`, `INT-004`)
- Model ↔ database actions. (`DB-020`, `DB-021`)

### Exit criteria

- Eloquent completion ≥ 95% accurate on fixture apps; incremental re-index < 200 ms; index memory < 80 MB on the reference project.
- **Release `0.8` beta.**

---

## Phase 6 — Productivity, Debugging & 1.0

**Goal:** The remaining P1 features, polish and hardening for a stable 1.0.

### Deliverables

- Xdebug debugging; test runner; Pint; PHPStan/Larastan; Composer; other language servers. (`TOOL-003`, `TOOL-004`, `TOOL-006`–`TOOL-009`)
- Git blame and history; minimap; accessibility pass. (`EDT-013`, `EDT-020`, `EDT-021`)
- Laravel Explorer; refactoring and quick fixes. (`EXP-001`–`EXP-003`, `REF-001`–`REF-005`)
- Tinker; process manager. (`ART-011`, `ART-012`)
- Logs: Problems integration, secret masking, container tail. (`LOG-017`–`LOG-019`)
- Database P1: SSH tunnels, EXPLAIN, psql terminal, PRAGMA helpers, Redis info and Pub/Sub, LMDB write mode. (`DB-017`, `PG-006`, `PG-007`, `SQL-005`, `RED-011`, `RED-012`, `LMDB-006`)
- Claude: "send to Claude"; Laravel MCP server. (`CLD-006`, `AI-001`–`AI-003`)
- Performance and memory pass against every target in [PRD §8](PRD.md#8-performance-requirements); published comparison with VS Code.
- User documentation and contributor guide.

### Exit criteria

- All P0 features done and passing acceptance criteria.
- Crash-free sessions ≥ 99.5% during the release-candidate period.
- **Release `1.0`.**

---

## Phase 7 — Ecosystem (post-1.0)

Prioritised by community demand:

- Livewire, Inertia.js, Filament, other packages. (`ECO-001`–`ECO-004`)
- Bridge live timeline (queries, jobs, events, mail, cache). (`LOG-030`)
- Redis Cluster/Sentinel, `MONITOR`. (`RED-013`, `RED-014`)
- DAP client for non-PHP debuggers. (`TOOL-005`)
- MySQL/MariaDB (pending decision). (`DB-030`)
- Plugin system (pending decision; see PRD Open Questions).

---

## Continuous Workstreams

| Workstream | Cadence | Owner role |
|---|---|---|
| Performance budgets (memory, CPU, latency) | Every change, in CI | Performance owner |
| Claude Code CLI compatibility | Each new CLI release | Claude integration owner |
| Web view engine test matrix | Every release | QA |
| Laravel release support | Within 4 weeks of each Laravel major release | Laravel intelligence owner |
| Security review | Each phase exit; any feature touching secrets, processes or network | Security reviewer |
| Log parser corpus | Grows with every parsing bug report | Logs owner |
| Docs | Each release | All |

## Milestone Gates

| Release | Gate |
|---|---|
| Phase 0 end | Team dogfoods phpIDE as daily editor; Claude Code integrated; benchmarks running in CI |
| 0.1 α | Installers and auto-update; performance budgets met on all platforms; go/no-go decision |
| 0.2 α | Artisan + Logs usable daily |
| 0.3 α | All four databases usable; production write protection verified |
| 0.5 β | Live logs bridge; route/view/config intelligence; public beta |
| 0.8 β | Eloquent and container intelligence meet accuracy and latency targets |
| 1.0 | All P0 done; performance, stability, accessibility and docs complete |
