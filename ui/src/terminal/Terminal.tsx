import { useEffect, useRef } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { backend, errorText, type TerminalData, type TerminalExit } from "../ipc";

const theme = {
  background: "#15171c",
  foreground: "#d2d6de",
  cursor: "#d2d6de",
  selectionBackground: "#2f3a4f",
  black: "#1e2128",
  red: "#f07178",
  green: "#c3e88d",
  yellow: "#ffcb6b",
  blue: "#82aaff",
  magenta: "#c79bff",
  cyan: "#89ddff",
  white: "#d2d6de",
  brightBlack: "#697080",
  brightRed: "#ff8b92",
  brightGreen: "#d4f2a5",
  brightYellow: "#ffdb8b",
  brightBlue: "#a5c2ff",
  brightMagenta: "#dcbcff",
  brightCyan: "#aee9ff",
  brightWhite: "#ffffff",
};

/**
 * One terminal session: an xterm.js view on a Go pty. Without sessionId a shell
 * starts when the component mounts; with it, the view shows a process Go already
 * started (an Artisan run). The process is killed when the component unmounts.
 */
export function Terminal({ visible, sessionId }: { visible: boolean; sessionId?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const termRef = useRef<XTerm | null>(null);

  useEffect(() => {
    const term = new XTerm({
      theme,
      fontFamily: getComputedStyle(document.documentElement).getPropertyValue("--mono").trim() || "monospace",
      fontSize: 13,
      lineHeight: 1.2,
      cursorBlink: true,
      scrollback: 5000,
      allowProposedApi: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current!);
    termRef.current = term;
    fitRef.current = fit;

    // GPU rendering when available; the DOM renderer is the fallback.
    void import("@xterm/addon-webgl")
      .then(({ WebglAddon }) => {
        if (!termRef.current) return;
        const webgl = new WebglAddon();
        webgl.onContextLoss(() => webgl.dispose());
        term.loadAddon(webgl);
      })
      .catch(() => {});

    let id: string | null = null;
    let disposed = false;
    const offs: Array<() => void> = [];

    safeFit(fit);
    let exited = false;
    const connect = (sid: string) => {
      id = sid;
      offs.push(
        backend.on<TerminalData>("terminal:data", (e) => {
          if (e.id === id) term.write(e.data);
        }),
        backend.on<TerminalExit>("terminal:exit", (e) => {
          if (e.id !== id) return;
          exited = true;
          term.write(`\r\n\x1b[2m[process exited with code ${e.code}]\x1b[0m\r\n`);
        }),
      );
      // Go holds output until now, so nothing printed before subscribing is lost
      void backend.terminalAttach(sid).catch(() => {});
      void backend.terminalResize(sid, Math.max(term.cols, 2), Math.max(term.rows, 1)).catch(() => {});
    };
    if (sessionId) {
      connect(sessionId);
    } else {
      backend
        .terminalStart(Math.max(term.cols, 2), Math.max(term.rows, 1))
        .then((info) => {
          if (disposed) {
            void backend.terminalKill(info.id);
            return;
          }
          connect(info.id);
        })
        .catch((err) => term.write(`\x1b[31mCould not start a shell: ${errorText(err)}\x1b[0m\r\n`));
    }

    const input = term.onData((data) => {
      if (id && !exited) void backend.terminalWrite(id, data).catch(() => {});
    });
    const resize = term.onResize(({ cols, rows }) => {
      if (id && !exited) void backend.terminalResize(id, cols, rows).catch(() => {});
    });
    const observer = new ResizeObserver(() => safeFit(fit));
    observer.observe(host.current!);

    return () => {
      disposed = true;
      observer.disconnect();
      input.dispose();
      resize.dispose();
      offs.forEach((off) => off());
      if (id && !exited) void backend.terminalKill(id).catch(() => {});
      termRef.current = null;
      term.dispose();
    };
  }, []);

  // Focus when the user shows the terminal; on first mount (it loads lazily,
  // possibly well after startup) only when nothing else has focus.
  const mounted = useRef(false);
  useEffect(() => {
    const first = !mounted.current;
    mounted.current = true;
    if (!visible || !fitRef.current) return;
    safeFit(fitRef.current);
    const idle = document.activeElement === document.body || document.activeElement === null;
    if (!first || idle) termRef.current?.focus();
  }, [visible]);

  return <div ref={host} className="terminal-host" />;
}

function safeFit(fit: FitAddon) {
  try {
    fit.fit();
  } catch {
    // not laid out yet (hidden panel)
  }
}
