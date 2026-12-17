// Browser-preview only (mock backend), so screenshots can show a working state:
// `?open=a/b.php,c.php` expands the folders of and opens the listed files;
// `?quick=text` then opens the quick input with that text.
import { backend } from "../ipc";
import { useEditors, useQuickInput, useWorkspace } from "../state";

export async function applyPreviewParams() {
  if (!backend.isMock) return;
  const params = new URLSearchParams(location.search);
  const files = params.get("open")?.split(",").filter(Boolean) ?? [];
  for (const file of files) {
    const parts = file.split("/");
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join("/");
      if (!useWorkspace.getState().expanded[dir]) await useWorkspace.getState().toggle(dir);
    }
    await useEditors.getState().open(file);
  }
  const quick = params.get("quick");
  if (quick !== null) useQuickInput.getState().show(quick);
}
