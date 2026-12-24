import { Copy, Minus, Square, X } from "lucide-react";
import { useEffect, useState } from "react";
import mark from "./brand/mark.png";

/** The app's own window, when it runs in its window (not in the browser preview). */
const window_ = "__TAURI_INTERNALS__" in window ? import("@tauri-apps/api/window").then((m) => m.getCurrentWindow()) : null;

/**
 * The top of the window, drawn by the app so it sits on the same ground as the rest: the
 * brand, room to drag the window, and the three window buttons. A double click maximizes.
 */
export function TitleBar() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (!window_) return;
    let stop: (() => void) | undefined;
    window_.then(async (w) => {
      setMaximized(await w.isMaximized());
      stop = await w.onResized(async () => setMaximized(await w.isMaximized()));
    });
    return () => stop?.();
  }, []);
  const act = (what: "minimize" | "toggleMaximize" | "close") => () => void window_?.then((w) => w[what]());

  return (
    <header className="titlebar" data-tauri-drag-region>
      <span className="brand">
        <img src={mark} alt="" />
        <b>SnowMapPy</b>
      </span>
      <span className="window-buttons">
        <button type="button" aria-label="Minimize" onClick={act("minimize")}>
          <Minus aria-hidden="true" />
        </button>
        <button type="button" aria-label={maximized ? "Restore" : "Maximize"} onClick={act("toggleMaximize")}>
          {maximized ? <Copy aria-hidden="true" className="flip" /> : <Square aria-hidden="true" />}
        </button>
        <button type="button" className="close" aria-label="Close" onClick={act("close")}>
          <X aria-hidden="true" />
        </button>
      </span>
    </header>
  );
}
