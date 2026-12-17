import { create } from "zustand";
import { useLayout } from "./layout";

// Bottom panel tabs: Problems, the Laravel Logs view, the route list and any number of terminals.
// A terminal tab either starts a shell or shows a process Go already started
// (an Artisan run), identified by sessionId.

export type PanelTab =
  | { id: "logs"; kind: "logs"; title: string }
  | { id: "routes"; kind: "routes"; title: string }
  | { id: "problems"; kind: "problems"; title: string }
  | { id: string; kind: "terminal"; title: string; sessionId?: string; exitCode?: number; source?: "artisan" | "git" };

type PanelState = {
  tabs: PanelTab[];
  active: string;
  newTerminal(): void;
  /** Adds a tab for a running process and shows it. */
  addSession(sessionId: string, title: string, source?: "artisan" | "git"): string;
  activate(id: string): void;
  close(id: string): void;
  showLogs(): void;
  /** Opens (or shows) the Routes tab. */
  showRoutes(): void;
  /** Opens (or shows) the Problems tab. */
  showProblems(): void;
  setExit(id: string, code: number): void;
};

let next = 1;
const LOGS: PanelTab = { id: "logs", kind: "logs", title: "Laravel Logs" };

export const usePanel = create<PanelState>((set) => ({
  tabs: [{ id: "term-1", kind: "terminal", title: "Terminal" }, LOGS],
  active: "term-1",

  newTerminal() {
    const id = `term-${++next}`;
    set((s) => ({ tabs: [...s.tabs, { id, kind: "terminal", title: "Terminal" }], active: id }));
    useLayout.getState().togglePanel(true);
  },
  addSession(sessionId, title, source = "artisan") {
    const id = `term-${++next}`;
    set((s) => ({ tabs: [...s.tabs, { id, kind: "terminal", title, sessionId, source }], active: id }));
    useLayout.getState().togglePanel(true);
    return id;
  },
  activate(id) {
    set({ active: id });
  },
  close(id) {
    if (id === "logs") return;
    set((s) => {
      const i = s.tabs.findIndex((t) => t.id === id);
      const tabs = s.tabs.filter((t) => t.id !== id);
      const active = s.active === id ? (tabs[Math.max(0, i - 1)]?.id ?? "logs") : s.active;
      return { tabs, active };
    });
  },
  showLogs() {
    set({ active: "logs" });
    useLayout.getState().togglePanel(true);
  },
  showRoutes() {
    set((s) => ({
      tabs: s.tabs.some((t) => t.id === "routes") ? s.tabs : [...s.tabs, { id: "routes", kind: "routes", title: "Routes" }],
      active: "routes",
    }));
    useLayout.getState().togglePanel(true);
  },
  showProblems() {
    set((s) => ({
      tabs: s.tabs.some((t) => t.id === "problems") ? s.tabs : [{ id: "problems", kind: "problems", title: "Problems" }, ...s.tabs],
      active: "problems",
    }));
    useLayout.getState().togglePanel(true);
  },
  setExit(id, code) {
    set((s) => ({ tabs: s.tabs.map((t) => (t.id === id && t.kind === "terminal" ? { ...t, exitCode: code } : t)) }));
  },
}));
