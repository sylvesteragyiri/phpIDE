import type { FileMatches, LineMatch, TextQuery } from "../../ipc";

export type ResultRow =
  | { kind: "file"; path: string; count: number; collapsed: boolean }
  | { kind: "match"; path: string; match: LineMatch };

/** The visible rows of the results tree. */
export function flatten(files: FileMatches[], collapsed: Record<string, boolean>): ResultRow[] {
  const rows: ResultRow[] = [];
  for (const f of files) {
    const c = !!collapsed[f.path];
    rows.push({ kind: "file", path: f.path, count: countIn(f), collapsed: c });
    if (!c) for (const m of f.matches) rows.push({ kind: "match", path: f.path, match: m });
  }
  return rows;
}

export function countIn(f: FileMatches): number {
  return f.matches.reduce((n, m) => n + m.ranges.length, 0);
}

export function countAll(files: FileMatches[]): number {
  return files.reduce((n, f) => n + countIn(f), 0);
}

/** Adds a batch of results, keeping files sorted by path (they arrive from parallel workers). */
export function mergeResults(files: FileMatches[], batch: FileMatches[]): FileMatches[] {
  const byPath = new Map(files.map((f) => [f.path, f]));
  for (const f of batch) byPath.set(f.path, f);
  return [...byPath.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

export type Segment = { text: string; kind: "plain" | "match" | "replace" };

/**
 * A result line split for display: matches highlighted and, while replacing,
 * each match followed by what replaces it ($1 groups expanded in regex mode).
 */
export function segments(m: LineMatch, q: TextQuery, replacement: string | null): Segment[] {
  const out: Segment[] = [];
  let at = 0;
  for (const [a, b] of m.ranges) {
    if (a > at) out.push({ text: m.text.slice(at, a), kind: "plain" });
    const matched = m.text.slice(a, b);
    if (b > a || replacement === null) out.push({ text: matched, kind: "match" });
    if (replacement !== null) out.push({ text: expand(matched, q, replacement), kind: "replace" });
    at = Math.max(at, b);
  }
  if (at < m.text.length) out.push({ text: m.text.slice(at), kind: "plain" });
  return out;
}

function expand(matched: string, q: TextQuery, replacement: string): string {
  if (!q.regex) return replacement;
  try {
    const re = new RegExp(q.pattern, q.caseSensitive ? "" : "i");
    // Go's ${1} and $1 read the same in JavaScript
    return matched.replace(re, replacement);
  } catch {
    return replacement;
  }
}

/** The folder part of a path, for the dim text after a file name. */
export function dirOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}
