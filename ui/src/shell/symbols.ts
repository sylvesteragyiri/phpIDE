import type { LspStatus, LspSymbol } from "../ipc";
import { fuzzyScore } from "./fuzzy";

// Go to Symbol (EDT-009): "@" in quick open lists the file's symbols, "#" the project's.

const GLYPHS: Record<string, string> = {
  class: "C",
  interface: "I",
  struct: "C",
  enum: "E",
  enumMember: "e",
  method: "m",
  constructor: "m",
  function: "ƒ",
  property: "p",
  field: "p",
  constant: "K",
  variable: "$",
  namespace: "N",
  module: "N",
  package: "N",
};

export function symbolGlyph(kind: string): string {
  return GLYPHS[kind] ?? "·";
}

/** Document symbols for a "@" query: all in file order when empty, else the best matches first. */
export function filterSymbols(symbols: LspSymbol[], query: string): LspSymbol[] {
  const q = query.trim();
  if (!q) return symbols;
  return symbols
    .map((s, i) => ({ s, i, score: fuzzyScore(s.name, q) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.s);
}

/** Why symbols cannot be listed, or null when the server can be asked. */
export function symbolsUnavailable(status: LspStatus | null, path: string | null, isPhp: boolean): string | null {
  if (status && !status.trusted) return "Trust this folder to start the PHP language server.";
  if (status && !status.found) return "No PHP language server found. Install Phpactor or Intelephense, or set PHPIDE_PHP_LSP.";
  if (path !== null && !isPhp) return "Symbols are available in PHP files.";
  return null;
}
