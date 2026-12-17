import type { Entry, FsChanges } from "../ipc/backend";

export type TreeRow = { entry: Entry; depth: number; expanded: boolean; loading: boolean };

/** Flattens the expanded part of the tree into the rows the explorer shows. */
export function visibleRows(children: Record<string, Entry[] | undefined>, expanded: Record<string, boolean>): TreeRow[] {
  const rows: TreeRow[] = [];
  const walk = (dir: string, depth: number) => {
    for (const entry of children[dir] ?? []) {
      const isOpen = entry.isDir && !!expanded[entry.path];
      rows.push({ entry, depth, expanded: isOpen, loading: isOpen && !children[entry.path] });
      if (isOpen) walk(entry.path, depth + 1);
    }
  };
  walk("", 0);
  return rows;
}

/** Drops listings and expanded flags of folders no longer reachable from the root. */
export function pruneTree(children: Record<string, Entry[] | undefined>, expanded: Record<string, boolean>) {
  const reachable = new Set<string>([""]);
  const queue = [""];
  while (queue.length) {
    for (const e of children[queue.pop()!] ?? []) {
      if (e.isDir && !reachable.has(e.path)) {
        reachable.add(e.path);
        queue.push(e.path);
      }
    }
  }
  const keptChildren: typeof children = {};
  for (const [k, v] of Object.entries(children)) if (reachable.has(k)) keptChildren[k] = v;
  const keptExpanded: typeof expanded = {};
  for (const [k, v] of Object.entries(expanded)) if (v && reachable.has(k)) keptExpanded[k] = v;
  return { children: keptChildren, expanded: keptExpanded };
}

const parentOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));

/** The explorer folders and open files a batch of changes touches. */
export function affected(changes: FsChanges, openPaths: string[]): { dirs: string[]; files: string[] } {
  if (changes.overflow) return { dirs: [], files: openPaths };
  const dirs = new Set<string>();
  const changed = new Set(changes.paths);
  for (const p of changes.paths) dirs.add(parentOf(p));
  const files = openPaths.filter((f) => {
    if (changed.has(f)) return true;
    // a parent folder was renamed or removed
    for (let d = parentOf(f); d; d = parentOf(d)) if (changed.has(d)) return true;
    return false;
  });
  return { dirs: [...dirs], files };
}
