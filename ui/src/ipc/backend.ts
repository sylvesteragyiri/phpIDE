// Typed access to the Go services that Wails binds as window.go.<package>.<Struct>.<Method>,
// and to Wails events. In a plain browser (no Wails), an in-memory mock is used instead.

export type AppInfo = { version: string; os: string; arch: string };
/** trusted: the folder may run project code (Artisan); otherwise restricted mode. */
export type FolderInfo = { root: string; name: string; trusted?: boolean };
export type Entry = { name: string; path: string; isDir: boolean };
export type Document = {
  path: string;
  text: string;
  eol: "lf" | "crlf";
  size: number;
  bom: boolean;
  /** Unix microseconds; pass back as WriteRequest.baseModTime. */
  modTime: number;
  binary: boolean;
  tooLarge: boolean;
};
export type WriteRequest = {
  path: string;
  text: string;
  eol: "lf" | "crlf";
  bom: boolean;
  /** The modTime the editor last saw; 0 overwrites unconditionally. */
  baseModTime: number;
};
export type WriteResult = { conflict: boolean; modTime: number };
export type QuickOpenMatch = { path: string; positions: number[] };
export type QuickOpenResult = { items: QuickOpenMatch[]; total: number; files: number; indexing: boolean };
/** Payload of "fs:changed": paths created, written, removed or renamed. */
export type FsChanges = { root: string; paths: string[]; overflow: boolean };
export type TerminalInfo = { id: string; shell: string; cwd: string };
export type TerminalData = { id: string; data: string };
export type TerminalExit = { id: string; code: number };
export type DeleteResult = { trashed: boolean };

/* ---------- Laravel ---------- */

export type LaravelPackage = { name: string; label: string; version: string };
export type ProjectInfo = {
  isLaravel: boolean;
  version: string;
  name: string;
  env: string;
  packages: LaravelPackage[];
  hasSail: boolean;
};
export type RuntimeKind = "local" | "sail";
export type PhpRuntime = { kind: RuntimeKind; label: string; detail: string; available: boolean; problem?: string };
export type LaravelState = {
  root: string;
  project: ProjectInfo | null;
  runtimes: PhpRuntime[];
  runtime: RuntimeKind;
  detecting: boolean;
  trusted: boolean;
};
export type ArtisanArgument = { name: string; required: boolean; array: boolean; description: string; default: unknown };
export type ArtisanOption = {
  name: string;
  shortcut: string;
  acceptValue: boolean;
  valueRequired: boolean;
  multiple: boolean;
  description: string;
  default: unknown;
};
export type ArtisanCommand = {
  name: string;
  namespace: string;
  description: string;
  help: string;
  usage: string;
  arguments: ArtisanArgument[];
  options: ArtisanOption[];
};
export type ArtisanRunRequest = { args: string[]; cols: number; rows: number; confirmed: boolean };
export type ArtisanRunResult = { terminal?: TerminalInfo; command: string; needsConfirm?: string };
/** Payload of "artisan:finished". files are root-relative paths a make:* command created. */
export type ArtisanFinished = { terminalId: string; command: string; code: number; durationMs: number; files: string[] };

/* ---------- logs ---------- */

export type LogStatus = { available: boolean; file: string; exists: boolean; files: string[]; reset: boolean };
export type LogQuery = { levels: string[]; text: string; offset: number; limit: number };
export type LogRow = { id: number; time: string; level: string; channel: string; message: string; multi: boolean };
export type LogPage = { rows: LogRow[]; matches: number; total: number; dropped: number; counts: Record<string, number> };
export type LogFrame = { index: number; file: string; line: number; call: string; path: string; vendor: boolean };
export type LogDetail = {
  id: number;
  time: string;
  channel: string;
  level: string;
  message: string;
  context: string;
  details: string;
  raw: boolean;
  frames: LogFrame[];
};

/* ---------- routes ---------- */

/** One row of route:list; file/line point at the closure or controller method. */
export type Route = {
  method: string;
  uri: string;
  name: string;
  action: string;
  middleware: string[] | null;
  domain: string;
  file: string;
  line: number;
};

/* ---------- workspace search ---------- */

export type TextQuery = {
  pattern: string;
  regex: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
  /** Comma-separated globs; one without "/" matches a name at any depth. */
  include: string;
  exclude: string;
};
/** ranges are UTF-16 offsets into text; col is the first match's 1-based column in the file. */
export type LineMatch = { line: number; col: number; text: string; ranges: Array<[number, number]> };
export type FileMatches = { path: string; matches: LineMatch[] };
/** Payload of "search:results". */
export type TextResults = { id: number; files: FileMatches[] };
/** Payload of "search:done". */
export type TextDone = { id: number; matches: number; files: number; truncated: boolean; error?: string; durationMs: number };
export type ReplaceResult = { replaced: number; files: number; errors?: Record<string, string> };

/* ---------- Git ---------- */

/** Porcelain letters: "." unchanged, M, A, D, R, C, T, U; untracked files are "?" in both. */
export type GitFile = { path: string; origPath?: string; index: string; work: string; conflict: boolean };
export type GitStatus = {
  isRepo: boolean;
  branch: string;
  commit: string;
  upstream: string;
  ahead: number;
  behind: number;
  files: GitFile[];
  merging: boolean;
};
export type GitState = { available: boolean; trusted: boolean; status: GitStatus | null; error: string; busy: boolean };
export type GitBranch = { name: string; remote: boolean; current: boolean; upstream?: string; commit: string; date: string; subject: string };
export type GitRemoteOp = "pull" | "push" | "fetch" | "sync";
export type GitRemoteResult = { terminal: TerminalInfo; command: string };
/** Payload of "git:remoteDone". */
export type GitRemoteDone = { terminalId: string; command: string; code: number };

/* ---------- Claude Code ---------- */

export type ClaudeCLI = { found: boolean; path: string; source: string; version: string };
export type ClaudeStatus = {
  cli: ClaudeCLI;
  detecting: boolean;
  /** 0 when the IDE connection could not start. */
  port: number;
  /** A claude session is connected to phpIDE. */
  connected: boolean;
  client: string;
  error: string;
};
/** A change Claude proposes (payload of "claude:openDiff"). */
export type ClaudeDiff = {
  id: string;
  tabName: string;
  path: string;
  /** Root-relative; "" outside the folder. */
  rel: string;
  original: string;
  proposed: string;
  isNew: boolean;
};
/** 0-based, like the protocol. */
export type ClaudePosition = { line: number; character: number };
export type ClaudeEditorState = {
  tabs: Array<{ path: string; active: boolean; dirty: boolean }>;
  selection: { path: string; text: string; start: ClaudePosition; end: ClaudePosition } | null;
};

/* ---------- PHP language server ---------- */

export type LspStatus = {
  found: boolean;
  /** "Phpactor", "Intelephense", … */
  server: string;
  /** Where it was found: configured, PATH, npm, bundled. */
  source: string;
  running: boolean;
  starting: boolean;
  trusted: boolean;
  error: string;
};
/** 0-based; characters in UTF-16 code units, like JavaScript strings. */
export type LspPosition = { line: number; character: number };
export type LspRange = { start: LspPosition; end: LspPosition };
export type LspCompletion = {
  label: string;
  kind: string;
  detail?: string;
  doc?: string;
  insert: string;
  edit?: { range: LspRange; newText: string };
  sort?: string;
  filter?: string;
};
/** Path is folder-relative, or absolute outside the folder. */
export type LspLocation = { path: string; line: number; character: number };
export type LspSymbol = {
  name: string;
  kind: string;
  detail?: string;
  container?: string;
  path?: string;
  line: number;
  character: number;
  depth: number;
};
export type LspSeverity = "error" | "warning" | "info" | "hint";
export type LspDiagnostic = {
  line: number;
  character: number;
  endLine: number;
  endCharacter: number;
  severity: LspSeverity;
  message: string;
  source?: string;
  code?: string;
};
/** Payload of "lsp:diagnostics"; an empty list clears the file. */
export type LspFileDiagnostics = { path: string; items: LspDiagnostic[] };

export interface Backend {
  readonly isMock: boolean;
  appInfo(): Promise<AppInfo>;
  currentFolder(): Promise<FolderInfo | null>;
  openFolderDialog(): Promise<FolderInfo | null>;
  listDir(rel: string): Promise<Entry[]>;
  readFile(rel: string): Promise<Document>;
  /** Saves unless the file changed on disk since req.baseModTime (then conflict is set). */
  writeFile(req: WriteRequest): Promise<WriteResult>;
  quickOpen(query: string, limit: number): Promise<QuickOpenResult>;
  /** Starts a workspace text search; results arrive as "search:results", then "search:done". */
  textSearch(q: TextQuery): Promise<number>;
  cancelTextSearch(): Promise<void>;
  /** Replaces the query's matches in these files on disk. */
  textReplace(q: TextQuery, replacement: string, paths: string[]): Promise<ReplaceResult>;
  terminalStart(cols: number, rows: number): Promise<TerminalInfo>;
  terminalWrite(id: string, data: string): Promise<void>;
  terminalResize(id: string, cols: number, rows: number): Promise<void>;
  terminalKill(id: string): Promise<void>;
  /** Starts output delivery; call once subscribed to the terminal's events. */
  terminalAttach(id: string): Promise<void>;
  createFile(rel: string): Promise<void>;
  createFolder(rel: string): Promise<void>;
  renamePath(from: string, to: string): Promise<void>;
  /** Moves to the Recycle Bin where the platform has one (trashed), else deletes. */
  deletePath(rel: string): Promise<DeleteResult>;
  setTrusted(trusted: boolean): Promise<FolderInfo>;
  laravelState(): Promise<LaravelState>;
  laravelSetRuntime(kind: RuntimeKind): Promise<LaravelState>;
  artisanCommands(refresh: boolean): Promise<ArtisanCommand[]>;
  artisanRun(req: ArtisanRunRequest): Promise<ArtisanRunResult>;
  logsStatus(): Promise<LogStatus>;
  logsOpen(file: string): Promise<LogStatus>;
  logsQuery(q: LogQuery): Promise<LogPage>;
  logsEntry(id: number): Promise<LogDetail | null>;
  logsClear(): Promise<void>;
  logsTruncate(): Promise<void>;
  /** Runs route:list (cached until routes may have changed). */
  laravelRoutes(refresh: boolean): Promise<Route[]>;
  gitState(): Promise<GitState>;
  gitRefresh(): Promise<GitState>;
  gitStage(paths: string[]): Promise<void>;
  gitUnstage(paths: string[]): Promise<void>;
  /** Restores tracked files from the index; untracked files are deleted with deletePath. */
  gitDiscard(paths: string[]): Promise<void>;
  /** Returns the new commit's short id. */
  gitCommit(message: string, amend: boolean): Promise<string>;
  /** A file at "HEAD", or "" for the staged version. */
  gitShow(path: string, ref: "HEAD" | ""): Promise<{ text: string; exists: boolean }>;
  gitBranches(): Promise<GitBranch[]>;
  gitCheckout(name: string, remote: boolean): Promise<void>;
  gitCreateBranch(name: string): Promise<void>;
  gitStash(message: string): Promise<void>;
  gitStashPop(): Promise<void>;
  gitInit(): Promise<void>;
  /** Runs a pull/push/fetch/sync in a terminal tab. */
  gitRemote(op: GitRemoteOp, cols: number, rows: number): Promise<GitRemoteResult>;
  claudeStatus(): Promise<ClaudeStatus>;
  /** Looks for the CLI again. */
  claudeDetect(): Promise<ClaudeStatus>;
  /** Runs claude in a terminal in the open folder, connected to phpIDE. */
  claudeStart(cols: number, rows: number): Promise<TerminalInfo>;
  claudeReportEditors(state: ClaudeEditorState): Promise<void>;
  /** Adds a file to the prompt, with a 0-based line range (-1 for none). */
  claudeMention(path: string, lineStart: number, lineEnd: number): Promise<void>;
  /** Answers a proposed change; contents is what to save when accepted. */
  claudeResolveDiff(id: string, accepted: boolean, contents: string): Promise<void>;
  lspStatus(): Promise<LspStatus>;
  /** Stops the server; it starts again on the next request. */
  lspRestart(): Promise<LspStatus>;
  lspDidOpen(path: string, text: string): Promise<void>;
  /** Sends the full new text. */
  lspDidChange(path: string, text: string): Promise<void>;
  lspDidClose(path: string): Promise<void>;
  lspDidSave(path: string): Promise<void>;
  lspCompletion(path: string, line: number, character: number): Promise<LspCompletion[]>;
  /** Markdown, or "". */
  lspHover(path: string, line: number, character: number): Promise<string>;
  lspDefinition(path: string, line: number, character: number): Promise<LspLocation[]>;
  lspReferences(path: string, line: number, character: number): Promise<LspLocation[]>;
  lspDocumentSymbols(path: string): Promise<LspSymbol[]>;
  lspWorkspaceSymbols(query: string): Promise<LspSymbol[]>;
  lspDiagnostics(): Promise<LspFileDiagnostics[]>;
  setDirtyCount(n: number): Promise<void>;
  /** Closes the window without asking about unsaved changes. */
  quit(): Promise<void>;
  /** Subscribes to a backend event; returns an unsubscribe function. */
  on<T>(event: string, cb: (data: T) => void): () => void;
}

type Fn = (...args: unknown[]) => Promise<unknown>;
type WailsWindow = Window & {
  go?: Record<string, Record<string, Record<string, Fn>>>;
  runtime?: {
    EventsOn(name: string, cb: (data: unknown) => void): (() => void) | void;
    EventsOff(name: string): void;
  };
};

function createWailsBackend(w: WailsWindow): Backend {
  const call = <T>(pkg: string, struct: string, method: string, ...args: unknown[]) =>
    w.go![pkg][struct][method](...args) as Promise<T>;
  return {
    isMock: false,
    appInfo: () => call("app", "App", "GetInfo"),
    currentFolder: () => call("workspace", "Service", "Current"),
    openFolderDialog: () => call("workspace", "Service", "OpenFolderDialog"),
    listDir: (rel) => call("workspace", "Service", "ListDir", rel),
    readFile: (rel) => call("files", "Service", "Read", rel),
    writeFile: (req) => call("files", "Service", "Write", req),
    quickOpen: (query, limit) => call("search", "Service", "QuickOpen", query, limit),
    textSearch: (q) => call("search", "Service", "Search", q),
    cancelTextSearch: () => call("search", "Service", "CancelSearch"),
    textReplace: (query, replacement, paths) => call("search", "Service", "Replace", { query, replacement, paths }),
    terminalStart: (cols, rows) => call("terminal", "Service", "Start", cols, rows),
    terminalWrite: (id, data) => call("terminal", "Service", "Write", id, data),
    terminalResize: (id, cols, rows) => call("terminal", "Service", "Resize", id, cols, rows),
    terminalKill: (id) => call("terminal", "Service", "Kill", id),
    terminalAttach: (id) => call("terminal", "Service", "Attach", id),
    createFile: (rel) => call("files", "Service", "CreateFile", rel),
    createFolder: (rel) => call("files", "Service", "CreateFolder", rel),
    renamePath: (from, to) => call("files", "Service", "Rename", from, to),
    deletePath: (rel) => call("files", "Service", "Delete", rel),
    setTrusted: (trusted) => call("workspace", "Service", "SetTrusted", trusted),
    laravelState: () => call("laravel", "Service", "State"),
    laravelSetRuntime: (kind) => call("laravel", "Service", "SetRuntime", kind),
    artisanCommands: (refresh) => call("laravel", "Service", "Commands", refresh),
    artisanRun: (req) => call("laravel", "Service", "Run", req),
    logsStatus: () => call("logs", "Service", "Status"),
    logsOpen: (file) => call("logs", "Service", "Open", file),
    logsQuery: (q) => call("logs", "Service", "Query", q),
    logsEntry: (id) => call("logs", "Service", "Entry", id),
    logsClear: () => call("logs", "Service", "Clear"),
    logsTruncate: () => call("logs", "Service", "Truncate"),
    laravelRoutes: (refresh) => call("laravel", "Service", "Routes", refresh),
    gitState: () => call("git", "Service", "State"),
    gitRefresh: () => call("git", "Service", "Refresh"),
    gitStage: (paths) => call("git", "Service", "Stage", paths),
    gitUnstage: (paths) => call("git", "Service", "Unstage", paths),
    gitDiscard: (paths) => call("git", "Service", "Discard", paths),
    gitCommit: (message, amend) => call("git", "Service", "Commit", message, amend),
    gitShow: (path, ref) => call("git", "Service", "Show", path, ref),
    gitBranches: () => call("git", "Service", "Branches"),
    gitCheckout: (name, remote) => call("git", "Service", "Checkout", name, remote),
    gitCreateBranch: (name) => call("git", "Service", "CreateBranch", name),
    gitStash: (message) => call("git", "Service", "Stash", message),
    gitStashPop: () => call("git", "Service", "StashPop"),
    gitInit: () => call("git", "Service", "Init"),
    gitRemote: (op, cols, rows) => call("git", "Service", "Remote", { op, cols, rows }),
    claudeStatus: () => call("claude", "Service", "Status"),
    claudeDetect: () => call("claude", "Service", "Detect"),
    claudeStart: (cols, rows) => call("claude", "Service", "Start", cols, rows),
    claudeReportEditors: (state) => call("claude", "Service", "ReportEditors", state),
    claudeMention: (path, a, b) => call("claude", "Service", "Mention", path, a, b),
    claudeResolveDiff: (id, accepted, contents) => call("claude", "Service", "ResolveDiff", id, accepted, contents),
    lspStatus: () => call("lsp", "Service", "Status"),
    lspRestart: () => call("lsp", "Service", "Restart"),
    lspDidOpen: (path, text) => call("lsp", "Service", "DidOpen", path, text),
    lspDidChange: (path, text) => call("lsp", "Service", "DidChange", path, text),
    lspDidClose: (path) => call("lsp", "Service", "DidClose", path),
    lspDidSave: (path) => call("lsp", "Service", "DidSave", path),
    lspCompletion: (path, line, ch) => call("lsp", "Service", "Completion", path, line, ch),
    lspHover: (path, line, ch) => call("lsp", "Service", "Hover", path, line, ch),
    lspDefinition: (path, line, ch) => call("lsp", "Service", "Definition", path, line, ch),
    lspReferences: (path, line, ch) => call("lsp", "Service", "References", path, line, ch),
    lspDocumentSymbols: (path) => call("lsp", "Service", "DocumentSymbols", path),
    lspWorkspaceSymbols: (query) => call("lsp", "Service", "WorkspaceSymbols", query),
    lspDiagnostics: () => call("lsp", "Service", "Diagnostics"),
    setDirtyCount: (n) => call("app", "App", "SetDirtyCount", n),
    quit: () => call("app", "App", "Quit"),
    on<T>(event: string, cb: (data: T) => void) {
      const off = w.runtime!.EventsOn(event, cb as (data: unknown) => void);
      return typeof off === "function" ? off : () => w.runtime!.EventsOff(event);
    },
  };
}

const w = window as WailsWindow;
// the mock loads only in a plain browser, keeping it out of the app's startup chunk
export const backend: Backend = w.go?.workspace ? createWailsBackend(w) : (await import("./mock")).createMockBackend();

/** True when a readFile failure means the file does not exist. */
export function isNotFound(err: unknown): boolean {
  return /file not found$/.test(errorText(err));
}

/** Error text from a rejected backend call (Wails rejects with a string). */
export function errorText(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  return String(err);
}
