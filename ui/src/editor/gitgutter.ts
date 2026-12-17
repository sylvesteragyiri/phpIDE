// Git change markers in the editor gutter (EDT-012): lines added, modified or
// deleted compared with the staged version, as in VS Code. The diff code
// (@codemirror/merge) loads the first time a tracked file is shown.
import { RangeSet, RangeSetBuilder, StateEffect, Text } from "@codemirror/state";
import { EditorView, GutterMarker, ViewPlugin, gutter, type ViewUpdate } from "@codemirror/view";
import { currentView, shownPath } from "./session";

/** Staged text of each open file; a file without one gets no markers (untracked, no repo). */
const bases = new Map<string, Text>();

const baseChanged = StateEffect.define<null>();
const markersChanged = StateEffect.define<null>();

/** Sets (or, with null, clears) the text a file's changes are measured against. */
export function setGitBase(path: string, text: string | null) {
  if (text === null) bases.delete(path);
  else bases.set(path, Text.of(text.split(/\r\n?|\n/)));
  if (shownPath() === path) currentView()?.dispatch({ effects: baseChanged.of(null) });
}

export function hasGitBase(path: string) {
  return bases.has(path);
}

export function clearGitBases() {
  bases.clear();
  currentView()?.dispatch({ effects: baseChanged.of(null) });
}

class ChangeMarker extends GutterMarker {
  constructor(readonly kind: "added" | "modified" | "deleted") {
    super();
  }
  eq(other: ChangeMarker) {
    return other.kind === this.kind;
  }
  toDOM() {
    const el = document.createElement("div");
    el.className = `cm-git-${this.kind}`;
    return el;
  }
}
const ADDED = new ChangeMarker("added");
const MODIFIED = new ChangeMarker("modified");
const DELETED = new ChangeMarker("deleted");

export type LineChange = { line: number; kind: "added" | "modified" | "deleted" };

/** Per-line markers from chunks (positions in b), 1-based lines; exported for tests. */
export function lineChanges(chunks: ReadonlyArray<{ fromA: number; toA: number; fromB: number; toB: number; endB: number }>, b: Text): LineChange[] {
  const out: LineChange[] = [];
  for (const c of chunks) {
    if (c.fromB === c.toB) {
      // only removed lines: mark the line below the gap (or the last line)
      out.push({ line: b.lineAt(Math.min(c.fromB, b.length)).number, kind: "deleted" });
      continue;
    }
    const kind = c.fromA === c.toA ? "added" : "modified";
    const first = b.lineAt(c.fromB).number;
    const last = b.lineAt(Math.max(c.fromB, Math.min(c.endB, b.length))).number;
    for (let l = first; l <= last; l++) out.push({ line: l, kind });
  }
  return out;
}

const plugin = ViewPlugin.fromClass(
  class {
    markers: RangeSet<GutterMarker> = RangeSet.empty;
    timer: ReturnType<typeof setTimeout> | undefined;
    destroyed = false;

    constructor(view: EditorView) {
      this.schedule(view, 0);
    }

    update(u: ViewUpdate) {
      if (u.docChanged || u.transactions.some((tr) => tr.effects.some((e) => e.is(baseChanged)))) {
        this.schedule(u.view, u.docChanged ? 250 : 0);
      }
    }

    schedule(view: EditorView, ms: number) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.compute(view), ms);
    }

    async compute(view: EditorView) {
      const path = shownPath();
      const base = path ? bases.get(path) : undefined;
      let next: RangeSet<GutterMarker> = RangeSet.empty;
      if (base) {
        const { Chunk } = await import("@codemirror/merge");
        if (this.destroyed) return;
        const doc = view.state.doc;
        const b = new RangeSetBuilder<GutterMarker>();
        const kinds = { added: ADDED, modified: MODIFIED, deleted: DELETED };
        let lastLine = 0;
        for (const ch of lineChanges(Chunk.build(base, doc), doc)) {
          if (ch.line <= lastLine) continue; // a deletion next to a change: keep the change
          lastLine = ch.line;
          const from = doc.line(ch.line).from;
          b.add(from, from, kinds[ch.kind]);
        }
        next = b.finish();
      }
      if (this.destroyed || (next.size === 0 && this.markers.size === 0)) return;
      this.markers = next;
      view.dispatch({ effects: markersChanged.of(null) });
    }

    destroy() {
      this.destroyed = true;
      clearTimeout(this.timer);
    }
  },
);

/** The gutter extension; part of every editor state. */
export const gitGutter = [
  plugin,
  gutter({
    class: "cm-git-gutter",
    markers: (v) => v.plugin(plugin)?.markers ?? RangeSet.empty,
  }),
];
