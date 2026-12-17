import { useEffect, useMemo, useRef, useState } from "react";
import { FileIcon } from "../../components";
import { useEditors, useSearch, useWorkspace } from "../../state";
import { Icon } from "../../shell/icons";
import { countAll, dirOf, flatten, segments, type ResultRow } from "./model";

const ROW = 22;
const OVERSCAN = 20;

/** The Search side view: query, options, replace, and the results tree (windowed). */
export function SearchView() {
  const folder = useWorkspace((s) => s.folder);
  const { query, replacement, showReplace, showDetails, files, running, done, collapsed, focusTick } = useSearch();
  const store = useSearch.getState();
  const input = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(400);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focusTick]);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const rows = useMemo(() => flatten(files, collapsed), [files, collapsed]);
  const total = useMemo(() => countAll(files), [files]);
  const first = Math.max(0, Math.floor(scrollTop / ROW) - OVERSCAN);
  const last = Math.min(rows.length, Math.ceil((scrollTop + height) / ROW) + OVERSCAN);
  const preview = showReplace ? replacement : null;

  const summary = done?.error
    ? null
    : running && files.length === 0
      ? "Searching…"
      : query.pattern && done
        ? total === 0
          ? "No results found."
          : `${total} result${total === 1 ? "" : "s"} in ${files.length} file${files.length === 1 ? "" : "s"}${done.truncated ? " (stopped at the limit: narrow the search)" : ""}`
        : running
          ? `${total} results so far…`
          : "";

  if (!folder) {
    return (
      <div className="view">
        <div className="view-title">
          <span>Search</span>
        </div>
        <div className="view-empty">Open a folder to search in it.</div>
      </div>
    );
  }

  return (
    <div className="view search-view">
      <div className="view-title">
        <span>Search</span>
        <span className="view-actions">
          <button className="icon-btn" title="Refresh" onClick={() => void store.run()}>
            <Icon name="refresh" />
          </button>
          <button className="icon-btn" title="Clear Search Results" onClick={() => store.clear()}>
            <Icon name="close" />
          </button>
        </span>
      </div>
      <div className="search-form">
        <button
          className="icon-btn search-toggle-replace"
          title={showReplace ? "Hide Replace" : "Toggle Replace"}
          onClick={() => useSearch.setState({ showReplace: !showReplace })}
        >
          <Icon name={showReplace ? "chevronDown" : "chevronRight"} size={14} />
        </button>
        <div className="search-fields">
          <div className="search-box">
            <input
              ref={input}
              className="search-input"
              placeholder="Search"
              value={query.pattern}
              spellCheck={false}
              onChange={(e) => store.setQuery({ pattern: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") void store.run();
                if (e.key === "Escape") store.clear();
              }}
            />
            <Toggle on={query.caseSensitive} title="Match Case" label="Aa" onClick={() => store.setQuery({ caseSensitive: !query.caseSensitive })} />
            <Toggle on={query.wholeWord} title="Match Whole Word" label="ab" underline onClick={() => store.setQuery({ wholeWord: !query.wholeWord })} />
            <Toggle on={query.regex} title="Use Regular Expression" label=".*" onClick={() => store.setQuery({ regex: !query.regex })} />
          </div>
          {showReplace && (
            <div className="search-box">
              <input
                className="search-input replace-input"
                placeholder="Replace"
                value={replacement}
                spellCheck={false}
                onChange={(e) => useSearch.setState({ replacement: e.target.value })}
                onKeyDown={(e) => e.key === "Enter" && e.ctrlKey && e.altKey && void store.replace()}
              />
              <button
                className="icon-btn"
                title="Replace All (Ctrl+Alt+Enter)"
                disabled={files.length === 0}
                onClick={() => void store.replace()}
              >
                <Icon name="replaceAll" size={15} />
              </button>
            </div>
          )}
          <button className="search-details-toggle" onClick={() => useSearch.setState({ showDetails: !showDetails })} title="Toggle Search Details">
            ⋯
          </button>
          {showDetails && (
            <>
              <label className="search-label">files to include</label>
              <input
                className="search-input"
                placeholder="e.g. *.php, app/**"
                value={query.include}
                spellCheck={false}
                onChange={(e) => store.setQuery({ include: e.target.value })}
              />
              <label className="search-label">files to exclude</label>
              <input
                className="search-input"
                placeholder="e.g. tests, *.blade.php"
                value={query.exclude}
                spellCheck={false}
                onChange={(e) => store.setQuery({ exclude: e.target.value })}
              />
            </>
          )}
        </div>
      </div>
      {done?.error ? <div className="search-error">{done.error}</div> : summary && <div className="search-summary">{summary}</div>}
      <div ref={scroller} className="search-results" onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}>
        <div style={{ height: rows.length * ROW, position: "relative" }}>
          {rows.slice(first, last).map((r, k) => (
            <Row key={`${r.path}:${r.kind === "match" ? r.match.line : "f"}`} row={r} top={(first + k) * ROW} preview={preview} />
          ))}
        </div>
      </div>
    </div>
  );
}

function Toggle({ on, title, label, onClick, underline }: { on: boolean; title: string; label: string; onClick(): void; underline?: boolean }) {
  return (
    <button className={"search-opt" + (on ? " on" : "") + (underline ? " underline" : "")} title={title} aria-pressed={on} onClick={onClick}>
      {label}
    </button>
  );
}

function Row({ row, top, preview }: { row: ResultRow; top: number; preview: string | null }) {
  const store = useSearch.getState();
  if (row.kind === "file") {
    const name = row.path.split("/").pop()!;
    return (
      <div className="search-row file" style={{ top }} onClick={() => store.toggleCollapsed(row.path)} title={row.path}>
        <Icon name={row.collapsed ? "chevronRight" : "chevronDown"} size={14} />
        <FileIcon name={name} size={16} />
        <span className="search-file">{name}</span>
        <span className="search-dir">{dirOf(row.path)}</span>
        <span className="search-actions">
          {preview !== null && (
            <button
              className="icon-btn"
              title="Replace in this file"
              onClick={(e) => {
                e.stopPropagation();
                void store.replace([row.path]);
              }}
            >
              <Icon name="replaceAll" size={14} />
            </button>
          )}
          <button
            className="icon-btn"
            title="Dismiss"
            onClick={(e) => {
              e.stopPropagation();
              store.dismiss(row.path);
            }}
          >
            <Icon name="close" size={14} />
          </button>
        </span>
        <span className="search-count">{row.count}</span>
      </div>
    );
  }
  const m = row.match;
  const [a, b] = m.ranges[0];
  return (
    <div
      className="search-row match"
      style={{ top }}
      title={`${row.path}:${m.line}`}
      onClick={() => void useEditors.getState().open(row.path, { line: m.line, col: m.col, length: b - a })}
    >
      <span className="search-line">
        {segments(m, useSearch.getState().query, preview).map((s, i) => (
          <span key={i} className={s.kind === "plain" ? undefined : `seg-${s.kind}`}>
            {s.text}
          </span>
        ))}
      </span>
      <span className="search-lineno">{m.line}</span>
    </div>
  );
}
