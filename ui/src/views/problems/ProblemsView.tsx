import { useMemo, useState } from "react";
import { FileIcon } from "../../components";
import { problemCounts, useEditors, useLsp, useWorkspace } from "../../state";
import { Icon } from "../../shell/icons";
import { positionLabel, problemFiles, severityIcon } from "./model";

/**
 * Problems (EDT-015): what the PHP language server reports for the files it has
 * checked, grouped by file. A row opens the file at the problem.
 */
export function ProblemsView() {
  const problems = useLsp((s) => s.problems);
  const status = useLsp((s) => s.status);
  const folder = useWorkspace((s) => s.folder);
  const [filter, setFilter] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const files = useMemo(() => problemFiles(problems, filter), [problems, filter]);
  const counts = useMemo(() => problemCounts(problems), [problems]);
  const total = counts.errors + counts.warnings + counts.infos;

  const note = !folder
    ? "Open a folder to see problems."
    : status && !status.trusted
      ? "Restricted mode: the PHP language server starts once you trust this folder."
      : status && !status.found
        ? "No PHP language server found. Install Phpactor or Intelephense (on PATH), or set PHPIDE_PHP_LSP to its path, then run 'PHP: Restart Language Server'."
        : status?.error
          ? `The PHP language server reported: ${status.error}`
          : null;

  return (
    <div className="problems">
      <div className="routes-bar">
        <input className="routes-filter" placeholder="Filter (e.g. text, path, source)" value={filter} onChange={(e) => setFilter(e.target.value)} spellCheck={false} />
        <span className="dim routes-count">
          {plural(counts.errors, "error")} · {plural(counts.warnings, "warning")}
          {counts.infos ? ` · ${plural(counts.infos, "info")}` : ""}
        </span>
        <button className="icon-btn" title="Collapse All" onClick={() => setCollapsed(Object.fromEntries(files.map((f) => [f.path, true])))}>
          <Icon name="collapse" />
        </button>
      </div>
      <div className="problems-scroll" role="tree" aria-label="Problems">
        {note && <div className="problems-note">{note}</div>}
        {files.map((f) => {
          const closed = collapsed[f.path];
          const name = f.path.split("/").pop()!;
          const dir = f.path.slice(0, Math.max(0, f.path.length - name.length - 1));
          return (
            <div key={f.path} role="treeitem" aria-expanded={!closed}>
              <div className="problems-file" onClick={() => setCollapsed((c) => ({ ...c, [f.path]: !closed }))}>
                <Icon name={closed ? "chevronRight" : "chevronDown"} size={14} />
                <FileIcon name={name} />
                <span className="problems-name">{name}</span>
                <span className="dim">{dir}</span>
                <span className="problems-badge">{f.items.length}</span>
              </div>
              {!closed &&
                f.items.map((d, i) => (
                  <div
                    key={i}
                    className="problems-row"
                    title={`${d.message}${d.source ? ` (${d.source})` : ""}`}
                    onClick={() => void useEditors.getState().open(f.path, { line: d.line + 1, col: d.character + 1 })}
                  >
                    <span className={`sev sev-${severityIcon(d.severity)}`}>
                      <Icon name={severityIcon(d.severity)} size={14} />
                    </span>
                    <span className="problems-msg">{d.message}</span>
                    {(d.source || d.code) && (
                      <span className="dim">
                        {d.source}
                        {d.code ? `(${d.code})` : ""}
                      </span>
                    )}
                    <span className="dim problems-pos">[{positionLabel(d)}]</span>
                  </div>
                ))}
            </div>
          );
        })}
        {!note && total === 0 && <div className="problems-note">No problems have been detected in the open PHP files.</div>}
        {total > 0 && files.length === 0 && <div className="problems-note">No problems match the filter.</div>}
      </div>
    </div>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
