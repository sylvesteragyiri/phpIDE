// Language server features in the editor (TOOL-001): problems as squiggles,
// completion, hover, go to definition (F12, Ctrl+Click) and references
// (Shift+F12). Loaded with the first PHP file, so @codemirror/lint and the
// completion UI stay off the startup path.
import {
  autocompletion,
  completionKeymap,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { nextDiagnostic, previousDiagnostic, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { Prec, type EditorState, type Extension, type Text } from "@codemirror/state";
import { EditorView, hoverTooltip, keymap } from "@codemirror/view";
import { backend, errorText, type LspCompletion, type LspDiagnostic, type LspLocation } from "../ipc";
import { docStates } from "../state/docs";
import { useEditors } from "../state/editors";
import { lspFlush, useLsp } from "../state/lsp";
import { notify } from "../state/notifications";
import { useQuickInput } from "../state/quickinput";
import { renderMarkdown } from "./markdown";
import { currentView, shownPath, updateDoc } from "./session";

/** Why the server cannot answer (untrusted folder, none installed), or null. */
function unavailable(): string | null {
  const s = useLsp.getState().status;
  if (s && !s.trusted) return "Trust this folder to start the PHP language server.";
  if (s && !s.found) return "No PHP language server found: install Phpactor or Intelephense, or set PHPIDE_PHP_LSP.";
  return null;
}

/* ---------- positions ---------- */

/** Offset of a 0-based line and UTF-16 character, clamped to the document. */
export function toOffset(doc: Text, line: number, character: number): number {
  if (line < 0) return 0;
  if (line >= doc.lines) return doc.length;
  const l = doc.line(line + 1);
  return Math.min(l.from + Math.max(0, character), l.to);
}

export function toPosition(doc: Text, offset: number): { line: number; character: number } {
  const l = doc.lineAt(offset);
  return { line: l.number - 1, character: offset - l.from };
}

/* ---------- problems ---------- */

export function toCmDiagnostics(doc: Text, items: LspDiagnostic[]): Diagnostic[] {
  return items.map((d) => {
    const from = toOffset(doc, d.line, d.character);
    let to = Math.max(from, toOffset(doc, d.endLine, d.endCharacter));
    // a point problem still gets a visible squiggle: the word or character at it
    if (to === from && from < doc.length) to = from + 1;
    const where = [d.source, d.code && `(${d.code})`].filter(Boolean).join(" ");
    return { from, to, severity: d.severity, message: d.message, source: where || undefined };
  });
}

/** Shows a file's problems in its editor state, shown or not. */
export function showDiagnostics(path: string, items: LspDiagnostic[]) {
  updateDoc(path, (state) => setDiagnostics(state, toCmDiagnostics(state.doc, items)));
}

/** A new document's state with the problems already known for it. */
export function withDiagnostics(state: EditorState, path: string): EditorState {
  const items = useLsp.getState().problems[path];
  return items?.length ? state.update(setDiagnostics(state, toCmDiagnostics(state.doc, items))).state : state;
}

/* ---------- completion ---------- */

const COMPLETION_TYPES: Record<string, string> = {
  method: "method",
  constructor: "method",
  function: "function",
  class: "class",
  struct: "class",
  interface: "interface",
  variable: "variable",
  field: "property",
  property: "property",
  constant: "constant",
  enumMember: "constant",
  enum: "enum",
  module: "namespace",
  keyword: "keyword",
  typeParameter: "type",
};

/** Turns server items into CodeMirror completions; from is where the typed word starts. */
export function toCompletions(items: LspCompletion[], doc: Text, from: number, typed: string): Completion[] {
  const sorted = items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => (a.item.sort ?? a.item.label).localeCompare(b.item.sort ?? b.item.label) || a.i - b.i)
    .slice(0, 500);
  const dollar = typed.startsWith("$");
  return sorted.map(({ item }, rank) => {
    let filter = item.filter || item.label;
    let insert = item.insert || item.label;
    let display = item.label;
    // servers differ on whether a variable's label and text include "$"
    if (dollar && item.kind === "variable") {
      if (!filter.startsWith("$")) filter = "$" + filter;
      if (!display.startsWith("$")) display = "$" + display;
      if (!item.edit && !insert.startsWith("$")) insert = "$" + insert;
    }
    const c: Completion = {
      label: filter,
      displayLabel: display === filter ? undefined : display,
      detail: item.detail,
      type: COMPLETION_TYPES[item.kind] ?? "text",
      boost: 99 - Math.round((rank / Math.max(1, sorted.length)) * 198),
    };
    if (item.doc) c.info = () => renderMarkdown(item.doc!);
    const edit = item.edit;
    if (edit) {
      const editFrom = toOffset(doc, edit.range.start.line, edit.range.start.character);
      c.apply = (view, _c, _from, to) => {
        const start = Math.min(editFrom, from);
        view.dispatch({
          changes: { from: start, to, insert: edit.newText },
          selection: { anchor: start + edit.newText.length },
          userEvent: "input.complete",
        });
      };
    } else if (insert !== filter) {
      c.apply = insert;
    }
    return c;
  });
}

async function completionSource(ctx: CompletionContext): Promise<CompletionResult | null> {
  const path = shownPath();
  if (!path || unavailable()) return null;
  const word = ctx.matchBefore(/\$?[\w]*$/);
  const before = ctx.state.sliceDoc(Math.max(0, ctx.pos - 2), ctx.pos);
  const trigger = before.endsWith("->") || before.endsWith("::") || before.endsWith("\\");
  if (!ctx.explicit && !trigger && (!word || word.from === word.to)) return null;
  await lspFlush(path);
  if (ctx.aborted) return null;
  const at = toPosition(ctx.state.doc, ctx.pos);
  let items: LspCompletion[];
  try {
    items = await backend.lspCompletion(path, at.line, at.character);
  } catch {
    return null;
  }
  if (ctx.aborted || !items.length) return null;
  const from = word?.from ?? ctx.pos;
  return {
    from,
    options: toCompletions(items, ctx.state.doc, from, ctx.state.sliceDoc(from, ctx.pos)),
    validFor: /^\$?\w*$/,
  };
}

/* ---------- hover ---------- */

const hover = hoverTooltip(
  async (view, pos) => {
    const path = shownPath();
    if (!path || unavailable()) return null;
    const word = view.state.wordAt(pos);
    if (!word) return null;
    await lspFlush(path);
    const at = toPosition(view.state.doc, pos);
    let md: string;
    try {
      md = await backend.lspHover(path, at.line, at.character);
    } catch {
      return null;
    }
    if (!md.trim()) return null;
    return {
      pos: word.from,
      end: word.to,
      above: true,
      create: () => {
        const dom = document.createElement("div");
        dom.className = "cm-lsp-hover";
        dom.append(renderMarkdown(md));
        return { dom };
      },
    };
  },
  { hoverTime: 350 },
);

/* ---------- navigation ---------- */

function openLocation(loc: LspLocation) {
  if (/^([a-zA-Z]:[\\/]|\/|\\\\)/.test(loc.path)) {
    notify("info", `${loc.path} is outside the open folder.`);
    return;
  }
  void useEditors.getState().open(loc.path, { line: loc.line + 1, col: loc.character + 1 });
}

/** The shown file and the 0-based position of an offset in it (the cursor by default). */
function here(offset?: number) {
  const view = currentView();
  const path = shownPath();
  if (!view || !path) return null;
  const why = unavailable();
  if (why) {
    notify("info", why);
    return null;
  }
  const pos = toPosition(view.state.doc, offset ?? view.state.selection.main.head);
  return { path, view, ...pos };
}

/** The text of a 0-based line of an open file, or of the file on disk. */
async function lineTexts(locs: LspLocation[]): Promise<Map<LspLocation, string>> {
  const files = new Map<string, Promise<string[] | null>>();
  for (const loc of locs.slice(0, 200)) {
    if (files.has(loc.path)) continue;
    const open = docStates.get(loc.path);
    files.set(
      loc.path,
      open
        ? Promise.resolve(open.doc.toString().split("\n"))
        : backend.readFile(loc.path).then(
            (d) => (d.binary || d.tooLarge ? null : d.text.split(/\r?\n/)),
            () => null,
          ),
    );
  }
  const out = new Map<LspLocation, string>();
  for (const loc of locs) {
    const lines = await (files.get(loc.path) ?? Promise.resolve(null));
    out.set(loc, lines?.[loc.line]?.trim() ?? "");
  }
  return out;
}

async function pickLocation(locs: LspLocation[], placeholder: string) {
  const texts = await lineTexts(locs);
  useQuickInput.getState().showPick({
    placeholder,
    items: locs.map((l, i) => ({
      id: String(i),
      label: texts.get(l) || l.path.split("/").pop()!,
      description: `${l.path}:${l.line + 1}`,
    })),
    onPick: (item) => openLocation(locs[Number(item.id)]),
  });
}

export async function goToDefinition(offset?: number) {
  const at = here(offset);
  if (!at) return;
  await lspFlush(at.path);
  let locs: LspLocation[];
  try {
    locs = await backend.lspDefinition(at.path, at.line, at.character);
  } catch (err) {
    notify("warning", `Go to Definition: ${errorText(err)}`);
    return;
  }
  if (!locs.length) {
    const word = at.view.state.wordAt(offset ?? at.view.state.selection.main.head);
    notify("info", word ? `No definition found for '${at.view.state.sliceDoc(word.from, word.to)}'` : "No definition found");
  } else if (locs.length === 1) openLocation(locs[0]);
  else await pickLocation(locs, "Definitions");
}

export async function findReferences() {
  const at = here();
  if (!at) return;
  await lspFlush(at.path);
  let locs: LspLocation[];
  try {
    locs = await backend.lspReferences(at.path, at.line, at.character);
  } catch (err) {
    notify("warning", `Find All References: ${errorText(err)}`);
    return;
  }
  if (!locs.length) notify("info", "No references found");
  else await pickLocation(locs, `${locs.length} reference${locs.length === 1 ? "" : "s"}`);
}

const ctrlClick = EditorView.domEventHandlers({
  mousedown(e, view) {
    const mod = navigator.platform.toLowerCase().startsWith("mac") ? e.metaKey : e.ctrlKey;
    if (!mod || e.button !== 0 || e.altKey || e.shiftKey) return false;
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
    if (pos == null || !view.state.wordAt(pos)) return false;
    e.preventDefault();
    void goToDefinition(pos);
    return true;
  },
});

/** F8 / Shift+F8: moves the cursor to the next or previous problem in the file. */
export function gotoProblem(dir: 1 | -1) {
  const view = currentView();
  if (!view || !shownPath()) return;
  (dir > 0 ? nextDiagnostic : previousDiagnostic)(view);
  view.focus();
}

/** The extensions a PHP document gets. */
export function lspExtensions(): Extension[] {
  return [
    autocompletion({ override: [completionSource], icons: true, defaultKeymap: false }),
    Prec.high(keymap.of(completionKeymap)),
    hover,
    ctrlClick,
  ];
}
