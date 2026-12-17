import { describe, expect, it } from "vitest";
import type { Route } from "../../ipc/backend";
import { displayUri, filterRoutes, methods, shortAction } from "./model";

const r = (method: string, uri: string, name: string, action: string, middleware: string[] = []): Route => ({
  method,
  uri,
  name,
  action,
  middleware,
  domain: "",
  file: "",
  line: 0,
});

const ROUTES = [
  r("GET|HEAD", "/", "", "Closure", ["web"]),
  r("GET|HEAD", "flights", "flights.index", "App\\Http\\Controllers\\FlightController@index", ["web"]),
  r("POST", "flights", "flights.store", "App\\Http\\Controllers\\FlightController@store", ["web"]),
  r("GET|HEAD", "dashboard", "dashboard", "App\\Http\\Controllers\\ShowDashboard", ["web", "auth"]),
];

describe("routes model", () => {
  it("drops HEAD from GET routes", () => {
    expect(methods(ROUTES[1])).toEqual(["GET"]);
    expect(methods(r("GET|POST|HEAD", "x", "", "Closure"))).toEqual(["GET", "POST"]);
  });
  it("shortens controller actions", () => {
    expect(shortAction(ROUTES[1].action)).toBe("FlightController@index");
    expect(shortAction(ROUTES[3].action)).toBe("ShowDashboard");
    expect(shortAction("Closure")).toBe("Closure");
  });
  it("filters by every word; method words match the method only", () => {
    expect(filterRoutes(ROUTES, "").length).toBe(4);
    expect(filterRoutes(ROUTES, "post flights").map((x) => x.name)).toEqual(["flights.store"]);
    expect(filterRoutes(ROUTES, "GET flight").map((x) => x.name)).toEqual(["flights.index"]);
    expect(filterRoutes(ROUTES, "auth").map((x) => x.name)).toEqual(["dashboard"]);
    expect(filterRoutes(ROUTES, "flightcontroller").length).toBe(2);
    // route:list can give no middleware at all
    expect(filterRoutes([ROUTES[0], { ...ROUTES[0], middleware: null }], "web").length).toBe(1);
  });
  it("shows URIs with a leading slash", () => {
    expect(displayUri("flights")).toBe("/flights");
    expect(displayUri("/")).toBe("/");
  });
});
