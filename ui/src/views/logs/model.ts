// Pure helpers for the logs view (tested in app.test.ts).

/** Rows per query; the list loads the chunks its window needs. */
export const CHUNK = 200;

/** Monolog levels, most severe first; "raw" is text without a Monolog header. */
export const LEVELS = ["emergency", "alert", "critical", "error", "warning", "notice", "info", "debug", "raw"];

/** Chunk numbers covering rows [first, last). */
export function chunksFor(first: number, last: number): number[] {
  const out: number[] = [];
  for (let c = Math.floor(first / CHUNK); c * CHUNK < last; c++) out.push(c);
  return out;
}

/** CSS class for a level: the four severe ones share "error". */
export function levelClass(level: string): string {
  if (["emergency", "alert", "critical", "error"].includes(level)) return "lvl-error";
  if (level === "warning") return "lvl-warning";
  if (level === "notice" || level === "info") return "lvl-info";
  return "lvl-debug";
}

/** "2026-12-17 14:32:07" → "14:32:07"; ISO times with fractions and zones too. */
export function shortTime(time: string): string {
  const m = /[T ](\d{2}:\d{2}:\d{2})/.exec(time);
  return m ? m[1] : time;
}
