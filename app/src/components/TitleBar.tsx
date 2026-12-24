import { useEffect, useState } from "react";
import { Copy, Minus, Square, X } from "lucide-react";
import { desktopBridge } from "../lib/desktop";
import { useEditor } from "../store/editor";

/**
 * Eigene Titelleiste für die Desktop-App (Electron, rahmenloses Fenster).
 * Im Browser (npm run dev) wird sie ausgeblendet – dort gibt es keinen
 * nativen Rahmen zu ersetzen. Drag per -webkit-app-region (s. styles.css).
 */
export function TitleBar() {
  const bridge = desktopBridge();
  const doc = useEditor((s) => s.doc);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!bridge) return;
    let disposed = false;
    void bridge.isMaximized().then((m) => {
      if (!disposed) setMaximized(m);
    });
    const off = bridge.onMaximizedChange(setMaximized);
    return () => {
      disposed = true;
      off();
    };
  }, [bridge]);

  if (!bridge) return null;

  const btn =
    "titlebar-no-drag flex h-full w-11 items-center justify-center text-muted transition-colors hover:bg-panel-3 hover:text-text";

  return (
    <div
      className="titlebar-drag flex h-9 shrink-0 select-none items-center border-b border-line bg-panel pl-2.5 pr-0"
      onDoubleClick={() => bridge.toggleMaximize()}
      title=""
    >
      <div className="flex min-w-0 items-center gap-2">
        <img src="/logo.svg" alt="" className="h-4 w-4 shrink-0" draggable={false} />
        <span className="text-[11px] font-medium tracking-tight text-text">OpenFrame</span>
        {doc && (
          <>
            <span className="h-3.5 w-px bg-line" />
            <span className="max-w-[420px] truncate text-[11px] text-faint">
              {doc.name} · Design &amp; Prototyping
            </span>
          </>
        )}
      </div>

      <div className="flex-1" />

      <div className="flex h-full items-stretch">
        <button className={btn} onClick={() => bridge.minimize()} title="Minimieren" aria-label="Minimieren">
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          className={btn}
          onClick={() => bridge.toggleMaximize()}
          title={maximized ? "Wiederherstellen" : "Maximieren"}
          aria-label={maximized ? "Wiederherstellen" : "Maximieren"}
        >
          {maximized ? <Copy className="h-3 w-3 -scale-x-100" /> : <Square className="h-3 w-3" />}
        </button>
        <button
          className={`${btn} hover:bg-danger hover:text-white`}
          onClick={() => bridge.close()}
          title="Schließen"
          aria-label="Schließen"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
