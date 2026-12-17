// Bracket and quote closing, loaded with a document's language so that
// @codemirror/autocomplete (shared with the PHP completion UI) is not in the
// startup chunk. Prec.high keeps Backspace-in-a-pair ahead of the default keymap,
// as it was when this sat at the front of the editor's keymap.
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { Prec } from "@codemirror/state";
import { keymap } from "@codemirror/view";

export const brackets = [closeBrackets(), Prec.high(keymap.of(closeBracketsKeymap))];
