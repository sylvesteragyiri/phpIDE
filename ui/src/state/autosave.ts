// Auto save (files.autoSave in VS Code): after a delay, when the editor loses
// focus, or when the window loses focus. Deleted files and files with a
// conflict on disk are never saved automatically.
import { useEditors } from "./editors";
import { useSettings } from "./settings";

const timers = new Map<string, ReturnType<typeof setTimeout>>();

function saveIfDirty(path: string) {
  const tab = useEditors.getState().tabs.find((t) => t.path === path);
  if (tab && tab.kind === "text" && tab.dirty && !tab.deleted && !tab.conflict) {
    void useEditors.getState().save(path);
  }
}

function saveAllDirty() {
  for (const t of useEditors.getState().tabs) saveIfDirty(t.path);
}

/** Called by the editor after the user changes a document. */
export function autoSaveOnEdit(path: string) {
  const { autoSave, autoSaveDelay } = useSettings.getState();
  if (autoSave !== "afterDelay") return;
  clearTimeout(timers.get(path));
  timers.set(
    path,
    setTimeout(() => {
      timers.delete(path);
      saveIfDirty(path);
    }, autoSaveDelay),
  );
}

/** Called by the editor when it loses focus. */
export function autoSaveOnEditorBlur(path: string) {
  if (useSettings.getState().autoSave === "onFocusChange") saveIfDirty(path);
}

export function installAutoSave(): () => void {
  const onWindowBlur = () => {
    const mode = useSettings.getState().autoSave;
    if (mode === "onWindowChange" || mode === "onFocusChange") saveAllDirty();
  };
  window.addEventListener("blur", onWindowBlur);

  // switching tabs moves focus away from the previous editor
  const offTabs = useEditors.subscribe((s, prev) => {
    if (prev.active && s.active !== prev.active) autoSaveOnEditorBlur(prev.active);
  });

  // turning auto save on saves what is already dirty
  const offSettings = useSettings.subscribe((s, prev) => {
    if (s.autoSave !== prev.autoSave && s.autoSave !== "off") saveAllDirty();
  });

  return () => {
    window.removeEventListener("blur", onWindowBlur);
    offTabs();
    offSettings();
    timers.forEach(clearTimeout);
    timers.clear();
  };
}
