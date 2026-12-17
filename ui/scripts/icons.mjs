// Generates the file icon data used by phpIDE from Material Icon Theme
// (https://github.com/material-extensions/vscode-material-icon-theme, MIT).
//
// Outputs (both git-ignored, regenerated on `npm run dev` / `npm run build`):
//   public/icons/material/*.svg            icon files, served by the Wails asset server
//   src/theme/icons/material.generated.json compact lookup tables for the resolver
//
// Skips work when the installed theme version and the Laravel associations are unchanged.

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { generateManifest } = require("material-icon-theme");
const themePkgPath = require.resolve("material-icon-theme/package.json");
const themeDir = path.dirname(themePkgPath);
const themeVersion = JSON.parse(fs.readFileSync(themePkgPath, "utf8")).version;

const uiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const assocPath = path.join(uiDir, "scripts", "laravel-icon-associations.json");
const outIcons = path.join(uiDir, "public", "icons", "material");
const outData = path.join(uiDir, "src", "theme", "icons", "material.generated.json");
const stampPath = path.join(uiDir, "node_modules", ".cache", "phpide-icons.stamp");

const assoc = JSON.parse(fs.readFileSync(assocPath, "utf8"));
const stamp = `${themeVersion}:${fs.statSync(assocPath).mtimeMs}`;
if (!process.argv.includes("--force") && fs.existsSync(outData) && fs.existsSync(stampPath) &&
    fs.readFileSync(stampPath, "utf8") === stamp) {
  console.log(`icons: up to date (material-icon-theme ${themeVersion})`);
  process.exit(0);
}

const man = generateManifest({ activeIconPacks: [] });
const iconIds = new Set(Object.keys(man.iconDefinitions));
const lower = (obj = {}) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k.toLowerCase(), v]));

// Expanded folder icons are almost always "<closed>-open"; store only the exceptions.
function expandedExceptions(closed = {}, expanded = {}) {
  const out = {};
  for (const [name, id] of Object.entries(lower(expanded))) {
    if (closed[name] === undefined || `${closed[name]}-open` !== id) out[name] = id;
  }
  return out;
}

function compact(section) {
  if (!section) return undefined;
  const folderNames = lower(section.folderNames);
  const rootFolderNames = lower(section.rootFolderNames);
  return {
    fileNames: lower(section.fileNames),
    fileExtensions: lower(section.fileExtensions),
    languageIds: section.languageIds ?? {},
    folderNames,
    folderExpandedExceptions: expandedExceptions(folderNames, section.folderNamesExpanded),
    rootFolderNames,
    rootFolderExpandedExceptions: expandedExceptions(rootFolderNames, section.rootFolderNamesExpanded),
  };
}

const base = compact(man);

// Laravel additions: only for names the theme does not map, only with icons that exist.
const applied = [];
for (const [kind, table] of [["folders", base.folderNames], ["files", base.fileNames]]) {
  for (const [name, candidates] of Object.entries(assoc[kind] ?? {})) {
    const key = name.toLowerCase();
    if (table[key]) continue;
    const id = candidates.find((c) => iconIds.has(c) && (kind === "files" || iconIds.has(`${c}-open`)));
    if (id) {
      table[key] = id;
      applied.push(`${name}→${id}`);
    }
  }
}

const data = {
  version: themeVersion,
  file: man.file,
  folder: man.folder,
  folderExpanded: man.folderExpanded,
  rootFolder: man.rootFolder,
  rootFolderExpanded: man.rootFolderExpanded,
  ...base,
  light: compact(man.light),
  highContrast: compact(man.highContrast),
};

fs.rmSync(outIcons, { recursive: true, force: true });
fs.mkdirSync(outIcons, { recursive: true });
let copied = 0;
for (const [id, def] of Object.entries(man.iconDefinitions)) {
  const src = path.resolve(themeDir, "dist", def.iconPath); // iconPath is relative to dist/
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(outIcons, `${id}.svg`));
    copied++;
  }
}
fs.mkdirSync(path.dirname(outData), { recursive: true });
fs.writeFileSync(outData, JSON.stringify(data));
fs.mkdirSync(path.dirname(stampPath), { recursive: true });
fs.writeFileSync(stampPath, stamp);

console.log(`icons: material-icon-theme ${themeVersion}, ${copied} icons, ` +
  `${(fs.statSync(outData).size / 1024).toFixed(0)} KB lookup data`);
console.log(`icons: Laravel additions: ${applied.join(", ") || "none"}`);
