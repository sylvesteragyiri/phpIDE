import { useEffect, useRef } from "react";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap, lineNumbers, highlightSpecialChars, drawSelection } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { MergeView } from "@codemirror/merge";
import { useClaude, useDiffs, useEditors, useGit, type DiffTab } from "../../state";
import { languageFor } from "../../editor";
import { editorTheme, syntaxTheme } from "../../editor/theme";
import { Icon } from "../../shell/icons";

/**
 * A diff tab (EDT-014): original on the left, modified on the right. Claude's
 * proposals can be edited before accepting; Claude then saves exactly the right
 * side. Git changes offer Open File and Stage/Unstage.
 */
export function DiffView({ tab }: { tab: DiffTab }) {
  const host = useRef<HTMLDivElement>(null);
  const merge = useRef<MergeView | null>(null);

  useEffect(() => {
    let cancelled = false;
    const lang = languageFor((tab.absPath || tab.path).split(/[\\/]/).pop()!);
    void (lang.load ? lang.load() : Promise.resolve([])).then((language) => {
      if (cancelled) return;
      const common = [lineNumbers(), highlightSpecialChars(), drawSelection(), editorTheme, syntaxTheme, language];
      const readOnly = [EditorState.readOnly.of(true), EditorView.editable.of(false)];
      merge.current = new MergeView({
        parent: host.current!,
        a: { doc: tab.original, extensions: [...common, ...readOnly] },
        b: { doc: tab.modified, extensions: tab.editable ? [...common, history(), keymap.of([...defaultKeymap, ...historyKeymap])] : [...common, ...readOnly] },
        highlightChanges: true,
        gutter: true,
        collapseUnchanged: { margin: 3, minSize: 8 },
      });
    });
    return () => {
      cancelled = true;
      merge.current?.destroy();
      merge.current = null;
    };
  }, [tab.id, tab.original, tab.modified, tab.editable]);

  const right = () => merge.current?.b.state.doc.toString() ?? tab.modified;
  const name = tab.path || tab.absPath || "";

  return (
    <div className="diff-view">
      <div className="diff-bar">
        <Icon name={tab.kind === "claude" ? "claude" : "git"} size={14} />
        {tab.kind === "claude" ? (
          <span className="diff-title">
            Claude proposes {tab.isNew ? "a new file" : "changes to"} <strong>{name}</strong>
          </span>
        ) : (
          <span className="diff-title">
            <strong>{name}</strong>
          </span>
        )}
        <span className="dim diff-sides">
          {tab.originalLabel} ⟷ {tab.modifiedLabel}
        </span>
        <span className="spacer" />
        {tab.kind === "claude" ? <ClaudeActions tab={tab} right={right} /> : <GitActions tab={tab} />}
      </div>
      <div ref={host} className="diff-host" />
    </div>
  );
}

function ClaudeActions({ tab, right }: { tab: DiffTab; right(): string }) {
  const id = tab.id.slice("claude:".length);
  return (
    <>
      <button className="btn" onClick={() => void useClaude.getState().resolve(id, false)} title="Tell Claude no">
        Reject
      </button>
      <button className="btn primary" onClick={() => void useClaude.getState().resolve(id, true, right())} title="Claude saves the right side">
        <Icon name="check" size={14} /> Accept
      </button>
    </>
  );
}

function GitActions({ tab }: { tab: DiffTab }) {
  const staged = tab.id.startsWith("git:index:");
  return (
    <>
      <button
        className="btn"
        onClick={() => {
          useDiffs.getState().focus(null);
          void useEditors.getState().open(tab.path);
        }}
      >
        Open File
      </button>
      <button
        className="btn"
        onClick={() => void (staged ? useGit.getState().unstage([tab.path]) : useGit.getState().stage([tab.path]))}
        title={staged ? "Unstage the file's changes" : "Stage the file's changes"}
      >
        {staged ? "Unstage" : "Stage"}
      </button>
    </>
  );
}
