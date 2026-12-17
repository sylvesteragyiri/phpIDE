import { describe, expect, it } from "vitest";
import { visibleRows } from "./state/tree";
import { languageFor } from "./editor/languages";
import { fuzzyScore } from "./shell/fuzzy";

const e = (path: string, isDir = false) => ({ name: path.split("/").pop()!, path, isDir });

describe("visibleRows", () => {
  const children = {
    "": [e("app", true), e("routes", true), e("artisan")],
    app: [e("app/Models", true), e("app/helpers.php")],
    "app/Models": [e("app/Models/User.php")],
  };

  it("shows only the root when nothing is expanded", () => {
    expect(visibleRows(children, {}).map((r) => r.entry.path)).toEqual(["app", "routes", "artisan"]);
  });

  it("walks expanded folders depth-first with depth", () => {
    const rows = visibleRows(children, { app: true, "app/Models": true });
    expect(rows.map((r) => [r.entry.path, r.depth])).toEqual([
      ["app", 0],
      ["app/Models", 1],
      ["app/Models/User.php", 2],
      ["app/helpers.php", 1],
      ["routes", 0],
      ["artisan", 0],
    ]);
  });

  it("keeps a collapsed folder's children hidden even when loaded", () => {
    const rows = visibleRows(children, { app: false, "app/Models": true });
    expect(rows.map((r) => r.entry.path)).toEqual(["app", "routes", "artisan"]);
  });

  it("marks an expanded folder that is not loaded yet as loading", () => {
    const rows = visibleRows(children, { routes: true });
    expect(rows.find((r) => r.entry.path === "routes")).toMatchObject({ expanded: true, loading: true });
  });
});

describe("languageFor", () => {
  it.each([
    ["OrderController.php", "PHP"],
    ["index.blade.php", "Blade"],
    ["artisan", "PHP"],
    ["composer.json", "JSON"],
    ["composer.lock", "JSON"],
    [".env", "Dotenv"],
    [".env.example", "Dotenv"],
    ["phpunit.xml.dist", "XML"],
    ["app.tsx", "TypeScript JSX"],
    ["docker-compose.yml", "YAML"],
    ["laravel.log", "Log"],
    ["LICENSE", "Plain Text"],
    ["README.MD", "Markdown"],
  ])("%s is %s", (name, lang) => {
    expect(languageFor(name).name).toBe(lang);
  });

  it("caches the loaded extension per language", () => {
    const php = languageFor("a.php").load!;
    expect(php()).toBe(php());
  });
});

describe("fuzzyScore", () => {
  it("matches everything with an empty query", () => {
    expect(fuzzyScore("Save", "")).toBeGreaterThan(0);
  });
  it("ranks contiguous matches above scattered ones", () => {
    expect(fuzzyScore("View: Toggle Terminal", "term")).toBeGreaterThan(fuzzyScore("View: Toggle Word Wrap", "tgww"));
  });
  it("ranks earlier contiguous matches higher", () => {
    expect(fuzzyScore("Save File", "save")).toBeGreaterThan(fuzzyScore("File: Save", "save"));
  });
  it("rejects out-of-order characters", () => {
    expect(fuzzyScore("Save", "evas")).toBe(0);
  });
  it("is case-insensitive", () => {
    expect(fuzzyScore("Open Folder", "OPEN f")).toBeGreaterThan(0);
  });
});
