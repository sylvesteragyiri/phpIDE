import { useWorkspace } from "../state";
import { keyLabel } from "./commands";
import { Icon } from "./icons";

/** Shown in the editor area while no folder is open. */
export function Welcome() {
  const openFolder = useWorkspace((s) => s.openFolder);
  return (
    <div className="welcome">
      <div className="welcome-inner">
        <h1>phpIDE</h1>
        <p className="welcome-sub">A fast, Laravel-first IDE</p>
        <h2>Start</h2>
        <button className="welcome-link" onClick={() => void openFolder()}>
          <Icon name="folder" />
          Open Folder…
          <kbd>{keyLabel("Ctrl+O")}</kbd>
        </button>
        <p className="welcome-hint">
          Open a Laravel project folder to browse its files, edit code and use the terminal. You can also start phpIDE
          with a folder: <code>phpide path/to/project</code>
        </p>
      </div>
    </div>
  );
}
