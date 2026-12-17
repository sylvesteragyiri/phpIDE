import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

export const editorTheme = EditorView.theme(
  {
    "&": { height: "100%", color: "var(--text)", backgroundColor: "var(--bg)" },
    "&.cm-focused": { outline: "none" },
    // no ligatures, like VS Code's default: "=>" and "->" stay as typed
    ".cm-scroller": { fontFamily: "var(--mono)", fontSize: "14px", lineHeight: "21px", fontVariantLigatures: "none" },
    ".cm-content": { caretColor: "var(--text)", padding: "6px 0" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--text)", borderLeftWidth: "2px" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
      { backgroundColor: "#2f3a4f" },
    ".cm-activeLine": { backgroundColor: "rgba(255,255,255,.035)" },
    ".cm-gutters": { backgroundColor: "var(--bg)", color: "var(--dim)", border: "none" },
    ".cm-lineNumbers .cm-gutterElement": { padding: "0 12px 0 16px", minWidth: "48px" },
    ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--text)" },
    ".cm-foldGutter .cm-gutterElement": { color: "var(--dim)", padding: "0 4px" },
    ".cm-foldPlaceholder": { backgroundColor: "var(--raised)", border: "1px solid var(--border)", color: "var(--muted)" },
    ".cm-matchingBracket, &.cm-focused .cm-matchingBracket": { backgroundColor: "rgba(255,255,255,.1)", outline: "1px solid #4a5160" },
    // PHP's "<?php" and HTML tags read as unmatched "<"; flagging them is noise
    ".cm-nonmatchingBracket, &.cm-focused .cm-nonmatchingBracket": { backgroundColor: "transparent", color: "inherit" },
    ".cm-selectionMatch": { backgroundColor: "rgba(108,182,255,.14)" },
    ".cm-searchMatch": { backgroundColor: "rgba(242,204,96,.22)", outline: "1px solid rgba(242,204,96,.5)" },
    ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "rgba(255,107,91,.35)" },
    ".cm-panels": { backgroundColor: "var(--side)", color: "var(--text)", borderColor: "var(--border)" },
    ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--border)" },
    ".cm-panel.cm-search": { padding: "6px 10px", fontFamily: "var(--ui)", fontSize: "12px" },
    ".cm-panel.cm-search input, .cm-panel.cm-search button": { fontFamily: "var(--ui)", fontSize: "12px" },
    ".cm-textfield": { backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)", borderRadius: "4px" },
    ".cm-button": { backgroundImage: "none", backgroundColor: "var(--raised)", border: "1px solid var(--border)", color: "var(--text)", borderRadius: "4px" },
    ".cm-tooltip": { backgroundColor: "#1e2128", border: "1px solid #3a404c", color: "var(--text)" },
  },
  { dark: true },
);

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword, t.modifier], color: "#c79bff" },
  { tag: [t.self, t.atom, t.bool, t.null, t.number], color: "#f78c6c" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "#c3e88d" },
  { tag: t.escape, color: "#89ddff" },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: "#697080", fontStyle: "italic" },
  { tag: [t.typeName, t.className, t.namespace, t.definition(t.typeName)], color: "#ffcb6b" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName))], color: "#82aaff" },
  { tag: [t.variableName, t.special(t.variableName)], color: "#f07178" },
  { tag: [t.propertyName], color: "#d2d6de" },
  { tag: [t.operator, t.punctuation, t.separator, t.bracket], color: "#89ddff" },
  { tag: [t.tagName], color: "#f07178" },
  { tag: [t.attributeName], color: "#c79bff" },
  { tag: [t.heading], color: "#82aaff", fontWeight: "bold" },
  { tag: [t.link, t.url], color: "#6cb6ff", textDecoration: "underline" },
  { tag: [t.emphasis], fontStyle: "italic" },
  { tag: [t.strong], fontWeight: "bold" },
  { tag: [t.meta, t.processingInstruction], color: "#8a919e" },
  { tag: t.invalid, color: "#ff6b6b" },
]);

export const syntaxTheme = syntaxHighlighting(highlight);
