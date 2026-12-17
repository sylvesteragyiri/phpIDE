import type { GitFile, GitStatus } from "../../ipc";

export type Groups = { merge: GitFile[]; staged: GitFile[]; changes: GitFile[] };

/** Splits changes like VS Code: merge conflicts, staged changes, working tree changes. */
export function groups(files: GitFile[]): Groups {
  const g: Groups = { merge: [], staged: [], changes: [] };
  for (const f of files) {
    if (f.conflict) g.merge.push(f);
    else {
      if (f.index !== "." && f.index !== "?") g.staged.push(f);
      if (f.work !== ".") g.changes.push(f);
    }
  }
  return g;
}

/** The letter shown at the end of a row: U untracked, A added, M, D, R, C, ! conflict. */
export function letter(f: GitFile, staged: boolean): string {
  if (f.conflict) return "!";
  if (f.index === "?") return "U";
  const c = staged ? f.index : f.work;
  return c === "T" ? "M" : c;
}

/** A CSS class for the letter's colour. */
export function letterClass(l: string): string {
  return { M: "git-m", A: "git-a", U: "git-a", D: "git-d", R: "git-r", C: "git-r", "!": "git-c" }[l] ?? "";
}

export const LETTER_TITLE: Record<string, string> = {
  M: "Modified",
  A: "Added",
  U: "Untracked",
  D: "Deleted",
  R: "Renamed",
  C: "Copied",
  "!": "Conflict",
};

/** Sync text for the status bar: "↓2 ↑1", "" when in step or without upstream. */
export function syncLabel(st: GitStatus): string {
  const parts: string[] = [];
  if (st.behind) parts.push(`↓${st.behind}`);
  if (st.ahead) parts.push(`↑${st.ahead}`);
  return parts.join(" ");
}

/** A diff tab id for a file's working tree or staged changes. */
export function gitTabId(path: string, staged: boolean): string {
  return `git:${staged ? "index" : "work"}:${path}`;
}
