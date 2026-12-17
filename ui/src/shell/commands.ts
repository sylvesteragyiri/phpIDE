// Command registry and global keybindings. Every user action is a command, so the
// palette, menus and keybindings share one list (keybinding settings come with EDT-017).
import {
  AUTO_SAVE_MODES,
  confirmAction,
  newFile,
  newFolder,
  notify,
  useClaude,
  useDiffs,
  useEditors,
  useGit,
  useLaravel,
  useLayout,
  useLsp,
  usePanel,
  useQuickInput,
  useSearch,
  useSettings,
  useWorkspace,
  type MenuItem,
} from "../state";
import { backend } from "../ipc";
import { currentSelection } from "../editor/session";
import { lspHandles } from "../state/lsp";

export type Command = {
  id: string;
  title: string;
  category?: string;
  /** Keybinding, e.g. "Ctrl+Shift+P". "Ctrl" means Cmd on macOS. */
  keys?: string;
  run(): void | Promise<void>;
  /** Hidden from the palette when this returns false. */
  enabled?(): boolean;
};

const isMac = navigator.platform.toLowerCase().startsWith("mac");

const hasFolder = () => !!useWorkspace.getState().folder;
const hasTab = () => !!useEditors.getState().active;
const hasTextTab = () => {
  const { tabs, active } = useEditors.getState();
  return tabs.some((t) => t.path === active && t.kind === "text");
};

function pickAutoSaveMode() {
  const current = useSettings.getState().autoSave;
  useQuickInput.getState().showPick({
    placeholder: "Select when files are saved automatically",
    items: AUTO_SAVE_MODES.map((m) => ({ id: m.id, label: m.label, description: m.description, current: m.id === current })),
    onPick: (item) => useSettings.getState().update({ autoSave: item.id as (typeof AUTO_SAVE_MODES)[number]["id"] }),
  });
}

const isRepo = () => !!useGit.getState().state?.status;

/** The active tab is a PHP file the language server handles. */
const hasPhpTab = () => hasTextTab() && lspHandles(useEditors.getState().active!);
const editorLsp = () => import("../editor/lsp");

/** The language server status item's menu. */
export function lspMenu() {
  const status = useLsp.getState().status;
  const items = [
    { id: "problems", label: "Show Problems", description: "Ctrl+Shift+M" },
    { id: "restart", label: "Restart PHP Language Server", description: status?.found ? `${status.server} · ${status.source}` : "detects the server again" },
  ];
  if (status && !status.trusted) items.unshift({ id: "trust", label: "Trust Folder…", description: "the server runs project code" });
  useQuickInput.getState().showPick({
    placeholder: status?.error || (status?.found ? `${status.server} (${status.source})` : "No PHP language server found: install Phpactor or Intelephense, or set PHPIDE_PHP_LSP"),
    items,
    onPick: (item) => {
      if (item.id === "problems") usePanel.getState().showProblems();
      else if (item.id === "trust") void trustFolder();
      else void useLsp.getState().restart();
    },
  });
}

/** "Git: Checkout to…": local and remote branches, newest first, plus create. */
export async function pickBranch() {
  if (!isRepo()) return;
  let branches;
  try {
    branches = await backend.gitBranches();
  } catch (err) {
    notify("error", `Could not list branches: ${String(err)}`);
    return;
  }
  useQuickInput.getState().showPick({
    placeholder: "Select a branch to checkout",
    items: [
      { id: "+new", label: "+ Create new branch…", description: "" },
      ...branches
        .filter((b) => !b.current)
        .map((b) => ({ id: (b.remote ? "r:" : "l:") + b.name, label: b.name, description: `${b.remote ? "remote branch · " : ""}${b.commit} · ${b.date} · ${b.subject}` })),
    ],
    onPick: (item) => {
      if (item.id === "+new") createBranch();
      else void useGit.getState().checkout(item.id.slice(2), item.id.startsWith("r:"));
    },
  });
}

/** "Git: Create Branch…" */
export function createBranch() {
  useQuickInput.getState().showInput({
    prompt: "New branch name (created from the current commit and checked out)",
    validate: (v) => (!v.trim() ? "Enter a name" : /\s|\.\.|[~^:?*[\\]|^[-/.]|[/.]$|\.lock$|@\{/.test(v.trim()) ? "Not a valid branch name" : null),
    onAccept: (v) => void useGit.getState().createBranch(v.trim()),
  });
}

/** The Source Control view's "⋯" menu. */
export function gitMenu(): MenuItem[] {
  const git = useGit.getState();
  return [
    { label: "Pull", run: () => void git.remote("pull") },
    { label: "Push", run: () => void git.remote("push") },
    { label: "Sync (Pull, then Push)", run: () => void git.remote("sync") },
    { label: "Fetch", run: () => void git.remote("fetch") },
    "separator",
    { label: "Checkout to…", run: () => void pickBranch() },
    { label: "Create Branch…", run: createBranch },
    "separator",
    { label: "Stage All Changes", run: () => void git.stageAll() },
    { label: "Unstage All Changes", run: () => void git.unstageAll() },
    "separator",
    { label: "Stash (Include Untracked)", run: () => void git.stash() },
    { label: "Pop Latest Stash", run: () => void git.stashPop() },
  ];
}

const isLaravel = () => !!useLaravel.getState().state?.project?.isLaravel;

/** "Artisan: Run Command…": pick a command, then fill in its form. */
export async function pickArtisanCommand() {
  if (!useWorkspace.getState().folder?.trusted) {
    if (!(await trustFolder())) return;
  }
  const store = useLaravel.getState();
  if (!store.commands) await store.loadCommands();
  const { commands, commandsError } = useLaravel.getState();
  if (!commands) {
    notify("error", commandsError || "Could not list Artisan commands.");
    return;
  }
  useQuickInput.getState().showPick({
    placeholder: "Artisan command to run",
    items: commands.map((c) => ({ id: c.name, label: c.name, description: c.description })),
    onPick: (item) => void useLaravel.getState().openForm(item.id),
  });
}

/** Picks where Artisan runs: local PHP or Sail. */
export function pickRuntime() {
  const st = useLaravel.getState().state;
  if (!st?.project?.isLaravel) return;
  useQuickInput.getState().showPick({
    placeholder: "Run Artisan with",
    items: st.runtimes.map((r) => ({
      id: r.kind,
      label: r.label,
      description: r.available ? r.detail : `not available: ${r.problem}`,
      current: r.kind === st.runtime,
    })),
    onPick: (item) => void useLaravel.getState().setRuntime(item.id as "local" | "sail"),
  });
}

/** Asks to trust the open folder (PLAT-009); resolves true when it is trusted. */
export async function trustFolder(): Promise<boolean> {
  const folder = useWorkspace.getState().folder;
  if (!folder) return false;
  if (folder.trusted) return true;
  const ok = await confirmAction(`Trust the code in ${folder.name}?`, {
    message: "A trusted folder can run its code: Artisan commands, Composer scripts and the app itself.",
    detail: "Only trust folders whose code you know. You can stop trusting it from the command palette.",
    ok: "Trust Folder",
  });
  if (ok) await useWorkspace.getState().setTrusted(true);
  return !!useWorkspace.getState().folder?.trusted;
}

export const commands: Command[] = [
  { id: "workbench.showCommands", title: "Show All Commands", keys: "Ctrl+Shift+P", run: () => useQuickInput.getState().show(">") },
  { id: "workbench.quickOpen", title: "Go to File…", keys: "Ctrl+P", run: () => useQuickInput.getState().show(""), enabled: hasFolder },
  { id: "editor.gotoLine", title: "Go to Line…", keys: "Ctrl+G", run: () => useQuickInput.getState().show(":"), enabled: hasTextTab },
  { id: "workbench.openFolder", title: "Open Folder…", category: "File", keys: "Ctrl+O", run: () => useWorkspace.getState().openFolder() },
  { id: "workbench.save", title: "Save", category: "File", keys: "Ctrl+S", run: () => void useEditors.getState().save(), enabled: hasTab },
  {
    id: "workbench.toggleAutoSave",
    title: "Toggle Auto Save",
    category: "File",
    // like VS Code: any mode → off, off → after delay
    run: () => useSettings.getState().update({ autoSave: useSettings.getState().autoSave === "off" ? "afterDelay" : "off" }),
  },
  { id: "workbench.autoSaveMode", title: "Auto Save Mode…", category: "Preferences", run: pickAutoSaveMode },
  { id: "workbench.closeEditor", title: "Close Editor", category: "View", keys: "Ctrl+W", run: () => useEditors.getState().closeActive(), enabled: hasTab },
  { id: "workbench.nextEditor", title: "Next Editor", category: "View", keys: "Ctrl+Tab", run: () => useEditors.getState().cycle(1), enabled: hasTab },
  { id: "workbench.previousEditor", title: "Previous Editor", category: "View", keys: "Ctrl+Shift+Tab", run: () => useEditors.getState().cycle(-1), enabled: hasTab },
  { id: "workbench.toggleSidebar", title: "Toggle Primary Side Bar", category: "View", keys: "Ctrl+B", run: () => useLayout.getState().toggleSidebar() },
  {
    id: "workbench.showExplorer",
    title: "Show Explorer",
    category: "View",
    keys: "Ctrl+Shift+E",
    run: () => {
      useLayout.setState({ sideView: "explorer", sidebarVisible: true });
      requestAnimationFrame(() => document.querySelector<HTMLElement>(".tree")?.focus());
    },
  },
  {
    id: "workbench.findInFiles",
    title: "Find in Files",
    category: "Search",
    keys: "Ctrl+Shift+F",
    run: () => {
      useLayout.setState({ sideView: "search", sidebarVisible: true });
      // the editor's selection becomes the query, like VS Code
      useSearch.getState().focus(hasTextTab() ? currentSelection()?.text : undefined);
    },
    enabled: hasFolder,
  },
  {
    id: "workbench.replaceInFiles",
    title: "Replace in Files",
    category: "Search",
    keys: "Ctrl+Shift+H",
    run: () => {
      useLayout.setState({ sideView: "search", sidebarVisible: true });
      useSearch.setState({ showReplace: true });
      useSearch.getState().focus(hasTextTab() ? currentSelection()?.text : undefined);
    },
    enabled: hasFolder,
  },
  { id: "workbench.togglePanel", title: "Toggle Terminal", category: "View", keys: "Ctrl+`", run: () => useLayout.getState().togglePanel() },
  { id: "editor.toggleWordWrap", title: "Toggle Word Wrap", category: "View", keys: "Alt+Z", run: () => useLayout.getState().toggleWordWrap() },
  { id: "explorer.newFile", title: "New File…", category: "File", run: () => newFile(""), enabled: hasFolder },
  { id: "explorer.newFolder", title: "New Folder…", category: "File", run: () => newFolder(""), enabled: hasFolder },
  { id: "terminal.new", title: "Create New Terminal", category: "Terminal", keys: "Ctrl+Shift+`", run: () => usePanel.getState().newTerminal() },
  { id: "artisan.run", title: "Run Command…", category: "Artisan", keys: "Ctrl+Shift+A", run: pickArtisanCommand, enabled: isLaravel },
  { id: "laravel.selectRuntime", title: "Select PHP Runtime…", category: "Laravel", run: pickRuntime, enabled: isLaravel },
  { id: "laravel.showLogs", title: "Show Logs", category: "Laravel", run: () => usePanel.getState().showLogs(), enabled: isLaravel },
  { id: "laravel.showRoutes", title: "Show Routes", category: "Laravel", run: () => usePanel.getState().showRoutes(), enabled: isLaravel },
  { id: "claude.toggle", title: "Toggle Claude Code Panel", category: "Claude", keys: "Ctrl+Escape", run: () => useLayout.getState().toggleAux() },
  {
    id: "claude.mention",
    title: "Add Selection to Prompt",
    category: "Claude",
    keys: "Ctrl+Alt+K",
    run: () => useClaude.getState().mentionSelection(),
    enabled: () => hasTextTab() && !!useClaude.getState().status?.connected,
  },
  {
    id: "claude.restart",
    title: "Restart Claude Code",
    category: "Claude",
    run: () => {
      useClaude.getState().restart();
      useLayout.getState().toggleAux(true);
    },
    enabled: () => !!useClaude.getState().sessionId,
  },
  {
    id: "laravel.showView",
    title: "Show Laravel View",
    category: "View",
    run: () => useLayout.setState({ sideView: "laravel", sidebarVisible: true }),
  },
  {
    id: "workbench.showScm",
    title: "Show Source Control",
    category: "View",
    keys: "Ctrl+Shift+G",
    run: () => useLayout.setState({ sideView: "git", sidebarVisible: true }),
  },
  { id: "git.commit", title: "Commit", category: "Git", run: () => useGit.getState().commit(), enabled: isRepo },
  { id: "git.stageAll", title: "Stage All Changes", category: "Git", run: () => useGit.getState().stageAll(), enabled: isRepo },
  { id: "git.unstageAll", title: "Unstage All Changes", category: "Git", run: () => useGit.getState().unstageAll(), enabled: isRepo },
  {
    id: "git.openChange",
    title: "Open Changes",
    category: "Git",
    run: () => {
      const path = useEditors.getState().active;
      if (path) void useGit.getState().openChanges(path, false);
    },
    enabled: () => isRepo() && !!useGit.getState().state?.status?.files.some((f) => f.path === useEditors.getState().active && f.work !== "."),
  },
  { id: "git.pull", title: "Pull", category: "Git", run: () => useGit.getState().remote("pull"), enabled: isRepo },
  { id: "git.push", title: "Push", category: "Git", run: () => useGit.getState().remote("push"), enabled: isRepo },
  { id: "git.sync", title: "Sync", category: "Git", run: () => useGit.getState().remote("sync"), enabled: isRepo },
  { id: "git.fetch", title: "Fetch", category: "Git", run: () => useGit.getState().remote("fetch"), enabled: isRepo },
  { id: "git.checkout", title: "Checkout to…", category: "Git", run: pickBranch, enabled: isRepo },
  { id: "git.branch", title: "Create Branch…", category: "Git", run: createBranch, enabled: isRepo },
  { id: "git.stash", title: "Stash (Include Untracked)", category: "Git", run: () => useGit.getState().stash(), enabled: isRepo },
  { id: "git.stashPop", title: "Pop Latest Stash", category: "Git", run: () => useGit.getState().stashPop(), enabled: isRepo },
  {
    id: "git.init",
    title: "Initialize Repository",
    category: "Git",
    run: () => useGit.getState().init(),
    enabled: () => hasFolder() && !!useWorkspace.getState().folder?.trusted && !!useGit.getState().state?.available && !isRepo(),
  },
  { id: "git.refresh", title: "Refresh", category: "Git", run: () => useGit.getState().refresh(), enabled: isRepo },
  {
    id: "workbench.closeDiffs",
    title: "Close All Diff Tabs",
    category: "View",
    run: () => useDiffs.getState().tabs.forEach((t) => useDiffs.getState().close(t.id)),
    enabled: () => useDiffs.getState().tabs.length > 0,
  },
  { id: "editor.revealDefinition", title: "Go to Definition", keys: "F12", run: () => void editorLsp().then((m) => m.goToDefinition()), enabled: hasPhpTab },
  { id: "editor.findReferences", title: "Find All References", keys: "Shift+F12", run: () => void editorLsp().then((m) => m.findReferences()), enabled: hasPhpTab },
  { id: "workbench.gotoSymbol", title: "Go to Symbol in Editor…", keys: "Ctrl+Shift+O", run: () => useQuickInput.getState().show("@"), enabled: hasTextTab },
  { id: "workbench.showAllSymbols", title: "Go to Symbol in Workspace…", keys: "Ctrl+T", run: () => useQuickInput.getState().show("#"), enabled: hasFolder },
  { id: "editor.nextProblem", title: "Go to Next Problem in File", keys: "F8", run: () => void editorLsp().then((m) => m.gotoProblem(1)), enabled: hasPhpTab },
  { id: "editor.previousProblem", title: "Go to Previous Problem in File", keys: "Shift+F8", run: () => void editorLsp().then((m) => m.gotoProblem(-1)), enabled: hasPhpTab },
  { id: "workbench.problems", title: "Focus Problems", category: "View", keys: "Ctrl+Shift+M", run: () => usePanel.getState().showProblems() },
  { id: "php.restartServer", title: "Restart Language Server", category: "PHP", run: () => useLsp.getState().restart(), enabled: hasFolder },
  { id: "workspace.trust", title: "Trust Folder…", category: "Workspaces", run: () => void trustFolder(), enabled: () => hasFolder() && !useWorkspace.getState().folder?.trusted },
  {
    id: "workspace.untrust",
    title: "Stop Trusting Folder",
    category: "Workspaces",
    run: () => useWorkspace.getState().setTrusted(false),
    enabled: () => !!useWorkspace.getState().folder?.trusted,
  },
  { id: "explorer.refresh", title: "Refresh Explorer", category: "File", run: () => useWorkspace.getState().refresh(), enabled: hasFolder },
  { id: "explorer.collapseAll", title: "Collapse Folders in Explorer", category: "File", run: () => useWorkspace.setState({ expanded: {} }), enabled: hasFolder },
];

export function runCommand(id: string) {
  void commands.find((c) => c.id === id)?.run();
}

/** Keybinding text as shown to the user on this platform. */
export function keyLabel(keys: string): string {
  return isMac ? keys.replace(/Ctrl\+/g, "⌘").replace(/Shift\+/g, "⇧").replace(/Alt\+/g, "⌥") : keys;
}

function chordOf(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (isMac ? e.metaKey : e.ctrlKey) parts.push("Ctrl");
  if (e.shiftKey) parts.push("Shift");
  if (e.altKey) parts.push("Alt");
  // e.code keeps Ctrl+` and Alt+Z stable across keyboard layouts that change e.key
  let key = e.key;
  if (e.code === "Backquote") key = "`";
  else if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (key.length === 1) key = key.toUpperCase();
  parts.push(key);
  return parts.join("+");
}

/** Installs the global keybindings; they win over the editor and the terminal. */
export function installKeybindings(): () => void {
  const byChord = new Map(commands.filter((c) => c.keys).map((c) => [c.keys!, c]));
  const onKey = (e: KeyboardEvent) => {
    const cmd = byChord.get(chordOf(e));
    if (!cmd || (cmd.enabled && !cmd.enabled())) {
      // keep the web view's own shortcuts (print, reload, find-in-page) out of the IDE
      if ((e.ctrlKey || e.metaKey) && ["P", "R", "J", "U"].includes(e.key.toUpperCase()) && !e.altKey) e.preventDefault();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    void cmd.run();
  };
  window.addEventListener("keydown", onKey, true);
  return () => window.removeEventListener("keydown", onKey, true);
}
