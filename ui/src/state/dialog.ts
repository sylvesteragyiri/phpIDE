import { create } from "zustand";

// Modal dialogs: one at a time, answered with the id of the chosen button.

export type DialogButton = { id: string; label: string; primary?: boolean; danger?: boolean };
export type DialogSpec = {
  title: string;
  message?: string;
  detail?: string;
  buttons: DialogButton[];
  /** Returned for Escape and clicks outside; null when omitted. */
  cancelId?: string;
};

type DialogState = {
  current: (DialogSpec & { resolve(id: string | null): void }) | null;
  answer(id: string | null): void;
};

export const useDialog = create<DialogState>((set, get) => ({
  current: null,
  answer(id) {
    const d = get().current;
    if (!d) return;
    set({ current: null });
    d.resolve(id ?? d.cancelId ?? null);
  },
}));

/** Shows a dialog; resolves to the chosen button id, or cancelId/null when dismissed. */
export function ask(spec: DialogSpec): Promise<string | null> {
  useDialog.getState().answer(null); // a newer dialog replaces an open one
  return new Promise((resolve) => useDialog.setState({ current: { ...spec, resolve } }));
}

/** A yes/no question; resolves true for the confirming button. */
export async function confirmAction(title: string, opts: { message?: string; detail?: string; ok: string; danger?: boolean }) {
  const id = await ask({
    title,
    message: opts.message,
    detail: opts.detail,
    buttons: [
      { id: "ok", label: opts.ok, primary: !opts.danger, danger: opts.danger },
      { id: "cancel", label: "Cancel" },
    ],
    cancelId: "cancel",
  });
  return id === "ok";
}
