import { lazy, Suspense, useEffect, useState } from "react";
import {
  useLayout,
  usePanel,
  useQuickInput,
  useWorkspace,
  type SideView,
} from "../state";
import { Explorer } from "../views/explorer";
import { ArtisanForm, LaravelView } from "../views/laravel";
// views that are not shown at startup load on first use
const ClaudePanel = lazy(() =>
  import("../views/claude").then((m) => ({ default: m.ClaudePanel })),
);
const SearchView = lazy(() =>
  import("../views/search").then((m) => ({ default: m.SearchView })),
);
const ScmView = lazy(() =>
  import("../views/scm").then((m) => ({ default: m.ScmView })),
);
import { ContextMenu } from "./ContextMenu";
import { Dialog } from "./Dialog";
import { QuickInput } from "./QuickInput";
import { EditorArea } from "./EditorArea";
import { Icon, type IconName } from "./icons";
import { Notifications } from "./Notifications";
import { Panel } from "./Panel";
import { Sash } from "./Sash";
import { StatusBar } from "./StatusBar";
import { Welcome } from "./Welcome";

const VIEWS: Array<{
  id: SideView;
  icon: IconName;
  title: string;
  phase?: string;
}> = [
  { id: "explorer", icon: "files", title: "Explorer (Ctrl+Shift+E)" },
  { id: "search", icon: "search", title: "Search (Ctrl+Shift+F)" },
  { id: "git", icon: "git", title: "Source Control (Ctrl+Shift+G)" },
  { id: "laravel", icon: "laravel", title: "Laravel" },
  {
    id: "database",
    icon: "database",
    title: "Database",
    phase: "Database tools arrive in Phase 3.",
  },
  { id: "logs", icon: "logs", title: "Laravel Logs (opens in the panel)" },
  { id: "claude", icon: "claude", title: "Claude Code (opens on the right)" },
];

export function Workbench() {
  const folder = useWorkspace((s) => s.folder);
  const {
    sideView,
    sidebarVisible,
    sidebarWidth,
    panelVisible,
    panelHeight,
    auxVisible,
    auxWidth,
  } = useLayout();
  // The terminal starts the first time the panel is shown, then stays alive while hidden.
  const [panelMounted, setPanelMounted] = useState(panelVisible);
  useEffect(() => {
    if (panelVisible) setPanelMounted(true);
  }, [panelVisible]);
  // likewise the Claude session: it keeps running while its side bar is hidden
  const [auxMounted, setAuxMounted] = useState(auxVisible);
  useEffect(() => {
    if (auxVisible) setAuxMounted(true);
  }, [auxVisible]);

  // logs live in the panel and Claude on the right; old saved side views fall back to the explorer
  const view =
    VIEWS.find(
      (v) => v.id === sideView && v.id !== "logs" && v.id !== "claude",
    ) ?? VIEWS[0];
  const panelActive = usePanel((s) => s.active);

  return (
    <div className="workbench">
      <div className="main-row">
        <nav className="activity-bar">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              className={
                "activity" +
                ((
                  v.id === "logs"
                    ? panelVisible && panelActive === "logs"
                    : v.id === "claude"
                      ? auxVisible
                      : sidebarVisible && view.id === v.id
                )
                  ? " active"
                  : "")
              }
              title={v.title}
              onClick={() =>
                v.id === "logs"
                  ? toggleLogs()
                  : v.id === "claude"
                    ? useLayout.getState().toggleAux()
                    : useLayout.getState().showSideView(v.id)
              }
            >
              <Icon name={v.icon} size={24} stroke={1.5} />
            </button>
          ))}
          <div className="spacer" />
          <button
            className="activity"
            title="Commands (Ctrl+Shift+P)"
            onClick={() => useQuickInput.getState().show(">")}
          >
            <Icon name="settings" size={24} stroke={1.5} />
          </button>
        </nav>

        {sidebarVisible && (
          <>
            <aside className="sidebar" style={{ width: sidebarWidth }}>
              <Suspense fallback={null}>
                {view.phase ? (
                  <Placeholder title={view.title} text={view.phase} />
                ) : view.id === "laravel" ? (
                  <LaravelView />
                ) : view.id === "search" ? (
                  <SearchView />
                ) : view.id === "git" ? (
                  <ScmView />
                ) : (
                  <Explorer />
                )}
              </Suspense>
            </aside>
            <Sash
              direction="vertical"
              onDrag={(x) => useLayout.getState().setSidebarWidth(x - 48)}
            />
          </>
        )}

        <div className="center">
          <div className="editor-area">
            {folder ? <EditorArea /> : <Welcome />}
          </div>
          {panelMounted && (
            <>
              {panelVisible && (
                <Sash
                  direction="horizontal"
                  onDrag={(_, y) =>
                    useLayout
                      .getState()
                      .setPanelHeight(window.innerHeight - 22 - y)
                  }
                />
              )}
              <div
                className="panel"
                style={{
                  height: panelHeight,
                  display: panelVisible ? undefined : "none",
                }}
              >
                <Panel visible={panelVisible} />
              </div>
            </>
          )}
        </div>

        {auxMounted && (
          <>
            {auxVisible && (
              <Sash
                direction="vertical"
                onDrag={(x) =>
                  useLayout.getState().setAuxWidth(window.innerWidth - x)
                }
              />
            )}
            <aside
              className="sidebar aux"
              style={{
                width: auxWidth,
                display: auxVisible ? undefined : "none",
              }}
            >
              <Suspense fallback={null}>
                <ClaudePanel visible={auxVisible} />
              </Suspense>
            </aside>
          </>
        )}
      </div>
      <StatusBar />
      <QuickInput />
      <ArtisanForm />
      <Dialog />
      <ContextMenu />
      <Notifications />
    </div>
  );
}

function toggleLogs() {
  const { panelVisible } = useLayout.getState();
  if (panelVisible && usePanel.getState().active === "logs")
    useLayout.getState().togglePanel(false);
  else usePanel.getState().showLogs();
}

function Placeholder({ title, text }: { title: string; text: string }) {
  return (
    <div className="view">
      <div className="view-title">
        <span>{title.replace(/ \(.*\)$/, "")}</span>
      </div>
      <div className="view-empty">
        <p>{text}</p>
      </div>
    </div>
  );
}
