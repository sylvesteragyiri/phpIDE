# Claude Code IDE connection

How the Claude Code CLI talks to an IDE, and how phpIDE implements it (`CLD-001`–`CLD-005`).
The protocol is not published. This description was read from the Claude Code VS Code
extension 2.1.351 and the CLI binary it bundles, then implemented in
[`internal/claude`](../internal/claude). Check it again for each new CLI release (`CLD-003`).

Status: tested against a stand-in CLI ([`test/e2e/fake-claude.mjs`](../test/e2e/fake-claude.mjs))
and Go tests. A live session with the real CLI is still open: see KI-17 in
[KNOWN-ISSUES.md](KNOWN-ISSUES.md).

## Discovery

1. The IDE listens on `127.0.0.1` at a random port between 10000 and 65535.
2. It writes a lock file at `<config>/ide/<port>.lock`. `<config>` is `$CLAUDE_CONFIG_DIR`,
   or `~/.claude` when that variable is not set. The folder is created with mode 0700, the file with 0600.

   ```json
   {
     "pid": 12345,
     "workspaceFolders": ["C:\\path\\to\\project"],
     "ideName": "phpIDE",
     "transport": "ws",
     "runningInWindows": true,
     "authToken": "<random UUID>"
   }
   ```

   VS Code writes its parent process id; phpIDE writes its own. The file is deleted when the IDE exits.
3. Terminals the IDE starts get these environment variables:
   - `CLAUDE_CODE_SSE_PORT=<port>`, so a `claude` started there connects to this IDE;
   - `ENABLE_IDE_INTEGRATION=true`.

   phpIDE sets both in every terminal, not only the Claude panel's, as VS Code does.

Lock files left behind by crashed IDEs stay in `~/.claude/ide`. The CLI checks whether an IDE
is still valid before using it (`CLAUDE_CODE_IDE_SKIP_VALID_CHECK` turns that check off). With
`CLAUDE_CODE_SSE_PORT` set it goes straight to that port.

## Connection

- The CLI opens a WebSocket to `ws://127.0.0.1:<port>`. It sends the lock file's token in the
  header `x-claude-code-ide-authorization`.
- phpIDE refuses a wrong token with HTTP 401. It also refuses any request that carries an
  `Origin` header, so web pages cannot connect, even if they guess the port.
- One session at a time: a new connection replaces the old one. This is what happens when the
  user restarts Claude.
- Messages are MCP over JSON-RPC 2.0.

  | Method | phpIDE's answer |
  |---|---|
  | `initialize` | Echoes the `protocolVersion` (default `2025-06-18`), `capabilities.tools.listChanged`, and `serverInfo` `{name: "phpIDE", version}`. The client's `clientInfo` appears in the panel. |
  | `ping` | Answered. |
  | `tools/list` | The tools below. |
  | `resources/list` | An empty list. |
  | `prompts/list` | An empty list. |
  | `tools/call` | Runs in its own goroutine. `notifications/cancelled` with the `requestId` cancels it. |
  | Anything else | `-32601`. |

## Notifications (IDE → CLI)

| Method | Params | When |
|---|---|---|
| `selection_changed` | `{text, filePath, fileUrl, selection: {start: {line, character}, end, isEmpty}}`, 0-based | The selection or active file changes. Debounced 300 ms in the UI; repeats are skipped. Also sent right after a session connects. |
| `at_mentioned` | `{filePath, lineStart, lineEnd}`, 0-based. Without lines when nothing is selected. | **Claude: Add Selection to Prompt** (`Ctrl+Alt+K`). |

## Tools (CLI → IDE)

| Tool | Arguments | Result |
|---|---|---|
| `openDiff` | `old_file_path`, `new_file_path`, `new_file_contents`, `tab_name` | **Blocks** until the user answers. Accepted: `FILE_SAVED` and the final text, which may have been edited in the diff. Rejected: `DIFF_REJECTED` and `tab_name`. On `FILE_SAVED` the **CLI writes the file**, not the IDE. A new proposal with the same `tab_name` rejects the old one. |
| `close_tab` | `tab_name` | Rejects and closes that diff. Returns `TAB_CLOSED`. |
| `closeAllDiffTabs` | — | Returns `CLOSED_<n>_DIFF_TABS`. |
| `getOpenEditors` | — | `{tabs: [{uri, path, isActive, isDirty, label}]}` |
| `getCurrentSelection` | — | The current selection, shaped like `selection_changed`. |
| `getWorkspaceFolders` | — | The open folder. |
| `openFile` | `filePath`, optional `startText` | Opens the file, at the line containing `startText` if given. |
| `getDiagnostics` | optional `uri` | Always `[]` until the LSP client exists (KI-16). |

The VS Code extension also offers `executeCode`, which is for Jupyter notebooks. phpIDE leaves it out.

## In phpIDE

- **Detection** (`detect.go`) checks, in this order:
  1. `PHPIDE_CLAUDE_PATH`;
  2. `PATH`;
  3. the native installer's folders (`~/.local/bin`, `~/.claude/local`);
  4. npm's global folder;
  5. the newest binary bundled with the VS Code extension.

  On Windows, `.cmd` files run through `cmd /c`. When nothing is found, the panel shows the
  install commands. phpIDE never installs the CLI itself.
- **Claude panel:** the secondary side bar (Claude icon, `Ctrl+Escape`). It runs the CLI in a
  terminal in the open folder and keeps running while hidden. The restart button starts a new session.
- **Diff review:** each `openDiff` becomes a diff tab in the editor area. The current file is on
  the left and the proposal, which can be edited, on the right. **Accept** sends the right side
  back. **Reject**, or closing the tab, says no.
- **Fallback (`CLD-005`):** without the connection, Claude still runs in the panel. Files it
  writes reload in clean tabs through the file watcher; a tab with unsaved changes gets the
  usual conflict prompt.

## Testing

- `go test ./internal/claude/` covers:
  - the lock file;
  - the auth checks;
  - `initialize` and `tools/list`;
  - `openDiff` accept, reject, `close_tab` and cancellation;
  - the notifications;
  - session replacement.

  It uses a temporary `CLAUDE_CONFIG_DIR`.
- `PHPIDE_TEST_REAL_CLAUDE=1 go test -run TestRealCLIConnects ./internal/claude/` starts the
  installed CLI and waits for it to connect. It sends no prompt.
  - The CLI must be logged in and past its first-run screens (theme, trust): it does not
    connect while they show.
  - It uses your real Claude config, so it updates `~/.claude.json` as any CLI start does.
- The end-to-end test runs `fake-claude.mjs` as the CLI and checks:
  - connect;
  - the selection;
  - the @-mention;
  - edit and accept a proposal;
  - reject a new file;
  - `getOpenEditors`.
