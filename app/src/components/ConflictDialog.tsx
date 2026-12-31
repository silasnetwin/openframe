import { useState } from "react";
import { AlertTriangle, CloudDownload, Upload } from "lucide-react";
import { useEditor } from "../store/editor";

/**
 * Modal für verlorene Aktualisierungen / Revisionskonflikte (#31).
 *
 * Erscheint, wenn ein autosave-PUT mit 409 (`revision_conflict`) abgelehnt
 * wurde, weil ein anderer Client (z. B. ein MCP-Agent oder zweiter Editor)
 * das Projekt zwischenzeitlich gespeichert hat. Der Nutzer wählt zwischen
 * dem Serverstand (eigene ungepeicherte Basis-Änderungen verwerfen) oder dem
 * erzwungenen Überschreiben (fremde Änderungen ersetzen).
 */
export function ConflictDialog() {
  const conflict = useEditor((s) => s.conflict);
  const resolveConflict = useEditor((s) => s.resolveConflict);
  const [pending, setPending] = useState<"adopt" | "overwrite" | null>(null);

  if (!conflict) return null;

  const serverName = conflict.current?.name ?? "Projekt";
  const serverUpdated = conflict.current?.updatedAt
    ? new Date(conflict.current.updatedAt).toLocaleString()
    : "unbekannt";

  const choose = async (mode: "adopt" | "overwrite") => {
    if (pending) return;
    setPending(mode);
    try {
      await resolveConflict(mode);
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4">
      <div
        className="fade-in w-full max-w-md overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl shadow-black/60"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="conflict-title"
        aria-describedby="conflict-desc"
      >
        <div className="flex items-start gap-3 border-b border-line px-5 py-4">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-warning/15 text-warning">
            <AlertTriangle className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="conflict-title" className="text-[14px] font-semibold text-text">
              Projekt wurde extern geändert
            </h2>
            <p id="conflict-desc" className="mt-0.5 text-[11px] leading-relaxed text-muted">
              Ein anderer Editor oder Agent hat <span className="text-text">{serverName}</span> gespeichert, während
              du hier Änderungen gemacht hast. Dein Stand basiert auf einer älteren Revision.
            </p>
          </div>
        </div>

        <div className="space-y-3 px-5 py-4">
          <div className="rounded-xl border border-line bg-panel-2 px-4 py-3 text-[11px] leading-relaxed text-muted">
            <div className="flex items-center justify-between gap-3">
              <span>Server-Revision</span>
              <span className="font-mono text-text">#{conflict.revision}</span>
            </div>
            <div className="mt-1 flex items-center justify-between gap-3">
              <span>Letzte Server-Änderung</span>
              <span className="text-text">{serverUpdated}</span>
            </div>
          </div>
          <p className="text-[11px] leading-relaxed text-faint">
            <strong className="text-muted">Übernehmen</strong> lädt den neueren Serverstand (deine Änderungen seit dem
            letzten Speichern gehen verloren). <strong className="text-muted">Überschreiben</strong> speichert deinen
            Stand trotzdem und ersetzt damit die externe Version.
          </p>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-line px-5 py-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => void choose("overwrite")}
            disabled={pending !== null}
            data-testid="conflict-overwrite"
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-danger/40 px-3.5 py-2 text-[12px] font-medium text-danger transition-colors hover:bg-danger/10 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Upload className="h-3.5 w-3.5" />
            {pending === "overwrite" ? "Wird gespeichert…" : "Meine Version überschreiben"}
          </button>
          <button
            type="button"
            onClick={() => void choose("adopt")}
            disabled={pending !== null}
            data-testid="conflict-adopt"
            autoFocus
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-3.5 py-2 text-[12px] font-medium text-white transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-60"
          >
            <CloudDownload className="h-3.5 w-3.5" />
            {pending === "adopt" ? "Wird geladen…" : "Server-Version übernehmen"}
          </button>
        </div>
      </div>
    </div>
  );
}
