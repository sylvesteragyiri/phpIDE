import { describe, expect, it, vi } from "vitest";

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
import type { ClaudeDiff } from "./ipc";
import { claudeTabId, mentionRange, useClaude } from "./state/claude";
import { useDiffs } from "./state/diffs";
import { usePanel } from "./state/panel";
import { useLayout } from "./state/layout";

const diff = (id: string): ClaudeDiff => ({ id, tabName: id, path: `/p/${id}.php`, rel: `${id}.php`, original: "a", proposed: "b", isNew: false });
/** Shows proposals as diff tabs, the way the "claude:openDiff" handler does. */
function propose(ids: string[], focused: string) {
  useClaude.setState({ diffs: ids.map(diff) });
  useDiffs.setState({ tabs: [], focused: null });
  for (const id of ids) {
    const d = diff(id);
    useDiffs.getState().open({ id: claudeTabId(id), kind: "claude", path: d.rel, original: d.original, modified: d.proposed, originalLabel: "", modifiedLabel: "", editable: true, isNew: false, hint: "proposed" });
  }
  useDiffs.getState().focus(claudeTabId(focused));
}
const focused = () => useDiffs.getState().focused;

describe("Claude store", () => {
  it("mentions whole lines, or the file without a selection", () => {
    expect(mentionRange(null)).toEqual([-1, -1]);
    expect(mentionRange({ text: "", start: { line: 3 }, end: { line: 3, character: 2 } })).toEqual([-1, -1]);
    expect(mentionRange({ text: "x", start: { line: 3 }, end: { line: 3, character: 2 } })).toEqual([3, 3]);
    // lines 4–6 selected by dragging to the start of line 7
    expect(mentionRange({ text: "x\ny\nz\n", start: { line: 3 }, end: { line: 6, character: 0 } })).toEqual([3, 5]);
  });

  it("answering a diff closes its tab and shows the next one", async () => {
    propose(["a", "b", "c"], "b");
    await useClaude.getState().resolve("b", true, "edited");
    expect(useClaude.getState().diffs.map((d) => d.id)).toEqual(["a", "c"]);
    expect(useDiffs.getState().tabs.map((t) => t.id)).toEqual(["claude:a", "claude:c"]);
    expect(focused()).toBe("claude:c");
    await useClaude.getState().resolve("c", false);
    expect(focused()).toBe("claude:a");
    await useClaude.getState().resolve("a", false);
    expect(focused()).toBeNull();
  });

  it("answering a background diff keeps the shown one", async () => {
    propose(["a", "b"], "a");
    await useClaude.getState().resolve("b", false);
    expect(focused()).toBe("claude:a");
  });

  it("closing a proposal's tab rejects it", () => {
    propose(["a", "b"], "a");
    useDiffs.getState().close("claude:a");
    expect(useClaude.getState().diffs.map((d) => d.id)).toEqual(["b"]);
    expect(useDiffs.getState().tabs.map((t) => t.id)).toEqual(["claude:b"]);
  });

  it("restart drops the session and starts a new generation", () => {
    useClaude.setState({ sessionId: "t1", generation: 0, startError: "x" });
    useClaude.getState().restart();
    expect(useClaude.getState()).toMatchObject({ sessionId: null, generation: 1, startError: "" });
  });
});

describe("Routes tab and secondary side bar", () => {
  it("opens the routes tab once and shows it", () => {
    usePanel.getState().showRoutes();
    usePanel.getState().activate("logs");
    usePanel.getState().showRoutes();
    expect(usePanel.getState().tabs.filter((t) => t.kind === "routes").length).toBe(1);
    expect(usePanel.getState().active).toBe("routes");
    usePanel.getState().close("routes");
    expect(usePanel.getState().tabs.some((t) => t.kind === "routes")).toBe(false);
  });
  it("toggles and clamps the secondary side bar", () => {
    useLayout.getState().toggleAux(true);
    expect(useLayout.getState().auxVisible).toBe(true);
    useLayout.getState().setAuxWidth(50);
    expect(useLayout.getState().auxWidth).toBe(260);
    useLayout.getState().setAuxWidth(5000);
    expect(useLayout.getState().auxWidth).toBe(1200);
    useLayout.getState().toggleAux();
    expect(useLayout.getState().auxVisible).toBe(false);
  });
});
