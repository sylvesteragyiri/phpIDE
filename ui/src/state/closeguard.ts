// Asks about unsaved changes before the window closes (EDT-004). Go keeps the
// window open while the reported dirty count is above zero and emits
// "app:closeRequested"; the UI saves or discards, then calls quit.
import { backend } from "../ipc";
import { ask } from "./dialog";
import { useEditors } from "./editors";

export function installCloseGuard(): () => void {
  let reported = -1;
  const report = () => {
    const n = useEditors.getState().tabs.filter((t) => t.dirty).length;
    if (n !== reported) {
      reported = n;
      void backend.setDirtyCount(n);
    }
  };
  report();
  const unsub = useEditors.subscribe(report);
  const off = backend.on("app:closeRequested", () => void resolveClose());
  return () => {
    unsub();
    off();
  };
}

let asking = false;

async function resolveClose() {
  if (asking) return;
  asking = true;
  try {
    const dirty = useEditors.getState().tabs.filter((t) => t.dirty);
    if (dirty.length === 0) return void backend.quit();
    const names = dirty.slice(0, 5).map((t) => t.path);
    const choice = await ask({
      title:
        dirty.length === 1
          ? `Do you want to save the changes you made to ${dirty[0].name}?`
          : `Do you want to save the changes to the following ${dirty.length} files?`,
      message: dirty.length === 1 ? undefined : names.join("\n") + (dirty.length > 5 ? `\n…and ${dirty.length - 5} more` : ""),
      detail: "Your changes will be lost if you don't save them.",
      buttons: [
        { id: "save", label: dirty.length === 1 ? "Save" : "Save All", primary: true },
        { id: "discard", label: "Don't Save" },
        { id: "cancel", label: "Cancel" },
      ],
      cancelId: "cancel",
    });
    if (choice === "discard") return void backend.quit();
    if (choice !== "save") return;
    const saved = await Promise.all(dirty.map((t) => useEditors.getState().save(t.path)));
    // a failed save (conflict, permissions) keeps the window open with the notice showing
    if (saved.every(Boolean)) void backend.quit();
  } finally {
    asking = false;
  }
}
