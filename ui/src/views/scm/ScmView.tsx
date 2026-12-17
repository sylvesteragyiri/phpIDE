import { useMemo, useState } from "react";
import type { GitFile } from "../../ipc";
import { FileIcon } from "../../components";
import { useContextMenu, useEditors, useGit, useWorkspace } from "../../state";
import { Icon } from "../../shell/icons";
import { gitMenu } from "../../shell/commands";
import { groups, letter, letterClass, LETTER_TITLE } from "./model";

/** Source Control: commit box and the staged, changed and conflicted files. */
export function ScmView() {
  const folder = useWorkspace((s) => s.folder);
  const { state, message, amend } = useGit();
  const git = useGit.getState();
  const st = state?.status;
  const g = useMemo(() => groups(st?.files ?? []), [st?.files]);

  const title = (
    <div className="view-title">
      <span>Source Control</span>
      {st && (
        <span className="view-actions">
          <button className="icon-btn" title="Commit (Ctrl+Enter)" onClick={() => void git.commit()}>
            <Icon name="check" />
          </button>
          <button className="icon-btn" title="Refresh" onClick={() => void git.refresh()}>
            <Icon name="refresh" />
          </button>
          <button
            className="icon-btn"
            title="More Actions…"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              useContextMenu.getState().show(r.left, r.bottom + 2, gitMenu());
            }}
          >
            ⋯
          </button>
        </span>
      )}
    </div>
  );

  let body: React.ReactNode;
  if (!folder) body = <Empty text="Open a folder to see its Git changes." />;
  else if (!folder.trusted)
    body = (
      <div className="view-empty">
        <p>Git can run programs named in a repository's configuration, so it runs only in trusted folders.</p>
        <button className="btn primary" onClick={() => void useWorkspace.getState().setTrusted(true)}>
          Trust Folder
        </button>
      </div>
    );
  else if (!state) body = <Empty text="Reading Git status…" />;
  else if (!state.available) body = <Empty text="Git was not found. Install it from git-scm.com and restart phpIDE." />;
  else if (state.error) body = <Empty text={state.error} />;
  else if (!st)
    body = (
      <div className="view-empty">
        <p>{folder.name} is not a Git repository.</p>
        <button className="btn primary" onClick={() => void git.init()}>
          Initialize Repository
        </button>
      </div>
    );
  else
    body = (
      <div className="scm">
        <div className="scm-commit">
          <textarea
            className="scm-message"
            placeholder={`Message (Ctrl+Enter to commit on "${st.branch || st.commit || "HEAD"}")`}
            value={message}
            rows={Math.min(8, Math.max(1, message.split("\n").length))}
            spellCheck={false}
            onChange={(e) => useGit.setState({ message: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && e.ctrlKey) {
                e.preventDefault();
                void git.commit();
              }
            }}
          />
          <div className="scm-commit-row">
            <button className="btn primary" onClick={() => void git.commit()} disabled={!message.trim() && !amend}>
              <Icon name="check" size={14} /> {amend ? "Amend" : "Commit"}
            </button>
            <label className="scm-amend" title="Replace the last commit">
              <input type="checkbox" checked={amend} onChange={(e) => useGit.setState({ amend: e.target.checked })} /> Amend
            </label>
          </div>
          {st.merging && <p className="scm-note">A merge is in progress: resolve the conflicts, stage the files and commit.</p>}
        </div>
        <div className="scm-files">
          {g.merge.length > 0 && <Group title="Merge Changes" files={g.merge} staged={false} />}
          {g.staged.length > 0 && <Group title="Staged Changes" files={g.staged} staged />}
          <Group title="Changes" files={g.changes} staged={false} />
          {st.files.length === 0 && <p className="scm-note">No changes.</p>}
        </div>
      </div>
    );

  return (
    <div className="view scm-view">
      {title}
      {body}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="view-empty">
      <p>{text}</p>
    </div>
  );
}

function Group({ title, files, staged }: { title: string; files: GitFile[]; staged: boolean }) {
  const [open, setOpen] = useState(true);
  const git = useGit.getState();
  if (files.length === 0 && title !== "Changes") return null;
  return (
    <div className="scm-group">
      <div className="scm-group-head" onClick={() => setOpen((o) => !o)}>
        <Icon name={open ? "chevronDown" : "chevronRight"} size={14} />
        <span className="scm-group-title">{title}</span>
        <span className="scm-actions" onClick={(e) => e.stopPropagation()}>
          {staged ? (
            <button className="icon-btn" title="Unstage All Changes" onClick={() => void git.unstageAll()}>
              <Icon name="minus" size={14} />
            </button>
          ) : (
            files.length > 0 && (
              <>
                <button className="icon-btn" title="Discard All Changes" onClick={() => void git.discard(files)}>
                  <Icon name="discard" size={14} />
                </button>
                <button className="icon-btn" title="Stage All Changes" onClick={() => void git.stage(files.map((f) => f.path))}>
                  <Icon name="plus" size={14} />
                </button>
              </>
            )
          )}
        </span>
        <span className="search-count">{files.length}</span>
      </div>
      {open && files.map((f) => <FileRow key={f.path} file={f} staged={staged} />)}
    </div>
  );
}

function FileRow({ file, staged }: { file: GitFile; staged: boolean }) {
  const git = useGit.getState();
  const name = file.path.split("/").pop()!;
  const dir = file.path.slice(0, Math.max(0, file.path.length - name.length - 1));
  const l = letter(file, staged);
  const deleted = l === "D";
  return (
    <div
      className={"scm-row" + (deleted ? " deleted" : "")}
      title={`${file.path}${file.origPath ? ` (renamed from ${file.origPath})` : ""} • ${LETTER_TITLE[l] ?? l}`}
      onClick={() => void git.openChanges(file.path, staged)}
    >
      <FileIcon name={name} size={16} />
      <span className="scm-name">{name}</span>
      <span className="scm-dir">{dir}</span>
      <span className="scm-actions" onClick={(e) => e.stopPropagation()}>
        {!deleted && (
          <button className="icon-btn" title="Open File" onClick={() => void useEditors.getState().open(file.path)}>
            <Icon name="files" size={14} />
          </button>
        )}
        {!staged && (
          <button className="icon-btn" title="Discard Changes" onClick={() => void git.discard([file])}>
            <Icon name="discard" size={14} />
          </button>
        )}
        {staged ? (
          <button className="icon-btn" title="Unstage Changes" onClick={() => void git.unstage([file.path])}>
            <Icon name="minus" size={14} />
          </button>
        ) : (
          <button className="icon-btn" title="Stage Changes" onClick={() => void git.stage([file.path])}>
            <Icon name="plus" size={14} />
          </button>
        )}
      </span>
      <span className={"scm-letter " + letterClass(l)}>{l}</span>
    </div>
  );
}
