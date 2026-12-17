// A stand-in PHP language server for the e2e test. phpIDE runs it through
// PHPIDE_PHP_LSP (fake-lsp.cmd/.sh) instead of Phpactor or Intelephense.
// It speaks LSP on stdio and answers from regexes over the open documents and
// the project's .php files:
//   - a call to missingCall() is an error, a FIXME a warning;
//   - completion offers the document's methods; hover names the class or method;
//   - definition, references and symbols find `class X` / `function x`.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const docs = new Map(); // uri → text
let root = "";

function send(msg) {
  const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...msg }), "utf8");
  process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
  process.stdout.write(body);
}

function phpFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if ([".git", ".e2e", "vendor", "node_modules"].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) phpFiles(p, out);
    else if (e.name.endsWith(".php") && !e.name.endsWith(".blade.php")) out.push(p);
  }
  return out;
}

/** Open documents, then the rest of the project from disk. */
function allTexts() {
  const out = new Map(docs);
  for (const f of phpFiles(root)) {
    const uri = pathToFileURL(f).href;
    if (![...out.keys()].some((u) => sameFile(u, uri))) out.set(uri, fs.readFileSync(f, "utf8"));
  }
  return out;
}
const sameFile = (a, b) => decodeURIComponent(a).toLowerCase() === decodeURIComponent(b).toLowerCase();
const textOf = (uri) => [...docs].find(([u]) => sameFile(u, uri))?.[1] ?? "";

const range = (line, a, b) => ({ start: { line, character: a }, end: { line, character: b } });

function symbolsIn(text) {
  const out = [];
  text.split(/\r?\n/).forEach((l, line) => {
    const m = /\b(class|interface|trait|function)\s+(\w+)/.exec(l);
    if (m) out.push({ name: m[2], kind: m[1] === "function" ? 6 : 5, line, character: m.index + m[0].length - m[2].length });
  });
  return out;
}

function wordAt(text, pos) {
  const l = text.split(/\r?\n/)[pos.line] ?? "";
  let a = pos.character;
  let b = pos.character;
  while (a > 0 && /\w/.test(l[a - 1])) a--;
  while (b < l.length && /\w/.test(l[b])) b++;
  return l.slice(a, b);
}

function publish(uri) {
  const diagnostics = [];
  textOf(uri)
    .split(/\r?\n/)
    .forEach((l, line) => {
      let c = l.indexOf("missingCall(");
      if (c >= 0) diagnostics.push({ range: range(line, c, c + 11), severity: 1, source: "fake-lsp", code: "E1", message: "Call to undefined function missingCall()" });
      c = l.indexOf("FIXME");
      if (c >= 0) diagnostics.push({ range: range(line, c, c + 5), severity: 2, source: "fake-lsp", message: "Unresolved FIXME" });
    });
  send({ method: "textDocument/publishDiagnostics", params: { uri, diagnostics } });
}

function definitions(name) {
  const out = [];
  for (const [uri, text] of allTexts()) {
    for (const s of symbolsIn(text)) if (s.name === name) out.push({ uri, range: range(s.line, s.character, s.character + name.length) });
  }
  return out;
}

function handle(msg) {
  const { id, method, params } = msg;
  const reply = (result) => send({ id, result });
  switch (method) {
    case "initialize":
      root = fileURLToPath(params.rootUri);
      return reply({ capabilities: { textDocumentSync: 1, completionProvider: { triggerCharacters: [">", ":", "$"] }, hoverProvider: true, definitionProvider: true, referencesProvider: true, documentSymbolProvider: true, workspaceSymbolProvider: true }, serverInfo: { name: "fake-lsp" } });
    case "textDocument/didOpen":
      docs.set(params.textDocument.uri, params.textDocument.text);
      return publish(params.textDocument.uri);
    case "textDocument/didChange":
      docs.set(params.textDocument.uri, params.contentChanges.at(-1).text);
      return publish(params.textDocument.uri);
    case "textDocument/didClose":
      docs.delete(params.textDocument.uri);
      return send({ method: "textDocument/publishDiagnostics", params: { uri: params.textDocument.uri, diagnostics: [] } });
    case "textDocument/completion":
      return reply({
        isIncomplete: false,
        items: symbolsIn(textOf(params.textDocument.uri))
          .filter((s) => s.kind === 6)
          .map((s) => ({ label: s.name, kind: 2, detail: `${s.name}(): void`, insertText: s.name, documentation: { kind: "markdown", value: `Calls **${s.name}**.` } })),
      });
    case "textDocument/hover": {
      const name = wordAt(textOf(params.textDocument.uri), params.position);
      const def = name && symbolsIn([...allTexts().values()].join("\n")).find((s) => s.name === name);
      return reply(def ? { contents: { kind: "markdown", value: "```php\n" + (def.kind === 5 ? `class ${name}` : `function ${name}()`) + "\n```\n---\nFrom the e2e language server." } } : null);
    }
    case "textDocument/definition":
      return reply(definitions(wordAt(textOf(params.textDocument.uri), params.position)));
    case "textDocument/references": {
      const name = wordAt(textOf(params.textDocument.uri), params.position);
      const out = [];
      if (name) {
        for (const [uri, text] of allTexts()) {
          text.split(/\r?\n/).forEach((l, line) => {
            for (const m of l.matchAll(new RegExp(`\\b${name}\\b`, "g"))) out.push({ uri, range: range(line, m.index, m.index + name.length) });
          });
        }
      }
      return reply(out);
    }
    case "textDocument/documentSymbol": {
      const syms = symbolsIn(textOf(params.textDocument.uri));
      const cls = syms.find((s) => s.kind === 5);
      const sym = (s) => ({ name: s.name, kind: s.kind, range: range(s.line, 0, 999), selectionRange: range(s.line, s.character, s.character + s.name.length) });
      return reply(cls ? [{ ...sym(cls), children: syms.filter((s) => s !== cls).map(sym) }] : syms.map(sym));
    }
    case "workspace/symbol": {
      const q = String(params.query).toLowerCase();
      const out = [];
      for (const [uri, text] of allTexts()) {
        for (const s of symbolsIn(text)) {
          if (s.name.toLowerCase().includes(q)) out.push({ name: s.name, kind: s.kind, location: { uri, range: range(s.line, s.character, s.character + s.name.length) } });
        }
      }
      return reply(out);
    }
    case "shutdown":
      return reply(null);
    case "exit":
      process.exit(0);
  }
  if (id !== undefined && method) send({ id, error: { code: -32601, message: `method not found: ${method}` } });
}

let buf = Buffer.alloc(0);
process.stdin.on("data", (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  for (;;) {
    const end = buf.indexOf("\r\n\r\n");
    if (end < 0) return;
    const len = Number(/Content-Length:\s*(\d+)/i.exec(buf.subarray(0, end).toString())?.[1]);
    if (buf.length < end + 4 + len) return;
    const msg = JSON.parse(buf.subarray(end + 4, end + 4 + len).toString("utf8"));
    buf = buf.subarray(end + 4 + len);
    if (msg.method) handle(msg);
  }
});
process.stdin.on("end", () => process.exit(0));
