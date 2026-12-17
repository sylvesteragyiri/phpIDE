import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { backend, errorText, type Route } from "../../ipc";
import { useEditors, useLaravel, useWorkspace } from "../../state";
import { Icon } from "../../shell/icons";
import { displayUri, filterRoutes, methods, shortAction } from "./model";

/**
 * Routes (ART-010): php artisan route:list as a table. A row opens the closure
 * or controller method. Go marks the list stale when routes may have changed;
 * the view then reloads, at once when shown, else the next time it is.
 */
export function RoutesView({ visible }: { visible: boolean }) {
  const folder = useWorkspace((s) => s.folder);
  const isLaravel = useLaravel((s) => !!s.state?.project?.isLaravel);
  const detecting = useLaravel((s) => !!s.state?.detecting);
  const runtime = useLaravel((s) => s.state?.runtime);
  const [routes, setRoutes] = useState<Route[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [stale, setStale] = useState(true);
  const [filter, setFilter] = useState("");
  const seq = useRef(0);

  const load = useCallback(async (refresh: boolean) => {
    const n = ++seq.current;
    setLoading(true);
    setStale(false);
    try {
      const list = await backend.laravelRoutes(refresh);
      if (n !== seq.current) return;
      setRoutes(list);
      setError("");
    } catch (err) {
      if (n !== seq.current) return;
      setError(errorText(err));
    } finally {
      if (n === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => backend.on("laravel:routesStale", () => setStale(true)), []);
  // a new folder, trust or runtime: list again
  useEffect(() => {
    setRoutes(null);
    setError("");
    setStale(true);
  }, [folder?.root, folder?.trusted, runtime]);
  useEffect(() => {
    if (visible && stale && folder?.trusted && isLaravel && !detecting) void load(false);
  }, [visible, stale, folder?.trusted, isLaravel, detecting, load]);

  const shown = useMemo(() => filterRoutes(routes ?? [], filter), [routes, filter]);

  if (!folder || !isLaravel) return <div className="view-empty">Open a Laravel project to see its routes.</div>;
  if (!folder.trusted) {
    return (
      <div className="view-empty">
        <p>Listing routes runs the app (php artisan route:list). Trust this folder to see them.</p>
        <button className="btn primary" onClick={() => void useWorkspace.getState().setTrusted(true)}>
          Trust Folder
        </button>
      </div>
    );
  }

  return (
    <div className="routes">
      <div className="routes-bar">
        <input
          className="routes-filter"
          placeholder="Filter (e.g. post orders, auth, OrderController)"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          spellCheck={false}
        />
        <span className="dim routes-count">
          {loading ? "Loading routes…" : routes ? (filter ? `${shown.length} of ${routes.length} routes` : `${routes.length} routes`) : ""}
        </span>
        <button className="icon-btn" title="Reload (php artisan route:list)" onClick={() => void load(true)} disabled={loading}>
          <Icon name="refresh" />
        </button>
      </div>
      {error ? (
        <div className="routes-error">
          <p>route:list failed:</p>
          <pre>{error}</pre>
          <button className="btn" onClick={() => void load(true)}>
            Try Again
          </button>
        </div>
      ) : (
        <div className="routes-scroll">
          <table className="routes-table">
            <thead>
              <tr>
                <th>Method</th>
                <th>URI</th>
                <th>Name</th>
                <th>Action</th>
                <th>Middleware</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => (
                <tr
                  key={`${r.method} ${r.domain} ${r.uri} ${i}`}
                  className={r.file ? "linked" : undefined}
                  title={r.file ? `${r.file}:${r.line}` : "Source not found"}
                  onClick={() => r.file && void useEditors.getState().open(r.file, { line: r.line || 1 })}
                >
                  <td className="routes-methods">
                    {methods(r).map((m) => (
                      <span key={m} className={`http-method m-${m.toLowerCase()}`}>
                        {m}
                      </span>
                    ))}
                  </td>
                  <td className="routes-uri">
                    {r.domain && <span className="dim">{r.domain}</span>}
                    {displayUri(r.uri)}
                  </td>
                  <td>{r.name}</td>
                  <td className="routes-action" title={r.action}>
                    {shortAction(r.action)}
                  </td>
                  <td className="dim">{(r.middleware ?? []).join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {routes && shown.length === 0 && <div className="view-empty">{routes.length ? "No routes match." : "This app has no routes."}</div>}
        </div>
      )}
    </div>
  );
}
