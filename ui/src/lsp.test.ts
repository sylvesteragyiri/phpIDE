import { afterEach, describe, expect, it, vi } from "vitest";

// see laravel.test.ts: the stores need a few browser globals
vi.hoisted(() => {
  const store = new Map<string, string>();
  Object.assign(globalThis, {
    window: Object.assign(globalThis, { innerWidth: 1600, innerHeight: 900 }),
    location: { search: "" },
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  });
});
import { EditorState, Text } from "@codemirror/state";
import { backend, type LspCompletion } from "./ipc";
import { toCmDiagnostics, toCompletions, toOffset, toPosition } from "./editor/lsp";
import { parseBlocks, parseSpans } from "./editor/markdown";
import { docStates } from "./state/docs";
import { lspChanged, lspClosed, lspFlush, lspHandles, lspOpened, lspRenamed, problemCounts } from "./state/lsp";
import { filterSymbols, symbolsUnavailable } from "./shell/symbols";

const doc = Text.of(["<?php", "", "class Flight {}", "$x = 1;"]);

describe("positions", () => {
  it("converts 0-based line/character to offsets and back, clamping", () => {
    expect(toOffset(doc, 2, 6)).toBe(13);
    expect(toPosition(doc, 13)).toEqual({ line: 2, character: 6 });
    expect(toOffset(doc, 2, 999)).toBe(22); // end of line 3
    expect(toOffset(doc, 99, 0)).toBe(doc.length);
    expect(toOffset(doc, -1, 0)).toBe(0);
  });

  it("turns server diagnostics into squiggles; a point problem covers one character", () => {
    const [a, b] = toCmDiagnostics(doc, [
      { line: 2, character: 6, endLine: 2, endCharacter: 12, severity: "error", message: "Bad", source: "phpactor", code: "x1" },
      { line: 3, character: 0, endLine: 3, endCharacter: 0, severity: "hint", message: "Point" },
    ]);
    expect(a).toMatchObject({ from: 13, to: 19, severity: "error", message: "Bad", source: "phpactor (x1)" });
    expect(b).toMatchObject({ from: 23, to: 24, severity: "hint", source: undefined });
  });
});

describe("completions", () => {
  const item = (label: string, extra: Partial<LspCompletion> = {}): LspCompletion => ({ label, kind: "method", insert: label, ...extra });

  it("keeps the server's order through sortText and maps kinds", () => {
    const out = toCompletions([item("b", { sort: "2" }), item("a", { sort: "1", kind: "class", detail: "App\\A" })], doc, 0, "");
    expect(out.map((c) => c.label)).toEqual(["a", "b"]);
    expect(out[0]).toMatchObject({ type: "class", detail: "App\\A" });
    expect(out[0].boost!).toBeGreaterThan(out[1].boost!);
  });

  it("adds a missing $ to variables when the user typed one", () => {
    const [c] = toCompletions([item("name", { kind: "variable" })], doc, 0, "$na");
    expect(c.label).toBe("$name");
    expect(c.displayLabel).toBeUndefined(); // shown as typed: $name
    expect(c.apply).toBeUndefined(); // the label is the text
    const [e] = toCompletions([item("save", { filter: "save", insert: "save()" })], doc, 0, "sa");
    expect(e.apply).toBe("save()");
    const [d] = toCompletions([item("$name", { kind: "variable" })], doc, 0, "$na");
    expect(d.label).toBe("$name");
    expect(d.apply).toBeUndefined();
  });

  it("applies a text edit from its own start", () => {
    const [c] = toCompletions([item("Flight", { edit: { range: { start: { line: 2, character: 6 }, end: { line: 2, character: 8 } }, newText: "App\\Flight" } })], doc, 14, "l");
    const dispatched: unknown[] = [];
    (c.apply as (v: unknown, c: unknown, from: number, to: number) => void)({ dispatch: (t: unknown) => dispatched.push(t) }, c, 14, 15);
    expect(dispatched[0]).toMatchObject({ changes: { from: 13, to: 15, insert: "App\\Flight" }, selection: { anchor: 23 } });
  });
});

describe("markdown", () => {
  it("parses fenced code, rules, lists and paragraphs", () => {
    expect(parseBlocks("```php\nclass A\n```\n---\nSaves the\nmodel.\n\n- one\n- two")).toEqual([
      { kind: "code", lang: "php", text: "class A" },
      { kind: "rule" },
      { kind: "para", text: "Saves the model." },
      { kind: "list", items: ["one", "two"] },
    ]);
  });

  it("parses inline code, emphasis and links as text, and unescapes", () => {
    expect(parseSpans("Use `save()` **now**, see [docs](http://x) and \\_id")).toEqual([
      { kind: "text", text: "Use " },
      { kind: "code", text: "save()" },
      { kind: "text", text: " " },
      { kind: "bold", text: "now" },
      { kind: "text", text: ", see " },
      { kind: "text", text: "docs" },
      { kind: "text", text: " and _id" },
    ]);
  });
});

describe("symbols", () => {
  const syms = [
    { name: "Flight", kind: "class", line: 2, character: 6, depth: 0 },
    { name: "save", kind: "method", line: 4, character: 20, depth: 1 },
    { name: "fly", kind: "method", line: 9, character: 20, depth: 1 },
  ];
  it("lists all in order without a query, best matches first with one", () => {
    expect(filterSymbols(syms, "")).toBe(syms);
    expect(filterSymbols(syms, "fl").map((s) => s.name)).toEqual(["Flight", "fly"]);
    expect(filterSymbols(syms, "sv").map((s) => s.name)).toEqual(["save"]);
  });
  it("explains when symbols cannot be listed", () => {
    const st = { found: true, server: "Phpactor", source: "PATH", running: true, starting: false, trusted: true, error: "" };
    expect(symbolsUnavailable(st, "a.php", true)).toBeNull();
    expect(symbolsUnavailable({ ...st, trusted: false }, "a.php", true)).toMatch(/Trust/);
    expect(symbolsUnavailable({ ...st, found: false }, "a.php", true)).toMatch(/PHPIDE_PHP_LSP/);
    expect(symbolsUnavailable(st, "a.md", false)).toMatch(/PHP files/);
  });
});

describe("document sync", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    docStates.clear();
  });

  it("handles .php but not Blade", () => {
    expect(lspHandles("app/A.php")).toBe(true);
    expect(lspHandles("resources/views/a.blade.php")).toBe(false);
    expect(lspHandles("README.md")).toBe(false);
  });

  it("sends open, one change after typing pauses, save and close, in order", async () => {
    const calls: string[] = [];
    vi.spyOn(backend, "lspDidOpen").mockImplementation(async (p, t) => void calls.push(`open ${p} ${t}`));
    vi.spyOn(backend, "lspDidChange").mockImplementation(async (p, t) => void calls.push(`change ${p} ${t}`));
    vi.spyOn(backend, "lspDidClose").mockImplementation(async (p) => void calls.push(`close ${p}`));
    const set = (text: string) => docStates.set("app/A.php", EditorState.create({ doc: text }));

    set("a");
    lspOpened("app/A.php", "a");
    lspOpened("app/A.php", "a"); // once only
    lspOpened("README.md", "x"); // not PHP
    for (const t of ["ab", "abc", "abcd"]) {
      set(t);
      lspChanged("app/A.php");
    }
    await lspFlush("app/A.php"); // a request sends the waiting change first
    lspChanged("app/A.php");
    lspClosed("app/A.php"); // the waiting change is dropped
    await lspFlush("app/A.php");
    expect(calls).toEqual(["open app/A.php a", "change app/A.php abcd", "close app/A.php"]);
  });

  it("reopens a renamed file under its new path", async () => {
    const calls: string[] = [];
    vi.spyOn(backend, "lspDidOpen").mockImplementation(async (p) => void calls.push(`open ${p}`));
    vi.spyOn(backend, "lspDidClose").mockImplementation(async (p) => void calls.push(`close ${p}`));
    lspOpened("a.php", "x");
    docStates.set("b.php", EditorState.create({ doc: "x" }));
    lspRenamed("a.php", "b.php");
    await lspFlush("b.php");
    expect(calls).toEqual(["open a.php", "close a.php", "open b.php"]);
    lspClosed("b.php");
  });

  it("counts problems by severity", () => {
    const d = (severity: "error" | "warning" | "info" | "hint") => ({ line: 0, character: 0, endLine: 0, endCharacter: 0, severity, message: "" });
    expect(problemCounts({ a: [d("error"), d("warning")], b: [d("hint"), d("info"), d("error")] })).toEqual({ errors: 2, warnings: 1, infos: 2 });
  });
});
