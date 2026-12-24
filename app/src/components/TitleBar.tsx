import { useEffect, useState } from "react";
import { Copy, Minus, Square, X } from "lucide-react";
import { desktopBridge } from "../lib/desktop";

/**
 * Fenster-Buttons (Minimieren/Maximieren/Schließen) für die Custom-Titelleiste.
 * In der Hauptansicht sitzen sie rechts in der Toolbar (die Toolbar selbst ist
 * die Drag-Leiste) – kein separater, doppelter Streifen mehr. Nur der
 * Boot-Screen nutzt die schmale TitleBar unten.
 */
export function WindowControls({ compact = false }: { compact?: boolean }) {
  const bridge = desktopBridge();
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!bridge) return null;

  const btn = compact
    ? "titlebar-no-drag flex h-full w-11 items-center justify-center text-muted transition-colors hover:bg-panel-3 hover:text-text"
    : "titlebar-no-drag flex h-7 w-9 items-center justify-center rounded-md text-muted transition-colors hover:bg-panel-3 hover:text-text";

  return (
    <div className={`flex ${compact ? "h-full items-stretch" : "items-center gap-0.5"}`}>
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
  );
}

/** Schmale Titelleiste nur für den Boot-Screen (dort gibt es noch keine Toolbar). */
export function TitleBar() {
  const bridge = desktopBridge();
  if (!bridge) return null;

  return (
    <div
      className="titlebar-drag flex h-9 shrink-0 select-none items-center border-b border-line bg-panel pl-2.5 pr-0"
      onDoubleClick={() => bridge.toggleMaximize()}
    >
      <div className="flex items-center gap-2">
        <img src="/logo.svg" alt="" className="h-4 w-4" draggable={false} />
        <span className="text-[11px] font-medium tracking-tight text-text">OpenFrame</span>
      </div>
      <div className="flex-1" />
      <WindowControls compact />
    </div>
  );
}
