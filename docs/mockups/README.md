# phpIDE UI Mockups

These are static mockups of key screens. They show what the [PRD](../PRD.md) describes; they are not final designs. Feature IDs refer to [FEATURES.md](../FEATURES.md).

To regenerate the images after editing `src/build.py` or `src/style.css`:

```sh
cd docs/mockups/src
python build.py            # optional argument: path to msedge.exe or chrome
```

Each page is also saved as `src/<page>.html`, so you can open it in a browser.

---

## 1. Editor with Eloquent completion, Laravel Logs and the Claude panel

![Editor](01-editor-intelligence.png)

- Completion for column names inside `where('…')`, using the live PostgreSQL schema (`ELO-007`, `ELO-008`, `ELO-009`).
- Code lenses on controller actions show route, name and middleware (`RTE-002`, `RTE-003`).
- The Laravel Logs panel docked at the bottom, with live bridge entries (`LOG-001`, `LOG-008`, `LOG-013`).
- The Claude panel: the Claude Code CLI running in the secondary sidebar, connected to the editor so it can read the log and the open file and propose a diff (`CLD-002`, `CLD-003`, `CLD-004`).
- The status bar shows Laravel version, runtime (Sail), active DB connection and live-log state (`LAR-007`).

## 2. Laravel Logs panel (maximized)

![Laravel Logs](02-laravel-logs.png)

- Sources: live bridge connection plus daily log files (`LOG-002`, `LOG-005`, `LOG-027`).
- Entries grouped by request, job or command, using bridge context (`LOG-014`, `LOG-024`).
- Detail pane: exception, request, structured context and a stack trace with app frames highlighted and vendor frames collapsed (`LOG-009`, `LOG-023`).
- Repeated errors are counted (`×3`), and entries can be copied as Markdown or JSON (`LOG-012`, `LOG-016`).

## 3. Database — PostgreSQL

![PostgreSQL](03-database-postgresql.png)

- Connection tree with `.env`-imported, staging (SSH) and read-only production connections (`DB-002`, `DB-006`, `DB-007`, `DB-017`).
- SQL editor, result grid with column types, export and copy (`DB-010` – `DB-014`).
- Table side panel linking the table to its Eloquent model and relationships (`DB-020`, `PG-002`).

## 4. Database — Redis

![Redis](04-database-redis.png)

- SCAN-based key tree, with the Laravel prefix hidden (`RED-002`, `RED-003`, `RED-007`).
- Laravel queue view: job payloads decoded, including the PHP-serialized command (`RED-008`, `RED-009`).
- Redis console with command hints (`RED-006`).

## 5. Artisan — command form

![Artisan](05-artisan.png)

- Command tree, favourites and process manager (`ART-002`, `ART-006`, `ART-012`).
- Form built from the command's own definition, with a preview of the exact command line (`ART-004`).
- Output with links to created files, which open automatically (`ART-005`, `ART-009`).

## 6. Artisan — destructive command confirmation

![Confirmation](06-artisan-confirm.png)

- `migrate:fresh` requires confirmation and names the database it will affect (`ART-007`).

## 7. Database — SQLite

![SQLite](07-database-sqlite.png)

- `database/database.sqlite` is picked up from `DB_DATABASE` automatically; Laravel's default tables are listed (`SQL-001`).
- Table data view with `WHERE` / `ORDER BY` filters and a status line for PRAGMA settings (`SQL-003`, `SQL-005`).
- An inline edit becomes a pending change. You preview its SQL and commit it in one transaction (`PG-004` behaviour, shared by SQLite).
- The side panel shows file details, explains that the app can keep using the WAL-mode file while you browse, and has maintenance actions (`SQL-004`, `SQL-005`).

## 8. Database — LMDB

![LMDB](08-database-lmdb.png)

- Environment with named sub-databases and their entry counts. The Environment section shows map size and usage, page size, B-tree depth, readers and last transaction (`LMDB-001`, `LMDB-002`, `LMDB-005`).
- Cursor-based key browser with prefix and range filters and Prev/Next paging (`LMDB-003`).
- The value is detected as MessagePack and shown decoded, with manual decoder choices and a hex dump of the raw bytes (`LMDB-004`).
- A read-only banner explains why browsing never blocks the app's writer. Write mode is a separate, explicit step (`LMDB-005`, `LMDB-006`).
