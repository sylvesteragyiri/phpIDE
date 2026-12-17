// The single CodeMirror view and the document it shows. Stores and commands use
// these functions to change a document whether or not it is on screen.
import { EditorSelection, type EditorState, type TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { docStates, pendingText } from "../state/docs";

let view: EditorView | null = null;
let shown: string | null = null;

/** userEvent of changes that come from disk, not from typing. */
export const EXTERNAL = "phpide.external";

export function attachView(v: EditorView | null) {
  view = v;
  shown = null;
}

export function setShownPath(path: string | null) {
  shown = path;
}

export function shownPath() {
  return shown;
}

/** The shown document's main selection, 0-based (line, character), or null. */
export function currentSelection(): { text: string; start: { line: number; character: number }; end: { line: number; character: number } } | null {
  if (!view || !shown) return null;
  const { state } = view;
  const sel = state.selection.main;
  const pos = (at: number) => {
    const line = state.doc.lineAt(at);
    return { line: line.number - 1, character: at - line.from };
  };
  return { text: state.sliceDoc(sel.from, sel.to), start: pos(sel.from), end: pos(sel.to) };
}

/** The editor view, if mounted. */
export function currentView(): EditorView | null {
  return view;
}

export function focusEditor() {
  view?.focus();
}

/** The smallest single replacement turning a into b, or null when they are equal. */
export function minimalChange(a: string, b: string): { from: number; to: number; insert: string } | null {
  if (a === b) return null;
  const max = Math.min(a.length, b.length);
  let start = 0;
  while (start < max && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a.charCodeAt(endA - 1) === b.charCodeAt(endB - 1)) {
    endA--;
    endB--;
  }
  return { from: start, to: endA, insert: b.slice(start, endB) };
}

function apply(path: string, spec: TransactionSpec) {
  if (view && shown === path) {
    view.dispatch(spec);
    return;
  }
  const state = docStates.get(path);
  if (state) {
    docStates.set(path, state.update(spec).state);
    if (spec.changes) onBackgroundChange?.(path);
  }
}

let onBackgroundChange: ((path: string) => void) | null = null;

/** Called when a document that is not on screen changes (the shown one reports through the view). */
export function setBackgroundChangeListener(fn: (path: string) => void) {
  onBackgroundChange = fn;
}

/** Updates a document, shown or not, with a transaction built from its current state. */
export function updateDoc(path: string, build: (state: EditorState) => TransactionSpec) {
  const state = view && shown === path ? view.state : docStates.get(path);
  if (state) apply(path, build(state));
}

/**
 * Replaces a document's text (after a change on disk) with the smallest edit,
 * so the cursor and scroll position survive. The change can be undone.
 */
export function replaceText(path: string, text: string) {
  const state = docStates.get(path);
  if (!state) {
    if (pendingText.has(path)) pendingText.set(path, text);
    return;
  }
  const change = minimalChange(state.doc.toString(), text);
  if (change) apply(path, { changes: change, userEvent: EXTERNAL });
}

const pendingReveal = new Map<string, { line: number; col: number; length: number }>();

/**
 * Moves the cursor to line:col (1-based), selecting length characters, and
 * scrolls it into view, now or once the document is shown.
 */
export function revealLine(path: string, line: number, col = 1, length = 0) {
  const state = docStates.get(path);
  if (!view || shown !== path || !state) {
    pendingReveal.set(path, { line, col, length });
    return;
  }
  const l = state.doc.line(Math.min(Math.max(1, line), state.doc.lines));
  const pos = l.from + Math.min(Math.max(0, col - 1), l.length);
  const end = Math.min(pos + Math.max(0, length), l.to);
  view.dispatch({
    selection: end > pos ? EditorSelection.range(pos, end) : EditorSelection.cursor(pos),
    effects: EditorView.scrollIntoView(pos, { y: "center" }),
  });
  view.focus();
}

/** Applies a reveal requested before the document was shown. */
export function applyPendingReveal(path: string) {
  const r = pendingReveal.get(path);
  if (r) {
    pendingReveal.delete(path);
    revealLine(path, r.line, r.col, r.length);
  }
}
