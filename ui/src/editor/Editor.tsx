import { useEffect, useRef } from "react";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  EditorView,
  crosshairCursor,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit } from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { autoSaveOnEdit, autoSaveOnEditorBlur, docStates, pendingText, savedDocs, useEditors, useLayout } from "../state";
import { lspChanged, lspHandles, lspOpened } from "../state/lsp";
import { applyPendingReveal, attachView, EXTERNAL, setShownPath, shownPath } from "./session";
import { languageFor } from "./languages";
import { gitGutter } from "./gitgutter";
import { editorTheme, syntaxTheme } from "./theme";

const wrapping = new Compartment();

function baseExtensions(language: Extension, wrap: boolean): Extension[] {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    foldGutter({ openText: "▾", closedText: "▸" }),
    gitGutter,
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    // Alt+Click adds a cursor, as in VS Code; Ctrl+Click is go to definition
    EditorView.clickAddsSelectionRange.of((e) => e.altKey),
    indentOnInput(),
    indentUnit.of("    "),
    bracketMatching(),
    rectangularSelection(),
    crosshairCursor(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    search({ top: true }),
    keymap.of([...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, indentWithTab]),
    editorTheme,
    syntaxTheme,
    language,
    wrapping.of(wrap ? EditorView.lineWrapping : []),
  ];
}

/** Returns the stored EditorState for a path, creating it from the loaded text the first time. */
async function stateFor(path: string): Promise<EditorState | null> {
  const existing = docStates.get(path);
  if (existing) return existing;
  const text = pendingText.get(path);
  if (text === undefined) return null;
  const lang = languageFor(path.split("/").pop()!);
  // with the language: bracket closing (@codemirror/autocomplete, which the PHP features share) and those features
  const [ext, brackets, lsp] = await Promise.all([
    lang.load ? lang.load() : [],
    import("./brackets").then((m) => m.brackets),
    lspHandles(path) ? import("./lsp") : null,
  ]);
  if (docStates.has(path)) return docStates.get(path)!; // created meanwhile
  if (!pendingText.has(path)) return null; // closed meanwhile
  let state = EditorState.create({
    doc: pendingText.get(path)!,
    extensions: [baseExtensions(ext, useLayout.getState().wordWrap), brackets, lsp ? lsp.lspExtensions() : []],
  });
  if (lsp) state = lsp.withDiagnostics(state, path);
  pendingText.delete(path);
  docStates.set(path, state);
  savedDocs.set(path, state.doc);
  lspOpened(path, state.doc.toString());
  return state;
}

function reportCursor(state: EditorState) {
  const sel = state.selection.main;
  const line = state.doc.lineAt(sel.head);
  const cursor = { line: line.number, col: sel.head - line.from + 1, selected: Math.abs(sel.to - sel.from) };
  const prev = useEditors.getState().cursor;
  if (prev.line !== cursor.line || prev.col !== cursor.col || prev.selected !== cursor.selected) {
    useEditors.setState({ cursor });
  }
}

/** The single CodeMirror view. Tabs swap EditorStates in and out of it. */
export function Editor({ hidden }: { hidden: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const active = useEditors((s) => s.active);
  const kind = useEditors((s) => s.tabs.find((t) => t.path === s.active)?.kind);
  const wordWrap = useLayout((s) => s.wordWrap);

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      dispatchTransactions(trs, v) {
        v.update(trs);
        const path = shownPath();
        if (!path || !docStates.has(path)) return; // its tab was closed
        docStates.set(path, v.state);
        if (trs.some((tr) => tr.docChanged)) {
          const saved = savedDocs.get(path);
          const doc = v.state.doc;
          const dirty = !saved || saved.length !== doc.length || !saved.eq(doc);
          useEditors.getState().setDirty(path, dirty);
          if (dirty && trs.some((tr) => tr.docChanged && !tr.isUserEvent(EXTERNAL))) autoSaveOnEdit(path);
          lspChanged(path);
        }
        reportCursor(v.state);
      },
    });
    const onBlur = () => {
      const path = shownPath();
      if (path) autoSaveOnEditorBlur(path);
    };
    v.contentDOM.addEventListener("blur", onBlur);
    view.current = v;
    attachView(v);
    return () => {
      v.contentDOM.removeEventListener("blur", onBlur);
      attachView(null);
      v.destroy();
    };
  }, []);

  useEffect(() => {
    const v = view.current;
    if (!v || !active || kind !== "text") {
      setShownPath(null);
      return;
    }
    let cancelled = false;
    void stateFor(active).then((state) => {
      if (cancelled || !state) return;
      setShownPath(active);
      v.setState(state);
      // states created before a word-wrap toggle still carry the old setting
      v.dispatch({ effects: wrapping.reconfigure(useLayout.getState().wordWrap ? EditorView.lineWrapping : []) });
      useEditors.setState({ language: languageFor(active.split("/").pop()!).name });
      reportCursor(state);
      v.focus();
      applyPendingReveal(active);
    });
    return () => {
      cancelled = true;
    };
  }, [active, kind]);

  useEffect(() => {
    view.current?.dispatch({ effects: wrapping.reconfigure(wordWrap ? EditorView.lineWrapping : []) });
  }, [wordWrap]);

  return <div ref={host} className="cm-host" style={{ display: hidden ? "none" : undefined }} />;
}
