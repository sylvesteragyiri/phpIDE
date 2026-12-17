import { describe, expect, it } from "vitest";
import { highlightRuns, parseFileQuery, parseGotoLine, recentFiles } from "./shell/quickopen";
import { minimalChange } from "./editor/session";
import { affected, pruneTree } from "./state/tree";

describe("parseFileQuery", () => {
  it.each([
    ["web", { query: "web" }],
    ["routes/web.php:12", { query: "routes/web.php", line: 12 }],
    ["web.php:12:5", { query: "web.php", line: 12, col: 5 }],
    ["web.php:12,5", { query: "web.php", line: 12, col: 5 }],
    ["web.php:", { query: "web.php" }],
    ["  order  ", { query: "order" }],
    ["a:b", { query: "a:b" }],
  ])("%s", (input, want) => {
    expect(parseFileQuery(input)).toEqual(want);
  });
});

describe("parseGotoLine", () => {
  it("parses line and column", () => {
    expect(parseGotoLine("12")).toEqual({ line: 12, col: undefined });
    expect(parseGotoLine(" 12:3 ")).toEqual({ line: 12, col: 3 });
    expect(parseGotoLine("12,3")).toEqual({ line: 12, col: 3 });
  });
  it("rejects anything else", () => {
    expect(parseGotoLine("")).toBeNull();
    expect(parseGotoLine("x")).toBeNull();
    expect(parseGotoLine("-1")).toBeNull();
  });
});

describe("highlightRuns", () => {
  it("groups matched characters", () => {
    expect(highlightRuns("routes/web.php", [7, 8, 9], 7)).toEqual([
      { text: "web", hit: true },
      { text: ".php", hit: false },
    ]);
    expect(highlightRuns("routes/web.php", [0, 1], 0, 6)).toEqual([
      { text: "ro", hit: true },
      { text: "utes", hit: false },
    ]);
  });
});

describe("recentFiles", () => {
  it("puts the active file last so Enter goes back", () => {
    expect(recentFiles(["a", "b", "c"], "a")).toEqual(["b", "c", "a"]);
    expect(recentFiles(["a", "b"], null)).toEqual(["a", "b"]);
  });
});

describe("minimalChange", () => {
  const apply = (a: string, c: ReturnType<typeof minimalChange>) => (c ? a.slice(0, c.from) + c.insert + a.slice(c.to) : a);
  it.each([
    ["same", "same"],
    ["<?php\necho 1;\n", "<?php\necho 2;\n"],
    ["abc", "abXbc"],
    ["aaaa", "aa"],
    ["", "new"],
    ["old", ""],
  ])("%j → %j", (a, b) => {
    const c = minimalChange(a, b);
    expect(apply(a, c)).toBe(b);
    if (a === b) expect(c).toBeNull();
  });
  it("touches only the changed middle", () => {
    expect(minimalChange("<?php\necho 1;\n", "<?php\necho 2;\n")).toEqual({ from: 11, to: 12, insert: "2" });
  });
});

const dir = (path: string) => ({ name: path.split("/").pop()!, path, isDir: true });
const file = (path: string) => ({ name: path.split("/").pop()!, path, isDir: false });

describe("pruneTree", () => {
  it("drops folders that are no longer listed", () => {
    const children = {
      "": [dir("app"), file("artisan")],
      app: [dir("app/Models")],
      "app/Models": [file("app/Models/User.php")],
      old: [file("old/x.php")], // "old" was removed from the root listing
      "old/sub": [],
    };
    const { children: c, expanded: e } = pruneTree(children, { app: true, "app/Models": true, old: true, gone: false });
    expect(Object.keys(c).sort()).toEqual(["", "app", "app/Models"]);
    expect(e).toEqual({ app: true, "app/Models": true });
  });
});

describe("affected", () => {
  const open = ["app/Models/User.php", "routes/web.php", "app/Http/Kernel.php"];
  it("finds parent folders and open files, including under renamed folders", () => {
    const r = affected({ root: "/p", paths: ["routes/web.php", "app/Http", "README.md"], overflow: false }, open);
    expect(r.dirs.sort()).toEqual(["", "app", "routes"]);
    expect(r.files).toEqual(["routes/web.php", "app/Http/Kernel.php"]);
  });
  it("checks every open file on overflow", () => {
    expect(affected({ root: "/p", paths: [], overflow: true }, open).files).toEqual(open);
  });
});
