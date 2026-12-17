import { describe, expect, it } from "vitest";
import type { LspDiagnostic } from "../../ipc";
import { positionLabel, problemFiles } from "./model";

const d = (line: number, severity: LspDiagnostic["severity"], message: string, source = "phpactor"): LspDiagnostic => ({
  line,
  character: 2,
  endLine: line,
  endCharacter: 5,
  severity,
  message,
  source,
});

describe("problemFiles", () => {
  const problems = {
    "app/B.php": [d(9, "warning", "Unused import"), d(1, "warning", "Missing return type")],
    "app/A.php": [d(5, "info", "Could be readonly")],
    "app/Z.php": [d(7, "warning", "Deprecated call"), d(3, "error", "Undefined method save()")],
  };

  it("puts files with errors first, then sorts by path; items by severity, then line", () => {
    const files = problemFiles(problems);
    expect(files.map((f) => f.path)).toEqual(["app/Z.php", "app/B.php", "app/A.php"]);
    expect(files[0].items.map((i) => i.line)).toEqual([3, 7]);
    expect(files[1].items.map((i) => i.line)).toEqual([1, 9]);
  });

  it("filters on message, source and path with every word", () => {
    expect(problemFiles(problems, "unused").map((f) => f.path)).toEqual(["app/B.php"]);
    expect(problemFiles(problems, "A.php readonly").map((f) => f.items.length)).toEqual([1]);
    expect(problemFiles(problems, "phpactor").length).toBe(3);
    expect(problemFiles(problems, "nothing like this")).toEqual([]);
  });

  it("labels positions 1-based", () => {
    expect(positionLabel(d(0, "error", "x"))).toBe("Ln 1, Col 3");
  });
});
