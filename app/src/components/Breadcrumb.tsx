import { useMemo } from "react";
import { ChevronRight, Layers } from "lucide-react";
import { findNodePath, getActivePage } from "@openframe/shared";
import { useEditor } from "../store/editor";

/**
 * Pfad-Breadcrumb für die Drill-down-Auswahl (#87):
 * Seite › Frame › Gruppe › … › Node. Ein Klick auf ein Segment wählt diese
 * Node aus (ein Klick auf das Seiten-Segment leert die Auswahl).
 */
export function Breadcrumb() {
  const doc = useEditor((state) => state.doc);
  const selection = useEditor((state) => state.selection);
  const setSelection = useEditor((state) => state.setSelection);

  const path = useMemo(() => {
    if (!doc || selection.length !== 1) return null;
    const page = getActivePage(doc);
    return findNodePath(page.children, selection[0]!) ?? null;
  }, [doc, selection]);

  if (!doc) return null;
  const page = getActivePage(doc);

  // Mehrfachauswahl: kompakter Hinweis statt eines mehrdeutigen Pfads.
  if (selection.length > 1) {
    return (
      <nav
        aria-label="Auswahl-Pfad"
        className="pointer-events-auto absolute left-3 top-3 z-30 flex items-center gap-1.5 rounded-md border border-line bg-panel/90 px-2 py-1 text-[10.5px] text-muted shadow-lg backdrop-blur"
      >
        <Layers className="h-3 w-3 text-accent" />
        <span>{selection.length} Objekte ausgewählt</span>
      </nav>
    );
  }

  if (!path || path.length === 0) return null;

  const segments: Array<{ id: string; name: string; page?: boolean }> = [
    { id: page.id, name: page.name, page: true },
    ...path.map((node) => ({ id: node.id, name: node.name })),
  ];
  const lastId = segments[segments.length - 1]!.id;

  return (
    <nav
      aria-label="Auswahl-Pfad"
      data-testid="breadcrumb"
      className="pointer-events-auto absolute left-3 top-3 z-30 flex max-w-[62%] items-center gap-0.5 overflow-hidden rounded-md border border-line bg-panel/90 py-0.5 pl-1.5 pr-1 shadow-lg backdrop-blur"
    >
      {segments.map((segment, index) => {
        const current = segment.id === lastId;
        return (
          <span key={`${segment.id}-${index}`} className="flex min-w-0 items-center gap-0.5">
            {index > 0 && <ChevronRight className="h-3 w-3 shrink-0 text-faint" />}
            <button
              type="button"
              title={segment.page ? `${segment.name} (Auswahl aufheben)` : segment.name}
              aria-current={current ? "location" : undefined}
              onClick={() => setSelection(segment.page ? [] : [segment.id])}
              className={`max-w-[150px] truncate rounded px-1 py-0.5 text-[10.5px] transition-colors ${
                current ? "font-medium text-text" : "text-muted hover:bg-panel-3 hover:text-text"
              }`}
            >
              {segment.name}
            </button>
          </span>
        );
      })}
    </nav>
  );
}
