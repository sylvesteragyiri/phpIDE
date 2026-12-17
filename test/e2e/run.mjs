// End-to-end test: launches the phpIDE debug build on a sample project with
// page.js injected (PHPIDE_E2E_SCRIPT), and serves the page's requests for disk
// changes and window captures.
//
//   node test/e2e/run.mjs [path/to/phpide-debug.exe] [--shots <dir>]
//
// Window captures (capture.ps1) are Windows-only; without --shots they are skipped.
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const shotsAt = args.indexOf("--shots");
const out = shotsAt >= 0 ? args.splice(shotsAt, 2)[1] : null;
const exe = path.resolve(
  args[0] ?? path.join(here, "..", "..", "build", "bin", process.platform === "win32" ? "phpide-debug.exe" : "phpide-debug"),
);
if (!fs.existsSync(exe)) {
  console.error(`${exe} not found: build it first with scripts/build.ps1 run (or build.sh run)`);
  process.exit(2);
}
const work = fs.mkdtempSync(path.join(os.tmpdir(), "phpide-e2e-"));
const root = path.join(work, "proj");
const abs = (rel) => path.join(root, ...rel.split("/"));
const put = (rel, text) => {
  fs.mkdirSync(path.dirname(abs(rel)), { recursive: true });
  fs.writeFileSync(abs(rel), text);
};
put("app/Models/Order.php", "<?php\r\n\r\nclass Order\r\n{\r\n}\r\n");
put("app/Http/Controllers/OrderController.php", "<?php\n\nclass OrderController\n{\n}\n");
put("vendor/laravel/OrderVendor.php", "<?php\n");
put("routes/web.php", "<?php\n");
// route:list (the stub below) names these; phpIDE finds their methods through PSR-4
put(
  "app/Http/Controllers/FlightController.php",
  "<?php\n\nnamespace App\\Http\\Controllers;\n\nclass FlightController\n{\n    public function index()\n    {\n    }\n\n    public function show($id)\n    {\n    }\n\n    public function store()\n    {\n    }\n}\n",
);
put("app/Http/Controllers/ShowDashboard.php", "<?php\n\nnamespace App\\Http\\Controllers;\n\nclass ShowDashboard\n{\n    public function __invoke()\n    {\n    }\n}\n");

// A minimal Laravel project: detection reads artisan and composer.json, and a
// stub artisan (run by the local php) answers "list" and "route:list" with real
// Laravel 13 output and pretends to make models.
put("composer.json", '{"require":{"laravel/framework":"^13.0"},"autoload":{"psr-4":{"App\\\\":"app/"}}}\n');
put(".env", "APP_NAME=E2E\nAPP_ENV=local\nLOG_CHANNEL=single\n");
put(".gitignore", "/vendor\n/.e2e\n/list.json\n/routes.json\n");
fs.copyFileSync(path.join(here, "..", "..", "internal", "laravel", "artisan", "testdata", "list-laravel13.json"), abs("list.json"));
fs.copyFileSync(path.join(here, "..", "..", "internal", "laravel", "routes", "testdata", "route-list-laravel13.json"), abs("routes.json"));
put(
  "artisan",
  `<?php
$cmd = $argv[1] ?? '';
if ($cmd === 'list') { readfile(__DIR__ . '/list.json'); exit(0); }
if ($cmd === 'route:list') { readfile(__DIR__ . '/routes.json'); exit(0); }
if ($cmd === 'make:model') {
    $dir = __DIR__ . DIRECTORY_SEPARATOR . 'app' . DIRECTORY_SEPARATOR . 'Models';
    @mkdir($dir, 0777, true);
    $file = $dir . DIRECTORY_SEPARATOR . $argv[2] . '.php';
    file_put_contents($file, "<?php\\n\\nnamespace App\\\\Models;\\n\\nclass {$argv[2]} extends Model\\n{\\n}\\n");
    echo "\\n   INFO  Model [$file] created successfully.\\n\\n";
    exit(0);
}
echo "Command \\"$cmd\\" is not defined.\\n";
exit(1);
`,
);
// Monolog on Windows writes paths with "/"
const slashRoot = root.split(path.sep).join("/");
put(
  "storage/logs/laravel.log",
  `[2026-12-17 10:00:00] local.INFO: Order placed {"order":7} \n` +
    `[2026-12-17 10:00:01] local.ERROR: e2e boom {"exception":"[object] (RuntimeException(code: 0): e2e boom at ${slashRoot}/app/Http/Controllers/OrderController.php:4)\n` +
    `[stacktrace]\n` +
    `#0 ${slashRoot}/vendor/laravel/framework/src/Illuminate/Routing/Controller.php(54): App/Http/Controllers/OrderController->index()\n` +
    `#1 ${slashRoot}/routes/web.php(3): Illuminate/Routing/Controller->callAction()\n` +
    `#2 {main}\n` +
    `"} \n`,
);
fs.mkdirSync(abs(".e2e"));

// A Git repository with one commit and a bare "origin" to publish to. Git sees
// an empty global config and a test identity, never the user's own settings.
const gitConfig = path.join(work, "gitconfig");
fs.writeFileSync(gitConfig, "");
const gitEnv = {
  GIT_CONFIG_GLOBAL: gitConfig,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "phpIDE e2e",
  GIT_AUTHOR_EMAIL: "e2e@example.invalid",
  GIT_COMMITTER_NAME: "phpIDE e2e",
  GIT_COMMITTER_EMAIL: "e2e@example.invalid",
};
const git = (cwd, ...a) => execFileSync("git", a, { cwd, env: { ...process.env, ...gitEnv }, stdio: "pipe" });
fs.mkdirSync(path.join(work, "origin.git"));
git(path.join(work, "origin.git"), "init", "--bare", "-q");
git(root, "init", "-q");
git(root, "symbolic-ref", "HEAD", "refs/heads/main");
git(root, "add", "-A");
git(root, "commit", "-q", "-m", "Sample project");
git(root, "remote", "add", "origin", path.join(work, "origin.git"));

// The Claude panel runs fake-claude.mjs instead of the real CLI.
const fake = path.join(here, "fake-claude.mjs");
const claudePath = path.join(work, process.platform === "win32" ? "fake-claude.cmd" : "fake-claude.sh");
if (process.platform === "win32") fs.writeFileSync(claudePath, `@"${process.execPath}" "${fake}" %*\r\n`);
else fs.writeFileSync(claudePath, `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`, { mode: 0o755 });

// The PHP language server is fake-lsp.mjs, never one installed on this machine.
const fakeLsp = path.join(here, "fake-lsp.mjs");
const lspPath = path.join(work, process.platform === "win32" ? "fake-lsp.cmd" : "fake-lsp.sh");
if (process.platform === "win32") fs.writeFileSync(lspPath, `@"${process.execPath}" "${fakeLsp}" %*\r\n`);
else fs.writeFileSync(lspPath, `#!/bin/sh\nexec "${process.execPath}" "${fakeLsp}" "$@"\n`, { mode: 0o755 });

// PHPIDE_TRUST_FILE keeps the test's "Trust Folder" out of the user's own list;
// CLAUDE_CONFIG_DIR keeps phpIDE's IDE lock file out of the user's ~/.claude.
const env = {
  ...process.env,
  PHPIDE_E2E_SCRIPT: path.join(here, "page.js"),
  PHPIDE_TRUST_FILE: path.join(work, "trust.json"),
  PHPIDE_CLAUDE_PATH: claudePath,
  PHPIDE_PHP_LSP: lspPath,
  CLAUDE_CONFIG_DIR: path.join(work, "claude-config"),
  ...gitEnv,
};
const app = spawn(exe, [root], { env, stdio: "ignore" });
const deadline = Date.now() + 240_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Deletes a finished request; the page reports done when it is gone. On Windows a
 * file the page is reading at that moment cannot be deleted: the next pass retries. */
function remove(p) {
  try {
    fs.rmSync(p);
  } catch (e) {
    if (e.code !== "EPERM" && e.code !== "EBUSY") throw e;
  }
}

let result = null;
const handled = new Set();
while (Date.now() < deadline && !result) {
  for (const f of fs.readdirSync(abs(".e2e")).sort()) {
    const p = path.join(abs(".e2e"), f);
    if (f === "result.json") {
      result = JSON.parse(fs.readFileSync(p, "utf8"));
      continue;
    }
    if (!f.startsWith("ask-")) continue;
    if (handled.has(f)) {
      remove(p);
      continue;
    }
    let req;
    try {
      req = JSON.parse(fs.readFileSync(p, "utf8"));
    } catch {
      continue; // still being written
    }
    handled.add(f);
    if (req.op === "write") put(req.path, req.text);
    else if (req.op === "append") fs.appendFileSync(abs(req.path), req.text);
    else if (req.op === "mkdir") fs.mkdirSync(abs(req.path), { recursive: true });
    else if (req.op === "rm") fs.rmSync(abs(req.path), { recursive: true, force: true });
    else if (req.op === "shot" && out && process.platform === "win32") {
      await sleep(300); // let the UI settle
      fs.mkdirSync(out, { recursive: true });
      execFileSync("powershell.exe", ["-NoProfile", "-File", path.join(here, "capture.ps1"), String(app.pid), path.join(out, req.name)]);
    }
    remove(p);
  }
  await sleep(40);
}

// the page answers the unsaved-changes dialog with "Don't Save" after writing
// its results: the app must then quit by itself
const quitBy = Date.now() + 10_000;
while (app.exitCode === null && Date.now() < quitBy) await sleep(100);
const quitItself = app.exitCode === 0;
if (app.exitCode === null) app.kill();
await sleep(500);
fs.rmSync(work, { recursive: true, force: true });
if (!result) {
  console.log("FAIL  no result within the time limit");
  process.exit(1);
}
result.push({ name: "app quits after Don't Save", ok: quitItself, detail: `exit code ${app.exitCode}` });
for (const r of result) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok || !r.detail ? "" : "  — " + r.detail}`);
const failed = result.filter((r) => !r.ok).length;
console.log(`\n${result.length - failed}/${result.length} passed; app exit code ${app.exitCode}`);
process.exit(failed ? 1 : 0);
