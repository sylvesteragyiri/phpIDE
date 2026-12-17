import { lazy, Suspense } from "react";
import { useLayout, usePanel } from "../state";
import { Icon } from "./icons";

// xterm.js and the logs view load with the panel, keeping them off the startup path.
const Terminal = lazy(() => import("../terminal").then((m) => ({ default: m.Terminal })));
const LogsView = lazy(() => import("../views/logs").then((m) => ({ default: m.LogsView })));
const RoutesView = lazy(() => import("../views/routes").then((m) => ({ default: m.RoutesView })));
const ProblemsView = lazy(() => import("../views/problems").then((m) => ({ default: m.ProblemsView })));

/**
 * Bottom panel: terminals (shells and Artisan runs) and the Laravel Logs view.
 * Every tab stays mounted while it exists, so a hidden terminal keeps its output.
 */
export function Panel({ visible }: { visible: boolean }) {
  const { tabs, active } = usePanel();
  const panel = usePanel.getState();
  let shells = 0;

  return (
    <>
      <div className="panel-head">
        <div className="panel-tabs" role="tablist">
          {tabs.map((t) => {
            const label = t.kind === "terminal" && !t.sessionId ? `${t.title} ${++shells}` : t.title;
            const failed = t.kind === "terminal" && t.exitCode !== undefined && t.exitCode !== 0;
            return (
              <span
                key={t.id}
                role="tab"
                aria-selected={t.id === active}
                className={"panel-tab" + (t.id === active ? " active" : "")}
                onClick={() => panel.activate(t.id)}
                onAuxClick={(e) => e.button === 1 && panel.close(t.id)}
                title={t.kind === "terminal" && t.sessionId ? (t.source === "git" ? t.title : `php artisan ${t.title}`) : undefined}
              >
                <Icon
                  name={
                    t.kind === "logs"
                      ? "logs"
                      : t.kind === "routes"
                        ? "routes"
                        : t.kind === "problems"
                          ? "problems"
                          : t.sessionId
                            ? t.source === "git"
                              ? "git"
                              : "laravel"
                            : "terminal"
                  }
                  size={13}
                />
                {label}
                {t.kind === "terminal" && t.exitCode !== undefined && (
                  <span className={"panel-tab-exit" + (failed ? " failed" : "")} title={`exit code ${t.exitCode}`}>
                    {failed ? "✕" : "✓"}
                  </span>
                )}
                {t.kind !== "logs" && (
                  <button
                    className="panel-tab-close"
                    title={t.kind === "terminal" ? "Close (kills the process)" : "Close"}
                    onClick={(e) => {
                      e.stopPropagation();
                      panel.close(t.id);
                    }}
                  >
                    <Icon name="close" size={12} />
                  </button>
                )}
              </span>
            );
          })}
        </div>
        <div className="panel-actions">
          <button className="icon-btn" title="New Terminal" onClick={() => panel.newTerminal()}>
            <Icon name="plus" />
          </button>
          <button className="icon-btn" title="Hide Panel (Ctrl+`)" onClick={() => useLayout.getState().togglePanel(false)}>
            <Icon name="close" />
          </button>
        </div>
      </div>
      <div className="panel-body">
        <Suspense fallback={null}>
          {tabs.map((t) => (
            <div key={t.id} className={"panel-page" + (t.kind === "terminal" ? " term" : "")} style={{ display: t.id === active ? undefined : "none" }}>
              {t.kind === "logs" ? (
                <LogsView visible={visible && t.id === active} />
              ) : t.kind === "routes" ? (
                <RoutesView visible={visible && t.id === active} />
              ) : t.kind === "problems" ? (
                <ProblemsView />
              ) : (
                <Terminal visible={visible && t.id === active} sessionId={t.sessionId} />
              )}
            </div>
          ))}
          {tabs.length === 0 && <div className="view-empty">No terminals.</div>}
        </Suspense>
      </div>
    </>
  );
}
