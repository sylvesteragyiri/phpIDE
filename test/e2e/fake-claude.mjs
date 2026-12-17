// A stand-in for the Claude Code CLI in the e2e test. phpIDE starts it in the
// Claude panel's terminal (PHPIDE_CLAUDE_PATH points at fake-claude.cmd/.sh).
// Like the real CLI it finds phpIDE through CLAUDE_CODE_SSE_PORT and the lock
// file in CLAUDE_CONFIG_DIR, connects with the token, and uses the IDE tools.
// It logs what it sees to .e2e/claude.log (one JSON object per line) for page.js.
//
// Script: initialize → wait for the user's @-mention → propose an edit to
// OrderController.php (page.js edits and accepts it; this writes the file, as
// the CLI does) → propose a new file (page.js rejects it).
import fs from "node:fs";
import path from "node:path";

if (process.argv.includes("--version")) {
  console.log("0.0.1 (fake Claude Code)");
  process.exit(0);
}

const logFile = path.join(process.cwd(), ".e2e", "claude.log");
const log = (o) => fs.appendFileSync(logFile, JSON.stringify(o) + "\n");
const say = (s) => process.stdout.write(s + "\r\n");

const port = process.env.CLAUDE_CODE_SSE_PORT;
const lockPath = path.join(process.env.CLAUDE_CONFIG_DIR ?? "", "ide", `${port}.lock`);
let lock;
try {
  lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
} catch (e) {
  log({ error: `no lock file at ${lockPath}: ${e}` });
  say("fake claude: no IDE lock file");
  setInterval(() => {}, 1000);
}
log({ started: true, port: Number(port), ideName: lock?.ideName, folders: lock?.workspaceFolders, ide: process.env.ENABLE_IDE_INTEGRATION });
say("✻ fake Claude Code — connecting to " + lock?.ideName);

const ws = new WebSocket(`ws://127.0.0.1:${port}`, { headers: { "x-claude-code-ide-authorization": lock.authToken } });
let nextId = 0;
const pending = new Map();
const call = (method, params) =>
  new Promise((resolve) => {
    const id = ++nextId;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
  });
const tool = async (name, args) => (await call("tools/call", { name, arguments: args })).result;

let mentioned = null;
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id !== undefined && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
    return;
  }
  if (m.method) {
    log({ notification: m.method, params: m.params });
    if (m.method === "at_mentioned" && mentioned) mentioned(m.params);
  }
};
ws.onerror = (e) => log({ error: "websocket: " + (e.message ?? e.type) });
ws.onclose = (e) => log({ closed: e.code });

ws.onopen = async () => {
  const init = await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "fake-claude", version: "0.0.1" } });
  ws.send(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }));
  const tools = (await call("tools/list", {})).result.tools.map((t) => t.name);
  log({ initialized: init.result?.serverInfo?.name, tools });
  say("connected; waiting for an @-mention");

  const mention = await new Promise((r) => (mentioned = r));
  const target = mention.filePath;
  const before = fs.readFileSync(target, "utf8");
  say(`proposing an edit to ${path.basename(target)}`);
  const accepted = await tool("openDiff", {
    old_file_path: target,
    new_file_path: target,
    new_file_contents: before.replace("class OrderController", "/** Orders. */\nclass OrderController"),
    tab_name: `✻ [Claude Code] ${path.basename(target)} ⧉`,
  });
  const [verdict, contents] = accepted.content.map((c) => c.text);
  log({ openDiff: verdict, contents });
  if (verdict === "FILE_SAVED") fs.writeFileSync(target, contents); // the CLI writes the file itself

  const created = path.join(path.dirname(target), "BillingController.php");
  say("proposing a new file");
  const second = await tool("openDiff", {
    old_file_path: created,
    new_file_path: created,
    new_file_contents: "<?php\n\nclass BillingController\n{\n}\n",
    tab_name: "✻ [Claude Code] BillingController.php ⧉",
  });
  log({ openDiff2: second.content.map((c) => c.text) });
  if (second.content[0].text === "FILE_SAVED") fs.writeFileSync(created, second.content[1].text);

  const editors = await tool("getOpenEditors", {});
  log({ editors: JSON.parse(editors.content[0].text) });
  say("done");
};
setInterval(() => {}, 1000);
