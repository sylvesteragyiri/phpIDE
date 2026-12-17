import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FileIcon } from "../components";
import { focusEditor, revealLine } from "../editor/session";
import { backend, errorText, type LspSymbol, type QuickOpenMatch } from "../ipc";
import { docStates, lspHandles, useEditors, useLsp, useQuickInput, useWorkspace, type InputSpec, type PickItem } from "../state";
import { lspFlush } from "../state/lsp";
import { commands, keyLabel, type Command } from "./commands";
import { fuzzyScore } from "./fuzzy";
import { highlightRuns, parseFileQuery, parseGotoLine, recentFiles } from "./quickopen";
import { filterSymbols, symbolGlyph, symbolsUnavailable } from "./symbols";

const MAX_FILES = 50;

type Row = { key: string; content: ReactNode; run(): void };

/**
 * The quick input at the top of the window. Its mode follows the text, as in
 * VS Code: files by default, ">" for commands, ":" for go to line; or a list
 * to pick from when opened with showPick.
 */
export function QuickInput() {
  const { open, value, pick, input: prompt, setValue, close } = useQuickInput();
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Chromium sends mousemove when the list changes under a resting pointer;
  // only a real move may change the selection.
  // The first move after opening only records where the pointer rests.
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const returnFocus = useRef<Element | null>(null);

  const mode = prompt
    ? "input"
    : pick
      ? "pick"
      : value.startsWith(">")
        ? "commands"
        : value.startsWith(":")
          ? "line"
          : value.startsWith("@")
            ? "symbols"
            : value.startsWith("#")
              ? "workspaceSymbols"
              : "files";
  const files = useFileResults(open && mode === "files", value);
  const symbols = useSymbolResults(open && (mode === "symbols" || mode === "workspaceSymbols") ? mode : null, value.slice(1));

  useEffect(() => {
    if (open) {
      pointer.current = null;
      returnFocus.current = document.activeElement;
      input.current?.focus();
      // after Ctrl+Shift+P, the caret goes after ">"; a rename selects the name
      const end = input.current?.value.length ?? 0;
      const [from, to] = prompt?.select ?? [end, end];
      input.current?.setSelectionRange(from, to);
    }
  }, [open, pick, prompt]);

  useEffect(() => setIndex(0), [value, mode, pick, prompt]);

  /** Closes the input; focus returns where it was unless the chosen action moves it. */
  const finish = (restoreFocus: boolean) => {
    close();
    if (restoreFocus && returnFocus.current instanceof HTMLElement) returnFocus.current.focus();
  };

  const rows: Row[] = useMemo(() => {
    if (!open) return [];
    switch (mode) {
      case "input":
        return inputRows(prompt!, value, () => finish(true));
      case "pick":
        return pickRows(pick!.items, value, (item) => {
          finish(true);
          pick!.onPick(item);
        });
      case "commands":
        return commandRows(value.slice(1), (c) => {
          finish(true);
          void c.run();
        });
      case "line":
        return lineRows(value.slice(1), () => finish(false));
      case "symbols":
      case "workspaceSymbols":
        return symbols.rows(() => finish(false));
      default:
        return files.rows((path, line, col) => {
          finish(false);
          void useEditors.getState().open(path, { line, col });
        });
    }
  }, [open, mode, value, pick, prompt, files, symbols]);

  useLayoutEffect(() => {
    list.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index]);

  if (!open) return null;

  const placeholder =
    mode === "input"
      ? prompt!.prompt
      : mode === "pick"
      ? pick!.placeholder
      : mode === "files"
        ? "Search files by name (add :line to go to a line, @ for symbols, > for commands)"
        : undefined;

  return (
    <div className="quick-backdrop" onMouseDown={() => finish(true)}>
      <div className="quick" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Quick input">
        <input
          ref={input}
          className="quick-input"
          placeholder={placeholder}
          value={value}
          spellCheck={false}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") setIndex((i) => Math.min(i + 1, rows.length - 1));
            else if (e.key === "ArrowUp") setIndex((i) => Math.max(i - 1, 0));
            else if (e.key === "PageDown") setIndex((i) => Math.min(i + 10, rows.length - 1));
            else if (e.key === "PageUp") setIndex((i) => Math.max(i - 10, 0));
            else if (e.key === "Enter") rows[Math.min(index, rows.length - 1)]?.run();
            else if (e.key === "Escape") finish(true);
            else return;
            e.preventDefault();
          }}
        />
        <div ref={list} className="quick-list" role="listbox">
          {rows.map((r, i) => (
            <div
              key={r.key}
              role="option"
              aria-selected={i === index}
              className={"quick-item" + (i === index ? " selected" : "")}
              onMouseMove={(e) => {
                const last = pointer.current;
                pointer.current = { x: e.clientX, y: e.clientY };
                if (!last || (last.x === e.clientX && last.y === e.clientY)) return;
                if (i !== index) setIndex(i);
              }}
              onClick={() => r.run()}
            >
              {r.content}
            </div>
          ))}
          {rows.length === 0 && <div className="quick-empty">{symbols.message ?? emptyText(mode, value, files)}</div>}
        </div>
        {mode === "files" && files.footer && <div className="quick-footer">{files.footer}</div>}
      </div>
    </div>
  );
}

function emptyText(mode: string, value: string, files: FileResults): string {
  if (mode === "files") {
    if (files.indexing) return "Indexing files…";
    return value.trim() ? "No matching files" : "No recently opened files. Type to search.";
  }
  if (mode === "commands") return "No matching commands";
  return "No matching items";
}

/* ---------- files ---------- */

type FileResults = {
  rows(open: (path: string, line?: number, col?: number) => void): Row[];
  indexing: boolean;
  footer: string;
};

/** Asks Go for matches on each keystroke; answers to older keystrokes are dropped. */
function useFileResults(active: boolean, value: string): FileResults {
  const [result, setResult] = useState<{ items: QuickOpenMatch[]; total: number; files: number; indexing: boolean } | null>(null);
  const seq = useRef(0);
  const recent = useEditors((s) => s.recent);
  const activePath = useEditors((s) => s.active);
  const folder = useWorkspace((s) => s.folder);
  const { query, line, col } = parseFileQuery(value);

  useEffect(() => {
    if (!active || !query) {
      setResult(null);
      return;
    }
    const n = ++seq.current;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const ask = () =>
      backend.quickOpen(query, MAX_FILES).then(
        (r) => {
          if (n !== seq.current) return;
          setResult(r);
          if (r.indexing) retry = setTimeout(ask, 250); // refresh while the first build runs
        },
        () => n === seq.current && setResult({ items: [], total: 0, files: 0, indexing: false }),
      );
    void ask();
    return () => clearTimeout(retry);
  }, [active, query, folder]);

  return useMemo(() => {
    const fileRow = (path: string, positions: number[], open: (p: string, l?: number, c?: number) => void, note?: string): Row => {
      const nameStart = path.lastIndexOf("/") + 1;
      return {
        key: path,
        run: () => open(path, line, col),
        content: (
          <>
            <FileIcon name={path.slice(nameStart)} />
            <span className="quick-label">
              <Highlight text={path} positions={positions} from={nameStart} />
            </span>
            {nameStart > 0 && (
              <span className="quick-desc">
                <Highlight text={path} positions={positions} from={0} to={nameStart - 1} />
              </span>
            )}
            {note && <span className="quick-note">{note}</span>}
          </>
        ),
      };
    };
    if (!query) {
      const paths = recentFiles(recent, activePath);
      return {
        indexing: false,
        footer: "",
        rows: (open) => paths.map((p, i) => fileRow(p, [], open, i === 0 ? "recently opened" : undefined)),
      };
    }
    const items = result?.items ?? [];
    const footer = !result
      ? ""
      : result.indexing
        ? `Indexing… ${result.files.toLocaleString()} files so far`
        : `${result.total.toLocaleString()} of ${result.files.toLocaleString()} files match`;
    return {
      indexing: !!result?.indexing,
      footer,
      rows: (open) => items.map((m) => fileRow(m.path, m.positions, open)),
    };
  }, [query, line, col, result, recent, activePath]);
}

function Highlight({ text, positions, from, to }: { text: string; positions: number[]; from: number; to?: number }) {
  return (
    <>
      {highlightRuns(text, positions, from, to).map((r, i) =>
        r.hit ? (
          <mark key={i} className="hit">
            {r.text}
          </mark>
        ) : (
          <span key={i}>{r.text}</span>
        ),
      )}
    </>
  );
}

/* ---------- symbols ---------- */

type SymbolResults = { rows(done: () => void): Row[]; message: string | null };

/** "@": the active file's symbols, fetched once and filtered here; "#": the project's, asked per query. */
function useSymbolResults(mode: "symbols" | "workspaceSymbols" | null, query: string): SymbolResults {
  const active = useEditors((s) => s.active);
  const status = useLsp((s) => s.status);
  const [state, setState] = useState<{ list: LspSymbol[]; loading: boolean; error: string }>({ list: [], loading: false, error: "" });
  const seq = useRef(0);
  const docMode = mode === "symbols";
  const unavailable = mode ? symbolsUnavailable(status, docMode ? active : null, !!active && lspHandles(active)) : null;
  const askFor = docMode ? active : query.trim();

  useEffect(() => {
    const n = ++seq.current;
    if (!mode || unavailable || !askFor) {
      setState({ list: [], loading: false, error: "" });
      return;
    }
    setState((s) => ({ ...s, loading: true, error: "" }));
    const timer = setTimeout(
      async () => {
        try {
          if (docMode) await lspFlush(askFor);
          const list = docMode ? await backend.lspDocumentSymbols(askFor) : await backend.lspWorkspaceSymbols(askFor);
          if (n === seq.current) setState({ list, loading: false, error: "" });
        } catch (err) {
          if (n === seq.current) setState({ list: [], loading: false, error: errorText(err) });
        }
      },
      docMode ? 0 : 150,
    );
    return () => clearTimeout(timer);
  }, [mode, askFor, unavailable, docMode]);

  return useMemo(() => {
    const message = !mode
      ? null
      : unavailable
        ? unavailable
        : state.error
          ? state.error
          : state.loading && !state.list.length
            ? "Loading symbols…"
            : !docMode && !query.trim()
              ? "Type to search for symbols in the project."
              : docMode && !active
                ? "Open a file to see its symbols."
                : null;
    const list = docMode ? filterSymbols(state.list, query) : state.list;
    return {
      message: message ?? (list.length ? null : "No matching symbols"),
      rows: (done) =>
        message
          ? []
          : list.slice(0, 300).map((sym, i) => ({
              key: `${sym.path ?? ""}:${sym.line}:${sym.character}:${i}`,
              run: () => {
                done();
                if (docMode) {
                  revealLine(active!, sym.line + 1, sym.character + 1);
                  focusEditor();
                } else if (sym.path) {
                  void useEditors.getState().open(sym.path, { line: sym.line + 1, col: sym.character + 1 });
                }
              },
              content: (
                <>
                  <span className={`sym-icon sym-${sym.kind}`} title={sym.kind}>
                    {symbolGlyph(sym.kind)}
                  </span>
                  <span className="quick-label" style={docMode && !query.trim() ? { paddingLeft: sym.depth * 14 } : undefined}>
                    {sym.name}
                  </span>
                  <span className="quick-desc">{docMode ? (sym.detail ?? "") : [sym.container, sym.path].filter(Boolean).join(" · ")}</span>
                </>
              ),
            })),
    };
  }, [mode, unavailable, state, docMode, query, active]);
}

/* ---------- commands ---------- */

const commandLabel = (c: Command) => (c.category ? `${c.category}: ${c.title}` : c.title);

function commandRows(query: string, run: (c: Command) => void): Row[] {
  return commands
    .filter((c) => c.id !== "workbench.showCommands" && (!c.enabled || c.enabled()))
    .map((c) => ({ c, score: fuzzyScore(commandLabel(c), query.trim()) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || commandLabel(a.c).localeCompare(commandLabel(b.c)))
    .map(({ c }) => ({
      key: c.id,
      run: () => run(c),
      content: (
        <>
          <span className="quick-label">
            {c.category && <span className="dim">{c.category}: </span>}
            {c.title}
          </span>
          {c.keys && <Keys keys={c.keys} />}
        </>
      ),
    }));
}

export function Keys({ keys }: { keys: string }) {
  return (
    <span className="keys">
      {keyLabel(keys)
        .split("+")
        .map((k) => (
          <kbd key={k}>{k}</kbd>
        ))}
    </span>
  );
}

/* ---------- go to line ---------- */

function lineRows(text: string, done: () => void): Row[] {
  const { active, cursor } = useEditors.getState();
  const state = active ? docStates.get(active) : undefined;
  if (!active || !state) return [];
  const lines = state.doc.lines;
  const target = parseGotoLine(text);
  if (!target || target.line < 1 || target.line > lines) {
    return [
      {
        key: "hint",
        run: () => {},
        content: (
          <span className="quick-label dim">
            Current line: {cursor.line}, character: {cursor.col}. Type a line number between 1 and {lines} to go there.
          </span>
        ),
      },
    ];
  }
  return [
    {
      key: "go",
      run: () => {
        done();
        revealLine(active, target.line, target.col);
        focusEditor();
      },
      content: (
        <span className="quick-label">
          Go to line {target.line}
          {target.col ? `, character ${target.col}` : ""}
        </span>
      ),
    },
  ];
}

/* ---------- input ---------- */

function inputRows(spec: InputSpec, value: string, done: () => void): Row[] {
  const error = spec.validate?.(value) ?? null;
  return [
    {
      key: "input",
      run: () => {
        if (error) return;
        done();
        spec.onAccept(value);
      },
      content: error ? (
        <span className="quick-label quick-error">{error}</span>
      ) : (
        <span className="quick-label dim">Press Enter to confirm or Escape to cancel. {spec.prompt}</span>
      ),
    },
  ];
}

/* ---------- pick ---------- */

function pickRows(items: PickItem[], query: string, run: (item: PickItem) => void): Row[] {
  return items
    .map((item) => ({ item, score: fuzzyScore(item.label, query.trim()) }))
    .filter((x) => x.score > 0)
    .map(({ item }) => ({
      key: item.id,
      run: () => run(item),
      content: (
        <>
          <span className="quick-check">{item.current ? "✓" : ""}</span>
          <span className="quick-label">{item.label}</span>
          {item.description && <span className="quick-desc">{item.description}</span>}
        </>
      ),
    }));
}
