import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { backend, errorText, type LogDetail, type LogPage, type LogRow, type LogStatus } from "../../ipc";
import { confirmAction, notify, useEditors, useWorkspace } from "../../state";
import { Icon } from "../../shell/icons";
import { CHUNK, LEVELS, chunksFor, levelClass, shortTime } from "./model";

const ROW = 22;
const OVERSCAN = 20;

/**
 * Laravel Logs (LOG-001–LOG-010). Go keeps the entries; this view asks for the
 * rows it shows, in chunks, and re-asks when "logs:updated" arrives.
 */
export function LogsView({ visible }: { visible: boolean }) {
  const folder = useWorkspace((s) => s.folder);
  const [status, setStatus] = useState<LogStatus | null>(null);
  const [levels, setLevels] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [paused, setPaused] = useState(false);
  const [follow, setFollow] = useState(true);
  const [version, setVersion] = useState(0);
  const [page, setPage] = useState<Omit<LogPage, "rows">>({ matches: 0, total: 0, dropped: 0, counts: {} });
  const [chunks, setChunks] = useState<Map<number, LogRow[]>>(new Map());
  const [selected, setSelected] = useState<number | null>(null);

  const scroller = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(300);
  const seq = useRef(0);
  const pending = useRef(false);

  // status and updates
  useEffect(() => {
    void backend.logsStatus().then(setStatus, () => setStatus(null));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = backend.on<LogStatus>("logs:updated", (st) => {
      setStatus(st);
      if (st.reset) setSelected(null);
      pending.current = true;
      // many lines can arrive at once: re-query at most every 150 ms
      if (!timer) {
        timer = setTimeout(() => {
          timer = undefined;
          setVersion((v) => v + 1);
        }, 150);
      }
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [folder?.root]);

  // a new query (filters, updates) starts from an empty cache
  const query = useMemo(() => ({ levels, text }), [levels, text]);
  const frozen = useRef(version);
  if (!paused) frozen.current = version;
  const effectiveVersion = frozen.current;

  useEffect(() => {
    setChunks(new Map());
  }, [query, effectiveVersion]);

  const first = Math.max(0, Math.floor(scrollTop / ROW) - OVERSCAN);
  const last = Math.min(page.matches, Math.ceil((scrollTop + height) / ROW) + OVERSCAN);

  // load the chunks the window needs (and the counts, with chunk 0 on every new query)
  useEffect(() => {
    const n = ++seq.current;
    const wanted = chunksFor(first, Math.max(last, first + 1)).filter((c) => !chunks.has(c));
    if (chunks.size === 0 && !wanted.includes(0) && page.matches === 0) wanted.push(0);
    if (wanted.length === 0) return;
    void Promise.all(wanted.map((c) => backend.logsQuery({ ...query, offset: c * CHUNK, limit: CHUNK }).then((p) => [c, p] as const))).then(
      (results) => {
        if (n !== seq.current) return;
        const next = new Map(chunks);
        let latest: LogPage | null = null;
        for (const [c, p] of results) {
          next.set(c, p.rows);
          latest = p;
        }
        if (latest) setPage({ matches: latest.matches, total: latest.total, dropped: latest.dropped, counts: latest.counts });
        setChunks(next);
      },
      () => {},
    );
  }, [chunks, first, last, query]);

  // follow: keep the newest entry in view
  useEffect(() => {
    const el = scroller.current;
    if (follow && !paused && el) el.scrollTop = el.scrollHeight;
  }, [page.matches, follow, paused, visible]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const onScroll = () => {
    const el = scroller.current!;
    setScrollTop(el.scrollTop);
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - ROW;
    if (atBottom !== follow) setFollow(atBottom);
  };

  const toggleLevel = (l: string) => setLevels((ls) => (ls.includes(l) ? ls.filter((x) => x !== l) : [...ls, l]));

  const rowAt = useCallback((i: number) => chunks.get(Math.floor(i / CHUNK))?.[i % CHUNK], [chunks]);

  if (!folder) return <div className="view-empty">Open a Laravel project to see its logs.</div>;
  if (status && !status.available) {
    return <div className="view-empty">The open folder is not a Laravel project (no artisan file or laravel/framework in composer.json).</div>;
  }

  const shownLevels = LEVELS.filter((l) => page.counts[l] || ["error", "warning", "info", "debug"].includes(l));

  return (
    <div className="logs">
      <div className="logs-toolbar">
        <select
          className="logs-file"
          value={status?.file ?? ""}
          title="Log file"
          onChange={(e) =>
            void backend.logsOpen(e.target.value).then(setStatus, (err) => notify("error", `Could not open ${e.target.value}: ${errorText(err)}`))
          }
        >
          {(status?.files.length ? status.files : [status?.file ?? ""]).map((f) => (
            <option key={f} value={f}>
              {f.replace(/^storage\/logs\//, "")}
            </option>
          ))}
        </select>
        <div className="logs-levels">
          {shownLevels.map((l) => (
            <button
              key={l}
              className={"level-chip " + levelClass(l) + (levels.length === 0 || levels.includes(l) ? " on" : "")}
              title={levels.includes(l) ? `Showing ${l}` : `Show only selected levels`}
              onClick={() => toggleLevel(l)}
            >
              {l}
              <span className="count">{(page.counts[l] ?? 0).toLocaleString()}</span>
            </button>
          ))}
        </div>
        <input
          className="logs-search"
          placeholder="Search messages and stack traces"
          value={text}
          spellCheck={false}
          onChange={(e) => setText(e.target.value)}
        />
        <span className="logs-count">
          {page.matches === page.total ? `${page.total.toLocaleString()} entries` : `${page.matches.toLocaleString()} of ${page.total.toLocaleString()}`}
          {page.dropped > 0 && ` (${page.dropped.toLocaleString()} older dropped)`}
        </span>
        <span className="spacer" />
        <button className={"icon-btn" + (paused ? " on" : "")} title={paused ? "Resume" : "Pause (new entries are kept and shown on resume)"} onClick={() => setPaused((p) => !p)}>
          {paused ? "▶" : "❚❚"}
        </button>
        <button className="icon-btn" title="Clear the panel (the file is not changed)" onClick={() => void backend.logsClear()}>
          <Icon name="collapse" />
        </button>
        <button
          className="icon-btn"
          title="Truncate the log file"
          onClick={async () => {
            const ok = await confirmAction(`Truncate ${status?.file}?`, {
              message: "Every entry in the file is deleted. This cannot be undone.",
              ok: "Truncate",
              danger: true,
            });
            if (ok) await backend.logsTruncate().catch((err) => notify("error", `Could not truncate: ${errorText(err)}`));
          }}
        >
          <Icon name="trash" />
        </button>
      </div>
      <div className="logs-main">
        <div ref={scroller} className="logs-list" onScroll={onScroll} tabIndex={0}>
          {status && !status.exists && page.total === 0 && <div className="view-empty">{status.file} does not exist yet. It appears here once Laravel writes to it.</div>}
          {status?.exists && page.total === 0 && <div className="view-empty">No log entries.</div>}
          <div style={{ height: page.matches * ROW, position: "relative" }}>
            {Array.from({ length: Math.max(0, last - first) }, (_, k) => {
              const i = first + k;
              const r = rowAt(i);
              return (
                <div
                  key={r?.id ?? `i${i}`}
                  className={"log-row" + (r && r.id === selected ? " selected" : "")}
                  style={{ top: i * ROW }}
                  onClick={() => r && setSelected(r.id)}
                >
                  {r ? (
                    <>
                      <span className="log-time" title={r.time}>
                        {shortTime(r.time)}
                      </span>
                      <span className={"log-level " + levelClass(r.level)}>{r.level}</span>
                      <span className="log-msg">{r.message}</span>
                      {r.multi && <span className="log-more">…</span>}
                    </>
                  ) : (
                    <span className="log-msg dim">…</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        {selected !== null && <LogDetailPane id={selected} onClose={() => setSelected(null)} />}
      </div>
      {paused && pending.current && <div className="logs-paused">Paused. New entries are shown when you resume.</div>}
    </div>
  );
}

function LogDetailPane({ id, onClose }: { id: number; onClose(): void }) {
  const [entry, setEntry] = useState<LogDetail | null | undefined>(undefined);
  const [showVendor, setShowVendor] = useState(false);
  const [showRaw, setShowRaw] = useState(false);

  useEffect(() => {
    setEntry(undefined);
    void backend.logsEntry(id).then(setEntry, () => setEntry(null));
  }, [id]);

  if (entry === undefined) return <div className="log-detail" />;
  if (entry === null) {
    return (
      <div className="log-detail">
        <div className="view-empty">This entry is no longer kept.</div>
      </div>
    );
  }

  const frames = entry.frames;
  const vendor = frames.filter((f) => f.vendor).length;
  const copy = () => {
    const text = [`[${entry.time}] ${entry.channel}.${entry.level.toUpperCase()}: ${entry.message}`, entry.context, entry.details].filter(Boolean).join("\n");
    void navigator.clipboard.writeText(text).then(() => notify("info", "Log entry copied."));
  };

  return (
    <div className="log-detail">
      <div className="log-detail-head">
        <span className={"log-level " + levelClass(entry.level)}>{entry.raw ? "raw" : entry.level}</span>
        <span className="dim">
          {entry.time} {entry.channel}
        </span>
        <span className="spacer" />
        <button className="icon-btn" title="Copy entry" onClick={copy}>
          ⧉
        </button>
        <button className="icon-btn" title="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="log-detail-body">
        <pre className="log-message">{entry.message}</pre>
        {entry.context && (
          <>
            <div className="log-section">Context</div>
            <pre className="log-pre">{entry.context}</pre>
          </>
        )}
        {frames.length > 0 && (
          <>
            <div className="log-section">
              Stack trace
              {vendor > 0 && (
                <button className="link-btn" onClick={() => setShowVendor((v) => !v)}>
                  {showVendor ? "Hide" : "Show"} {vendor} vendor frames
                </button>
              )}
            </div>
            <div className="log-frames">
              {frames
                .filter((f) => showVendor || !f.vendor || f.index === -1)
                .map((f, i) => (
                  <div key={i} className={"log-frame" + (f.vendor ? " vendor" : "") + (f.path ? " link" : "")}>
                    <span className="frame-index">{f.index < 0 ? "at" : `#${f.index}`}</span>
                    {f.path ? (
                      <button
                        className="link-btn"
                        title={`Open ${f.path}:${f.line}`}
                        onClick={() => void useEditors.getState().open(f.path, { line: f.line })}
                      >
                        {f.path}:{f.line}
                      </button>
                    ) : (
                      f.file && (
                        <span className="dim">
                          {f.file}:{f.line}
                        </span>
                      )
                    )}
                    <span className="frame-call">{f.call}</span>
                  </div>
                ))}
            </div>
          </>
        )}
        {entry.details && (
          <>
            <div className="log-section">
              <button className="link-btn" onClick={() => setShowRaw((v) => !v)}>
                {showRaw ? "Hide" : "Show"} raw text
              </button>
            </div>
            {showRaw && <pre className="log-pre">{entry.details}</pre>}
          </>
        )}
      </div>
    </div>
  );
}
