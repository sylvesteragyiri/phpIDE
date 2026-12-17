import { create } from "zustand";

export type MenuItem = { label: string; run(): void; keys?: string; danger?: boolean } | "separator";

type MenuState = {
  menu: { x: number; y: number; items: MenuItem[] } | null;
  show(x: number, y: number, items: MenuItem[]): void;
  close(): void;
};

export const useContextMenu = create<MenuState>((set) => ({
  menu: null,
  show: (x, y, items) => set({ menu: { x, y, items } }),
  close: () => set({ menu: null }),
}));
