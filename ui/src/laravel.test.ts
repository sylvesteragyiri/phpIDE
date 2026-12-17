import { describe, expect, it, vi } from "vitest";

// The stores load the (mock) backend and localStorage: give them the few
// browser globals they touch. vi.hoisted runs before the imports below.
vi.hoisted(() => {
  const store = new Map<string, string>();
  Object.assign(globalThis, {
    window: globalThis,
    location: { search: "" },
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  });
});
import type { ArtisanCommand } from "./ipc";
import { buildArgs, missingArgs } from "./state/laravel";
import { targetDir, validateName } from "./state/fileops";
import { movedPath } from "./state/editors";
import { usePanel } from "./state/panel";
import { useLayout } from "./state/layout";
import { ask, confirmAction, useDialog } from "./state/dialog";
import { groupCommands, quoteForDisplay } from "./views/laravel/model";
import { chunksFor, levelClass, shortTime } from "./views/logs/model";

const makeModel: ArtisanCommand = {
  name: "make:model",
  namespace: "make",
  description: "Create a new Eloquent model class",
  help: "",
  usage: "",
  arguments: [{ name: "name", required: true, array: false, description: "", default: null }],
  options: [
    { name: "migration", shortcut: "-m", acceptValue: false, valueRequired: false, multiple: false, description: "", default: false },
    { name: "path", shortcut: "", acceptValue: true, valueRequired: true, multiple: false, description: "", default: null },
    { name: "only", shortcut: "", acceptValue: true, valueRequired: true, multiple: true, description: "", default: null },
  ],
};

describe("buildArgs", () => {
  it("orders arguments, then options; skips empty ones", () => {
    expect(buildArgs(makeModel, {})).toEqual(["make:model"]);
    expect(buildArgs(makeModel, { "arg:name": " Flight ", "opt:migration": true, "opt:path": "" })).toEqual(["make:model", "Flight", "--migration"]);
    expect(buildArgs(makeModel, { "arg:name": "A B", "opt:path": "app/X", "opt:only": "a, b" })).toEqual([
      "make:model",
      "A B",
      "--path=app/X",
      "--only=a",
      "--only=b",
    ]);
    expect(buildArgs(makeModel, { "opt:migration": false })).toEqual(["make:model"]);
  });

  it("splits array arguments", () => {
    const cmd = { ...makeModel, arguments: [{ ...makeModel.arguments[0], array: true }] };
    expect(buildArgs(cmd, { "arg:name": "a  b c" })).toEqual(["make:model", "a", "b", "c"]);
  });

  it("reports missing required arguments", () => {
    expect(missingArgs(makeModel, {})).toEqual(["name"]);
    expect(missingArgs(makeModel, { "arg:name": "  " })).toEqual(["name"]);
    expect(missingArgs(makeModel, { "arg:name": "Flight" })).toEqual([]);
  });
});

describe("groupCommands", () => {
  const c = (name: string, description = "") => ({ ...makeModel, name, namespace: name.includes(":") ? name.split(":")[0] : "", description });
  const cmds = [c("make:model", "Create a model"), c("about"), c("migrate:fresh", "Drop all tables"), c("make:controller"), c("inspire")];

  it("puts top-level commands first, then namespaces alphabetically", () => {
    expect(groupCommands(cmds, "").map((g) => [g.namespace, g.commands.map((x) => x.name)])).toEqual([
      ["", ["about", "inspire"]],
      ["make", ["make:model", "make:controller"]],
      ["migrate", ["migrate:fresh"]],
    ]);
  });

  it("filters by every word in name or description", () => {
    expect(groupCommands(cmds, "make model").flatMap((g) => g.commands.map((x) => x.name))).toEqual(["make:model"]);
    expect(groupCommands(cmds, "TABLES").flatMap((g) => g.commands.map((x) => x.name))).toEqual(["migrate:fresh"]);
    expect(groupCommands(cmds, "nothing")).toEqual([]);
  });
});

it("quoteForDisplay", () => {
  expect(quoteForDisplay(["make:model", "Flight", "--path=a b", 'say "hi"', ""])).toBe('make:model Flight "--path=a b" "say \\"hi\\"" ""');
});

describe("logs helpers", () => {
  it("chunksFor covers the window", () => {
    expect(chunksFor(0, 1)).toEqual([0]);
    expect(chunksFor(150, 260)).toEqual([0, 1]);
    expect(chunksFor(400, 400)).toEqual([]);
    expect(chunksFor(399, 401)).toEqual([1, 2]);
  });

  it("levelClass and shortTime", () => {
    expect(["critical", "error", "warning", "notice", "debug", "raw"].map(levelClass)).toEqual([
      "lvl-error",
      "lvl-error",
      "lvl-warning",
      "lvl-info",
      "lvl-debug",
      "lvl-debug",
    ]);
    expect(shortTime("2026-12-17 14:32:07")).toBe("14:32:07");
    expect(shortTime("2026-12-17T14:32:07.123456+00:00")).toBe("14:32:07");
    expect(shortTime("")).toBe("");
  });
});

describe("validateName", () => {
  it.each([
    ["", "must be provided"],
    ["  ", "must be provided"],
    ["a/../b", "not a valid name part"],
    ["/abs", "cannot start or end"],
    ["dir/", "cannot start or end"],
    ["a:b.php", "not allowed"],
    ["con", "reserved"],
    ["nul.txt", "reserved"],
    ["name.", "cannot end with a dot"],
    ["Order.php", "already exists"],
    ["order.PHP", "already exists"], // case-insensitive file systems (Windows, macOS)
    ["ORDER.php", "already exists"],
    ["Http/Kernel.php", null], // into the existing folder Http
    ["Models/User.php", null],
    ["new-file.blade.php", null],
  ])("%j", (value, want) => {
    const got = validateName(value, ["Order.php", "Http"]);
    if (want === null) expect(got).toBeNull();
    else expect(got).toContain(want);
  });

  it("allows a case-only rename of the item itself", () => {
    expect(validateName("order.php", ["order.php", "Other.php"], "order.php")).toBeNull();
    expect(validateName("Order.php", ["order.php"], "order.php")).toBeNull();
    expect(validateName("other.php", ["order.php", "Other.php"], "order.php")).toContain("already exists");
  });

  it("targetDir", () => {
    expect(targetDir(null, false)).toBe("");
    expect(targetDir("app/Models", true)).toBe("app/Models");
    expect(targetDir("app/Models/User.php", false)).toBe("app/Models");
    expect(targetDir("README.md", false)).toBe("");
  });
});

it("movedPath", () => {
  expect(movedPath("app/A.php", "app/A.php", "app/B.php")).toBe("app/B.php");
  expect(movedPath("app/Models/User.php", "app/Models", "app/Domain")).toBe("app/Domain/User.php");
  expect(movedPath("app/ModelsX/User.php", "app/Models", "app/Domain")).toBeNull();
  expect(movedPath("other.php", "app", "src")).toBeNull();
});

describe("panel tabs", () => {
  it("adds runs, closes them and falls back to a neighbour", () => {
    usePanel.setState({ tabs: [{ id: "term-1", kind: "terminal", title: "Terminal" }, { id: "logs", kind: "logs", title: "Laravel Logs" }], active: "term-1" });
    useLayout.setState({ panelVisible: false });
    const id = usePanel.getState().addSession("t7", "make:model");
    expect(usePanel.getState().active).toBe(id);
    expect(useLayout.getState().panelVisible).toBe(true);
    usePanel.getState().setExit(id, 1);
    expect(usePanel.getState().tabs.find((t) => t.id === id)).toMatchObject({ sessionId: "t7", exitCode: 1 });
    usePanel.getState().close("logs"); // the logs tab stays
    usePanel.getState().close(id);
    expect(usePanel.getState().tabs.map((t) => t.id)).toEqual(["term-1", "logs"]);
    expect(usePanel.getState().active).toBe("logs");
    usePanel.getState().showLogs();
    expect(usePanel.getState().active).toBe("logs");
  });
});

describe("dialogs", () => {
  it("resolve with the chosen button, the cancel id, or null", async () => {
    const a = ask({ title: "Q", buttons: [{ id: "yes", label: "Yes" }], cancelId: "no" });
    useDialog.getState().answer("yes");
    expect(await a).toBe("yes");

    const b = ask({ title: "Q", buttons: [{ id: "yes", label: "Yes" }], cancelId: "no" });
    useDialog.getState().answer(null); // Escape
    expect(await b).toBe("no");

    const c = confirmAction("Delete?", { ok: "Delete", danger: true });
    const d = ask({ title: "newer", buttons: [] }); // replaces c, which is cancelled
    expect(await c).toBe(false);
    useDialog.getState().answer(null);
    expect(await d).toBeNull();
    expect(useDialog.getState().current).toBeNull();
  });
});
