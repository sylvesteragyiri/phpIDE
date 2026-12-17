import type { LspDiagnostic, LspSeverity } from "../../ipc";

export type ProblemFile = { path: string; items: LspDiagnostic[] };

const RANK: Record<LspSeverity, number> = { error: 0, warning: 1, info: 2, hint: 3 };

/**
 * Files with problems, as in VS Code's Problems panel: files with errors first,
 * then by path; within a file, by severity and then position. filter matches
 * message, source, code or path (all words, any case).
 */
export function problemFiles(problems: Record<string, LspDiagnostic[]>, filter = ""): ProblemFile[] {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const out: ProblemFile[] = [];
  for (const [path, list] of Object.entries(problems)) {
    const items = list
      .filter((d) => {
        if (!words.length) return true;
        const hay = `${d.message} ${d.source ?? ""} ${d.code ?? ""} ${path}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.line - b.line || a.character - b.character);
    if (items.length) out.push({ path, items });
  }
  const worst = (f: ProblemFile) => RANK[f.items[0].severity];
  return out.sort((a, b) => worst(a) - worst(b) || a.path.localeCompare(b.path));
}

export function severityIcon(s: LspSeverity): "error" | "warning" | "info" {
  return s === "error" ? "error" : s === "warning" ? "warning" : "info";
}

/** "Ln 4, Col 2" from 0-based positions. */
export function positionLabel(d: LspDiagnostic): string {
  return `Ln ${d.line + 1}, Col ${d.character + 1}`;
}
