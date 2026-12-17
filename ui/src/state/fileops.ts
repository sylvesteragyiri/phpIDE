// Explorer file operations: new file and folder, rename, delete, copy path.
import { backend, errorText } from "../ipc";
import { confirmAction } from "./dialog";
import { useEditors } from "./editors";
import { notify } from "./notifications";
import { useQuickInput } from "./quickinput";
import { useWorkspace } from "./workspace";

const INVALID = /[<>:"|?*\\\x00-\x1f]/;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

/** Checks a name typed for a new or renamed item; "a/b.php" creates folders. Returns an error or null. */
export function validateName(value: string, siblings: string[] = [], current?: string): string | null {
  const name = value.trim();
  if (!name) return "A file or folder name must be provided.";
  if (name.startsWith("/") || name.endsWith("/")) return "The name cannot start or end with /.";
  for (const part of name.split("/")) {
    if (part === "" || part === "." || part === "..") return `"${part || "/"}" is not a valid name part.`;
    if (INVALID.test(part)) return `The name "${part}" contains a character that is not allowed in file names.`;
    if (RESERVED.test(part)) return `"${part}" is a reserved name on Windows.`;
    if (/[. ]$/.test(part)) return `"${part}" cannot end with a dot or a space.`;
  }
  // "a/b.php" may go into an existing folder a; Go refuses an existing b.php.
  // A case-only rename of the item itself is allowed.
  if (!name.includes("/") && name !== current) {
    const clash = siblings.find((s) => s.toLowerCase() === name.toLowerCase() && s.toLowerCase() !== current?.toLowerCase());
    if (clash) return `A file or folder ${clash} already exists at this location.`;
  }
  return null;
}

const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const siblingNames = (dir: string) => (useWorkspace.getState().children[dir] ?? []).map((e) => e.name);

/** Folder an item is created in: the folder itself, or a file's folder. */
export function targetDir(path: string | null, isDir: boolean): string {
  if (!path) return "";
  return isDir ? path : parentOf(path);
}

async function reveal(dir: string, path: string) {
  const ws = useWorkspace.getState();
  // expand every folder down to the new item
  const parts = dir ? dir.split("/") : [];
  for (let i = 1; i <= parts.length; i++) {
    const d = parts.slice(0, i).join("/");
    if (!useWorkspace.getState().expanded[d]) await ws.toggle(d);
  }
  await useWorkspace.getState().reloadDirs([dir]);
  useWorkspace.getState().select(path);
}

export function newFile(dir: string) {
  useQuickInput.getState().showInput({
    prompt: dir ? `New file in ${dir}/` : "New file in the project folder",
    validate: (v) => validateName(v, siblingNames(dir)),
    async onAccept(name) {
      const path = join(dir, name.trim());
      try {
        await backend.createFile(path);
        await reveal(parentOf(path), path);
        await useEditors.getState().open(path);
      } catch (err) {
        notify("error", `Could not create ${path}: ${errorText(err)}`);
      }
    },
  });
}

export function newFolder(dir: string) {
  useQuickInput.getState().showInput({
    prompt: dir ? `New folder in ${dir}/` : "New folder in the project folder",
    validate: (v) => validateName(v, siblingNames(dir)),
    async onAccept(name) {
      const path = join(dir, name.trim());
      try {
        await backend.createFolder(path);
        await reveal(parentOf(path), path);
      } catch (err) {
        notify("error", `Could not create ${path}: ${errorText(err)}`);
      }
    },
  });
}

export function rename(path: string) {
  const dir = parentOf(path);
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  useQuickInput.getState().showInput({
    prompt: `Rename ${name}`,
    value: name,
    select: [0, dot > 0 ? dot : name.length],
    validate: (v) => (v.trim() === name ? null : validateName(v, siblingNames(dir), name)),
    async onAccept(value) {
      const to = join(dir, value.trim());
      if (to === path) return;
      try {
        await backend.renamePath(path, to);
        useEditors.getState().renamed(path, to);
        await useWorkspace.getState().reloadDirs([dir, parentOf(to)]);
        useWorkspace.getState().select(to);
      } catch (err) {
        notify("error", `Could not rename ${name}: ${errorText(err)}`);
      }
    },
  });
}

export async function remove(path: string, isDir: boolean) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const ok = await confirmAction(`Delete ${isDir ? "folder" : "file"} "${name}"?`, {
    message: isDir ? "The folder and everything in it will be deleted." : undefined,
    detail: "On Windows it goes to the Recycle Bin, where you can restore it. Elsewhere it is deleted permanently.",
    ok: "Delete",
    danger: true,
  });
  if (!ok) return;
  try {
    const res = await backend.deletePath(path);
    useEditors.getState().removed(path);
    await useWorkspace.getState().reloadDirs([parentOf(path)]);
    if (!res.trashed) notify("info", `${name} was deleted permanently.`);
  } catch (err) {
    notify("error", `Could not delete ${name}: ${errorText(err)}`);
  }
}

export function copyPath(path: string, relative: boolean) {
  const root = useWorkspace.getState().folder?.root ?? "";
  const sep = root.includes("\\") ? "\\" : "/";
  const text = relative ? path : root + sep + path.split("/").join(sep);
  void navigator.clipboard.writeText(text).catch(() => notify("error", "Could not copy to the clipboard."));
}
