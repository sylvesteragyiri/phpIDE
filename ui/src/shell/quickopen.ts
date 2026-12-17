// Pure helpers for the quick input (no DOM, no backend), unit-tested.

/** Splits "routes/web.php:12:5" into the file query and an optional line and column. */
export function parseFileQuery(value: string): { query: string; line?: number; col?: number } {
  const v = value.trim();
  const m = /^(.*?)(?::(\d+)(?:[:,](\d+))?)?:?$/.exec(v);
  if (!m || !m[2]) return { query: v.replace(/:$/, "") };
  return { query: m[1], line: Number(m[2]), col: m[3] ? Number(m[3]) : undefined };
}

/** Parses the go-to-line input after ":" ("12", "12:5" or "12,5"). */
export function parseGotoLine(value: string): { line: number; col?: number } | null {
  const m = /^\s*(\d+)\s*(?:[:,]\s*(\d+))?\s*$/.exec(value);
  if (!m) return null;
  return { line: Number(m[1]), col: m[2] ? Number(m[2]) : undefined };
}

export type Run = { text: string; hit: boolean };

/** Splits text[from, to) into runs of matched and unmatched characters. */
export function highlightRuns(text: string, positions: number[], from = 0, to = text.length): Run[] {
  const hits = new Set(positions);
  const runs: Run[] = [];
  for (let i = from; i < to; i++) {
    const hit = hits.has(i);
    const last = runs[runs.length - 1];
    if (last && last.hit === hit) last.text += text[i];
    else runs.push({ text: text[i], hit });
  }
  return runs;
}

/**
 * Files for quick open with an empty query: recently active files, most recent
 * first, but with the active file last, so Enter switches to the previous one.
 */
export function recentFiles(recent: string[], active: string | null): string[] {
  const rest = recent.filter((p) => p !== active);
  return active && recent.includes(active) ? [...rest, active] : rest;
}
