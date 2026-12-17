import { create } from "zustand";

// Diff tabs in the editor area (EDT-014): Claude's proposed changes and Git
// changes. A focused diff tab is shown instead of the active file.

export type DiffKind = "claude" | "git";

export type DiffTab = {
  /** "claude:<id>", "git:work:<path>", "git:index:<path>". */
  id: string;
  kind: DiffKind;
  /** Root-relative path ("" outside the folder). */
  path: string;
  /** Absolute path, when known (Claude may name files outside the folder). */
  absPath?: string;
  original: string;
  modified: string;
  originalLabel: string;
  modifiedLabel: string;
  /** The right side can be edited (Claude proposals). */
  editable: boolean;
  isNew: boolean;
  /** Small text after the tab's name ("proposed", "working tree", "staged"). */
  hint: string;
};

type DiffsState = {
  tabs: DiffTab[];
  focused: string | null;
  /** Adds or updates a tab; focus shows it. */
  open(tab: DiffTab, focus?: boolean): void;
  /** The user closes a tab: its kind may answer for it (Claude: reject). */
  close(id: string): void;
  /** Removes a tab without asking its kind (the answer was given elsewhere). */
  remove(id: string): void;
  focus(id: string | null): void;
};

const closers = new Map<DiffKind, (tab: DiffTab) => void>();

/** Lets a kind handle the user closing one of its tabs. */
export function onDiffClose(kind: DiffKind, fn: (tab: DiffTab) => void) {
  closers.set(kind, fn);
}

export const useDiffs = create<DiffsState>((set, get) => ({
  tabs: [],
  focused: null,

  open(tab, focus = true) {
    set((s) => {
      const i = s.tabs.findIndex((t) => t.id === tab.id);
      const tabs = i < 0 ? [...s.tabs, tab] : s.tabs.map((t) => (t.id === tab.id ? tab : t));
      return { tabs, focused: focus ? tab.id : s.focused };
    });
  },

  close(id) {
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab) return;
    const closer = closers.get(tab.kind);
    if (closer) closer(tab);
    get().remove(id);
  },

  remove(id) {
    set((s) => {
      const i = s.tabs.findIndex((t) => t.id === id);
      if (i < 0) return {};
      const tabs = s.tabs.filter((t) => t.id !== id);
      // like closing a tab: show the neighbour diff, else the file editor
      const focused = s.focused === id ? (tabs[Math.min(i, tabs.length - 1)]?.id ?? null) : s.focused;
      return { tabs, focused };
    });
  },

  focus(id) {
    if (get().focused !== id) set({ focused: id });
  },
}));
