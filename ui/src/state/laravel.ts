// The open Laravel project: detection, PHP runtime, Artisan commands and runs.
import { create } from "zustand";
import { backend, errorText, type ArtisanCommand, type ArtisanFinished, type LaravelState, type RuntimeKind } from "../ipc";
import { confirmAction } from "./dialog";
import { useEditors } from "./editors";
import { notify } from "./notifications";
import { usePanel } from "./panel";

const HISTORY_KEY = "phpide.artisanHistory";
const HISTORY_MAX = 30;

export type HistoryItem = { args: string[]; at: number };

type LaravelStore = {
  state: LaravelState | null;
  commands: ArtisanCommand[] | null;
  commandsError: string;
  loadingCommands: boolean;
  /** Most recent first, per project root. */
  history: Record<string, HistoryItem[]>;
  /** The command whose form is open. */
  form: ArtisanCommand | null;

  init(): Promise<void>;
  refresh(): Promise<void>;
  loadCommands(refresh?: boolean): Promise<void>;
  setRuntime(kind: RuntimeKind): Promise<void>;
  /** Runs "artisan args…" in a new terminal tab, confirming destructive commands first. */
  run(args: string[]): Promise<void>;
  openForm(name: string): Promise<void>;
  closeForm(): void;
};

const loadHistory = (): Record<string, HistoryItem[]> => {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "{}");
  } catch {
    return {};
  }
};

let initialized = false;
// terminal session id → panel tab id, for the exit report
const runTabs = new Map<string, string>();

export const useLaravel = create<LaravelStore>((set, get) => ({
  state: null,
  commands: null,
  commandsError: "",
  loadingCommands: false,
  history: loadHistory(),
  form: null,

  async init() {
    if (initialized) return;
    initialized = true;
    backend.on<LaravelState>("laravel:changed", (st) => {
      const prev = get().state;
      const changed = !prev || prev.root !== st.root || prev.runtime !== st.runtime || prev.trusted !== st.trusted;
      set({ state: st, ...(changed ? { commands: null, commandsError: "" } : {}) });
    });
    backend.on<ArtisanFinished>("artisan:finished", onFinished);
    await get().refresh();
  },

  async refresh() {
    try {
      set({ state: await backend.laravelState() });
    } catch {
      set({ state: null });
    }
  },

  async loadCommands(refresh = false) {
    if (get().loadingCommands) return;
    set({ loadingCommands: true, commandsError: "" });
    try {
      const commands = await backend.artisanCommands(refresh);
      set({ commands, loadingCommands: false });
    } catch (err) {
      set({ commands: null, commandsError: errorText(err), loadingCommands: false });
    }
  },

  async setRuntime(kind) {
    try {
      set({ state: await backend.laravelSetRuntime(kind), commands: null });
    } catch (err) {
      notify("error", `Could not switch runtime: ${errorText(err)}`);
    }
  },

  async run(args) {
    const { cols, rows } = panelSize();
    try {
      let res = await backend.artisanRun({ args, cols, rows, confirmed: false });
      if (res.needsConfirm) {
        const ok = await confirmAction(`Run ${res.command}?`, {
          message: `${res.needsConfirm}.`,
          detail: get().state?.project?.env ? `APP_ENV=${get().state!.project!.env}` : undefined,
          ok: "Run",
          danger: true,
        });
        if (!ok) return;
        res = await backend.artisanRun({ args, cols, rows, confirmed: true });
      }
      if (!res.terminal) return;
      const tab = usePanel.getState().addSession(res.terminal.id, args[0]);
      runTabs.set(res.terminal.id, tab);
      addHistory(args);
    } catch (err) {
      notify("error", `Could not run artisan ${args[0]}: ${errorText(err)}`);
    }
  },

  async openForm(name) {
    if (!get().commands) await get().loadCommands();
    const cmd = get().commands?.find((c) => c.name === name);
    if (cmd) set({ form: cmd });
    else if (get().commandsError) notify("error", get().commandsError);
  },

  closeForm: () => set({ form: null }),
}));

function addHistory(args: string[]) {
  const root = useLaravel.getState().state?.root;
  if (!root) return;
  const key = args.join("\u0000");
  useLaravel.setState((s) => {
    const list = [{ args, at: Date.now() }, ...(s.history[root] ?? []).filter((h) => h.args.join("\u0000") !== key)].slice(0, HISTORY_MAX);
    const history = { ...s.history, [root]: list };
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    return { history };
  });
}

function onFinished(f: ArtisanFinished) {
  const tab = runTabs.get(f.terminalId);
  runTabs.delete(f.terminalId);
  if (tab) usePanel.getState().setExit(tab, f.code);
  const secs = (f.durationMs / 1000).toFixed(1);
  if (f.code !== 0) {
    notify("error", `${f.command} failed (exit code ${f.code}, ${secs} s).`, {
      actions: tab ? [{ label: "Show Output", run: () => usePanel.getState().activate(tab) }] : undefined,
    });
    return;
  }
  if (f.files.length === 0) return;
  const open = () => f.files.forEach((p) => void useEditors.getState().open(p));
  notify("info", f.files.length === 1 ? `Created ${f.files[0]}` : `Created ${f.files.length} files`, {
    actions: [{ label: f.files.length === 1 ? "Open File" : "Open Files", run: open }],
  });
}

/** Terminal size of the panel, so Artisan output is laid out for it from the start. */
function panelSize() {
  const body = document.querySelector(".panel-body");
  const w = body?.clientWidth ?? 960;
  const h = body?.clientHeight ?? 240;
  return { cols: Math.max(40, Math.floor((w - 16) / 7.8)), rows: Math.max(8, Math.floor(h / 16)) };
}

/** Builds the argument list for a command from form values (ART-003). Pure; tested. */
export function buildArgs(cmd: ArtisanCommand, values: Record<string, string | boolean>): string[] {
  const args = [cmd.name];
  for (const a of cmd.arguments) {
    const v = values[`arg:${a.name}`];
    if (typeof v !== "string" || !v.trim()) continue;
    if (a.array) args.push(...v.trim().split(/\s+/));
    else args.push(v.trim());
  }
  for (const o of cmd.options) {
    const v = values[`opt:${o.name}`];
    if (!o.acceptValue) {
      if (v === true) args.push(`--${o.name}`);
    } else if (typeof v === "string" && v.trim()) {
      if (o.multiple) for (const part of v.split(",")) args.push(`--${o.name}=${part.trim()}`);
      else args.push(`--${o.name}=${v.trim()}`);
    }
  }
  return args;
}

/** Required arguments still empty. */
export function missingArgs(cmd: ArtisanCommand, values: Record<string, string | boolean>): string[] {
  return cmd.arguments.filter((a) => a.required && !String(values[`arg:${a.name}`] ?? "").trim()).map((a) => a.name);
}
