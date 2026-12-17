import { useEffect, useMemo, useState } from "react";
import type { ArtisanCommand } from "../../ipc";
import { useLaravel, usePanel, useWorkspace } from "../../state";
import { Icon } from "../../shell/icons";
import { groupCommands } from "./model";

/** Laravel side bar: project, runtime, trust, Artisan commands and history. */
export function LaravelView() {
  const folder = useWorkspace((s) => s.folder);
  const { state, commands, commandsError, loadingCommands, history } = useLaravel();
  const project = state?.project;
  const trusted = !!folder?.trusted;

  useEffect(() => {
    if (project?.isLaravel && trusted && !state?.detecting && !commands && !commandsError && !loadingCommands) {
      void useLaravel.getState().loadCommands();
    }
  }, [project?.isLaravel, trusted, state?.detecting, state?.runtime, commands, commandsError, loadingCommands]);

  if (!folder) {
    return (
      <View>
        <div className="view-empty">
          <p>Open a Laravel project to use Artisan and live logs.</p>
        </div>
      </View>
    );
  }
  if (!project?.isLaravel) {
    return (
      <View>
        <div className="view-empty">
          <p>{folder.name} is not a Laravel project: it needs an artisan file and laravel/framework in composer.json.</p>
        </div>
      </View>
    );
  }

  const runtime = state!.runtimes.find((r) => r.kind === state!.runtime);
  const recent = history[state!.root] ?? [];

  return (
    <View onRefresh={() => void useLaravel.getState().loadCommands(true)}>
      <div className="lv-scroll">
        <div className="lv-project">
          <div className="lv-name">{project.name}</div>
          <div className="lv-meta">
            <span>Laravel {project.version || "?"}</span>
            {project.env && <span className={"env-badge" + (project.env === "production" ? " prod" : "")}>{project.env}</span>}
          </div>
          {project.packages.length > 0 && (
            <div className="lv-packages">
              {project.packages.map((p) => (
                <span key={p.name} className="pkg" title={`${p.name} ${p.version}`}>
                  {p.label}
                </span>
              ))}
            </div>
          )}
        </div>

        {!trusted && (
          <div className="lv-banner">
            <p>
              <strong>Restricted mode.</strong> Artisan and other project code do not run until you trust this folder. Only trust code you
              know.
            </p>
            <button className="btn primary" onClick={() => void useWorkspace.getState().setTrusted(true)}>
              Trust Folder
            </button>
          </div>
        )}

        <div className="lv-row">
          <label htmlFor="lv-runtime">Run with</label>
          {state!.detecting ? (
            <span className="dim">Looking for PHP…</span>
          ) : (
            <select id="lv-runtime" value={state!.runtime} onChange={(e) => void useLaravel.getState().setRuntime(e.target.value as "local" | "sail")}>
              {state!.runtimes.map((r) => (
                <option key={r.kind} value={r.kind}>
                  {r.label}
                  {r.available ? "" : " (not available)"}
                </option>
              ))}
            </select>
          )}
        </div>
        {runtime && !runtime.available && <p className="lv-problem">{runtime.problem}</p>}

        <Section title="Artisan">
          {!trusted ? (
            <p className="lv-hint">Trust the folder to list its Artisan commands.</p>
          ) : (
            <CommandTree commands={commands} loading={loadingCommands || state!.detecting} error={commandsError} />
          )}
        </Section>

        {recent.length > 0 && (
          <Section title="Recent">
            {recent.slice(0, 10).map((h) => (
              <button
                key={h.at}
                className="lv-item"
                disabled={!trusted}
                title={`Run php artisan ${h.args.join(" ")} again`}
                onClick={() => void useLaravel.getState().run(h.args)}
              >
                <span className="lv-cmd">{h.args.join(" ")}</span>
              </button>
            ))}
          </Section>
        )}

        <Section title="Project">
          <button className="lv-item" onClick={() => usePanel.getState().showRoutes()}>
            <Icon name="routes" size={14} />
            <span className="lv-cmd">Show Routes</span>
          </button>
          <button className="lv-item" onClick={() => usePanel.getState().showLogs()}>
            <Icon name="logs" size={14} />
            <span className="lv-cmd">Show Laravel Logs</span>
          </button>
        </Section>
      </div>
    </View>
  );
}

function View({ children, onRefresh }: { children: React.ReactNode; onRefresh?(): void }) {
  return (
    <div className="view">
      <div className="view-title">
        <span>Laravel</span>
        {onRefresh && (
          <span className="view-actions">
            <button className="icon-btn" title="Reload Artisan commands" onClick={onRefresh}>
              <Icon name="refresh" />
            </button>
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="lv-section">
      <button className="section-head" onClick={() => setOpen((o) => !o)}>
        <Icon name={open ? "chevronDown" : "chevronRight"} size={14} />
        {title}
      </button>
      {open && <div className="lv-section-body">{children}</div>}
    </div>
  );
}

function CommandTree({ commands, loading, error }: { commands: ArtisanCommand[] | null; loading: boolean; error: string }) {
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({ make: true });
  const groups = useMemo(() => groupCommands(commands ?? [], filter), [commands, filter]);

  if (error) {
    return (
      <div className="lv-error">
        <p>{error}</p>
        <button className="btn" onClick={() => void useLaravel.getState().loadCommands(true)}>
          Try Again
        </button>
      </div>
    );
  }
  if (!commands) return <p className="lv-hint">{loading ? "Loading commands (php artisan list)…" : ""}</p>;

  const filtering = filter.trim() !== "";
  return (
    <>
      <input className="lv-filter" placeholder={`Filter ${commands.length} commands`} value={filter} onChange={(e) => setFilter(e.target.value)} spellCheck={false} />
      {groups.map((g) => {
        const expanded = filtering || g.namespace === "" || open[g.namespace];
        return (
          <div key={g.namespace || "_"}>
            {g.namespace && (
              <button className="lv-group" onClick={() => setOpen((o) => ({ ...o, [g.namespace]: !o[g.namespace] }))}>
                <Icon name={expanded ? "chevronDown" : "chevronRight"} size={14} />
                {g.namespace}
                <span className="dim">{g.commands.length}</span>
              </button>
            )}
            {expanded &&
              g.commands.map((c) => (
                <button
                  key={c.name}
                  className={"lv-item" + (g.namespace ? " nested" : "")}
                  title={c.description}
                  onClick={() => useLaravel.setState({ form: c })}
                >
                  <span className="lv-cmd">{c.name}</span>
                  <span className="lv-desc">{c.description}</span>
                </button>
              ))}
          </div>
        );
      })}
      {groups.length === 0 && <p className="lv-hint">No matching commands.</p>}
    </>
  );
}
