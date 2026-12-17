import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useContextMenu } from "../state";
import { keyLabel } from "./commands";

/** Right-click menu (see state/contextmenu.ts). Closes on outside click, Escape, blur or scroll. */
export function ContextMenu() {
  const menu = useContextMenu((s) => s.menu);
  const close = useContextMenu((s) => s.close);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [index, setIndex] = useState(-1);

  useLayoutEffect(() => {
    if (!menu || !box.current) return;
    // keep the menu inside the window
    const r = box.current.getBoundingClientRect();
    setPos({ x: Math.min(menu.x, window.innerWidth - r.width - 4), y: Math.min(menu.y, window.innerHeight - r.height - 4) });
    setIndex(-1);
    box.current.focus();
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && close();
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
    };
  }, [menu, close]);

  if (!menu) return null;
  const actions = menu.items.filter((i) => i !== "separator");
  const run = (i: number) => {
    const item = actions[i];
    if (!item) return;
    close();
    item.run();
  };

  return (
    <div
      ref={box}
      className="context-menu"
      role="menu"
      tabIndex={-1}
      style={{ left: pos.x, top: pos.y }}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
        else if (e.key === "ArrowDown") setIndex((i) => (i + 1) % actions.length);
        else if (e.key === "ArrowUp") setIndex((i) => (i <= 0 ? actions.length - 1 : i - 1));
        else if (e.key === "Enter") run(index);
        else return;
        e.preventDefault();
      }}
    >
      {menu.items.map((item, k) => {
        if (item === "separator") return <div key={k} className="menu-sep" />;
        const i = actions.indexOf(item);
        return (
          <div
            key={k}
            role="menuitem"
            className={"menu-item" + (i === index ? " selected" : "") + (item.danger ? " danger" : "")}
            onMouseMove={() => i !== index && setIndex(i)}
            onClick={() => run(i)}
          >
            <span>{item.label}</span>
            {item.keys && <span className="menu-keys">{keyLabel(item.keys)}</span>}
          </div>
        );
      })}
    </div>
  );
}
