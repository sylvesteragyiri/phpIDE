// Language support per file name. Each language package is a separate chunk,
// loaded the first time a file of that type is opened.
import type { Extension } from "@codemirror/state";

export type Language = { name: string; load?: () => Promise<Extension> };

const cache = new Map<string, Promise<Extension>>();
const lazy = (key: string, loader: () => Promise<Extension>) => () => {
  if (!cache.has(key)) cache.set(key, loader());
  return cache.get(key)!;
};

const php = lazy("php", () => import("@codemirror/lang-php").then((m) => m.php()));
const js = lazy("js", () => import("@codemirror/lang-javascript").then((m) => m.javascript({ jsx: true })));
const ts = lazy("ts", () => import("@codemirror/lang-javascript").then((m) => m.javascript({ jsx: true, typescript: true })));
const css = lazy("css", () => import("@codemirror/lang-css").then((m) => m.css()));
const html = lazy("html", () => import("@codemirror/lang-html").then((m) => m.html()));
const json = lazy("json", () => import("@codemirror/lang-json").then((m) => m.json()));
const md = lazy("md", () => import("@codemirror/lang-markdown").then((m) => m.markdown()));
const sql = lazy("sql", () => import("@codemirror/lang-sql").then((m) => m.sql()));
const xml = lazy("xml", () => import("@codemirror/lang-xml").then((m) => m.xml()));
const yaml = lazy("yaml", () => import("@codemirror/lang-yaml").then((m) => m.yaml()));

const BY_NAME: Record<string, Language> = {
  artisan: { name: "PHP", load: php },
  "composer.lock": { name: "JSON", load: json },
  dockerfile: { name: "Dockerfile" },
  makefile: { name: "Makefile" },
};

const BY_EXT: Record<string, Language> = {
  php: { name: "PHP", load: php },
  phtml: { name: "PHP", load: php },
  // Blade gets its own grammar later in Phase 0 (EDT-002); PHP + HTML covers most of it.
  "blade.php": { name: "Blade", load: php },
  js: { name: "JavaScript", load: js },
  mjs: { name: "JavaScript", load: js },
  cjs: { name: "JavaScript", load: js },
  jsx: { name: "JavaScript JSX", load: js },
  ts: { name: "TypeScript", load: ts },
  mts: { name: "TypeScript", load: ts },
  tsx: { name: "TypeScript JSX", load: ts },
  vue: { name: "Vue", load: html },
  css: { name: "CSS", load: css },
  html: { name: "HTML", load: html },
  htm: { name: "HTML", load: html },
  json: { name: "JSON", load: json },
  md: { name: "Markdown", load: md },
  sql: { name: "SQL", load: sql },
  xml: { name: "XML", load: xml },
  svg: { name: "XML", load: xml },
  "xml.dist": { name: "XML", load: xml },
  yml: { name: "YAML", load: yaml },
  yaml: { name: "YAML", load: yaml },
  neon: { name: "NEON", load: yaml },
  env: { name: "Dotenv" },
  log: { name: "Log" },
};

/** Language for a file name: exact name first, then the longest extension (".blade.php" before ".php"). */
export function languageFor(fileName: string): Language {
  const lower = fileName.toLowerCase();
  if (BY_NAME[lower]) return BY_NAME[lower];
  if (lower.startsWith(".env")) return { name: "Dotenv" };
  for (let i = lower.indexOf("."); i !== -1; i = lower.indexOf(".", i + 1)) {
    const lang = BY_EXT[lower.slice(i + 1)];
    if (lang) return lang;
  }
  return { name: "Plain Text" };
}
