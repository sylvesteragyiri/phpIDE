import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { FileIcon } from "../../components";
import { copyPath, newFile, newFolder, remove, rename, targetDir, useContextMenu, useEditors, useWorkspace, visibleRows, type MenuItem } from "../../state";
import type { Entry } from "../../ipc";
import { Icon } from "../../shell/icons";

const ROW = 22;
const OVERSCAN = 8;

export function Explorer() {
  const folder = useWorkspace((s) => s.folder);
  const openFolder = useWorkspace((s) => s.openFolder);

  return (
    <div className="view">
      <div className="view-title">
        <span>Explorer</span>
        {folder && (
          <span className="view-actions">
            <button className="icon-btn" title="New File…" onClick={() => newFile(selectedDir())}>
              <Icon name="newFile" />
            </button>
            <button className="icon-btn" title="New Folder…" onClick={() => newFolder(selectedDir())}>
              <Icon name="newFolder" />
            </button>
            <button className="icon-btn" title="Refresh Explorer" onClick={() => void useWorkspace.getState().refresh()}>
              <Icon name="refresh" />
            </button>
            <button className="icon-btn" title="Collapse Folders" onClick={() => useWorkspace.setState({ expanded: {} })}>
              <Icon name="collapse" />
            </button>
          </span>
        )}
      </div>
      {folder ? (
        <>
          <div className="section-head" title={folder.root}>
            <Icon name="chevronDown" size={14} />
            {folder.name}
          </div>
          <Tree />
        </>
      ) : (
        <div className="view-empty">
          <p>You have not yet opened a folder.</p>
          <button className="btn primary" onClick={() => void openFolder()}>
            Open Folder
          </button>
        </div>
      )}
    </div>
  );
}

/** Folder for New File/Folder: the selected folder, or the selected file's folder. */
function selectedDir(): string {
  const { selected, children } = useWorkspace.getState();
  if (!selected) return "";
  const parent = selected.slice(0, Math.max(0, selected.lastIndexOf("/")));
  const isDir = !!children[parent]?.find((e) => e.path === selected)?.isDir;
  return targetDir(selected, isDir);
}

function itemMenu(entry: Entry | null): MenuItem[] {
  const dir = entry ? targetDir(entry.path, entry.isDir) : "";
  const create: MenuItem[] = [
    { label: "New File…", run: () => newFile(dir) },
    { label: "New Folder…", run: () => newFolder(dir) },
  ];
  if (!entry) return [...create, "separator", { label: "Refresh Explorer", run: () => void useWorkspace.getState().refresh() }];
  return [
    ...(entry.isDir ? create : [{ label: "Open", run: () => void useEditors.getState().open(entry.path) }, ...create]),
    "separator",
    { label: "Copy Path", run: () => copyPath(entry.path, false) },
    { label: "Copy Relative Path", run: () => copyPath(entry.path, true) },
    "separator",
    { label: "Rename…", keys: "F2", run: () => rename(entry.path) },
    { label: "Delete", keys: "Delete", danger: true, run: () => void remove(entry.path, entry.isDir) },
  ];
}

function Tree() {
  const children = useWorkspace((s) => s.children);
  const expanded = useWorkspace((s) => s.expanded);
  const selected = useWorkspace((s) => s.selected);
  const active = useEditors((s) => s.active);
  const rows = useMemo(() => visibleRows(children, expanded), [children, expanded]);

  const scroller = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(600);

  useEffect(() => {
    const el = scroller.current!;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reveal the active editor's file when it is already in the visible tree.
  useEffect(() => {
    if (!active) return;
    useWorkspace.getState().select(active);
    const i = rows.findIndex((r) => r.entry.path === active);
    if (i >= 0) scrollIntoView(i);
  }, [active]);

  const scrollIntoView = (i: number) => {
    const el = scroller.current;
    if (!el) return;
    if (i * ROW < el.scrollTop) el.scrollTop = i * ROW;
    else if ((i + 1) * ROW > el.scrollTop + el.clientHeight) el.scrollTop = (i + 1) * ROW - el.clientHeight;
  };

  const activate = (i: number, preserveFocus = false) => {
    const row = rows[i];
    if (!row) return;
    useWorkspace.getState().select(row.entry.path);
    if (row.entry.isDir) void useWorkspace.getState().toggle(row.entry.path);
    else void useEditors.getState().open(row.entry.path).then(() => preserveFocus && scroller.current?.focus());
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const i = rows.findIndex((r) => r.entry.path === selected);
    const move = (j: number) => {
      const k = Math.max(0, Math.min(rows.length - 1, j));
      if (rows[k]) {
        useWorkspace.getState().select(rows[k].entry.path);
        scrollIntoView(k);
      }
    };
    const row = rows[i];
    switch (e.key) {
      case "ArrowDown":
        move(i + 1);
        break;
      case "ArrowUp":
        move(i < 0 ? 0 : i - 1);
        break;
      case "Home":
        move(0);
        break;
      case "End":
        move(rows.length - 1);
        break;
      case "ArrowRight":
        if (row?.entry.isDir) {
          if (!row.expanded) void useWorkspace.getState().toggle(row.entry.path);
          else move(i + 1);
        }
        break;
      case "ArrowLeft":
        if (row?.entry.isDir && row.expanded) void useWorkspace.getState().toggle(row.entry.path);
        else if (row) {
          // go to the parent folder
          const parent = row.entry.path.slice(0, row.entry.path.lastIndexOf("/"));
          move(rows.findIndex((r) => r.entry.path === parent));
        }
        break;
      case "Enter":
      case " ":
        if (i >= 0) activate(i, e.key === " ");
        break;
      case "F2":
        if (row) rename(row.entry.path);
        break;
      case "Delete":
        if (row) void remove(row.entry.path, row.entry.isDir);
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  const first = Math.max(0, Math.floor(scrollTop / ROW) - OVERSCAN);
  const last = Math.min(rows.length, Math.ceil((scrollTop + height) / ROW) + OVERSCAN);

  return (
    <div
      ref={scroller}
      className="tree"
      tabIndex={0}
      role="tree"
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => {
        e.preventDefault();
        useContextMenu.getState().show(e.clientX, e.clientY, itemMenu(null));
      }}
    >
      <div style={{ height: rows.length * ROW, position: "relative" }}>
        {rows.slice(first, last).map((row, k) => {
          const i = first + k;
          const { entry, depth } = row;
          return (
            <div
              key={entry.path}
              role="treeitem"
              aria-expanded={entry.isDir ? row.expanded : undefined}
              className={"tree-row" + (entry.path === selected ? " selected" : "") + (entry.path === active ? " active" : "")}
              style={{ top: i * ROW, paddingLeft: 8 + depth * 12 }}
              title={entry.path}
              onMouseDown={() => useWorkspace.getState().select(entry.path)}
              onClick={() => activate(i)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                useWorkspace.getState().select(entry.path);
                useContextMenu.getState().show(e.clientX, e.clientY, itemMenu(entry));
              }}
            >
              {Array.from({ length: depth }, (_, d) => (
                <span key={d} className="guide" style={{ left: 16 + d * 12 }} />
              ))}
              <span className="twisty">{entry.isDir && <Icon name={row.expanded ? "chevronDown" : "chevronRight"} size={14} />}</span>
              <FileIcon name={entry.name} folder={entry.isDir} expanded={row.expanded} />
              <span className="tree-label">{entry.name}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
