import { existsSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import data from "./material.generated.json";
import { fileIconId, folderIconId, loadIconTheme, setIconAssociations, setIconVariant } from "./index";

const iconDir = join(__dirname, "../../../public/icons/material");
const exists = (id: string) => existsSync(join(iconDir, id + ".svg"));

beforeAll(() => loadIconTheme());

describe("file icons", () => {
  it.each([
    ["index.blade.php", "laravel"], // longest extension wins over "php"
    ["artisan", "laravel"],
    ["OrderController.php", "php"],
    ["web.php", "routing"], // phpIDE Laravel addition
    ["composer.json", "php"], // phpIDE Laravel addition
    [".env", "tune"],
    [".env.example", "tune"],
    ["phpunit.xml", "phpunit"],
    ["phpstan.neon", "phpstan"],
    ["vite.config.js", "vite"],
    ["laravel-2026-12-17.log", "log"],
    ["database.sqlite", "database"],
    ["no-extension-at-all", "file"],
  ])("%s → %s", (name, id) => {
    expect(fileIconId(name)).toBe(id);
  });

  it("is case-insensitive", () => {
    expect(fileIconId("WEB.PHP")).toBe(fileIconId("web.php"));
  });

  it("falls back to the language ID", () => {
    expect(fileIconId("unknown-file", "php")).toBe("php");
  });

  it("applies user associations first", () => {
    setIconAssociations({ files: { "*.neon": "settings", "web.php": "php" } });
    expect(fileIconId("phpstan.neon")).toBe("settings");
    expect(fileIconId("web.php")).toBe("php");
    setIconAssociations({});
  });

  it("uses light variants when the UI theme is light", () => {
    const [ext, lightId] = Object.entries(data.light?.fileExtensions ?? {})[0];
    setIconVariant("light");
    expect(fileIconId("x." + ext)).toBe(lightId);
    setIconVariant("dark");
    expect(fileIconId("x." + ext)).not.toBe(lightId);
  });
});

describe("folder icons", () => {
  it.each([
    ["Controllers", false, "folder-controller"],
    ["Controllers", true, "folder-controller-open"],
    ["routes", false, "folder-routes"],
    ["migrations", false, "folder-migrations"],
    ["Http", false, "folder-api"], // phpIDE Laravel addition
    ["some-random-folder", false, "folder"],
    ["some-random-folder", true, "folder-open"],
  ])("%s (expanded=%s) → %s", (name, expanded, id) => {
    expect(folderIconId(name, expanded)).toBe(id);
  });
});

describe("generated data", () => {
  it("only references icons that exist", () => {
    const tables = [data, data.light, data.highContrast].filter(Boolean) as (typeof data)[];
    const missing = new Set<string>();
    for (const t of tables) {
      for (const map of [t.fileNames, t.fileExtensions, t.languageIds, t.folderNames, t.folderExpandedExceptions, t.rootFolderNames, t.rootFolderExpandedExceptions]) {
        for (const id of Object.values(map ?? {}) as string[]) if (!exists(id)) missing.add(id);
      }
      // expanded folders are derived as "<closed>-open" unless listed as exceptions
      for (const [name, id] of Object.entries(t.folderNames ?? {}) as [string, string][]) {
        if (!(name in (t.folderExpandedExceptions ?? {})) && !exists(id + "-open")) missing.add(id + "-open");
      }
    }
    for (const id of [data.file, data.folder, data.folderExpanded, data.rootFolder, data.rootFolderExpanded]) {
      if (!exists(id)) missing.add(id);
    }
    expect([...missing]).toEqual([]);
  });
});
