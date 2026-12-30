import { Suspense, lazy, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import type { Tool } from "@openframe/shared";
import {
  Check,
  ChevronDown,
  Circle,
  Copy,
  FileJson,
  Frame,
  Hand,
  Image as ImageIcon,
  MousePointer2,
  Pencil,
  PlugZap,
  Plus,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
  Upload,
} from "lucide-react";
import { useEditor } from "../store/editor";
import { createExportArtifact, downloadBlob, exportDocumentJson, resolveExportTarget } from "../lib/export";
import { api } from "../lib/api";
import { insertImageFiles } from "../lib/imageInsert";
// Connect-Panel erst laden, wenn es gebraucht wird (kleinerer Start-Bundle).
const AgentConnectButton = lazy(() =>
  import("./AgentConnect").then((m) => ({ default: m.AgentConnectButton })),
);
import { WindowControls } from "./TitleBar";
import { desktopBridge } from "../lib/desktop";

/* ------------------------------------------------------------------ */
/* Logo                                                                */
/* ------------------------------------------------------------------ */

function Logo() {
  return (
    <div className="flex items-center gap-2 pl-1">
      <img src="/logo.svg" alt="OpenFrame" className="h-[21px] w-[21px]" draggable={false} />
      <span className="text-[13px] font-semibold tracking-tight text-text">OpenFrame</span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Projekt-Menü                                                        */
/* ------------------------------------------------------------------ */

function relativeDate(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return "gerade eben";
  if (minutes < 60) return `vor ${minutes} Min.`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `vor ${hours} Std.`;
  return `vor ${Math.round(hours / 24)} T.`;
}

function ProjectMenu() {
  const doc = useEditor((s) => s.doc);
  const projects = useEditor((s) => s.projects);
  const projectId = useEditor((s) => s.projectId);
  const switchProject = useEditor((s) => s.switchProject);
  const createProject = useEditor((s) => s.createProject);
  const renameProject = useEditor((s) => s.renameProject);
  const duplicateProject = useEditor((s) => s.duplicateProject);
  const removeProject = useEditor((s) => s.removeProject);
  const refreshProjects = useEditor((s) => s.refreshProjects);
  const importProject = useEditor((s) => s.importProject);

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [sortMode, setSortMode] = useState<"updatedAt" | "name" | "nodeCount">("updatedAt");
  const [importError, setImportError] = useState<string | null>(null);
  const [trashItems, setTrashItems] = useState<Awaited<ReturnType<typeof api.listTrash>>>([]);
  const [trashConfirmFile, setTrashConfirmFile] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const visibleProjects = projects
    .filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) =>
      sortMode === "name"
        ? a.name.localeCompare(b.name, "de")
        : sortMode === "nodeCount"
          ? (b.nodeCount ?? 0) - (a.nodeCount ?? 0)
          : a.updatedAt < b.updatedAt
            ? 1
            : -1,
    );

  const onImportFile = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    try {
      const parsed = JSON.parse(await file.text()) as Parameters<typeof importProject>[0];
      await importProject(parsed);
      setOpen(false);
    } catch (error) {
      setImportError(
        error instanceof Error
          ? `Import fehlgeschlagen: ${error.message} – Die Datei muss ein gültiges OpenFrame-Projekt (.openframe.json) sein.`
          : "Import fehlgeschlagen.",
      );
    }
  };
  const [renaming, setRenaming] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  if (!doc) return null;

  return (
    <div ref={wrapperRef} className="relative flex items-center gap-0.5">
      {renaming ? (
        <input
          autoFocus
          defaultValue={doc.name}
          onBlur={(event) => {
            const value = event.target.value.trim();
            if (value && value !== doc.name) void renameProject(value);
            setRenaming(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") {
              event.currentTarget.value = doc.name;
              event.currentTarget.blur();
            }
          }}
          className="h-6 w-40 rounded border border-accent/60 bg-panel-2 px-1.5 text-[11px] text-text outline-none"
        />
      ) : (
        <button
          onClick={() => {
            const next = !open;
            setOpen(next);
            if (next) {
              void refreshProjects();
              void api.listTrash().then(setTrashItems).catch(() => setTrashItems([]));
            }
          }}
          className="flex h-6 max-w-[220px] items-center gap-1 rounded px-1.5 text-[11px] text-muted transition-colors hover:bg-panel-2 hover:text-text"
        >
          <span className="truncate">{doc.name}</span>
          <ChevronDown className={`h-3 w-3 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      )}
      <button
        onClick={() => setRenaming(true)}
        title="Projekt umbenennen"
        className="flex h-6 w-6 items-center justify-center rounded text-faint transition-colors hover:bg-panel-2 hover:text-text"
      >
        <Pencil className="h-3 w-3" />
      </button>

      {open && (
        <div className="fade-in absolute left-0 top-full z-50 mt-1 w-72 rounded-lg border border-line bg-panel p-1.5 shadow-2xl shadow-black/40">
          <div className="px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.12em] text-faint">
            Projekte{search ? ` · ${visibleProjects.length} von ${projects.length}` : ""}
          </div>
          <div className="flex gap-1 px-1 pb-1.5">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Projekt suchen…"
              aria-label="Projekte durchsuchen"
              className="h-6 min-w-0 flex-1 rounded border border-line bg-panel-2 px-1.5 text-[11px] text-text outline-none focus:border-accent/60"
            />
            <select
              value={sortMode}
              onChange={(event) => setSortMode(event.target.value as typeof sortMode)}
              aria-label="Sortierung"
              title="Sortierung"
              className="h-6 rounded border border-line bg-panel-2 px-1 text-[10px] text-muted outline-none"
            >
              <option value="updatedAt">Zuletzt geändert</option>
              <option value="name">Name</option>
              <option value="nodeCount">Objekte</option>
            </select>
          </div>
          {importError && <p className="px-2 pb-1.5 text-[10px] leading-relaxed text-danger">{importError}</p>}
          <div className="max-h-72 overflow-y-auto">
            {visibleProjects.length === 0 && (
              <p className="px-2 py-3 text-center text-[10px] text-faint">
                {search ? `Keine Projekte für „${search}“` : "Keine Projekte vorhanden"}
              </p>
            )}
            {visibleProjects.map((project) => (
              <div
                key={project.id}
                className={`group flex items-center gap-1 rounded-lg px-1 transition-colors ${
                  project.id === projectId ? "bg-accent-soft" : "hover:bg-panel-3"
                }`}
              >
                {renamingId === project.id ? (
                  <input
                    autoFocus
                    defaultValue={project.name}
                    onClick={(event) => event.stopPropagation()}
                    onBlur={(event) => {
                      const value = event.target.value.trim();
                      if (value && value !== project.name) void renameProject(value);
                      setRenamingId(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.currentTarget.blur();
                      if (event.key === "Escape") {
                        event.currentTarget.value = project.name;
                        event.currentTarget.blur();
                      }
                    }}
                    className="my-1 h-7 min-w-0 flex-1 rounded border border-accent/60 bg-panel-2 px-1.5 text-[11px] text-text outline-none"
                  />
                ) : (
                  <button
                    onClick={() => {
                      setOpen(false);
                      if (project.id !== projectId) void switchProject(project.id);
                    }}
                    className={`flex min-w-0 flex-1 items-center gap-2 px-1 py-1.5 text-left text-[11px] ${
                      project.id === projectId ? "text-text" : "text-muted group-hover:text-text"
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{project.name}</span>
                      <span className="block text-[9px] text-faint">
                        {relativeDate(project.updatedAt)}
                        {project.nodeCount !== undefined ? ` · ${project.nodeCount} Objekte` : ""}
                      </span>
                    </span>
                    {project.id === projectId && <Check className="h-3 w-3 shrink-0 text-accent" />}
                  </button>
                )}

                {confirmDeleteId === project.id ? (
                  <span className="flex shrink-0 items-center gap-1 pr-1">
                    <button
                      onClick={() => {
                        setConfirmDeleteId(null);
                        setOpen(false);
                        void removeProject(project.id);
                      }}
                      className="rounded bg-danger px-1.5 py-0.5 text-[9px] font-medium text-white"
                    >
                      Löschen
                    </button>
                    <button
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded px-1 py-0.5 text-[9px] text-muted hover:text-text"
                    >
                      Abbrechen
                    </button>
                  </span>
                ) : (
                  <span className="flex shrink-0 items-center gap-0.5 pr-1 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      title="Umbenennen"
                      onClick={() => setRenamingId(project.id)}
                      className="flex h-5 w-5 items-center justify-center rounded text-faint hover:bg-panel-2 hover:text-text"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      title="Duplizieren"
                      onClick={() => {
                        setOpen(false);
                        void duplicateProject(project.id);
                      }}
                      className="flex h-5 w-5 items-center justify-center rounded text-faint hover:bg-panel-2 hover:text-text"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                    <button
                      title="Löschen"
                      onClick={() => setConfirmDeleteId(project.id)}
                      className="flex h-5 w-5 items-center justify-center rounded text-faint hover:bg-panel-2 hover:text-danger"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </span>
                )}
              </div>
            ))}
          </div>
          <div className="my-1 h-px bg-line" />
          <button
            onClick={() => {
              setOpen(false);
              void createProject(`Design ${projects.length + 1}`);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] text-muted transition-colors hover:bg-panel-3 hover:text-text"
          >
            <Plus className="h-3 w-3" /> Neues Projekt
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".openframe.json,application/json"
            className="hidden"
            onChange={(event) => {
              void onImportFile(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <button
            onClick={() => importInputRef.current?.click()}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] text-muted transition-colors hover:bg-panel-3 hover:text-text"
          >
            <Upload className="h-3 w-3" /> Projekt importieren (.openframe.json)
          </button>
          {trashItems.length > 0 && (
            <>
              <div className="my-1 h-px bg-line" />
              <div className="px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.12em] text-faint">
                Papierkorb (30 Tage)
              </div>
              {trashItems.map((item) => (
                <div key={item.file} className="flex items-center gap-1 px-2 py-1 text-[11px] text-muted">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-text">{item.name}</span>
                    <span className="block text-[9px] text-faint">gelöscht {relativeDate(item.deletedAt)}</span>
                  </span>
                  {trashConfirmFile === item.file ? (
                    <span className="flex shrink-0 items-center gap-1">
                      <button
                        onClick={() => {
                          void api.deleteTrashPermanently(item.file).then(() => api.listTrash().then(setTrashItems));
                          setTrashConfirmFile(null);
                        }}
                        className="rounded bg-danger px-1.5 py-0.5 text-[9px] font-medium text-white"
                      >
                        Endgültig
                      </button>
                      <button onClick={() => setTrashConfirmFile(null)} className="rounded px-1 py-0.5 text-[9px] text-muted hover:text-text">
                        Abbrechen
                      </button>
                    </span>
                  ) : (
                    <span className="flex shrink-0 items-center gap-1">
                      <button
                        onClick={() => {
                          void api.restoreTrash(item.file).then(async (doc) => {
                            await api.listTrash().then(setTrashItems).catch(() => {});
                            setOpen(false);
                            await switchProject(doc.id);
                          });
                        }}
                        className="rounded border border-line px-1.5 py-0.5 text-[9px] text-muted transition-colors hover:border-accent/60 hover:text-accent"
                      >
                        Wiederherstellen
                      </button>
                      <button
                        onClick={() => setTrashConfirmFile(item.file)}
                        title="Endgültig löschen"
                        className="flex h-5 w-5 items-center justify-center rounded text-faint transition-colors hover:bg-panel-2 hover:text-danger"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </span>
                  )}
                </div>
              ))}
            </>
          )}
          <p className="px-2 pb-1 pt-1.5 text-[9px] leading-relaxed text-faint">
            Projekte liegen lokal in <span className="font-mono text-muted">./projects/</span> als{" "}
            <span className="font-mono text-muted">.openframe.json</span>. Gelöschte Projekte landen im Papierkorb
            (30 Tage, wiederherstellbar).
          </p>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Speicher-/Live-Status                                               */
/* ------------------------------------------------------------------ */

function SaveIndicator() {
  const saveState = useEditor((s) => s.saveState);
  const saveError = useEditor((s) => s.saveError);
  const lastSavedAt = useEditor((s) => s.lastSavedAt);
  const saveNow = useEditor((s) => s.saveNow);
  const live = useEditor((s) => s.liveConnected);
  const liveRetryInMs = useEditor((s) => s.liveRetryInMs);

  const label =
    saveState === "saving"
      ? "Speichert…"
      : saveState === "error"
        ? "Speicherfehler"
        : saveState === "saved"
          ? "Gespeichert"
          : "Bereit";
  const dot =
    saveState === "error" ? "bg-danger" : saveState === "saving" ? "animate-pulse bg-warning" : "bg-success/70";
  const savedText = lastSavedAt ? new Date(lastSavedAt).toLocaleTimeString("de-DE") : null;

  return (
    <div className="flex items-center gap-2 text-[10px] text-faint">
      {saveState === "error" ? (
        <button
          onClick={() => void saveNow()}
          title={`Speichern fehlgeschlagen: ${saveError ?? label}${savedText ? `\nZuletzt erfolgreich gespeichert: ${savedText} Uhr` : "\nNoch nie erfolgreich gespeichert"}\nKlicken zum erneuten Versuchen`}
          className="flex items-center gap-1 text-danger transition-colors hover:text-danger/80"
        >
          <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
          <span className="hidden 2xl:inline">{label} – erneut versuchen</span>
        </button>
      ) : (
        <span
          className="flex items-center gap-1"
          title={savedText ? `${label} · zuletzt ${savedText} Uhr` : label}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
          <span className="hidden 2xl:inline">{label}</span>
        </span>
      )}
      <span
        title={
          live
            ? "Mit dem MCP-Server verbunden – KI-Änderungen erscheinen live"
            : liveRetryInMs > 0
              ? `Offline – nächster Verbindungsversuch in ${Math.ceil(liveRetryInMs / 1000)} s (MCP-Änderungen erscheinen nicht live)`
              : "Nicht mit dem MCP-Server verbunden"
        }
        className={`flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] transition-colors ${
          live ? "border-success/30 bg-success/10 text-success" : "border-line text-faint"
        }`}
      >
        <span className={`h-1 w-1 rounded-full ${live ? "bg-success" : "bg-faint"}`} />
        {live ? "Live" : "Offline"}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Werkzeuge                                                           */
/* ------------------------------------------------------------------ */

const TOOLS: Array<{ tool: Tool; icon: ReactNode; shortcut: string; label: string }> = [
  { tool: "select", icon: <MousePointer2 className="h-3.5 w-3.5" />, shortcut: "V", label: "Auswahl" },
  { tool: "frame", icon: <Frame className="h-3.5 w-3.5" />, shortcut: "F", label: "Frame" },
  { tool: "rectangle", icon: <Square className="h-3.5 w-3.5" />, shortcut: "R", label: "Rechteck" },
  { tool: "ellipse", icon: <Circle className="h-3.5 w-3.5" />, shortcut: "O", label: "Ellipse" },
  { tool: "text", icon: <Type className="h-3.5 w-3.5" />, shortcut: "T", label: "Text" },
  { tool: "hand", icon: <Hand className="h-3.5 w-3.5" />, shortcut: "H", label: "Hand" },
];

function ImageToolButton() {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const open = () => inputRef.current?.click();
    window.addEventListener("openframe:insert-image", open);
    return () => window.removeEventListener("openframe:insert-image", open);
  }, []);

  return (
    <>
      <button
        onClick={() => inputRef.current?.click()}
        title="Bild einfügen (I)"
        className="flex h-7 w-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-panel-3 hover:text-text"
      >
        <ImageIcon className="h-3.5 w-3.5" />
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          if (files.length) void insertImageFiles(files);
          event.target.value = "";
        }}
      />
    </>
  );
}

function ToolGroup() {
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);

  return (
    <div className="flex items-center gap-0.5 rounded-lg border border-line bg-panel-2 p-0.5">
      {TOOLS.map((entry) => (
        <button
          key={entry.tool}
          onClick={() => setTool(entry.tool)}
          title={`${entry.label} (${entry.shortcut})`}
          className={`flex h-7 w-8 items-center justify-center rounded-md transition-colors ${
            tool === entry.tool ? "bg-accent text-white" : "text-muted hover:bg-panel-3 hover:text-text"
          }`}
        >
          {entry.icon}
        </button>
      ))}
      <div className="mx-0.5 h-4 w-px bg-line" />
      <ImageToolButton />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Export                                                              */
/* ------------------------------------------------------------------ */

function ExportButtons() {
  const [busy, setBusy] = useState(false);

  // Gleiches Exportziel wie im Inspector (Node / Mehrfachauswahl / Seite),
  // statt nur das erste ausgewählte Objekt zu berücksichtigen.
  const getTarget = () => {
    const { doc, selection } = useEditor.getState();
    if (!doc) return null;
    return { doc, resolved: resolveExportTarget(doc, selection) };
  };

  const exportSvg = async () => {
    const ctx = getTarget();
    if (!ctx || busy) return;
    setBusy(true);
    try {
      const includeEffects = useEditor.getState().exportIncludeEffects;
      const artifact = await createExportArtifact(ctx.resolved.target, { scale: 2, format: "SVG" }, includeEffects);
      downloadBlob(artifact.filename, artifact.blob);
    } catch (error) {
      console.error(error);
    } finally {
      setBusy(false);
    }
  };

  const exportPng = async () => {
    const ctx = getTarget();
    if (!ctx || busy) return;
    setBusy(true);
    try {
      const includeEffects = useEditor.getState().exportIncludeEffects;
      const artifact = await createExportArtifact(ctx.resolved.target, { scale: 2, format: "PNG" }, includeEffects);
      downloadBlob(artifact.filename, artifact.blob);
    } catch (error) {
      console.error(error);
    } finally {
      setBusy(false);
    }
  };

  const exportJson = () => {
    const ctx = getTarget();
    if (ctx) exportDocumentJson(ctx.doc);
  };

  const buttonClass =
    "flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-panel-3 hover:text-text disabled:opacity-30";

  return (
    <div className="flex items-center gap-0.5">
      <button onClick={() => void exportSvg()} disabled={busy} title="Als SVG exportieren (Auswahl, sonst Seite)" className={buttonClass}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 4h6l3 4 3-4h4" />
          <path d="M4 20h6l3-4 3 4h4" />
          <path d="M12 8v8" />
        </svg>
      </button>
      <button onClick={() => void exportPng()} disabled={busy} title="Als PNG exportieren (2×)" className={buttonClass}>
        <ImageIcon className="h-3.5 w-3.5" />
      </button>
      <button onClick={exportJson} title="Als JSON exportieren" className={buttonClass}>
        <FileJson className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Toolbar                                                             */
/* ------------------------------------------------------------------ */

export function Toolbar() {
  const past = useEditor((s) => s.past.length);
  const future = useEditor((s) => s.future.length);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);

  // In der Desktop-App IST die Toolbar die Titelleiste: Kopfzeile ziehen =
  // Fenster bewegen, Doppelklick auf freie Fläche = maximieren (s. styles.css).
  const onHeaderDoubleClick = (e: ReactMouseEvent<HTMLElement>) => {
    if (e.target === e.currentTarget) desktopBridge()?.toggleMaximize();
  };

  return (
    <header
      onDoubleClick={onHeaderDoubleClick}
      className="titlebar-drag grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b border-line bg-panel px-2"
    >
      <div className="flex min-w-0 items-center gap-2">
        <Logo />
        <div className="mx-0.5 h-5 w-px bg-line" />
        <ProjectMenu />
        <SaveIndicator />
      </div>

      <div className="justify-self-center">
        <ToolGroup />
      </div>

      <div className="flex items-center justify-end gap-0.5">
        <button
          onClick={undo}
          disabled={past === 0}
          title="Rückgängig (Strg+Z)"
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-panel-3 hover:text-text disabled:opacity-30"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={redo}
          disabled={future === 0}
          title="Wiederholen (Strg+Shift+Z)"
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-panel-3 hover:text-text disabled:opacity-30"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>
        <div className="mx-1 h-5 w-px bg-line" />
        <ExportButtons />
        <Suspense
          fallback={
            <span className="ml-1 flex h-7 items-center gap-1.5 rounded-md bg-accent-soft px-2.5 text-[11px] font-medium text-accent">
              <PlugZap className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Connect Agent</span>
            </span>
          }
        >
          <AgentConnectButton />
        </Suspense>
        <WindowControls />
      </div>
    </header>
  );
}
