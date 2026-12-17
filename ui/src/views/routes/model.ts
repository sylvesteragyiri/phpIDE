import type { Route } from "../../ipc";

/** HTTP methods as shown: HEAD goes with GET, as in route:list. */
export function methods(r: Route): string[] {
  return r.method.split("|").filter((m) => m !== "HEAD");
}

/** "FlightController@index" for controller actions; closures and others as they are. */
export function shortAction(action: string): string {
  const [cls, method] = action.split("@");
  const base = cls.split("\\").pop() ?? cls;
  return method ? `${base}@${method}` : base;
}

/**
 * Filters routes. Every space-separated word must match the method, URI, name,
 * action or middleware; a word that is a method name ("post") matches the method only.
 */
export function filterRoutes(routes: Route[], filter: string): Route[] {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return routes;
  return routes.filter((r) => {
    const hay = [r.uri, r.name, r.action, ...(r.middleware ?? []), r.domain].join(" ").toLowerCase();
    const ms = r.method.toLowerCase().split("|");
    return words.every((w) => (METHODS.has(w) ? ms.includes(w) : hay.includes(w)));
  });
}

const METHODS = new Set(["get", "head", "post", "put", "patch", "delete", "options"]);

/** The URI with a leading slash, as people write it. */
export function displayUri(uri: string): string {
  return uri.startsWith("/") ? uri : "/" + uri;
}
