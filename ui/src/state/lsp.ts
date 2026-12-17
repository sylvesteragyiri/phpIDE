import { create } from "zustand";
import { backend, errorText, type FolderInfo, type LspDiagnostic, type LspFileDiagnostics, type LspStatus } from "../ipc";
import { setBackgroundChangeListener } from "../editor/session";
import { docStates } from "./docs";
import { notify } from "./notifications";

// The PHP language server (TOOL-001/002): its status, the problems it reports
// (EDT-015) and document sync. Go starts the server on the first PHP file in a
// trusted folder; this file tells it which files are open and what they contain.

export type ProblemCounts = { errors: number; warnings: number; infos: number };

type LspStore = {
  status: LspStatus | null;
  /** Problems by folder-relative path (absolute outside the folder). */
  problems: Record<string, LspDiagnostic[]>;
  restart(): Promise<void>;
};

export const useLsp = create<LspStore>((set) => ({
  status: null,
  problems: {},
  async restart() {
    try {
      set({ status: await backend.lspRestart() });
    } catch (err) {
      notify("error", `Could not restart the PHP language server: ${errorText(err)}`);
    }
  },
}));

/** Files the PHP server handles: .php, but not Blade templates. */
export function lspHandles(path: string): boolean {
  const p = path.toLowerCase();
  return p.endsWith(".php") && !p.endsWith(".blade.php");
}

export function problemCounts(problems: Record<string, LspDiagnostic[]>): ProblemCounts {
  const c = { errors: 0, warnings: 0, infos: 0 };
  for (const items of Object.values(problems)) {
    for (const d of items) {
      if (d.severity === "error") c.errors++;
      else if (d.severity === "warning") c.warnings++;
      else c.infos++;
    }
  }
  return c;
}

/* ---------- document sync ---------- */

const CHANGE_DELAY = 200;
const opened = new Set<string>();
const pendingChange = new Map<string, ReturnType<typeof setTimeout>>();
// Calls go one at a time: Go may run bound calls concurrently, and the server
// must see open, change and close in order.
let queue: Promise<unknown> = Promise.resolve();

function enqueue(fn: () => Promise<unknown>): Promise<unknown> {
  queue = queue.then(fn).catch(() => {});
  return queue;
}

/** A PHP document was created in the editor. */
export function lspOpened(path: string, text: string) {
  if (!lspHandles(path) || opened.has(path)) return;
  opened.add(path);
  void enqueue(() => backend.lspDidOpen(path, text));
}

/** A document changed; its text is sent shortly after typing pauses. */
export function lspChanged(path: string) {
  if (!opened.has(path)) return;
  clearTimeout(pendingChange.get(path));
  pendingChange.set(
    path,
    setTimeout(() => void sendChange(path), CHANGE_DELAY),
  );
}

function sendChange(path: string): Promise<unknown> {
  pendingChange.delete(path);
  const state = docStates.get(path);
  if (!state || !opened.has(path)) return queue;
  const text = state.doc.toString();
  return enqueue(() => backend.lspDidChange(path, text));
}

/** Sends a waiting change now; requests call this so the server answers for the current text. */
export function lspFlush(path: string): Promise<unknown> {
  const t = pendingChange.get(path);
  if (t === undefined) return queue;
  clearTimeout(t);
  return sendChange(path);
}

export function lspSaved(path: string) {
  if (!opened.has(path)) return;
  void lspFlush(path);
  void enqueue(() => backend.lspDidSave(path));
}

export function lspClosed(path: string) {
  if (!opened.delete(path)) return;
  clearTimeout(pendingChange.get(path));
  pendingChange.delete(path);
  void enqueue(() => backend.lspDidClose(path));
}

/** After a rename the server sees a close and an open. */
export function lspRenamed(from: string, to: string) {
  if (!opened.has(from)) return;
  lspClosed(from);
  const state = docStates.get(to);
  if (state) lspOpened(to, state.doc.toString());
}

/* ---------- events ---------- */

/** Shows a file's problems in its editor, if it is open (the editor's lint code loads lazily). */
function showInEditor(path: string, items: LspDiagnostic[]) {
  if (!docStates.has(path)) return;
  void import("../editor/lsp").then((m) => m.showDiagnostics(path, items));
}

export function installLsp(): () => void {
  setBackgroundChangeListener(lspChanged);
  const offs = [
    backend.on<LspStatus>("lsp:status", (status) => useLsp.setState({ status })),
    backend.on<LspFileDiagnostics>("lsp:diagnostics", ({ path, items }) => {
      useLsp.setState((s) => {
        const problems = { ...s.problems };
        if (items.length) problems[path] = items;
        else delete problems[path];
        return { problems };
      });
      showInEditor(path, items);
    }),
    backend.on<FolderInfo>("workspace:opened", () => {
      // Go forgets the old folder's documents; files open here are sent again when reopened
      for (const t of pendingChange.values()) clearTimeout(t);
      pendingChange.clear();
      opened.clear();
      for (const path of Object.keys(useLsp.getState().problems)) showInEditor(path, []);
      useLsp.setState({ problems: {} });
    }),
  ];
  void backend.lspStatus().then((status) => useLsp.setState({ status }), () => {});
  void backend.lspDiagnostics().then(
    (list) => useLsp.setState({ problems: Object.fromEntries(list.map((f) => [f.path, f.items])) }),
    () => {},
  );
  return () => offs.forEach((off) => off());
}
