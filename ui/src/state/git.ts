import { create } from "zustand";
import { backend, errorText, type GitFile, type GitRemoteDone, type GitRemoteOp, type GitState } from "../ipc";
import { gitTabId, groups } from "../views/scm/model";
import { clearGitBases, setGitBase } from "../editor/gitgutter";
import { useEditors } from "./editors";
import { confirmAction } from "./dialog";
import { useDiffs } from "./diffs";
import { notify } from "./notifications";
import { usePanel } from "./panel";
import { useWorkspace } from "./workspace";

// Source Control (EDT-012). Go reads `git status` after every change on disk or
// in .git and sends it as "git:status"; actions call git and the status follows.

type GitStore = {
  state: GitState | null;
  message: string;
  amend: boolean;

  refresh(): Promise<void>;
  stage(paths: string[]): Promise<void>;
  unstage(paths: string[]): Promise<void>;
  stageAll(): Promise<void>;
  unstageAll(): Promise<void>;
  /** Throws away changes after asking: tracked files are restored, untracked ones go to the trash. */
  discard(files: GitFile[]): Promise<void>;
  commit(): Promise<void>;
  /** Opens a file's changes as a diff tab: staged (HEAD ⟷ index) or working tree (index ⟷ disk). */
  openChanges(path: string, staged: boolean, focus?: boolean): Promise<void>;
  remote(op: GitRemoteOp): Promise<void>;
  createBranch(name: string): Promise<void>;
  checkout(name: string, remote: boolean): Promise<void>;
  stash(): Promise<void>;
  stashPop(): Promise<void>;
  init(): Promise<void>;
};

/** Runs a git action, reporting a failure as a notification; resolves to success. */
async function attempt(what: string, fn: () => Promise<unknown>): Promise<boolean> {
  try {
    await fn();
    return true;
  } catch (err) {
    notify("error", `${what} failed: ${errorText(err)}`);
    return false;
  }
}

const remoteTabs = new Map<string, string>();

export const useGit = create<GitStore>((set, get) => ({
  state: null,
  message: "",
  amend: false,

  async refresh() {
    try {
      set({ state: await backend.gitRefresh() });
    } catch {
      // the next status event brings it
    }
  },

  stage: (paths) => attempt("Stage", () => backend.gitStage(paths)).then(() => {}),
  unstage: (paths) => attempt("Unstage", () => backend.gitUnstage(paths)).then(() => {}),

  async stageAll() {
    const files = get().state?.status?.files ?? [];
    const paths = groups(files).changes.map((f) => f.path);
    if (paths.length) await get().stage(paths);
  },

  async unstageAll() {
    const paths = groups(get().state?.status?.files ?? []).staged.map((f) => f.path);
    if (paths.length) await get().unstage(paths);
  },

  async discard(files) {
    if (files.length === 0) return;
    const untracked = files.filter((f) => f.index === "?");
    const tracked = files.filter((f) => f.index !== "?");
    const name = files.length === 1 ? files[0].path.split("/").pop() : `${files.length} files`;
    const ok = await confirmAction(`Discard changes in ${name}?`, {
      message: untracked.length
        ? `${untracked.length === files.length ? "Untracked files are" : "Untracked files among them are"} moved to the trash.`
        : "The working tree version is replaced by the staged (or committed) one.",
      detail: "This cannot be undone with Git.",
      ok: "Discard Changes",
      danger: true,
    });
    if (!ok) return;
    if (tracked.length) await attempt("Discard", () => backend.gitDiscard(tracked.map((f) => f.path)));
    for (const f of untracked) await attempt(`Deleting ${f.path}`, () => backend.deletePath(f.path));
  },

  async commit() {
    const { message, amend, state } = get();
    const files = state?.status?.files ?? [];
    const g = groups(files);
    if (!message.trim() && !amend) {
      notify("warning", "Enter a commit message first.");
      return;
    }
    if (g.merge.length) {
      notify("warning", "Resolve the merge conflicts and stage the files first.");
      return;
    }
    if (g.staged.length === 0 && !amend) {
      if (g.changes.length === 0) {
        notify("info", "There are no changes to commit.");
        return;
      }
      // like VS Code's smart commit: offer to commit everything
      const ok = await confirmAction("There are no staged changes. Stage all your changes and commit them?", {
        ok: "Stage All and Commit",
      });
      if (!ok || !(await attempt("Stage", () => backend.gitStage(g.changes.map((f) => f.path))))) return;
    }
    let id = "";
    if (await attempt("Commit", async () => (id = await backend.gitCommit(message, amend)))) {
      set({ message: "", amend: false });
      notify("info", `Committed ${id}.`);
    }
  },

  async openChanges(path, staged, focus = true) {
    const file = get().state?.status?.files.find((f) => f.path === path);
    try {
      const [original, modified] = staged
        ? await Promise.all([backend.gitShow(file?.origPath ?? path, "HEAD"), backend.gitShow(path, "")])
        : await Promise.all([
            file?.index === "?" ? { text: "", exists: false } : backend.gitShow(path, ""),
            backend.readFile(path).then(
              (d) => ({ text: d.text, exists: true }),
              () => ({ text: "", exists: false }),
            ),
          ]);
      const name = path.split("/").pop()!;
      useDiffs.getState().open(
        {
          id: gitTabId(path, staged),
          kind: "git",
          path,
          original: original.text,
          modified: modified.text,
          originalLabel: original.exists ? `${name} (${staged ? "HEAD" : "index"})` : "(new file)",
          modifiedLabel: modified.exists ? `${name} (${staged ? "staged" : "working tree"})` : "(deleted)",
          editable: false,
          isNew: !original.exists,
          hint: staged ? "staged" : "working tree",
        },
        focus,
      );
    } catch (err) {
      notify("error", `Could not show the changes of ${path}: ${errorText(err)}`);
    }
  },

  async remote(op) {
    try {
      const res = await backend.gitRemote(op, 120, 24);
      const tab = usePanel.getState().addSession(res.terminal.id, res.command, "git");
      remoteTabs.set(res.terminal.id, tab);
    } catch (err) {
      notify("error", `git ${op} failed: ${errorText(err)}`);
    }
  },

  createBranch: (name) => attempt("Create branch", () => backend.gitCreateBranch(name)).then(() => {}),
  checkout: (name, remote) => attempt(`Checkout ${name}`, () => backend.gitCheckout(name, remote)).then(() => {}),
  stash: () => attempt("Stash", () => backend.gitStash("")).then(() => {}),
  stashPop: () => attempt("Pop stash", () => backend.gitStashPop()).then(() => {}),
  init: () => attempt("Initialize repository", () => backend.gitInit()).then(() => {}),
}));

/** Loads the staged text of the active file for the gutter's change markers. */
async function loadBase() {
  const path = useEditors.getState().active;
  if (!path) return;
  const st = useGit.getState().state?.status;
  const file = st?.files.find((f) => f.path === path);
  if (!st || file?.index === "?") {
    setGitBase(path, null);
    return;
  }
  try {
    const res = await backend.gitShow(path, "");
    if (useEditors.getState().active === path) setGitBase(path, res.exists ? res.text : null);
  } catch {
    setGitBase(path, null);
  }
}

/** Subscribes to Git events; returns a cleanup function. */
export function installGit(): () => void {
  void backend.gitState().then((state) => {
    useGit.setState({ state });
    void loadBase();
  }, () => {});
  const offs = [
    useEditors.subscribe((s, prev) => {
      if (s.active !== prev.active) void loadBase();
    }),
    backend.on<GitState>("git:status", (state) => {
      const was = useGit.getState().state?.status;
      useGit.setState({ state });
      if (!state.status && was) clearGitBases();
      void loadBase();
      // keep open Git diff tabs current
      for (const t of useDiffs.getState().tabs) {
        if (t.kind === "git") void useGit.getState().openChanges(t.path, t.id.startsWith("git:index:"), false);
      }
    }),
    backend.on<GitRemoteDone>("git:remoteDone", (d) => {
      const tab = remoteTabs.get(d.terminalId);
      remoteTabs.delete(d.terminalId);
      if (tab) usePanel.getState().setExit(tab, d.code);
      if (d.code !== 0) {
        notify("error", `${d.command} failed (exit code ${d.code}).`, {
          actions: tab ? [{ label: "Show Output", run: () => usePanel.getState().activate(tab) }] : undefined,
        });
      }
    }),
    // a new folder: drop its predecessor's commit message
    useWorkspace.subscribe((s, prev) => {
      if (s.folder?.root !== prev.folder?.root) useGit.setState({ message: "", amend: false });
    }),
  ];
  return () => offs.forEach((off) => off());
}
