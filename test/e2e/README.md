# End-to-end tests

`run.mjs` drives the real application: it builds a small sample project in a temp
folder, starts the **debug build** on it with `PHPIDE_E2E_SCRIPT=page.js`, and
reports the checks `page.js` makes inside the app.

```sh
.\scripts\build.ps1 run              # or ./scripts/build.sh run: makes build/bin/phpide-debug(.exe); close the window it opens
node test/e2e/run.mjs                 # PASS/FAIL per check
node test/e2e/run.mjs --shots out/    # Windows: also save window captures
```

How it works:

- Debug builds (`-tags debug`) run the script named by `PHPIDE_E2E_SCRIPT` in the page once it loads
  ([e2e_debug.go](../../e2e_debug.go)); release builds ignore the variable. Wails' WebView2 loader
  does not allow a DevTools port, so this takes the place of WebView2 remote debugging.
- `page.js` drives the UI with in-page events: shortcuts as `KeyboardEvent`s, typing with
  `insertText`. Nothing is sent to the desktop, so the tests can run while you work.
- For disk changes and captures, `page.js` writes request files to `.e2e/` in the sample project;
  `run.mjs` carries them out and deletes each file to signal completion. (On Windows a file the
  page is reading cannot be deleted; the driver then retries on its next pass.)

- The sample project is a minimal Laravel app: its `artisan` is a stub PHP script (run by the
  local `php`) that answers `list` with real Laravel 13 output and pretends to run `make:model`.
  Nothing from a real Laravel install is needed, but `php` must be on `PATH`.
- `PHPIDE_TRUST_FILE` (debug builds only) points the trusted-folder list at the temp folder, so
  the test's "Trust Folder" never touches your own list.
- The stub `artisan` also answers `route:list --json` with real Laravel 13 output; the sample
  project has the controllers it names, so rows open their methods.
- The Claude panel runs [`fake-claude.mjs`](fake-claude.mjs) instead of the real CLI
  (`PHPIDE_CLAUDE_PATH` points at a small `.cmd`/`.sh` wrapper). It connects the way the CLI does
  and logs what it receives to `.e2e/claude.log`, which `page.js` reads. `CLAUDE_CONFIG_DIR`
  points at the temp folder, so phpIDE's lock file never lands in your `~/.claude`.
- The PHP language server is [`fake-lsp.mjs`](fake-lsp.mjs) (`PHPIDE_PHP_LSP` points at its
  wrapper), never a Phpactor or Intelephense installed on your machine. It answers from regexes:
  a call to `missingCall()` is an error, completion offers the file's methods, definitions and
  symbols come from `class X` / `function x`.
- The sample project is a Git repository with one commit and a bare `origin.git` next to it to
  publish to. Git runs with an empty `GIT_CONFIG_GLOBAL`, no system config and a test identity,
  so neither your Git settings nor your name are used.

Covered so far: the file watcher updating the explorer and open tabs, quick open (ranking,
`.gitignore`, `file:line`), conflicts between unsaved edits and changes on disk, auto save,
go to line, deleted files, new file/rename/delete in the explorer, restricted mode and trusting
the folder, the Artisan tree, form and palette, running `make:model` and opening the created
file, confirmation for destructive commands, the Laravel Logs panel (live entries, stack-frame
links, level filter), the route list (filter, opening a controller method, reloading when
`routes/` changes), the Claude Code panel and IDE connection (connect, selection, @-mention,
editing and accepting a proposed change, rejecting a new file, open editors), workspace search
and replace (`.gitignore`, preview, confirmation), Git (changes, diff tabs, stage, commit with
Ctrl+Enter, gutter markers, create branch, discard, publishing a branch), the PHP language server
(symbols in the file and the project, a problem as a squiggle, in the status bar and in the Problems
panel, completion, go to definition, references, hover), and the save prompt when closing with
unsaved changes. The test does not
delete files for real: on Windows that would fill your Recycle Bin.
