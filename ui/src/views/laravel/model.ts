// Pure helpers for the Laravel view (tested in app.test.ts).
import type { ArtisanCommand } from "../../ipc";

export type CommandGroup = { namespace: string; commands: ArtisanCommand[] };

/** Groups commands by namespace (top-level ones first), keeping those that match filter. */
export function groupCommands(commands: ArtisanCommand[], filter: string): CommandGroup[] {
  const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const groups = new Map<string, ArtisanCommand[]>();
  for (const c of commands) {
    const hay = (c.name + " " + c.description).toLowerCase();
    if (!words.every((w) => hay.includes(w))) continue;
    const list = groups.get(c.namespace) ?? [];
    list.push(c);
    groups.set(c.namespace, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b)))
    .map(([namespace, cmds]) => ({ namespace, commands: cmds }));
}

/** Arguments as a shell would need them, for display only. */
export function quoteForDisplay(args: string[]): string {
  return args.map((a) => (a === "" || /[\s"'$`\\]/.test(a) ? `"${a.replace(/(["\\$`])/g, "\\$1")}"` : a)).join(" ");
}
