import { useEffect, useMemo, useState } from "react";
import { backend } from "../ipc";
import { lspHandles, problemCounts, useClaude, useEditors, useGit, useLaravel, useLayout, useLsp, usePanel, useWorkspace } from "../state";
import { syncLabel } from "../views/scm/model";
import { lspMenu, pickBranch, pickRuntime, trustFolder } from "./commands";
import { Icon } from "./icons";

export function StatusBar() {
  const folder = useWorkspace((s) => s.folder);
  const tab = useEditors((s) => s.tabs.find((t) => t.path === s.active));
  const cursor = useEditors((s) => s.cursor);
  const language = useEditors((s) => s.language);
  const [version, setVersion] = useState("");
  const laravel = useLaravel((s) => s.state);
  const project = laravel?.project?.isLaravel ? laravel.project : null;
  const runtime = laravel?.runtimes.find((r) => r.kind === laravel.runtime);
  const git = useGit((s) => s.state);
  const repo = git?.status;
  const claude = useClaude((s) => s.status);
  const claudeRunning = useClaude((s) => !!s.sessionId);
  const pendingDiffs = useClaude((s) => s.diffs.length);
  const problems = useLsp((s) => s.problems);
  const counts = useMemo(() => problemCounts(problems), [problems]);
  const lsp = useLsp((s) => s.status);

  useEffect(() => {
    void backend.appInfo().then((i) => setVersion(i.version));
  }, []);

  return (
    <footer className="status-bar">
      <div className="status-left">
        <button className="status-item" title={folder?.root ?? "Open Folder"} onClick={() => !folder && void useWorkspace.getState().openFolder()}>
          <Icon name="folder" size={14} />
          {folder ? folder.name : "No Folder"}
        </button>
        {repo && (
          <>
            <button className="status-item" title={`${repo.branch || "detached HEAD"} — Checkout Branch…`} onClick={() => void pickBranch()}>
              <Icon name="branch" size={14} />
              {repo.branch || repo.commit || "HEAD"}
              {repo.files.length > 0 && "*"}
            </button>
            <button
              className="status-item"
              title={repo.upstream ? `Sync with ${repo.upstream} (pull, then push)` : "Publish Branch"}
              onClick={() => void useGit.getState().remote(repo.upstream ? "sync" : "push")}
              disabled={git!.busy}
            >
              <Icon name="sync" size={14} />
              {repo.upstream ? syncLabel(repo) : "Publish"}
            </button>
          </>
        )}
        {folder && (
          <button className="status-item problems-status" title="Problems (Ctrl+Shift+M)" onClick={() => usePanel.getState().showProblems()}>
            <Icon name="error" size={14} />
            {counts.errors}
            <Icon name="warning" size={14} />
            {counts.warnings}
          </button>
        )}
        {folder && !folder.trusted && (
          <button className="status-item restricted" title="Restricted mode: project code does not run. Click to trust this folder." onClick={() => void trustFolder()}>
            <Icon name="shield" size={14} />
            Restricted Mode
          </button>
        )}
        {project && (
          <button
            className={"status-item" + (runtime && !runtime.available ? " warn" : "")}
            title={runtime?.available === false ? runtime.problem : `Laravel ${project.version}, Artisan runs with ${runtime?.label ?? "…"}. Click to change.`}
            onClick={pickRuntime}
          >
            <Icon name="laravel" size={14} />
            Laravel {project.version}
            <span className="dim">· {laravel!.detecting ? "PHP…" : (runtime?.label ?? "no PHP")}</span>
          </button>
        )}
        {backend.isMock && <span className="status-item warn">Browser preview (mock backend)</span>}
      </div>
      <div className="status-right">
        {tab?.kind === "text" && (
          <>
            <span className="status-item">
              Ln {cursor.line}, Col {cursor.col}
              {cursor.selected > 0 && ` (${cursor.selected} selected)`}
            </span>
            <span className="status-item">Spaces: 4</span>
            <span className="status-item">UTF-8</span>
            <span className="status-item" title="End of line sequence, kept on save">
              {tab.eol.toUpperCase()}
            </span>
            <span className="status-item">{language}</span>
          </>
        )}
        {folder && lsp && (lsp.running || lsp.starting || lsp.error || (tab && lspHandles(tab.path))) && (
          <button
            className={"status-item" + (lsp.error || !lsp.found ? " warn" : "")}
            title={
              !lsp.trusted
                ? "The PHP language server starts once you trust this folder"
                : !lsp.found
                  ? "No PHP language server found: install Phpactor or Intelephense, or set PHPIDE_PHP_LSP"
                  : lsp.error
                    ? lsp.error
                    : `${lsp.server} (${lsp.source})${lsp.starting ? " is starting" : lsp.running ? " is running" : ""}`
            }
            onClick={lspMenu}
          >
            <Icon name="symbol" size={14} />
            {!lsp.found ? "No PHP server" : lsp.starting ? `${lsp.server}…` : lsp.server}
          </button>
        )}
        {claude?.cli.found && (
          <button
            className={"status-item claude-status" + (claude.connected ? " on" : "")}
            title={
              claude.connected
                ? `Claude Code connected (${claude.client})${pendingDiffs ? `, ${pendingDiffs} proposed change(s) to review` : ""}`
                : claudeRunning
                  ? "Claude Code is starting"
                  : "Claude Code: click to open"
            }
            onClick={() => useLayout.getState().toggleAux()}
          >
            <Icon name="claude" size={14} />
            Claude{pendingDiffs > 0 && ` · ${pendingDiffs}`}
          </button>
        )}
        <button className="status-item" title="Toggle Terminal (Ctrl+`)" onClick={() => useLayout.getState().togglePanel()}>
          <Icon name="terminal" size={14} />
        </button>
        {version && <span className="status-item dim">phpIDE {version}</span>}
      </div>
    </footer>
  );
}
