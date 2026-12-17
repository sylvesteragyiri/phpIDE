import { create } from "zustand";

export type NoticeAction = { label: string; run(): void };
export type Notice = { id: number; kind: "info" | "warning" | "error"; text: string; actions?: NoticeAction[]; key?: string };

type NoticeState = { notices: Notice[]; dismiss(id: number): void; dismissKey(key: string): void };

let nextId = 0;

export const useNotifications = create<NoticeState>((set) => ({
  notices: [],
  dismiss: (id) => set((s) => ({ notices: s.notices.filter((n) => n.id !== id) })),
  dismissKey: (key) => set((s) => ({ notices: s.notices.filter((n) => n.key !== key) })),
}));

/**
 * Shows a toast in the bottom-right corner. Info toasts without actions disappear
 * after 4 s. A notice with a key replaces an earlier one with the same key.
 */
export function notify(kind: Notice["kind"], text: string, opts: { actions?: NoticeAction[]; key?: string } = {}) {
  const id = ++nextId;
  const notice: Notice = { id, kind, text, ...opts };
  useNotifications.setState((s) => ({
    notices: [...s.notices.filter((n) => !opts.key || n.key !== opts.key).slice(-4), notice],
  }));
  if (kind === "info" && !opts.actions) setTimeout(() => useNotifications.getState().dismiss(id), 4000);
}
