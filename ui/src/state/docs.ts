// CodeMirror documents live outside React state so typing never re-renders the app.
// No imports: the editor and the stores both use these maps.
import type { EditorState, Text } from "@codemirror/state";

/** The editor state of each open text tab, once the editor has created it. */
export const docStates = new Map<string, EditorState>();
/** The text as last read from or written to disk, for the dirty check. */
export const savedDocs = new Map<string, Text>();
/** Text loaded from disk that the editor still has to turn into an EditorState. */
export const pendingText = new Map<string, string>();

/** The text of an open document, wherever it currently lives. */
export function currentText(path: string): string | undefined {
  return docStates.get(path)?.doc.toString() ?? pendingText.get(path);
}

export function forgetDoc(path: string) {
  docStates.delete(path);
  savedDocs.delete(path);
  pendingText.delete(path);
}
