import { lazy, Suspense, useEffect } from "react";
import { useClaude, useLayout, useWorkspace } from "../../state";
import { Icon } from "../../shell/icons";

const Terminal = lazy(() => import("../../terminal").then((m) => ({ default: m.Terminal })));

/**
 * The secondary side bar's Claude Code panel. The CLI runs in a terminal here
 * and connects back to phpIDE (selection, @-mentions, diffs). The panel stays
 * mounted while hidden so the session keeps running.
 */
export function ClaudePanel({ visible }: { visible: boolean }) {
  const folder = useWorkspace((s) => s.folder);
  const { status, sessionId, generation, starting, startError } = useClaude();
  const found = !!status?.cli.found;

  // start claude the first time the panel is shown with a folder open
  useEffect(() => {
    if (visible && found && folder && !sessionId && !starting && !startError) void useClaude.getState().start(80, 24);
  }, [visible, found, folder, sessionId, starting, startError, generation]);

  const connected = !!status?.connected;
  return (
    <div className="view claude-panel">
      <div className="view-title">
        <span>Claude Code</span>
        {sessionId && (
          <span
            className={"claude-conn" + (connected ? " on" : "")}
            title={connected ? `Connected to phpIDE (${status?.client})` : "Not connected to phpIDE yet"}
          >
            <span className="dot" />
            {connected ? "connected" : "connecting…"}
          </span>
        )}
        <span className="view-actions">
          {sessionId && (
            <button className="icon-btn" title="Restart Claude Code (ends this session)" onClick={() => useClaude.getState().restart()}>
              <Icon name="refresh" />
            </button>
          )}
          <button className="icon-btn" title="Hide" onClick={() => useLayout.getState().toggleAux(false)}>
            <Icon name="close" />
          </button>
        </span>
      </div>
      {!status || status.detecting ? (
        <div className="view-empty">Looking for Claude Code…</div>
      ) : !found ? (
        <Install />
      ) : !folder ? (
        <div className="view-empty">Open a folder to start Claude Code in it.</div>
      ) : startError ? (
        <div className="view-empty">
          <p>Could not start Claude Code: {startError}</p>
          <button className="btn" onClick={() => useClaude.getState().restart()}>
            Try Again
          </button>
        </div>
      ) : sessionId ? (
        <div className="claude-term term">
          <Suspense fallback={null}>
            <Terminal key={`${generation}:${sessionId}`} visible={visible} sessionId={sessionId} />
          </Suspense>
        </div>
      ) : (
        <div className="view-empty">Starting Claude Code…</div>
      )}
      {status && status.port === 0 && found && (
        <p className="claude-warn">The IDE connection is unavailable ({status.error}); Claude Code runs without diff review.</p>
      )}
    </div>
  );
}

function Install() {
  const windows = navigator.platform.toLowerCase().startsWith("win");
  return (
    <div className="claude-install">
      <p>
        <strong>Claude Code was not found.</strong> Install it, then click Detect Again. phpIDE does not install it for you.
      </p>
      <p>Native installer (recommended):</p>
      <pre>{windows ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash"}</pre>
      <p>Or with npm (Node.js 18+):</p>
      <pre>npm install -g @anthropic-ai/claude-code</pre>
      <p className="dim">
        Already installed somewhere else? Set PHPIDE_CLAUDE_PATH to the claude executable and restart phpIDE.
      </p>
      <button className="btn primary" onClick={() => void useClaude.getState().detect()}>
        Detect Again
      </button>
    </div>
  );
}
