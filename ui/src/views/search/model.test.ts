import { describe, expect, it } from "vitest";
import type { FileMatches, TextQuery } from "../../ipc/backend";
import { countAll, dirOf, flatten, mergeResults, segments } from "./model";

const q: TextQuery = { pattern: "order", regex: false, caseSensitive: false, wholeWord: false, include: "", exclude: "" };
const A: FileMatches = { path: "app/A.php", matches: [{ line: 3, col: 7, text: "class Order extends Order", ranges: [[6, 11], [20, 25]] }] };
const B: FileMatches = { path: "app/B.php", matches: [{ line: 1, col: 1, text: "order", ranges: [[0, 5]] }, { line: 2, col: 1, text: "orders", ranges: [[0, 5]] }] };

describe("search model", () => {
  it("flattens files and matches, honouring collapsed files", () => {
    const rows = flatten([A, B], { "app/B.php": true });
    expect(rows.map((r) => r.kind)).toEqual(["file", "match", "file"]);
    expect(rows[0]).toMatchObject({ count: 2, collapsed: false });
    expect(rows[2]).toMatchObject({ count: 2, collapsed: true });
    expect(countAll([A, B])).toBe(4);
  });
  it("keeps results sorted by path as batches arrive", () => {
    expect(mergeResults([B], [A]).map((f) => f.path)).toEqual(["app/A.php", "app/B.php"]);
    expect(mergeResults([A, B], [{ ...A, matches: [] }])[0].matches).toEqual([]);
  });
  it("splits a line into plain text, matches and replacements", () => {
    expect(segments(A.matches[0], q, null)).toEqual([
      { text: "class ", kind: "plain" },
      { text: "Order", kind: "match" },
      { text: " extends ", kind: "plain" },
      { text: "Order", kind: "match" },
    ]);
    expect(segments(B.matches[1], q, "invoice").map((s) => s.text)).toEqual(["order", "invoice", "s"]);
    const rq = { ...q, pattern: "(\\w)rder", regex: true };
    expect(segments(B.matches[0], rq, "$1RDER").find((s) => s.kind === "replace")?.text).toBe("oRDER");
  });
  it("names the folder of a path", () => {
    expect(dirOf("app/Models/Order.php")).toBe("app/Models");
    expect(dirOf("composer.json")).toBe("");
  });
});
