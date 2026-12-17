import { useEffect, useRef } from "react";
import { useDialog } from "../state";

/** The open modal dialog, if any (see state/dialog.ts). */
export function Dialog() {
  const d = useDialog((s) => s.current);
  const answer = useDialog((s) => s.answer);
  const box = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<Element | null>(null);

  useEffect(() => {
    if (!d) return;
    returnFocus.current = document.activeElement;
    box.current?.querySelector<HTMLButtonElement>("button.primary, button.danger, button")?.focus();
    return () => {
      if (returnFocus.current instanceof HTMLElement) returnFocus.current.focus();
    };
  }, [d]);

  if (!d) return null;
  return (
    <div className="modal-backdrop" onMouseDown={() => answer(null)}>
      <div
        ref={box}
        className="modal"
        role="alertdialog"
        aria-label={d.title}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            answer(null);
          }
        }}
      >
        <div className="modal-title">{d.title}</div>
        {d.message && <p className="modal-text">{d.message}</p>}
        {d.detail && <p className="modal-detail">{d.detail}</p>}
        <div className="modal-buttons">
          {d.buttons.map((b) => (
            <button key={b.id} className={"btn" + (b.primary ? " primary" : "") + (b.danger ? " danger" : "")} onClick={() => answer(b.id)}>
              {b.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
