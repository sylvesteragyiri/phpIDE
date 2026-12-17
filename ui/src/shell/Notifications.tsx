import { useNotifications } from "../state";
import { Icon } from "./icons";

export function Notifications() {
  const notices = useNotifications((s) => s.notices);
  const dismiss = useNotifications((s) => s.dismiss);
  if (notices.length === 0) return null;
  return (
    <div className="toasts" role="status">
      {notices.map((n) => (
        <div key={n.id} className={"toast " + n.kind}>
          <div className="toast-row">
            <Icon name={n.kind === "info" ? "bell" : "error"} />
            <span className="toast-text">{n.text}</span>
            <button className="icon-btn" title="Dismiss" onClick={() => dismiss(n.id)}>
              <Icon name="close" size={14} />
            </button>
          </div>
          {n.actions && (
            <div className="toast-actions">
              {n.actions.map((a, i) => (
                <button
                  key={a.label}
                  className={"btn" + (i === 0 ? " primary" : "")}
                  onClick={() => {
                    dismiss(n.id);
                    a.run();
                  }}
                >
                  {a.label}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
