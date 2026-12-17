import { create } from "zustand";

// User settings. Stored in localStorage until settings files arrive (EDT-016).

export type AutoSave = "off" | "afterDelay" | "onFocusChange" | "onWindowChange";

export const AUTO_SAVE_MODES: Array<{ id: AutoSave; label: string; description: string }> = [
  { id: "off", label: "Off", description: "Save only with Ctrl+S" },
  { id: "afterDelay", label: "After Delay", description: "Save a moment after you stop typing" },
  { id: "onFocusChange", label: "On Focus Change", description: "Save when the editor loses focus" },
  { id: "onWindowChange", label: "On Window Change", description: "Save when the phpIDE window loses focus" },
];

type Settings = {
  autoSave: AutoSave;
  /** Milliseconds after the last edit, for "afterDelay". */
  autoSaveDelay: number;
};

type SettingsState = Settings & { update(patch: Partial<Settings>): void };

const KEY = "phpide.settings";
const DEFAULTS: Settings = { autoSave: "off", autoSaveDelay: 1000 };

function load(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
    const s = { ...DEFAULTS, ...saved };
    if (!AUTO_SAVE_MODES.some((m) => m.id === s.autoSave)) s.autoSave = DEFAULTS.autoSave;
    if (!(s.autoSaveDelay >= 100 && s.autoSaveDelay <= 60_000)) s.autoSaveDelay = DEFAULTS.autoSaveDelay;
    return s;
  } catch {
    return DEFAULTS;
  }
}

export const useSettings = create<SettingsState>((set) => ({
  ...load(),
  update: (patch) => set(patch),
}));

useSettings.subscribe(({ autoSave, autoSaveDelay }) => {
  localStorage.setItem(KEY, JSON.stringify({ autoSave, autoSaveDelay }));
});
