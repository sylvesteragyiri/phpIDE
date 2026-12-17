import { create } from "zustand";
import { backend, errorText, type FileMatches, type TextDone, type TextQuery, type TextResults } from "../ipc";
import { countAll, mergeResults } from "../views/search/model";
import { confirmAction } from "./dialog";
import { useEditors } from "./editors";
import { notify } from "./notifications";

// Workspace search and replace (EDT-007). Go streams results by search id;
// results of an older search are ignored.

type SearchState = {
  query: TextQuery;
  replacement: string;
  showReplace: boolean;
  showDetails: boolean;
  id: number;
  files: FileMatches[];
  running: boolean;
  done: TextDone | null;
  collapsed: Record<string, boolean>;
  /** Bumped to move focus to the search box. */
  focusTick: number;

  setQuery(patch: Partial<TextQuery>): void;
  run(): Promise<void>;
  clear(): void;
  toggleCollapsed(path: string): void;
  /** Removes a file from the results (and so from Replace All). */
  dismiss(path: string): void;
  /** Replaces in the given files, or in all result files. */
  replace(paths?: string[]): Promise<void>;
  /** Shows the view, focused, optionally searching for text. */
  focus(text?: string): void;
};

export const emptyQuery: TextQuery = { pattern: "", regex: false, caseSensitive: false, wholeWord: false, include: "", exclude: "" };

let timer: ReturnType<typeof setTimeout> | undefined;

export const useSearch = create<SearchState>((set, get) => ({
  query: emptyQuery,
  replacement: "",
  showReplace: false,
  showDetails: false,
  id: 0,
  files: [],
  running: false,
  done: null,
  collapsed: {},
  focusTick: 0,

  setQuery(patch) {
    set((s) => ({ query: { ...s.query, ...patch } }));
    // search as you type, debounced
    clearTimeout(timer);
    timer = setTimeout(() => void get().run(), 250);
  },

  async run() {
    clearTimeout(timer);
    const { query } = get();
    if (!query.pattern) {
      get().clear();
      return;
    }
    // id 0 until Go answers: late results of the previous search are dropped
    set({ id: 0, files: [], done: null, running: true, collapsed: {} });
    try {
      const id = await backend.textSearch(query);
      // results may have arrived before the id did: keep those of this id only
      set((s) => (s.id === id ? {} : { id, files: pendingFor(id), done: pendingDone(id) ?? s.done, running: !pendingDone(id) }));
    } catch (err) {
      set({ running: false, done: { id: 0, matches: 0, files: 0, truncated: false, error: errorText(err), durationMs: 0 } });
    }
  },

  clear() {
    clearTimeout(timer);
    void backend.cancelTextSearch().catch(() => {});
    set({ files: [], done: null, running: false, id: -1 });
  },

  toggleCollapsed(path) {
    set((s) => ({ collapsed: { ...s.collapsed, [path]: !s.collapsed[path] } }));
  },

  dismiss(path) {
    set((s) => ({ files: s.files.filter((f) => f.path !== path) }));
  },

  async replace(paths) {
    const { files, query, replacement } = get();
    const targets = files.filter((f) => !paths || paths.includes(f.path));
    if (targets.length === 0) return;
    const n = countAll(targets);
    const where = targets.length === 1 ? targets[0].path : `${targets.length} files`;
    const ok = await confirmAction(`Replace ${n} occurrence${n === 1 ? "" : "s"} in ${where}?`, {
      message: replacement ? `They become "${replacement}".` : "They are deleted (the replacement is empty).",
      detail: "Open files with unsaved changes are saved first. Undo with Ctrl+Z in each file.",
      ok: "Replace",
    });
    if (!ok) return;
    const editors = useEditors.getState();
    for (const t of editors.tabs.filter((t) => t.dirty && targets.some((f) => f.path === t.path))) {
      if (!(await editors.save(t.path))) {
        notify("error", `Replace cancelled: ${t.name} could not be saved.`);
        return;
      }
    }
    try {
      const res = await backend.textReplace(query, replacement, targets.map((f) => f.path));
      const failed = Object.entries(res.errors ?? {});
      notify(failed.length ? "warning" : "info", `Replaced ${res.replaced} occurrence${res.replaced === 1 ? "" : "s"} in ${res.files} file${res.files === 1 ? "" : "s"}.` + (failed.length ? ` Failed: ${failed.map(([p, e]) => `${p} (${e})`).join(", ")}` : ""));
    } catch (err) {
      notify("error", `Replace failed: ${errorText(err)}`);
      return;
    }
    if (paths) set((s) => ({ files: s.files.filter((f) => !paths.includes(f.path)) }));
    else await get().run();
  },

  focus(text) {
    if (text !== undefined && text !== "" && !text.includes("\n")) {
      set((s) => ({ query: { ...s.query, pattern: text } }));
      void get().run();
    }
    set((s) => ({ focusTick: s.focusTick + 1 }));
  },
}));

// Results that arrived for an id before backend.textSearch resolved.
const early = new Map<number, FileMatches[]>();
const earlyDone = new Map<number, TextDone>();
const pendingFor = (id: number) => {
  const f = early.get(id) ?? [];
  early.clear();
  return f;
};
const pendingDone = (id: number) => {
  const d = earlyDone.get(id);
  earlyDone.clear();
  return d;
};

/** Subscribes to the search events; returns a cleanup function. */
export function installSearch(): () => void {
  const offs = [
    backend.on<TextResults>("search:results", (r) => {
      const s = useSearch.getState();
      if (r.id === s.id) useSearch.setState({ files: mergeResults(s.files, r.files) });
      else if (r.id > s.id) early.set(r.id, mergeResults(early.get(r.id) ?? [], r.files));
    }),
    backend.on<TextDone>("search:done", (d) => {
      const s = useSearch.getState();
      if (d.id === s.id) useSearch.setState({ done: d, running: false });
      else if (d.id > s.id) earlyDone.set(d.id, d);
    }),
  ];
  return () => offs.forEach((off) => off());
}
