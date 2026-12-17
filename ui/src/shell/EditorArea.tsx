import { lazy, Suspense, useEffect, useRef } from "react";
import { FileIcon } from "../components";
import { Editor } from "../editor";
import { useDiffs, useEditors, type DiffTab as Diff, type Tab } from "../state";
import { keyLabel } from "./commands";
import { Icon } from "./icons";

// the merge view loads with the first diff tab
const DiffView = lazy(() => import("../views/diff").then((m) => ({ default: m.DiffView })));

export function EditorArea() {
  const tabs = useEditors((s) => s.tabs);
  const fileActive = useEditors((s) => s.active);
  const diffs = useDiffs((s) => s.tabs);
  const diff = useDiffs((s) => s.tabs.find((d) => d.id === s.focused));
  const active = diff ? null : fileActive;
  const tab = tabs.find((t) => t.path === active);
  const strip = useRef<HTMLDivElement>(null);
  // keep the active tab in view when the strip overflows
  useEffect(() => {
    strip.current?.querySelector(".tab.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, diff?.id, tabs.length]);

  return (
    <>
      {tabs.length + diffs.length > 0 && (
        <div className="tabs" role="tablist" ref={strip}>
          {tabs.map((t) => (
            <TabButton key={t.path} tab={t} active={t.path === active} />
          ))}
          {diffs.map((d) => (
            <DiffTabButton key={d.id} diff={d} active={d.id === diff?.id} />
          ))}
        </div>
      )}
      {tab && <Breadcrumbs path={tab.path} />}
      <div className="editor-body">
        {/* The editor stays mounted so its view (and undo history per tab) survives tab switches. */}
        <Editor hidden={!tab || tab.kind !== "text"} />
        {diff && (
          <Suspense fallback={null}>
            <DiffView key={diff.id} tab={diff} />
          </Suspense>
        )}
        {tab?.kind === "binary" && <Notice text="This file is binary and cannot be shown in the text editor." />}
        {tab?.kind === "tooLarge" && (
          <Notice text={`This file is ${(tab.size / 1048576).toFixed(0)} MB; files over 50 MB open in large-file mode, which arrives later in Phase 0 (EDT-003).`} />
        )}
        {!tab && !diff && <Watermark />}
      </div>
    </>
  );
}

function TabButton({ tab, active }: { tab: Tab; active: boolean }) {
  const { activate, close } = useEditors.getState();
  return (
    <div
      role="tab"
      aria-selected={active}
      className={"tab" + (active ? " active" : "") + (tab.dirty ? " dirty" : "") + (tab.deleted ? " deleted" : "")}
      title={tab.path + (tab.deleted ? " (deleted on disk)" : tab.conflict ? " (changed on disk)" : "")}
      onMouseDown={(e) => {
        if (e.button === 1) {
          e.preventDefault();
          close(tab.path);
        } else if (e.button === 0) {
          useDiffs.getState().focus(null);
          activate(tab.path);
        }
      }}
    >
      <FileIcon name={tab.name} />
      <span className="tab-label">{tab.name}</span>
      {tab.conflict && <span className="tab-flag" title="Changed on disk while you had unsaved changes">!</span>}
      <button
        className="tab-close"
        title={tab.dirty ? "Unsaved changes — close" : "Close (Ctrl+W)"}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => close(tab.path)}
      >
        <span className="dot" />
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}

/** A diff tab: a change Claude proposes (closing rejects it) or a Git change. */
function DiffTabButton({ diff, active }: { diff: Diff; active: boolean }) {
  const name = (diff.path || diff.absPath || "").split(/[\\/]/).pop()!;
  const close = () => useDiffs.getState().close(diff.id);
  const claude = diff.kind === "claude";
  return (
    <div
      role="tab"
      aria-selected={active}
      className={"tab diff-tab" + (claude ? " claude" : "") + (active ? " active" : "")}
      title={`${diff.path || diff.absPath}: ${claude ? "change proposed by Claude" : `${diff.originalLabel} ⟷ ${diff.modifiedLabel}`}`}
      onMouseDown={(e) => {
        if (e.button === 1) {
          e.preventDefault();
          close();
        } else if (e.button === 0) useDiffs.getState().focus(diff.id);
      }}
    >
      <span className="diff-tab-icon">
        <Icon name={claude ? "claude" : "diff"} size={14} />
      </span>
      <span className="tab-label">{name}</span>
      <span className="dim tab-hint">{diff.hint}</span>
      <button className="tab-close" title={claude ? "Reject and close" : "Close"} onMouseDown={(e) => e.stopPropagation()} onClick={close}>
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}

function Breadcrumbs({ path }: { path: string }) {
  const parts = path.split("/");
  return (
    <div className="breadcrumbs">
      {parts.map((p, i) => (
        <span key={i} className="crumb">
          {i === parts.length - 1 && <FileIcon name={p} size={14} />}
          {p}
          {i < parts.length - 1 && <Icon name="chevronRight" size={12} />}
        </span>
      ))}
    </div>
  );
}

function Notice({ text }: { text: string }) {
  return (
    <div className="editor-notice">
      <p>{text}</p>
    </div>
  );
}

const HINTS: Array<[string, string]> = [
  ["Show All Commands", "Ctrl+Shift+P"],
  ["Open Folder", "Ctrl+O"],
  ["Toggle Terminal", "Ctrl+`"],
  ["Toggle Side Bar", "Ctrl+B"],
];

function Watermark() {
  return (
    <div className="watermark">
      <div className="watermark-logo">phpIDE</div>
      <dl>
        {HINTS.map(([label, keys]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {keyLabel(keys)
                .split("+")
                .map((k) => (
                  <kbd key={k}>{k}</kbd>
                ))}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
