import { create } from "zustand";

// The quick input at the top of the window: quick open (files), ">" commands,
// ":" go to line, or a list to pick from.

export type PickItem = { id: string; label: string; description?: string; current?: boolean };
export type PickSpec = { placeholder: string; items: PickItem[]; onPick(item: PickItem): void };
/** A text prompt (new file name, rename). validate returns an error message or null. */
export type InputSpec = {
  prompt: string;
  value?: string;
  /** Initially selected range of value, e.g. the name without its extension. */
  select?: [number, number];
  validate?(value: string): string | null;
  onAccept(value: string): void;
};

type QuickInputState = {
  open: boolean;
  value: string;
  pick: PickSpec | null;
  input: InputSpec | null;
  show(value?: string): void;
  showPick(spec: PickSpec): void;
  showInput(spec: InputSpec): void;
  setValue(value: string): void;
  close(): void;
};

export const useQuickInput = create<QuickInputState>((set) => ({
  open: false,
  value: "",
  pick: null,
  input: null,
  show: (value = "") => set({ open: true, value, pick: null, input: null }),
  showPick: (pick) => set({ open: true, value: "", pick, input: null }),
  showInput: (input) => set({ open: true, value: input.value ?? "", pick: null, input }),
  setValue: (value) => set({ value }),
  close: () => set({ open: false, pick: null, input: null }),
}));
