// Package lsp is the Language Server Protocol client (TOOL-001). It finds a PHP
// language server (TOOL-002: PHPIDE_PHP_LSP, Intelephense, Phpactor on PATH, or
// the bundled phpactor.phar), starts it on demand in trusted folders, keeps it
// in step with the editor's open documents, and turns its answers (completion,
// hover, definition, references, symbols) and diagnostics into small types for
// the UI and for Claude's getDiagnostics.
package lsp
