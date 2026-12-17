import { useEffect } from "react";
import { installKeybindings, Workbench } from "./shell";
import { applyPreviewParams } from "./shell/preview";
import { installAutoSave, installClaude, installCloseGuard, installFileWatching, installGit, installLsp, installSearch, useLaravel, useWorkspace } from "./state";
import "./theme/workbench.css";

export function App() {
  useEffect(() => {
    void useWorkspace.getState().init().then(applyPreviewParams);
    void useLaravel.getState().init();
    const uninstall = [installKeybindings(), installFileWatching(), installAutoSave(), installCloseGuard(), installClaude(), installSearch(), installGit(), installLsp()];
    return () => uninstall.forEach((off) => off());
  }, []);
  return <Workbench />;
}
