import { create } from "zustand";
import { backend, errorText, isNotFound, type Document } from "../ipc";
import { replaceText, revealLine, setShownPath, shownPath } from "../editor/session";
import { docStates, forgetDoc, pendingText, savedDocs } from "./docs";
import { notify, useNotifications } from "./notifications";
import { lspClosed, lspRenamed, lspSaved } from "./lsp";

export { docStates, savedDocs, pendingText } from "./docs";

export type TabKind = "text" | "binary" | "tooLarge";

export type Tab = {
  path: string;
  name: string;
  kind: TabKind;
  eol: "lf" | "crlf";
  bom: boolean;
  /** Disk modification time (µs) the editor's saved text corresponds to. */
  modTime: number;
  dirty: boolean;
  size: number;
  /** The file was deleted on disk; the tab keeps its text. */
  deleted: boolean;
  /** The file changed on disk while the tab had unsaved changes. */
  conflict: boolean;
};

/** line and col are 1-based; length selects that many characters from col. */
export type OpenOptions = { line?: number; col?: number; length?: number };

type EditorsState = {
  tabs: Tab[];
  active: string | null;
  /** Recently active files, most recent first (for quick open). */
  recent: string[];
  cursor: { line: number; col: number; selected: number };
  language: string;

  open(path: string, opts?: OpenOptions): Promise<void>;
  activate(path: string): void;
  close(path: string): void;
  closeActive(): void;
  cycle(delta: 1 | -1): void;
  /** Saves a tab. force overwrites a file that changed on disk. Resolves to false if not saved. */
  save(path?: string, opts?: { force?: boolean }): Promise<boolean>;
  setDirty(path: string, dirty: boolean): void;
  /** Re-reads a file after a change on disk and updates its tab. */
  checkDisk(path: string): Promise<void>;
  /** Moves tabs after a file or folder was renamed in the explorer. */
  renamed(from: string, to: string): void;
  /** Closes the tabs of a deleted file or folder; tabs with unsaved changes stay, marked deleted. */
  removed(path: string): void;
};

/** to + the rest of path when path is from or inside it; else null. */
export function movedPath(path: string, from: string, to: string): string | null {
  if (path === from) return to;
  if (path.startsWith(from + "/")) return to + path.slice(from.length);
  return null;
}

const RECENT_MAX = 50;

const tabOf = (path: string) => useEditors.getState().tabs.find((t) => t.path === path);

function patchTab(path: string, patch: Partial<Tab>) {
  useEditors.setState((s) => ({ tabs: s.tabs.map((t) => (t.path === path ? { ...t, ...patch } : t)) }));
}

// One save or disk check at a time per file, so a save never races its own
// change event or another save with a stale modTime.
const queues = new Map<string, Promise<unknown>>();
function serial<T>(path: string, job: () => Promise<T>): Promise<T> {
  const run = (queues.get(path) ?? Promise.resolve()).then(job, job);
  const tail = run.catch(() => {});
  queues.set(path, tail);
  void tail.then(() => queues.get(path) === tail && queues.delete(path));
  return run;
}

export const useEditors = create<EditorsState>((set, get) => ({
  tabs: [],
  active: null,
  recent: [],
  cursor: { line: 1, col: 1, selected: 0 },
  language: "",

  async open(path, opts = {}) {
    if (!get().tabs.some((t) => t.path === path)) {
      let doc: Document;
      try {
        doc = await backend.readFile(path);
      } catch (err) {
        notify("error", `Could not open ${path}: ${errorText(err)}`);
        return;
      }
      const kind: TabKind = doc.tooLarge ? "tooLarge" : doc.binary ? "binary" : "text";
      if (kind === "text" && !get().tabs.some((t) => t.path === path)) pendingText.set(path, doc.text);
      const tab: Tab = {
        path,
        name: path.split("/").pop()!,
        kind,
        eol: doc.eol,
        bom: doc.bom,
        modTime: doc.modTime,
        dirty: false,
        size: doc.size,
        deleted: false,
        conflict: false,
      };
      set((s) => {
        if (s.tabs.some((t) => t.path === path)) return {}; // opened meanwhile
        // open next to the active tab, like VS Code
        const i = s.tabs.findIndex((t) => t.path === s.active);
        const tabs = [...s.tabs];
        tabs.splice(i + 1, 0, tab);
        return { tabs };
      });
    }
    get().activate(path);
    if (opts.line) revealLine(path, opts.line, opts.col, opts.length);
  },

  activate(path) {
    set((s) => ({ active: path, recent: [path, ...s.recent.filter((p) => p !== path)].slice(0, RECENT_MAX) }));
  },

  close(path) {
    const tab = tabOf(path);
    if (!tab) return;
    if (tab.dirty && !window.confirm(`${tab.name} has unsaved changes. Close it anyway?`)) return;
    forgetDoc(path);
    lspClosed(path);
    useNotifications.getState().dismissKey(`conflict:${path}`);
    set((s) => {
      const i = s.tabs.findIndex((t) => t.path === path);
      const tabs = s.tabs.filter((t) => t.path !== path);
      if (s.active !== path) return { tabs };
      const next = tabs[Math.min(i, tabs.length - 1)]?.path ?? null;
      const recent = next ? [next, ...s.recent.filter((p) => p !== next)] : s.recent;
      return { tabs, active: next, recent };
    });
  },

  closeActive() {
    const { active } = get();
    if (active) get().close(active);
  },

  cycle(delta) {
    const { tabs, active } = get();
    if (tabs.length < 2) return;
    const i = tabs.findIndex((t) => t.path === active);
    get().activate(tabs[(i + delta + tabs.length) % tabs.length].path);
  },

  save(path = get().active ?? undefined, opts = {}) {
    if (!path) return Promise.resolve(false);
    return serial(path, async () => {
      const tab = tabOf(path);
      const state = docStates.get(path);
      if (!tab || !state || tab.kind !== "text") return false;
      try {
        const res = await backend.writeFile({
          path,
          text: state.doc.toString(),
          eol: tab.eol,
          bom: tab.bom,
          baseModTime: opts.force ? 0 : tab.modTime,
        });
        if (res.conflict) {
          patchTab(path, { conflict: true });
          showConflict(path);
          return false;
        }
        savedDocs.set(path, state.doc);
        lspSaved(path);
        patchTab(path, { modTime: res.modTime, deleted: false, conflict: false });
        useNotifications.getState().dismissKey(`conflict:${path}`);
        // the user may have typed while the write was in flight
        const current = docStates.get(path);
        get().setDirty(path, !!current && !current.doc.eq(state.doc));
        return true;
      } catch (err) {
        notify("error", `Could not save ${tab.name}: ${errorText(err)}`);
        return false;
      }
    });
  },

  setDirty(path, dirty) {
    const tab = tabOf(path);
    if (tab && tab.dirty !== dirty) patchTab(path, { dirty });
  },

  renamed(from, to) {
    const moves = new Map<string, string>();
    for (const t of get().tabs) {
      const p = movedPath(t.path, from, to);
      if (p) moves.set(t.path, p);
    }
    if (moves.size === 0) return;
    for (const [a, b] of moves) {
      for (const map of [docStates, savedDocs, pendingText] as Map<string, unknown>[]) {
        if (map.has(a)) {
          map.set(b, map.get(a));
          map.delete(a);
        }
      }
      if (shownPath() === a) setShownPath(b);
      lspRenamed(a, b);
      useNotifications.getState().dismissKey(`conflict:${a}`);
    }
    set((s) => ({
      tabs: s.tabs.map((t) => (moves.has(t.path) ? { ...t, path: moves.get(t.path)!, name: moves.get(t.path)!.split("/").pop()! } : t)),
      active: s.active && moves.has(s.active) ? moves.get(s.active)! : s.active,
      recent: s.recent.map((p) => movedPath(p, from, to) ?? p),
    }));
  },

  removed(path) {
    for (const t of get().tabs) {
      if (!movedPath(t.path, path, path)) continue;
      if (t.dirty) patchTab(t.path, { deleted: true });
      else get().close(t.path);
    }
    set((s) => ({ recent: s.recent.filter((p) => !movedPath(p, path, path)) }));
  },

  checkDisk(path) {
    return serial(path, async () => {
      const tab = tabOf(path);
      if (!tab || tab.kind !== "text") return;
      let doc: Document;
      try {
        doc = await backend.readFile(path);
      } catch (err) {
        if (isNotFound(err) && !tab.deleted) patchTab(path, { deleted: true });
        return;
      }
      if (doc.binary || doc.tooLarge || !tabOf(path)) return;
      const meta = { modTime: doc.modTime, eol: doc.eol, bom: doc.bom, deleted: false };
      const saved = savedDocs.get(path)?.toString() ?? pendingText.get(path);
      if (doc.text === saved) {
        patchTab(path, meta); // our own save, or a touch without changes
        return;
      }
      if (!tabOf(path)!.dirty) {
        applyDiskText(path, doc.text);
        patchTab(path, { ...meta, conflict: false });
        return;
      }
      // Unsaved changes and a different file on disk: keep both until the user decides.
      // modTime stays old, so a save reports the conflict instead of overwriting.
      patchTab(path, { deleted: false, conflict: true });
      showConflict(path);
    });
  },
}));

/** Replaces a tab's text with what is on disk and marks it saved. */
function applyDiskText(path: string, text: string) {
  replaceText(path, text);
  const state = docStates.get(path);
  if (state) savedDocs.set(path, state.doc);
  useEditors.getState().setDirty(path, false);
}

function showConflict(path: string) {
  const name = path.split("/").pop();
  notify("warning", `${name} changed on disk and has unsaved changes here.`, {
    key: `conflict:${path}`,
    actions: [
      {
        label: "Reload from Disk",
        run: () =>
          void serial(path, async () => {
            try {
              const doc = await backend.readFile(path);
              if (!tabOf(path) || doc.binary || doc.tooLarge) return;
              applyDiskText(path, doc.text);
              patchTab(path, { modTime: doc.modTime, eol: doc.eol, bom: doc.bom, conflict: false, deleted: false });
            } catch (err) {
              notify("error", `Could not reload ${name}: ${errorText(err)}`);
            }
          }),
      },
      { label: "Overwrite", run: () => void useEditors.getState().save(path, { force: true }) },
    ],
  });
}
