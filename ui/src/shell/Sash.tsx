import type { PointerEvent } from "react";

/** A drag handle between two areas. onDrag gets the pointer position in window coordinates. */
export function Sash({ direction, onDrag }: { direction: "vertical" | "horizontal"; onDrag(x: number, y: number): void }) {
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    document.body.classList.add(direction === "vertical" ? "resizing-x" : "resizing-y");
    let frame = 0;
    const move = (ev: globalThis.PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => onDrag(ev.clientX, ev.clientY));
    };
    const up = () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      document.body.classList.remove("resizing-x", "resizing-y");
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  return <div className={`sash sash-${direction}`} onPointerDown={onPointerDown} />;
}
