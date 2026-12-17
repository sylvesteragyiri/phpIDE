import { useEffect, useMemo, useRef, useState } from "react";
import type { ArtisanCommand } from "../../ipc";
import { buildArgs, missingArgs, useLaravel } from "../../state";
import { quoteForDisplay } from "./model";

/** Form for one Artisan command (ART-003): arguments, options and the command line it runs. */
export function ArtisanForm() {
  const cmd = useLaravel((s) => s.form);
  if (!cmd) return null;
  return <Form key={cmd.name} cmd={cmd} />;
}

function Form({ cmd }: { cmd: ArtisanCommand }) {
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [allOptions, setAllOptions] = useState(cmd.options.length <= 8);
  const first = useRef<HTMLInputElement>(null);
  const args = useMemo(() => buildArgs(cmd, values), [cmd, values]);
  const missing = missingArgs(cmd, values);
  const close = () => useLaravel.getState().closeForm();
  const run = () => {
    if (missing.length) return;
    close();
    void useLaravel.getState().run(args);
  };

  useEffect(() => first.current?.focus(), []);

  const set = (k: string, v: string | boolean) => setValues((s) => ({ ...s, [k]: v }));
  const options = allOptions ? cmd.options : cmd.options.slice(0, 8);

  return (
    <div className="modal-backdrop" onMouseDown={close}>
      <form
        className="modal artisan-form"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && close()}
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <div className="modal-title">php artisan {cmd.name}</div>
        {cmd.description && <p className="modal-text">{cmd.description}</p>}
        <div className="af-fields">
          {cmd.arguments.map((a, i) => (
            <label key={a.name} className="af-field">
              <span className="af-label">
                {a.name}
                {a.required && <span className="af-req"> *</span>}
                {a.array && <span className="dim"> (several, space-separated)</span>}
              </span>
              <input
                ref={i === 0 ? first : undefined}
                value={String(values[`arg:${a.name}`] ?? "")}
                placeholder={a.default != null && a.default !== "" ? String(a.default) : ""}
                onChange={(e) => set(`arg:${a.name}`, e.target.value)}
                spellCheck={false}
              />
              {a.description && <span className="af-help">{a.description}</span>}
            </label>
          ))}
          {options.map((o) =>
            o.acceptValue ? (
              <label key={o.name} className="af-field">
                <span className="af-label">
                  --{o.name}
                  {o.multiple && <span className="dim"> (comma-separated)</span>}
                </span>
                <input
                  value={String(values[`opt:${o.name}`] ?? "")}
                  placeholder={o.default != null && o.default !== false && String(o.default) !== "" ? String(o.default) : ""}
                  onChange={(e) => set(`opt:${o.name}`, e.target.value)}
                  spellCheck={false}
                />
                {o.description && <span className="af-help">{o.description}</span>}
              </label>
            ) : (
              <label key={o.name} className="af-check">
                <input type="checkbox" checked={values[`opt:${o.name}`] === true} onChange={(e) => set(`opt:${o.name}`, e.target.checked)} />
                <span>
                  --{o.name}
                  {o.shortcut && <span className="dim"> {o.shortcut}</span>}
                </span>
                {o.description && <span className="af-help">{o.description}</span>}
              </label>
            ),
          )}
          {!allOptions && (
            <button type="button" className="link-btn" onClick={() => setAllOptions(true)}>
              Show all {cmd.options.length} options
            </button>
          )}
        </div>
        <pre className="af-preview" title="The command that runs">
          php artisan {quoteForDisplay(args)}
        </pre>
        <div className="modal-buttons">
          <button type="button" className="btn" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={missing.length > 0} title={missing.length ? `Fill in ${missing.join(", ")}` : undefined}>
            Run
          </button>
        </div>
      </form>
    </div>
  );
}
