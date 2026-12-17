// Reacts to "fs:changed" from the Go watcher: reloads affected explorer folders
// and re-checks open files against disk.
import { backend, type FsChanges } from "../ipc";
import { affected } from "./tree";
import { useEditors } from "./editors";
import { useWorkspace } from "./workspace";

export function installFileWatching(): () => void {
  return backend.on<FsChanges>("fs:changed", (changes) => {
    if (changes.root !== useWorkspace.getState().folder?.root) return;
    const editors = useEditors.getState();
    const { dirs, files } = affected(
      changes,
      editors.tabs.map((t) => t.path),
    );
    if (changes.overflow) void useWorkspace.getState().refresh();
    else void useWorkspace.getState().reloadDirs(dirs);
    for (const f of files) void editors.checkDisk(f);
  });
}
