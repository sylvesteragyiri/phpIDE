// In-memory backend used when the UI runs in a plain browser (npm run dev without Wails).
// Provides a small Laravel project and an echo terminal.

import type {
  ArtisanCommand,
  Backend,
  Document,
  Entry,
  FolderInfo,
  LaravelState,
  LogDetail,
  LogPage,
  LogRow,
  QuickOpenMatch,
  FileMatches,
  TextQuery,
  Route,
  GitFile,
  GitState,
  ClaudeDiff,
  ClaudeStatus,
  LspDiagnostic,
  LspSymbol,
} from "./backend";

const ORDER_CONTROLLER = `<?php

namespace App\\Http\\Controllers;

use App\\Models\\Order;
use Illuminate\\Http\\Request;

class OrderController extends Controller
{
    public function index(Request $request)
    {
        $orders = Order::query()
            ->with('customer', 'items.product')
            ->where('status', $request->status)
            ->latest()
            ->paginate(25);

        return view('orders.index', compact('orders'));
    }

    public function show(Order $order)
    {
        return view('orders.show', [
            'order' => $order->load('items'),
        ]);
    }
}
`;

const ORDER_MODEL = `<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\BelongsTo;
use Illuminate\\Database\\Eloquent\\Relations\\HasMany;

class Order extends Model
{
    protected $fillable = ['store_id', 'customer_id', 'status', 'total_cents'];

    protected function casts(): array
    {
        return ['status' => OrderStatus::class, 'shipped_at' => 'datetime'];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(OrderItem::class);
    }
}
`;

const FILES: Record<string, string | null> = {
  "app/Http/Controllers/Controller.php": "<?php\n\nnamespace App\\Http\\Controllers;\n\nabstract class Controller\n{\n}\n",
  "app/Http/Controllers/OrderController.php": ORDER_CONTROLLER,
  "app/Models/Order.php": ORDER_MODEL,
  "app/Models/User.php": "<?php\n\nnamespace App\\Models;\n\nuse Illuminate\\Foundation\\Auth\\User as Authenticatable;\n\nclass User extends Authenticatable\n{\n}\n",
  "app/Providers/AppServiceProvider.php": "<?php\n\nnamespace App\\Providers;\n\nuse Illuminate\\Support\\ServiceProvider;\n\nclass AppServiceProvider extends ServiceProvider\n{\n    public function register(): void\n    {\n    }\n}\n",
  "bootstrap/app.php": "<?php\n\nreturn Application::configure(basePath: dirname(__DIR__))->create();\n",
  "config/app.php": "<?php\n\nreturn [\n    'name' => env('APP_NAME', 'Laravel'),\n    'env' => env('APP_ENV', 'production'),\n];\n",
  "database/migrations/2026_12_01_000000_create_orders_table.php": "<?php\n\nuse Illuminate\\Database\\Migrations\\Migration;\nuse Illuminate\\Database\\Schema\\Blueprint;\nuse Illuminate\\Support\\Facades\\Schema;\n\nreturn new class extends Migration\n{\n    public function up(): void\n    {\n        Schema::create('orders', function (Blueprint $table) {\n            $table->id();\n            $table->string('status', 32)->default('pending')->index();\n            $table->timestamps();\n        });\n    }\n};\n",
  "public/favicon.ico": null,
  "resources/views/orders/index.blade.php": "@extends('layouts.app')\n\n@section('content')\n    <h1>Orders</h1>\n    @foreach ($orders as $order)\n        <a href=\"{{ route('orders.show', $order) }}\">{{ $order->number }}</a>\n    @endforeach\n@endsection\n",
  "routes/web.php": "<?php\n\nuse App\\Http\\Controllers\\OrderController;\nuse Illuminate\\Support\\Facades\\Route;\n\nRoute::get('/orders', [OrderController::class, 'index'])->name('orders.index');\nRoute::get('/orders/{order}', [OrderController::class, 'show'])->name('orders.show');\n",
  "storage/logs/laravel.log": "[2026-12-17 14:32:07] local.ERROR: SQLSTATE[42703]: Undefined column {\"exception\":\"...\"}\n",
  "storage/logs/worker.log": "",
  "tests/Feature/OrderTest.php": "<?php\n\ntest('orders page loads', function () {\n    $this->get('/orders')->assertOk();\n});\n",
  ".env": "APP_NAME=Shop\nAPP_ENV=local\nDB_CONNECTION=pgsql\nDB_HOST=pgsql\n",
  ".gitignore": "/vendor\n/node_modules\n.env\n",
  "artisan": "#!/usr/bin/env php\n<?php\n\n// Laravel artisan entry point\n",
  "composer.json": '{\n    "name": "acme/shop",\n    "require": {\n        "php": "^8.3",\n        "laravel/framework": "^12.0"\n    }\n}\n',
  "package.json": '{\n    "private": true,\n    "scripts": { "dev": "vite", "build": "vite build" }\n}\n',
  "phpunit.xml": '<?xml version="1.0" encoding="UTF-8"?>\n<phpunit colors="true">\n</phpunit>\n',
  "README.md": "# Shop\n\nA sample Laravel application.\n",
  "vite.config.js": "import { defineConfig } from 'vite';\n\nexport default defineConfig({});\n",
};

const FOLDER: FolderInfo = { root: "/home/dev/shop-api", name: "shop-api", trusted: true };

function listing(dir: string): Entry[] {
  const prefix = dir ? dir + "/" : "";
  const seen = new Map<string, Entry>();
  for (const path of Object.keys(FILES)) {
    if (!path.startsWith(prefix)) continue;
    const rest = path.slice(prefix.length);
    const name = rest.split("/")[0];
    const isDir = rest.includes("/");
    if (!seen.has(name)) seen.set(name, { name, path: prefix + name, isDir });
  }
  return [...seen.values()].sort((a, b) =>
    a.isDir !== b.isDir ? (a.isDir ? -1 : 1) : a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
  );
}

const modTimes: Record<string, number> = {};

/** Subsequence match, preferring the file name; enough for the preview. */
function mockMatch(path: string, q: string): (QuickOpenMatch & { score: number }) | null {
  if (!q) return null;
  const lower = path.toLowerCase();
  const nameStart = lower.lastIndexOf("/") + 1;
  for (const [from, bonus] of [[nameStart, 1000], [0, 0]] as const) {
    const positions: number[] = [];
    let j = from;
    for (const ch of q) {
      const i = lower.indexOf(ch, j);
      if (i < 0) break;
      positions.push(i);
      j = i + 1;
    }
    if (positions.length === q.length) {
      const gaps = positions[positions.length - 1] - positions[0] - positions.length;
      return { path, positions, score: bonus - gaps };
    }
  }
  return null;
}

const arg = (name: string, required: boolean, description: string) => ({ name, required, array: false, description, default: null });
const flag = (name: string, shortcut: string, description: string) => ({
  name,
  shortcut,
  acceptValue: false,
  valueRequired: false,
  multiple: false,
  description,
  default: false,
});
const valueOpt = (name: string, description: string) => ({ ...flag(name, "", description), acceptValue: true, valueRequired: true, default: null });
const cmd = (name: string, description: string, args = [] as ArtisanCommand["arguments"], options = [] as ArtisanCommand["options"]): ArtisanCommand => ({
  name,
  namespace: name.includes(":") ? name.split(":")[0] : "",
  description,
  help: "",
  usage: `${name} ${args.map((a) => `<${a.name}>`).join(" ")}`,
  arguments: args,
  options,
});

const COMMANDS: ArtisanCommand[] = [
  cmd("about", "Display basic information about your application", [], [valueOpt("only", "The section to display"), flag("json", "", "Output the information as JSON")]),
  cmd("inspire", "Display an inspiring quote"),
  cmd("cache:clear", "Flush the application cache", [arg("store", false, "The name of the store you would like to clear")]),
  cmd("config:cache", "Create a cache file for faster configuration loading"),
  cmd("make:controller", "Create a new controller class", [arg("name", true, "The name of the class")], [
    flag("resource", "-r", "Generate a resource controller class"),
    flag("api", "", "Exclude the create and edit methods from the controller"),
    valueOpt("model", "Generate a resource controller for the given model"),
  ]),
  cmd("make:model", "Create a new Eloquent model class", [arg("name", true, "The name of the model")], [
    flag("migration", "-m", "Create a new migration file for the model"),
    flag("factory", "-f", "Create a new factory for the model"),
    flag("seed", "-s", "Create a new seeder for the model"),
    flag("controller", "-c", "Create a new controller for the model"),
  ]),
  cmd("migrate", "Run the database migrations", [], [flag("seed", "", "Indicates if the seed task should be re-run"), flag("pretend", "", "Dump the SQL queries that would be run")]),
  cmd("migrate:fresh", "Drop all tables and re-run all migrations", [], [flag("seed", "", "Indicates if the seed task should be re-run")]),
  cmd("migrate:status", "Show the status of each migration"),
  cmd("queue:work", "Start processing jobs on the queue as a daemon", [arg("connection", false, "The name of the queue connection to work")], [valueOpt("queue", "The names of the queues to work")]),
  cmd("route:list", "List all registered routes", [], [valueOpt("method", "Filter the routes by method"), valueOpt("path", "Only show routes matching the given path pattern")]),
];

const LEVELS = ["info", "debug", "warning", "info", "error", "info", "notice", "info"];
const MOCK_LOGS: LogDetail[] = Array.from({ length: 240 }, (_, i) => {
  const level = LEVELS[i % LEVELS.length];
  const time = `2026-12-17 14:${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}`;
  const base = { id: i, time, channel: "local", level, raw: false, context: "", details: "", frames: [] as LogDetail["frames"] };
  if (level === "error") {
    return {
      ...base,
      message: 'SQLSTATE[42703]: Undefined column: 7 ERROR:  column "statuss" does not exist',
      details:
        '{"exception":"[object] (Illuminate\\Database\\QueryException(code: 42703): SQLSTATE[42703] at /var/www/html/vendor/laravel/framework/src/Illuminate/Database/Connection.php:838)\n[stacktrace]\n#0 /var/www/html/vendor/laravel/framework/src/Illuminate/Database/Connection.php(794): runQueryCallback()\n#1 /var/www/html/app/Http/Controllers/OrderController.php(16): Illuminate\\Database\\Eloquent\\Builder->paginate(25)\n#2 {main}\n"}',
      frames: [
        { index: -1, file: "/var/www/html/vendor/laravel/framework/src/Illuminate/Database/Connection.php", line: 838, call: "thrown", path: "vendor/laravel/framework/src/Illuminate/Database/Connection.php", vendor: true },
        { index: 0, file: "/var/www/html/vendor/laravel/framework/src/Illuminate/Database/Connection.php", line: 794, call: "runQueryCallback()", path: "vendor/laravel/framework/src/Illuminate/Database/Connection.php", vendor: true },
        { index: 1, file: "/var/www/html/app/Http/Controllers/OrderController.php", line: 16, call: "Illuminate\\Database\\Eloquent\\Builder->paginate(25)", path: "app/Http/Controllers/OrderController.php", vendor: false },
        { index: 2, file: "", line: 0, call: "{main}", path: "", vendor: false },
      ],
    };
  }
  if (level === "warning") return { ...base, message: "Slow query detected", context: '{\n  "ms": 1240,\n  "sql": "select * from orders"\n}' };
  return { ...base, message: level === "debug" ? `Cache miss for orders.page.${i}` : `Order ${1000 + i} placed` };
});

function mockLogPage(levels: string[], text: string, offset: number, limit: number, cleared: number): LogPage {
  const t = text.trim().toLowerCase();
  const kept = MOCK_LOGS.filter((e) => e.id >= cleared);
  const counts: Record<string, number> = {};
  for (const e of kept) counts[e.level] = (counts[e.level] ?? 0) + 1;
  const matching = kept.filter(
    (e) => (levels.length === 0 || levels.includes(e.level)) && (!t || (e.message + e.context + e.details).toLowerCase().includes(t)),
  );
  const rows: LogRow[] = matching.slice(offset, offset + limit).map((e) => ({
    id: e.id,
    time: e.time,
    level: e.level,
    channel: e.channel,
    message: e.message,
    multi: !!(e.details || e.context),
  }));
  return { rows, matches: matching.length, total: kept.length, dropped: 0, counts };
}

/** A browser-side stand-in for the Go text search (no globs). */
function mockRegExp(q: TextQuery): RegExp {
  let p = q.regex ? q.pattern : q.pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (q.wholeWord) p = `\\b(?:${p})\\b`;
  return new RegExp(p, q.caseSensitive ? "g" : "gi");
}
function mockTextSearch(q: TextQuery): FileMatches[] {
  const re = mockRegExp(q);
  const out: FileMatches[] = [];
  for (const [path, text] of Object.entries(FILES)) {
    if (text === null) continue;
    const matches = text.split("\n").flatMap((line, i) => {
      const ranges = [...line.matchAll(re)].map((m) => [m.index, m.index + m[0].length] as [number, number]);
      return ranges.length ? [{ line: i + 1, col: ranges[0][0] + 1, text: line, ranges }] : [];
    });
    if (matches.length) out.push({ path, matches });
  }
  return out;
}

/** A tiny in-memory repository over FILES: head and index are snapshots. */
function createMockGit(files: Record<string, string | null>) {
  const head: Record<string, string | null> = { ...files };
  // a modified controller and an unstaged new file, to have something to show
  head["app/Http/Controllers/OrderController.php"] = (files["app/Http/Controllers/OrderController.php"] ?? "").replace("->latest()\n", "");
  delete head["tests/Feature/OrderTest.php"];
  const index: Record<string, string | null> = { ...head };
  const letter = (a: string | null | undefined, b: string | null | undefined) =>
    a === b ? "." : a === undefined || a === null ? "A" : b === undefined || b === null ? "D" : "M";
  const status = (): GitState => {
    const all = new Set([...Object.keys(files), ...Object.keys(head), ...Object.keys(index)].filter((p) => !p.endsWith("/") && files[p] !== null));
    const out: GitFile[] = [];
    for (const p of [...all].sort()) {
      const tracked = p in index || p in head;
      if (!tracked) {
        out.push({ path: p, index: "?", work: "?", conflict: false });
        continue;
      }
      const x = letter(head[p], index[p]);
      const y = letter(index[p], files[p]);
      if (x !== "." || y !== ".") out.push({ path: p, index: x, work: y, conflict: false });
    }
    return {
      available: true,
      trusted: true,
      busy: false,
      error: "",
      status: { isRepo: true, branch: "main", commit: "3f2a9c1", upstream: "origin/main", ahead: 1, behind: 0, files: out, merging: false },
    };
  };
  return { head, index, status };
}

const ROUTES: Route[] = [
  { method: "GET|HEAD", uri: "/", name: "", action: "Closure", middleware: ["web"], domain: "", file: "routes/web.php", line: 5 },
  { method: "GET|HEAD", uri: "orders", name: "orders.index", action: "App\\Http\\Controllers\\OrderController@index", middleware: ["web", "auth"], domain: "", file: "app/Http/Controllers/OrderController.php", line: 10 },
  { method: "GET|HEAD", uri: "orders/{order}", name: "orders.show", action: "App\\Http\\Controllers\\OrderController@show", middleware: ["web", "auth"], domain: "", file: "app/Http/Controllers/OrderController.php", line: 21 },
  { method: "POST", uri: "api/webhooks/stripe", name: "webhooks.stripe", action: "Closure", middleware: ["api"], domain: "", file: "routes/web.php", line: 7 },
  { method: "GET|HEAD", uri: "up", name: "", action: "Closure", middleware: [], domain: "", file: "", line: 0 },
];

/** A stand-in PHP language server for the browser preview: regex symbols, word completions, FIXME problems. */
function createMockLsp(emit: (event: string, data: unknown) => void) {
  const docs = new Map<string, string>();
  const diagnose = (path: string, text: string) => {
    const items: LspDiagnostic[] = [];
    text.split("\n").forEach((line, i) => {
      const c = line.indexOf("FIXME");
      if (c >= 0) items.push({ line: i, character: c, endLine: i, endCharacter: c + 5, severity: "warning", message: "Unresolved FIXME", source: "preview" });
    });
    setTimeout(() => emit("lsp:diagnostics", { path, items }), 30);
  };
  const symbols = (text: string): LspSymbol[] => {
    const out: LspSymbol[] = [];
    let container = "";
    text.split("\n").forEach((line, i) => {
      const m = /^(\s*)(?:(?:final|abstract|public|protected|private|static|readonly)\s+)*(class|interface|trait|enum|function)\s+(\w+)/.exec(line);
      if (!m) return;
      const kind = m[2] === "function" ? (m[1] ? "method" : "function") : m[2];
      if (kind !== "method") container = m[3];
      out.push({ name: m[3], kind, line: i, character: line.indexOf(m[3]), depth: kind === "method" ? 1 : 0, container: kind === "method" ? container : undefined });
    });
    return out;
  };
  return {
    open(path: string, text: string) {
      if (!path.endsWith(".php") || path.endsWith(".blade.php")) return;
      docs.set(path, text);
      diagnose(path, text);
    },
    change(path: string, text: string) {
      if (!docs.has(path)) return;
      docs.set(path, text);
      diagnose(path, text);
    },
    close(path: string) {
      docs.delete(path);
    },
    completion(path: string) {
      const words = new Set((docs.get(path) ?? "").match(/\$?[A-Za-z_]\w{2,}/g) ?? []);
      return [...words].slice(0, 200).map((w) => ({ label: w, kind: w.startsWith("$") ? "variable" : "text", insert: w }));
    },
    symbols(path: string) {
      return symbols(docs.get(path) ?? "");
    },
    workspaceSymbols(query: string, files: Record<string, string | null>) {
      const q = query.toLowerCase();
      const out: LspSymbol[] = [];
      for (const [path, text] of Object.entries(files)) {
        if (!text || !path.endsWith(".php")) continue;
        for (const sym of symbols(text)) if (sym.name.toLowerCase().includes(q)) out.push({ ...sym, path });
      }
      return out.slice(0, 100);
    },
    definition(path: string, line: number, character: number) {
      const text = docs.get(path) ?? "";
      const l = text.split("\n")[line] ?? "";
      const word = /\w+/.exec(l.slice(character).replace(/^\W*/, ""))?.[0] ?? "";
      const at = symbols(text).find((s) => s.name === word);
      return at ? [{ path, line: at.line, character: at.character }] : [];
    },
  };
}

export function createMockBackend(): Backend {
  // ?welcome starts with no folder open, to preview the welcome screen
  let open: FolderInfo | null = new URLSearchParams(location.search).has("welcome") ? null : FOLDER;
  const listeners = new Map<string, Set<(d: unknown) => void>>();
  const emit = (event: string, data: unknown) => listeners.get(event)?.forEach((cb) => cb(data));
  let nextTerm = 0;
  let cleared = 0;
  const laravel: LaravelState = {
    root: FOLDER.root,
    project: {
      isLaravel: true,
      version: "12.40.2",
      name: "Shop",
      env: "local",
      hasSail: true,
      packages: [
        { name: "laravel/sail", label: "Sail", version: "1.48.0" },
        { name: "livewire/livewire", label: "Livewire", version: "3.7.1" },
        { name: "pestphp/pest", label: "Pest", version: "4.1.0" },
      ],
    },
    runtimes: [
      { kind: "local", label: "PHP 8.4.27", detail: "/usr/bin/php", available: true },
      { kind: "sail", label: "Sail", detail: "docker compose exec laravel.test", available: true },
    ],
    runtime: "sail",
    detecting: false,
    trusted: FOLDER.trusted ?? false,
  };
  const logStatus = { available: true, file: "storage/logs/laravel.log", exists: true, files: ["storage/logs/laravel.log", "storage/logs/worker.log"], reset: false };
  const emitChange = (...paths: string[]) => setTimeout(() => emit("fs:changed", { root: FOLDER.root, paths, overflow: false }), 10);
  const delay = <T>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 5));
  const claude: ClaudeStatus = {
    cli: { found: !new URLSearchParams(location.search).has("noclaude"), path: "~/.local/bin/claude", source: "native installer", version: "2.1.351 (Claude Code)" },
    detecting: false,
    port: 34567,
    connected: false,
    client: "",
    error: "",
  };
  const diffs = new Map<string, ClaudeDiff>();
  const git = createMockGit(FILES);
  const gitChanged = () => setTimeout(() => emit("git:status", git.status()), 10);
  const lsp = createMockLsp(emit);
  const lspStatus = { found: true, server: "Preview", source: "browser", running: true, starting: false, trusted: true, error: "" };

  return {
    isMock: true,
    appInfo: () => delay({ version: "0.0.0-dev (browser mock)", os: "browser", arch: "" }),
    currentFolder: () => delay(open),
    openFolderDialog: () => delay((open = FOLDER)),
    listDir: (rel) => delay(listing(rel)),
    readFile(rel): Promise<Document> {
      if (!(rel in FILES)) return Promise.reject(`${rel}: file not found`);
      const text = FILES[rel];
      return delay({
        path: rel,
        text: text ?? "",
        eol: "lf",
        bom: false,
        modTime: modTimes[rel] ?? 1,
        size: text?.length ?? 2048,
        binary: text === null,
        tooLarge: false,
      });
    },
    writeFile(req) {
      const current = modTimes[req.path] ?? 1;
      if (req.baseModTime !== 0 && req.path in FILES && req.baseModTime !== current) {
        return delay({ conflict: true, modTime: 0 });
      }
      FILES[req.path] = req.text;
      modTimes[req.path] = current + 1;
      return delay({ conflict: false, modTime: current + 1 });
    },
    textSearch(q) {
      const id = ++nextTerm;
      setTimeout(() => {
        let files: FileMatches[] = [];
        let error: string | undefined;
        try {
          files = mockTextSearch(q);
        } catch (e) {
          error = `invalid regular expression: ${(e as Error).message}`;
        }
        if (files.length) emit("search:results", { id, files });
        const matches = files.reduce((n, f) => n + f.matches.reduce((k, m) => k + m.ranges.length, 0), 0);
        emit("search:done", { id, matches, files: files.length, truncated: false, error, durationMs: 3 });
      }, 30);
      return delay(id);
    },
    cancelTextSearch: () => delay(undefined),
    textReplace(q, replacement, paths) {
      const re = mockRegExp(q);
      let replaced = 0;
      for (const p of paths) {
        const text = FILES[p];
        if (!text) continue;
        replaced += [...text.matchAll(re)].length;
        FILES[p] = q.regex ? text.replace(re, replacement) : text.replace(re, () => replacement);
      }
      emitChange(...paths);
      return delay({ replaced, files: paths.length });
    },
    quickOpen(query, limit) {
      const q = query.toLowerCase().replace(/\\/g, "/").replace(/\s+/g, "");
      const items = Object.keys(FILES)
        .map((path) => mockMatch(path, q))
        .filter((m): m is QuickOpenMatch & { score: number } => !!m)
        .sort((a, b) => b.score - a.score || a.path.length - b.path.length);
      return delay({ items: items.slice(0, limit), total: items.length, files: Object.keys(FILES).length, indexing: false });
    },
    terminalStart() {
      const id = `m${++nextTerm}`;
      setTimeout(() => emit("terminal:data", { id, data: "phpIDE browser preview — this terminal only echoes.\r\n$ " }), 20);
      return delay({ id, shell: "mock", cwd: FOLDER.root });
    },
    terminalWrite(id, data) {
      const out = data.replace(/\r/g, "\r\n$ ").replace(/\x7f/g, "\b \b");
      emit("terminal:data", { id, data: out });
      return delay(undefined);
    },
    terminalResize: () => delay(undefined),
    terminalAttach: () => delay(undefined),
    createFile(rel) {
      if (rel in FILES) return Promise.reject(`${rel}: already exists`);
      FILES[rel] = "";
      emitChange(rel);
      return delay(undefined);
    },
    createFolder(rel) {
      FILES[`${rel}/.gitkeep`] = "";
      emitChange(rel);
      return delay(undefined);
    },
    renamePath(from, to) {
      for (const p of Object.keys(FILES)) {
        if (p === from || p.startsWith(from + "/")) {
          FILES[to + p.slice(from.length)] = FILES[p];
          delete FILES[p];
        }
      }
      emitChange(from, to);
      return delay(undefined);
    },
    deletePath(rel) {
      for (const p of Object.keys(FILES)) if (p === rel || p.startsWith(rel + "/")) delete FILES[p];
      emitChange(rel);
      return delay({ trashed: true });
    },
    setTrusted(trusted) {
      FOLDER.trusted = trusted;
      laravel.trusted = trusted;
      emit("workspace:trust", { ...FOLDER });
      emit("laravel:changed", { ...laravel });
      return delay({ ...FOLDER });
    },
    laravelState: () => delay(open ? { ...laravel } : { ...laravel, project: null, root: "" }),
    laravelSetRuntime(kind) {
      laravel.runtime = kind;
      emit("laravel:changed", { ...laravel });
      return delay({ ...laravel });
    },
    artisanCommands: () => (laravel.trusted ? delay(COMMANDS) : Promise.reject("this folder is not trusted: trust it to run Artisan")),
    artisanRun(req) {
      const command = "php artisan " + req.args.join(" ");
      if (req.args[0] === "migrate:fresh" && !req.confirmed) return delay({ command, needsConfirm: "migrate:fresh can delete or change data" });
      const id = `m${++nextTerm}`;
      const files = req.args[0] === "make:model" && req.args[1] ? [`app/Models/${req.args[1]}.php`] : [];
      for (const f of files) FILES[f] = `<?php\n\nnamespace App\\Models;\n\nclass ${req.args[1]} extends Model\n{\n}\n`;
      // output is held until the terminal attaches, as in Go
      setTimeout(() => {
        const out = files.length ? `\r\n   INFO  Model [${files[0]}] created successfully.\r\n` : `\r\n  ${command} (browser preview: nothing ran)\r\n`;
        emit("terminal:data", { id, data: out });
        emit("terminal:exit", { id, code: 0 });
        emit("artisan:finished", { terminalId: id, command, code: 0, durationMs: 412, files });
        if (files.length) emitChange(...files);
      }, 300);
      return delay({ command, terminal: { id, shell: command, cwd: FOLDER.root } });
    },
    logsStatus: () => delay({ ...logStatus }),
    logsOpen(file) {
      logStatus.file = file;
      emit("logs:updated", { ...logStatus, reset: true });
      return delay({ ...logStatus });
    },
    logsQuery: (q) => delay(mockLogPage(q.levels, q.text, q.offset, q.limit, cleared)),
    logsEntry: (id) => delay(MOCK_LOGS.find((e) => e.id === id && id >= cleared) ?? null),
    logsClear() {
      cleared = MOCK_LOGS.length;
      emit("logs:updated", { ...logStatus, reset: true });
      return delay(undefined);
    },
    logsTruncate() {
      cleared = MOCK_LOGS.length;
      emit("logs:updated", { ...logStatus, reset: true });
      return delay(undefined);
    },
    laravelRoutes: () => (laravel.trusted ? delay(ROUTES) : Promise.reject("this folder is not trusted: trust it to run Artisan")),
    gitState: () => delay(git.status()),
    gitRefresh: () => delay(git.status()),
    gitStage(paths) {
      for (const p of paths) {
        if (FILES[p] === undefined || FILES[p] === null) delete git.index[p];
        else git.index[p] = FILES[p];
      }
      gitChanged();
      return delay(undefined);
    },
    gitUnstage(paths) {
      for (const p of paths) {
        if (p in git.head) git.index[p] = git.head[p];
        else delete git.index[p];
      }
      gitChanged();
      return delay(undefined);
    },
    gitDiscard(paths) {
      for (const p of paths) if (p in git.index) FILES[p] = git.index[p];
      emitChange(...paths);
      gitChanged();
      return delay(undefined);
    },
    gitCommit(message) {
      if (!message.trim()) return Promise.reject("enter a commit message");
      for (const k of Object.keys(git.head)) delete git.head[k];
      Object.assign(git.head, git.index);
      gitChanged();
      return delay("4b1d2e7");
    },
    gitShow(path, ref) {
      const src = ref === "HEAD" ? git.head : git.index;
      const text = src[path];
      return delay({ text: text ?? "", exists: text !== undefined && text !== null });
    },
    gitBranches: () =>
      delay([
        { name: "main", remote: false, current: true, upstream: "origin/main", commit: "3f2a9c1", date: "2 hours ago", subject: "Orders index" },
        { name: "feature/invoices", remote: false, current: false, commit: "a81c003", date: "3 days ago", subject: "Invoice model" },
        { name: "origin/main", remote: true, current: false, commit: "77d01b2", date: "2 hours ago", subject: "Orders index" },
      ]),
    gitCheckout: () => delay(undefined),
    gitCreateBranch: () => delay(undefined),
    gitStash: () => delay(undefined),
    gitStashPop: () => delay(undefined),
    gitInit: () => delay(undefined),
    gitRemote(op) {
      const id = `g${++nextTerm}`;
      const command = op === "sync" ? "git pull --no-edit && git push" : `git ${op}`;
      setTimeout(() => {
        emit("terminal:data", { id, data: `${command}\r\n(browser preview: nothing ran)\r\n` });
        emit("terminal:exit", { id, code: 0 });
        emit("git:remoteDone", { terminalId: id, command, code: 0 });
      }, 300);
      return delay({ command, terminal: { id, shell: command, cwd: FOLDER.root } });
    },
    claudeStatus: () => delay({ ...claude }),
    claudeDetect: () => delay({ ...claude }),
    claudeStart() {
      const id = `c${++nextTerm}`;
      // the preview "claude" connects, then proposes a change to show the diff review
      setTimeout(() => {
        emit("terminal:data", { id, data: "\x1b[38;5;173m✻\x1b[0m Claude Code (browser preview)\r\n\r\n> " });
        Object.assign(claude, { connected: true, client: "claude-code 2.1.351" });
        emit("claude:status", { ...claude });
      }, 300);
      setTimeout(() => {
        const rel = "app/Http/Controllers/OrderController.php";
        const original = FILES[rel] ?? "";
        const d: ClaudeDiff = {
          id: "d1",
          tabName: "✻ [Claude Code] OrderController.php",
          path: `${FOLDER.root}/${rel}`,
          rel,
          original,
          proposed: original.replace("->paginate(25)", "->paginate($request->integer('per_page', 25))"),
          isNew: false,
        };
        diffs.set(d.id, d);
        emit("claude:openDiff", d);
      }, 1500);
      return delay({ id, shell: "claude", cwd: FOLDER.root });
    },
    claudeReportEditors: () => delay(undefined),
    claudeMention: () => (claude.connected ? delay(undefined) : Promise.reject("no Claude Code session is connected: start one in the Claude panel")),
    claudeResolveDiff(id, accepted, contents) {
      const d = diffs.get(id);
      diffs.delete(id);
      if (d && accepted) {
        FILES[d.rel] = contents; // the CLI writes the file
        emitChange(d.rel);
      }
      return delay(undefined);
    },
    lspStatus: () => delay({ ...lspStatus }),
    lspRestart: () => delay({ ...lspStatus }),
    lspDidOpen: (path, text) => delay(lsp.open(path, text)),
    lspDidChange: (path, text) => delay(lsp.change(path, text)),
    lspDidClose: (path) => delay(lsp.close(path)),
    lspDidSave: () => delay(undefined),
    lspCompletion: (path) => delay(lsp.completion(path)),
    lspHover: () => delay(""),
    lspDefinition: (path, line, ch) => delay(lsp.definition(path, line, ch)),
    lspReferences: (path, line, ch) => delay(lsp.definition(path, line, ch)),
    lspDocumentSymbols: (path) => delay(lsp.symbols(path)),
    lspWorkspaceSymbols: (query) => delay(lsp.workspaceSymbols(query, FILES)),
    lspDiagnostics: () => delay([]),
    setDirtyCount: () => delay(undefined),
    quit: () => delay(undefined),
    terminalKill(id) {
      emit("terminal:exit", { id, code: 0 });
      return delay(undefined);
    },
    on<T>(event: string, cb: (data: T) => void) {
      const set = listeners.get(event) ?? new Set();
      set.add(cb as (d: unknown) => void);
      listeners.set(event, set);
      return () => set.delete(cb as (d: unknown) => void);
    },
  };
}
