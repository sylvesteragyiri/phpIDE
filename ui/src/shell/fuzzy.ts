/** Scores a command title against the query: every query character must appear in order. */
export function fuzzyScore(title: string, query: string): number {
  if (!query) return 1;
  const t = title.toLowerCase();
  const q = query.toLowerCase();
  const sub = t.indexOf(q);
  if (sub >= 0) return 1000 - sub; // contiguous matches first, earlier is better
  let score = 0;
  let pos = -1;
  for (const ch of q) {
    const next = t.indexOf(ch, pos + 1);
    if (next < 0) return 0;
    score += next === pos + 1 ? 5 : 1;
    pos = next;
  }
  return score;
}
