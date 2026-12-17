import { describe, expect, it } from "vitest";
import type { GitFile, GitStatus } from "../../ipc/backend";
import { gitTabId, groups, letter, letterClass, syncLabel } from "./model";

const f = (path: string, index: string, work: string, conflict = false): GitFile => ({ path, index, work, conflict });

describe("scm model", () => {
  it("groups staged, working tree and conflicted files", () => {
    const g = groups([f("a", "M", "."), f("b", ".", "M"), f("c", "A", "M"), f("d", "?", "?"), f("e", "U", "U", true)]);
    expect(g.staged.map((x) => x.path)).toEqual(["a", "c"]);
    expect(g.changes.map((x) => x.path)).toEqual(["b", "c", "d"]);
    expect(g.merge.map((x) => x.path)).toEqual(["e"]);
  });
  it("letters and colours", () => {
    expect(letter(f("d", "?", "?"), false)).toBe("U");
    expect(letter(f("c", "A", "M"), true)).toBe("A");
    expect(letter(f("c", "A", "M"), false)).toBe("M");
    expect(letter(f("e", "U", "U", true), false)).toBe("!");
    expect(letterClass("D")).toBe("git-d");
  });
  it("sync label and tab ids", () => {
    const st = { ahead: 1, behind: 2 } as GitStatus;
    expect(syncLabel(st)).toBe("↓2 ↑1");
    expect(syncLabel({ ...st, ahead: 0, behind: 0 })).toBe("");
    expect(gitTabId("app/a.php", true)).toBe("git:index:app/a.php");
  });
});
