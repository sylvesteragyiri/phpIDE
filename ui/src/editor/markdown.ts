// A small markdown subset for language server hovers and completion docs:
// fenced code, paragraphs, "---" rules, lists, `code`, **bold**, *italic* and
// [links](…) shown as their text. Text is only ever set with textContent, so
// whatever a server sends cannot inject HTML.

export type Block =
  | { kind: "code"; lang: string; text: string }
  | { kind: "para"; text: string }
  | { kind: "rule" }
  | { kind: "list"; items: string[] };

export type Span = { kind: "text" | "code" | "bold" | "italic"; text: string };

export function parseBlocks(md: string): Block[] {
  const blocks: Block[] = [];
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];
  let list: string[] | null = null;
  const flush = () => {
    if (para.length) blocks.push({ kind: "para", text: para.join(" ").trim() });
    para = [];
    if (list) blocks.push({ kind: "list", items: list });
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = /^\s*(```|~~~)\s*([\w+-]*)/.exec(line);
    if (fence) {
      flush();
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i].trimStart().startsWith(fence[1]); i++) code.push(lines[i]);
      blocks.push({ kind: "code", lang: fence[2], text: code.join("\n") });
      continue;
    }
    if (/^\s*(-{3,}|_{3,}|\*{3,})\s*$/.test(line)) {
      flush();
      blocks.push({ kind: "rule" });
      continue;
    }
    const item = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (item) {
      if (para.length) {
        blocks.push({ kind: "para", text: para.join(" ").trim() });
        para = [];
      }
      (list ??= []).push(item[1]);
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    if (list) {
      blocks.push({ kind: "list", items: list });
      list = null;
    }
    para.push(line.trim());
  }
  flush();
  return blocks.filter((b) => b.kind !== "para" || b.text);
}

/** Inline spans; markdown escapes (\_ \* …) become the plain character. */
export function parseSpans(text: string): Span[] {
  const out: Span[] = [];
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|_([^_\s][^_]*)_|\[([^\]]*)\]\([^)]*\)/g;
  let last = 0;
  const plain = (s: string) => s && out.push({ kind: "text", text: s.replace(/\\([\\`*_{}[\]()#+\-.!|<>$])/g, "$1") });
  for (let m = re.exec(text); m; m = re.exec(text)) {
    plain(text.slice(last, m.index));
    if (m[1] !== undefined) out.push({ kind: "code", text: m[1] });
    else if (m[2] !== undefined || m[3] !== undefined) out.push({ kind: "bold", text: m[2] ?? m[3] });
    else if (m[4] !== undefined || m[5] !== undefined) out.push({ kind: "italic", text: m[4] ?? m[5] });
    else plain(m[6]);
    last = m.index + m[0].length;
  }
  plain(text.slice(last));
  return out;
}

function spans(parent: HTMLElement, text: string) {
  for (const s of parseSpans(text)) {
    if (s.kind === "text") {
      parent.append(document.createTextNode(s.text));
      continue;
    }
    const el = document.createElement(s.kind === "code" ? "code" : s.kind === "bold" ? "strong" : "em");
    el.textContent = s.text;
    parent.append(el);
  }
}

export function renderMarkdown(md: string): HTMLElement {
  const root = document.createElement("div");
  root.className = "md";
  for (const b of parseBlocks(md)) {
    if (b.kind === "code") {
      const pre = document.createElement("pre");
      pre.textContent = b.text;
      root.append(pre);
    } else if (b.kind === "rule") {
      root.append(document.createElement("hr"));
    } else if (b.kind === "list") {
      const ul = document.createElement("ul");
      for (const item of b.items) {
        const li = document.createElement("li");
        spans(li, item);
        ul.append(li);
      }
      root.append(ul);
    } else {
      const p = document.createElement("p");
      spans(p, b.text);
      root.append(p);
    }
  }
  return root;
}
