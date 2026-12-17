import { describe, expect, it } from "vitest";
import { Text } from "@codemirror/state";
import { Chunk } from "@codemirror/merge";
import { lineChanges } from "./gitgutter";

const doc = (s: string) => Text.of(s.split("\n"));

describe("git gutter", () => {
  const marks = (a: string, b: string) => lineChanges(Chunk.build(doc(a), doc(b)), doc(b));
  it("marks modified lines", () => {
    expect(marks("one\ntwo\nthree", "one\nTWO\nthree")).toEqual([{ line: 2, kind: "modified" }]);
  });
  it("marks added lines", () => {
    expect(marks("one\nthree", "one\ntwo\n2b\nthree")).toEqual([
      { line: 2, kind: "added" },
      { line: 3, kind: "added" },
    ]);
  });
  it("marks where lines were deleted", () => {
    expect(marks("one\ntwo\nthree", "one\nthree")).toEqual([{ line: 2, kind: "deleted" }]);
  });
  it("marks nothing for equal documents", () => {
    expect(lineChanges(Chunk.build(doc("a\nb"), doc("a\nb")), doc("a\nb"))).toEqual([]);
  });
});
