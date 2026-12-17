import { create } from "zustand";

export type SideView = "explorer" | "search" | "git" | "laravel" | "database" | "logs" | "claude";

type LayoutState = {
  sideView: SideView;
  sidebarVisible: boolean;
  sidebarWidth: number;
  panelVisible: boolean;
  panelHeight: number;
  /** The secondary side bar on the right, home of the Claude Code panel. */
  auxVisible: boolean;
  auxWidth: number;
  wordWrap: boolean;

  showSideView(view: SideView): void;
  toggleSidebar(): void;
  setSidebarWidth(px: number): void;
  togglePanel(force?: boolean): void;
  setPanelHeight(px: number): void;
  toggleAux(force?: boolean): void;
  setAuxWidth(px: number): void;
  toggleWordWrap(): void;
};

const KEY = "phpide.layout";
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<LayoutState>;
  } catch {
    return {};
  }
})();

export const useLayout = create<LayoutState>((set, get) => ({
  sideView: "explorer",
  sidebarVisible: saved.sidebarVisible ?? true,
  sidebarWidth: saved.sidebarWidth ?? 280,
  panelVisible: saved.panelVisible ?? true,
  panelHeight: saved.panelHeight ?? 260,
  auxVisible: saved.auxVisible ?? false,
  auxWidth: saved.auxWidth ?? 420,
  wordWrap: saved.wordWrap ?? false,

  showSideView(view) {
    const { sideView, sidebarVisible } = get();
    // clicking the active view's icon hides the sidebar, like VS Code
    set(view === sideView && sidebarVisible ? { sidebarVisible: false } : { sideView: view, sidebarVisible: true });
  },
  toggleSidebar: () => set((s) => ({ sidebarVisible: !s.sidebarVisible })),
  setSidebarWidth: (px) => set({ sidebarWidth: Math.round(Math.min(Math.max(px, 170), 700)) }),
  togglePanel: (force) => set((s) => ({ panelVisible: force ?? !s.panelVisible })),
  setPanelHeight: (px) => set({ panelHeight: Math.round(Math.min(Math.max(px, 100), window.innerHeight - 160)) }),
  toggleAux: (force) => set((s) => ({ auxVisible: force ?? !s.auxVisible })),
  setAuxWidth: (px) => set({ auxWidth: Math.round(Math.min(Math.max(px, 260), window.innerWidth - 400)) }),
  toggleWordWrap: () => set((s) => ({ wordWrap: !s.wordWrap })),
}));

// Persist layout choices.
useLayout.subscribe((s) => {
  const { sidebarVisible, sidebarWidth, panelVisible, panelHeight, auxVisible, auxWidth, wordWrap } = s;
  localStorage.setItem(KEY, JSON.stringify({ sidebarVisible, sidebarWidth, panelVisible, panelHeight, auxVisible, auxWidth, wordWrap }));
});
