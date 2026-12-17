import { create } from "zustand";
import { backend, errorText, type ClaudeDiff, type ClaudeEditorState, type ClaudeStatus } from "../ipc";
import { currentSelection, shownPath } from "../editor/session";
import { onDiffClose, useDiffs } from "./diffs";
import { useEditors } from "./editors";
import { useLayout } from "./layout";
import { notify } from "./notifications";

// The Claude Code panel (CLD-001..006): the CLI runs in a terminal in the
// secondary side bar and connects back to phpIDE, which shows the changes it
// proposes as diff tabs and tells it what the user is looking at.

type ClaudeState = {
  status: ClaudeStatus | null;
  /** The terminal session running claude, once started. */
  sessionId: string | null;
  /** Bumped by restart, so the panel mounts a fresh terminal. */
  generation: number;
  starting: boolean;
  startError: string;
  /** Proposed changes waiting for an answer, in arrival order (shown as diff tabs). */
  diffs: ClaudeDiff[];

  start(cols: number, rows: number): Promise<void>;
  restart(): void;
  detect(): Promise<void>;
  /** Accepts (with the possibly edited text) or rejects a proposed change. */
  resolve(id: string, accepted: boolean, contents?: string): Promise<void>;
  /** Adds the active file and selected lines to Claude's prompt. */
  mentionSelection(): Promise<void>;
};

export const useClaude = create<ClaudeState>((set, get) => ({
  status: null,
  sessionId: null,
  generation: 0,
  starting: false,
  startError: "",
  diffs: [],

  async start(cols, rows) {
    if (get().starting || get().sessionId) return;
    set({ starting: true, startError: "" });
    try {
      const info = await backend.claudeStart(cols, rows);
      set({ sessionId: info.id, starting: false });
    } catch (err) {
      set({ starting: false, startError: errorText(err) });
    }
  },

  restart() {
    // unmounting the old terminal kills its process
    set((s) => ({ sessionId: null, startError: "", generation: s.generation + 1 }));
  },

  async detect() {
    set({ status: { ...(get().status ?? emptyStatus), detecting: true } });
    try {
      set({ status: await backend.claudeDetect() });
    } catch (err) {
      notify("error", `Could not look for Claude Code: ${errorText(err)}`);
    }
  },

  async resolve(id, accepted, contents = "") {
    drop(id);
    try {
      await backend.claudeResolveDiff(id, accepted, contents);
    } catch {
      // Claude already gave up on it (interrupted); nothing to do
    }
  },


  async mentionSelection() {
    const path = useEditors.getState().active;
    if (!path) return;
    const [start, end] = mentionRange(shownPath() === path ? currentSelection() : null);
    try {
      await backend.claudeMention(path, start, end);
      useLayout.getState().toggleAux(true);
    } catch (err) {
      notify("warning", errorText(err));
    }
  },
}));

/**
 * The 0-based lines to mention for a selection: [-1, -1] (the whole file) when
 * nothing is selected; a selection ending at the start of a line leaves that line out.
 */
export function mentionRange(sel: { text: string; start: { line: number }; end: { line: number; character: number } } | null): [number, number] {
  if (!sel || !sel.text) return [-1, -1];
  const end = sel.end.character === 0 && sel.end.line > sel.start.line ? sel.end.line - 1 : sel.end.line;
  return [sel.start.line, end];
}

const emptyStatus: ClaudeStatus = {
  cli: { found: false, path: "", source: "", version: "" },
  detecting: true,
  port: 0,
  connected: false,
  client: "",
  error: "",
};

/** The diff tab id of a proposal. */
export const claudeTabId = (id: string) => `claude:${id}`;

function drop(id: string) {
  useClaude.setState((s) => ({ diffs: s.diffs.filter((d) => d.id !== id) }));
  useDiffs.getState().remove(claudeTabId(id));
}

// closing a proposal's tab says no
onDiffClose("claude", (tab) => void useClaude.getState().resolve(tab.id.slice("claude:".length), false));

/** Tells Claude what the user is looking at: open tabs and the selection (debounced). */
export function editorSnapshot(): ClaudeEditorState {
  const { tabs, active } = useEditors.getState();
  const sel = active && shownPath() === active ? currentSelection() : null;
  return {
    tabs: tabs.map((t) => ({ path: t.path, active: t.path === active, dirty: t.dirty })),
    selection: sel && active ? { path: active, ...sel } : null,
  };
}

/** Wires backend events and selection reporting; returns a cleanup function. */
export function installClaude(): () => void {
  void backend.claudeStatus().then((status) => useClaude.setState({ status }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const report = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void backend.claudeReportEditors(editorSnapshot()).catch(() => {}), 300);
  };
  const offs = [
    backend.on<ClaudeStatus>("claude:status", (status) => {
      const was = useClaude.getState().status?.connected;
      useClaude.setState({ status });
      if (status.connected && !was) report();
    }),
    backend.on<ClaudeDiff>("claude:openDiff", (d) => {
      useClaude.setState((s) => ({ diffs: [...s.diffs.filter((x) => x.id !== d.id), d] }));
      const name = (d.rel || d.path).split(/[\\/]/).pop()!;
      useDiffs.getState().open({
        id: claudeTabId(d.id),
        kind: "claude",
        path: d.rel,
        absPath: d.path,
        original: d.original,
        modified: d.proposed,
        originalLabel: d.isNew ? "(new file)" : `${name} (current)`,
        modifiedLabel: `${name} (proposed, editable)`,
        editable: true,
        isNew: d.isNew,
        hint: "proposed",
      });
    }),
    backend.on<{ id: string }>("claude:closeDiff", (e) => drop(e.id)),
    backend.on<{ path: string; line: number }>("claude:openFile", (e) => {
      if (e.path) void useEditors.getState().open(e.path, e.line ? { line: e.line } : {});
    }),
    useEditors.subscribe((s, prev) => {
      // activating a file (tab click, explorer, quick open) leaves the diff
      if (s.recent !== prev.recent) useDiffs.getState().focus(null);
      if (s.tabs !== prev.tabs || s.active !== prev.active || s.cursor !== prev.cursor) report();
    }),
  ];
  return () => {
    clearTimeout(timer);
    offs.forEach((off) => off());
  };
}
