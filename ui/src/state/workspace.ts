import { create } from "zustand";
import { backend, errorText, type Entry, type FolderInfo } from "../ipc";
import { notify } from "./notifications";

import { pruneTree } from "./tree";

export { visibleRows, type TreeRow } from "./tree";

type WorkspaceState = {
  folder: FolderInfo | null;
  /** Directory listings by root-relative path ("" is the root). Missing = not loaded yet. */
  children: Record<string, Entry[] | undefined>;
  expanded: Record<string, boolean>;
  selected: string | null;

  init(): Promise<void>;
  openFolder(): Promise<void>;
  setFolder(folder: FolderInfo | null): void;
  /** Trusts the open folder, so it may run project code such as Artisan. */
  setTrusted(trusted: boolean): Promise<void>;
  toggle(path: string): Promise<void>;
  select(path: string | null): void;
  /** Reloads every loaded folder (after an overflow of changes, or on request). */
  refresh(): Promise<void>;
  /** Reloads the given folders if they are loaded. */
  reloadDirs(dirs: string[]): Promise<void>;
};

let initialized = false;

export const useWorkspace = create<WorkspaceState>((set, get) => ({
  folder: null,
  children: {},
  expanded: {},
  selected: null,

  async init() {
    if (initialized) return;
    initialized = true;
    backend.on<FolderInfo>("workspace:opened", (f) => {
      if (f.root !== get().folder?.root) get().setFolder(f);
    });
    backend.on<FolderInfo>("workspace:trust", (f) => {
      if (f.root === get().folder?.root) set({ folder: f });
    });
    const folder = await backend.currentFolder();
    if (folder?.root !== get().folder?.root) get().setFolder(folder);
  },

  async openFolder() {
    try {
      const folder = await backend.openFolderDialog();
      if (folder) get().setFolder(folder);
    } catch (err) {
      notify("error", `Could not open folder: ${errorText(err)}`);
    }
  },

  setFolder(folder) {
    set({ folder, children: {}, expanded: {}, selected: null });
    if (folder) void loadDir("");
  },

  async setTrusted(trusted) {
    try {
      set({ folder: await backend.setTrusted(trusted) });
    } catch (err) {
      notify("error", `Could not change trust: ${errorText(err)}`);
    }
  },

  async toggle(path) {
    const open = !get().expanded[path];
    set((s) => ({ expanded: { ...s.expanded, [path]: open } }));
    if (open && !get().children[path]) await loadDir(path);
  },

  select(path) {
    set({ selected: path });
  },

  async refresh() {
    await get().reloadDirs(Object.keys(get().children));
  },

  async reloadDirs(dirs) {
    const loaded = dirs.filter((d) => get().children[d]);
    if (loaded.length === 0) return;
    const results = await Promise.all(
      loaded.map((d) =>
        backend.listDir(d).then(
          (entries) => [d, entries] as const,
          () => [d, null] as const, // the folder is gone
        ),
      ),
    );
    set((s) => {
      const children = { ...s.children };
      for (const [d, entries] of results) {
        if (entries) children[d] = entries;
        else delete children[d];
      }
      return pruneTree(children, s.expanded);
    });
  },
}));

async function loadDir(path: string) {
  try {
    const entries = await backend.listDir(path);
    useWorkspace.setState((s) => ({ children: { ...s.children, [path]: entries } }));
  } catch (err) {
    useWorkspace.setState((s) => ({ children: { ...s.children, [path]: [] } }));
    notify("error", `Could not read ${path || "folder"}: ${errorText(err)}`);
  }
}
