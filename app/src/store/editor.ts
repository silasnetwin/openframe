import { create } from "zustand";
import type { ExportPreset, OpenFrameDocument, ProjectSummary, SceneNode, SceneOp, Tool } from "@openframe/shared";
import { applyOps, cloneNode, createId, createNode, findNode, findNodePath, getActivePage, nodeContains, walkNodes } from "@openframe/shared";
import { api, ProjectConflictError } from "../lib/api";

export type SaveState = "idle" | "saving" | "saved" | "error";

/** Ein erkannter Speicherkonflikt (#31) mit dem aktuellen Serverstand. */
export interface ConflictState {
  revision: number;
  current: OpenFrameDocument;
  message: string;
}

/** Ergebnis eines Speicherversuchs – der Live-Bridge-Pfad nutzt den Konfliktfall. */
export type SaveNowResult =
  | { status: "saved" | "skipped"; revision: number | null }
  | { status: "conflict"; revision: number; current: OpenFrameDocument }
  | { status: "error"; message: string };

export interface ContextMenuState {
  x: number;
  y: number;
  kind: "node" | "canvas";
  nodeId?: string;
  world?: { x: number; y: number };
}

interface SelectionEntry {
  node: SceneNode;
  path: SceneNode[];
}

/** Zwischenablage-Eintrag: Node plus ID seines Elternknotens (null = Seitenebene), damit Paste die Struktur erhält. */
export interface ClipboardEntry {
  node: SceneNode;
  parentId: string | null;
}

/** Einheitlicher Versatz für Duplikate/Einfügen. */
const CLONE_OFFSET = 24;

interface Viewport {
  x: number;
  y: number;
}

interface EditorState {
  booted: boolean;
  bootError: string | null;
  projectId: string | null;
  projects: ProjectSummary[];
  doc: OpenFrameDocument | null;
  selection: string[];
  tool: Tool;
  zoom: number;
  pan: Viewport;
  editingTextId: string | null;
  saveState: SaveState;
  /** Letzte Speicher-Fehlermeldung (#32) – wird in der Toolbar mit Zeitpunkt + Retry gezeigt. */
  saveError: string | null;
  /** Zeitpunkt des letzten erfolgreichen Speicherns (ISO) oder null. */
  lastSavedAt: string | null;
  /**
   * Letzte bekannte Server-Revision für die optimistische Sperre (#31).
   * Wird beim Laden, nach erfolgreichem Speichern und bei 409 aktualisiert.
   * Unabhängig von den Undo-Snapshots, damit Undo die Basis-Revision nicht
   * zurückdreht.
   */
  baseRevision: number | null;
  /** Aktiver Speicherkonflikt (409) – zeigt den Übernehmen/Überschreiben-Dialog. */
  conflict: ConflictState | null;
  liveConnected: boolean;
  /** Geplantes Reconnect-Delay in ms (0 = verbunden/kein Versuch geplant, #55). */
  liveRetryInMs: number;
  /** Node, auf den nach dem Laden zentriert werden soll (?frame=<id>). */
  focusNodeId: string | null;
  /** Größe des Canvas-Viewports in CSS-Pixeln (für Einfüge-Positionen). */
  viewportSize: { width: number; height: number };
  /** Interner Node-Zwischenablage-Speicher für Strg+C/Strg+V (inkl. ursprünglichem Elternknoten). */
  clipboard: ClipboardEntry[];
  past: OpenFrameDocument[];
  future: OpenFrameDocument[];
  /** Aktuelles Rechtsklick-Menü (Canvas oder Ebenen-Baum). */
  contextMenu: ContextMenuState | null;
  /** Export-Vorgaben pro Auswahlziel (Key = exportTargetKey). */
  exportPresets: Record<string, ExportPreset[]>;
  /** Schatten/Glow in die Export-Bounds einrechnen (sonst exakte Frame-Größe). */
  exportIncludeEffects: boolean;
  /** Zähler, um das Export-Panel im Inspector in den Blick zu scrollen. */
  focusExportTick: number;

  bootstrap: () => Promise<void>;
  syncProjectFromUrl: () => Promise<void>;
  retryBootstrap: () => void;
  openProject: (doc: OpenFrameDocument) => void;
  refreshProjects: () => Promise<void>;
  switchProject: (id: string) => Promise<void>;
  createProject: (name: string) => Promise<void>;
  importProject: (doc: OpenFrameDocument) => Promise<OpenFrameDocument>;
  renameProject: (name: string) => Promise<void>;
  duplicateProject: (id: string) => Promise<void>;
  removeProject: (id: string) => Promise<void>;

  setSelection: (ids: string[]) => void;
  toggleSelection: (id: string) => void;
  setTool: (tool: Tool) => void;
  setViewport: (zoom: number, pan: Viewport) => void;
  setEditingText: (id: string | null) => void;
  setLiveConnected: (connected: boolean, retryInMs?: number) => void;
  setActivePage: (pageId: string) => void;
  setFocusNode: (id: string | null) => void;
  setViewportSize: (size: { width: number; height: number }) => void;
  copySelected: () => void;
  pasteClipboard: () => void;
  openContextMenu: (menu: ContextMenuState) => void;
  closeContextMenu: () => void;
  bringForward: () => void;
  sendBackward: () => void;
  bringToFront: () => void;
  sendToBack: () => void;
  reorderSelection: (action: "forward" | "backward" | "front" | "back") => void;
  alignSelection: (mode: "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom") => void;
  distributeSelection: (axis: "horizontal" | "vertical") => void;
  groupSelected: () => void;
  ungroupSelected: () => void;
  convertSelectionToFrame: () => void;
  toggleSelectedVisibility: () => void;
  toggleSelectedLock: () => void;
  createFrameAt: (x: number, y: number) => void;
  addExportPreset: (key: string) => void;
  updateExportPreset: (key: string, id: string, patch: Partial<ExportPreset>) => void;
  removeExportPreset: (key: string, id: string) => void;
  setExportIncludeEffects: (value: boolean) => void;
  focusExport: () => void;

  pushHistory: () => void;
  commit: (updater: (doc: OpenFrameDocument) => OpenFrameDocument) => void;
  mutateSilent: (updater: (doc: OpenFrameDocument) => OpenFrameDocument) => void;
  updateNode: (id: string, patch: Record<string, unknown>, opts?: { history?: boolean }) => void;
  updateNodesSilent: (patches: Record<string, Record<string, unknown>>) => void;
  addNode: (node: SceneNode, parentId?: string | null) => void;
  deleteSelected: () => void;
  duplicateSelected: () => void;
  nudgeSelection: (dx: number, dy: number) => void;
  undo: () => void;
  redo: () => void;
  applyRemoteOps: (ops: SceneOp[]) => OpenFrameDocument;
  saveNow: () => Promise<SaveNowResult>;
  /** Konflikt auflösen (#31): Serverstand übernehmen oder lokale Version erzwingen. */
  resolveConflict: (mode: "adopt" | "overwrite") => Promise<void>;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let lastHistoryKey = "";
let lastHistoryAt = 0;
let bootStarted = false;
/**
 * Serialisierte Speicherkette (#31): Alle PUTs (Autosave, Bridge, Wechsel,
 * beforeunload) laufen hintereinander, damit nicht zwei PUTs mit derselben
 * Basis-Revision einen falschen 409-Konflikt erzeugen.
 */
let saveChain: Promise<unknown> = Promise.resolve();
/** Dokumentreferenz des letzten bestätigt gespeicherten Stands (Dirty-Check). */
let savedDocRef: OpenFrameDocument | null = null;

function scheduleSave(get: () => EditorState): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void get().saveNow();
  }, 650);
}

function slugifyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** ?project= akzeptiert volle ID, ID-Präfix, Namen oder Slug. */
function matchProject(param: string, projects: ProjectSummary[]): ProjectSummary | null {
  const needle = param.trim().toLowerCase();
  if (!needle) return null;
  return (
    projects.find((p) => p.id === param) ??
    projects.find((p) => p.id.toLowerCase() === needle) ??
    projects.find((p) => p.id.toLowerCase().startsWith(needle)) ??
    projects.find((p) => p.name.toLowerCase() === needle) ??
    projects.find((p) => slugifyName(p.name) === needle) ??
    null
  );
}

function existingIds(doc: OpenFrameDocument, ids: string[]): string[] {
  const all = new Set<string>();
  for (const page of doc.pages) {
    const walk = (nodes: SceneNode[]) => {
      for (const node of nodes) {
        all.add(node.id);
        if (node.children) walk(node.children);
      }
    };
    walk(page.children);
  }
  return ids.filter((id) => all.has(id));
}

/* ------------------------------------------------------------------ */
/* Auswahl-/Ebenen-Helfer (Reihenfolge, Gruppen, Frames)                */
/* ------------------------------------------------------------------ */

function topLevelSelection(doc: OpenFrameDocument, selection: string[]): SelectionEntry[] {
  const page = getActivePage(doc);
  const selectedSet = new Set(selection);
  const out: SelectionEntry[] = [];
  for (const id of selection) {
    const path = findNodePath(page.children, id);
    if (!path?.length) continue;
    if (path.slice(0, -1).some((ancestor) => selectedSet.has(ancestor.id))) continue;
    out.push({ node: path[path.length - 1]!, path });
  }
  return out;
}

/** Absolute Position des Eltern-Koordinatensystems (ignoriert Rotation). */
function originOfPath(path: SceneNode[]): { x: number; y: number } {
  let x = 0;
  let y = 0;
  for (let i = 0; i < path.length - 1; i++) {
    x += path[i]!.x;
    y += path[i]!.y;
  }
  return { x, y };
}

function findListContaining(nodes: SceneNode[], id: string): { list: SceneNode[]; index: number } | null {
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    if (node.id === id) return { list: nodes, index: i };
    if (node.children?.length) {
      const inner = findListContaining(node.children, id);
      if (inner) return inner;
    }
  }
  return null;
}

type OrderAction = "forward" | "backward" | "front" | "back";

function reorderNodes(doc: OpenFrameDocument, selectedIds: Set<string>, action: OrderAction): boolean {
  let changed = false;
  const visit = (list: SceneNode[]) => {
    const hasSelected = list.some((node) => selectedIds.has(node.id));
    if (hasSelected) {
      if (action === "forward") {
        for (let i = list.length - 2; i >= 0; i--) {
          if (selectedIds.has(list[i]!.id) && !selectedIds.has(list[i + 1]!.id)) {
            const tmp = list[i]!;
            list[i] = list[i + 1]!;
            list[i + 1] = tmp;
            changed = true;
          }
        }
      } else if (action === "backward") {
        for (let i = 1; i < list.length; i++) {
          if (selectedIds.has(list[i]!.id) && !selectedIds.has(list[i - 1]!.id)) {
            const tmp = list[i]!;
            list[i] = list[i - 1]!;
            list[i - 1] = tmp;
            changed = true;
          }
        }
      } else {
        const selected = list.filter((node) => selectedIds.has(node.id));
        const rest = list.filter((node) => !selectedIds.has(node.id));
        const ordered = action === "front" ? [...rest, ...selected] : [...selected, ...rest];
        if (ordered.some((node, i) => node !== list[i])) {
          list.splice(0, list.length, ...ordered);
          changed = true;
        }
      }
    }
    for (const node of list) {
      if (node.children?.length) visit(node.children);
    }
  };
  visit(getActivePage(doc).children);
  return changed;
}

function wrapSelection(
  doc: OpenFrameDocument,
  entries: SelectionEntry[],
  build: (bounds: { x: number; y: number; width: number; height: number }, children: SceneNode[]) => SceneNode,
): { next: OpenFrameDocument; wrapper: SceneNode } | null {
  const next = structuredClone(doc);
  const nextPage = getActivePage(next);
  const ids = new Set(entries.map((entry) => entry.node.id));
  const paths = entries
    .map((entry) => findNodePath(nextPage.children, entry.node.id))
    .filter((path): path is SceneNode[] => !!path?.length);
  if (paths.length !== entries.length) return null;

  const pathKey = (path: SceneNode[]) => path.slice(0, -1).map((node) => node.id).join("/");
  const firstKey = pathKey(paths[0]!);
  const sameParent = paths.every((path) => pathKey(path) === firstKey);
  const firstParentPath = paths[0]!.slice(0, -1);
  const parent = firstParentPath.length ? firstParentPath[firstParentPath.length - 1]! : null;
  const parentAbs = { x: 0, y: 0 };
  for (const ancestor of firstParentPath) {
    parentAbs.x += ancestor.x;
    parentAbs.y += ancestor.y;
  }

  const absById = new Map<string, { x: number; y: number }>();
  const nodeById = new Map<string, SceneNode>();
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const path of paths) {
    const node = path[path.length - 1]!;
    const origin = originOfPath(path);
    const abs = { x: origin.x + node.x, y: origin.y + node.y };
    absById.set(node.id, abs);
    nodeById.set(node.id, node);
    minX = Math.min(minX, abs.x);
    minY = Math.min(minY, abs.y);
    maxX = Math.max(maxX, abs.x + node.width);
    maxY = Math.max(maxY, abs.y + node.height);
  }

  let orderedIds: string[];
  let insertAt = -1;
  if (sameParent) {
    const originalList = parent ? parent.children ?? [] : nextPage.children;
    orderedIds = originalList.filter((node) => ids.has(node.id)).map((node) => node.id);
    const topIndex = originalList.reduce((acc, node, index) => (ids.has(node.id) ? index : acc), -1);
    insertAt = originalList.slice(0, topIndex + 1).filter((node) => !ids.has(node.id)).length;
  } else {
    const order = new Map<string, number>();
    let index = 0;
    walkNodes(nextPage.children, (node) => {
      order.set(node.id, index);
      index += 1;
    });
    orderedIds = [...ids].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  }

  for (const id of ids) {
    const found = findListContaining(nextPage.children, id);
    if (found) found.list.splice(found.index, 1);
  }

  const children = orderedIds.map((id) => {
    const node = nodeById.get(id)!;
    const abs = absById.get(id)!;
    node.x = abs.x - minX;
    node.y = abs.y - minY;
    return node;
  });

  const bounds = { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
  const wrapper = build(bounds, children);

  if (sameParent) {
    const targetList = parent ? (parent.children ??= []) : nextPage.children;
    targetList.splice(Math.max(0, Math.min(insertAt, targetList.length)), 0, wrapper);
    wrapper.x = bounds.x - parentAbs.x;
    wrapper.y = bounds.y - parentAbs.y;
  } else {
    wrapper.x = bounds.x;
    wrapper.y = bounds.y;
    nextPage.children.push(wrapper);
  }

  next.updatedAt = new Date().toISOString();
  return { next, wrapper };
}

export const useEditor = create<EditorState>((set, get) => ({
  booted: false,
  bootError: null,
  projectId: null,
  projects: [],
  doc: null,
  selection: [],
  tool: "select",
  zoom: 1,
  pan: { x: 80, y: 80 },
  editingTextId: null,
  saveState: "idle",
  saveError: null,
  lastSavedAt: null,
  baseRevision: 0,
  conflict: null,
  liveConnected: false,
  liveRetryInMs: 0,
  focusNodeId: null,
  viewportSize: { width: 0, height: 0 },
  clipboard: [],
  past: [],
  future: [],
  contextMenu: null,
  exportPresets: {},
  exportIncludeEffects: true,
  focusExportTick: 0,

  bootstrap: async () => {
    if (bootStarted) return;
    bootStarted = true;
    try {
      const projects = await api.listProjects();
      // Query direkt vor Auswahl lesen, damit ein während des Bootstraps
      // geänderter Deep-Link Vorrang vor dem Standardprojekt behält.
      const params = new URLSearchParams(window.location.search);
      const projectParam = params.get("project")?.trim() ?? "";
      const frameParam = params.get("frame");
      const selectParam = params.get("select");
      let doc: OpenFrameDocument;

      if (projectParam) {
        const match = matchProject(projectParam, projects);
        // Auch unbekannte IDs nicht stillschweigend durch das Default-Projekt
        // ersetzen – der angeforderte Deep-Link muss sichtbar Vorrang haben.
        doc = await api.getProject(match?.id ?? projectParam);
      } else if (projects.length) {
        doc = await api.getProject(projects[0]!.id);
      } else {
        doc = await api.createProject("Mein erstes Design");
      }

      set({ booted: true, bootError: null });
      get().openProject(doc);

      // Deep-Link anwenden: ?frame=<id> (Seite + Fokus), sonst ?select=<id>
      if (frameParam) {
        const targetPage = doc.pages.find((page) => findNode(page.children, frameParam));
        if (targetPage) {
          const current = get().doc;
          if (current) set({ doc: { ...current, activePageId: targetPage.id } });
          set({ selection: [frameParam], focusNodeId: frameParam });
        }
      } else if (selectParam) {
        set({ selection: [selectParam] });
      }

      await get().refreshProjects();
    } catch (error) {
      bootStarted = false;
      set({
        bootError:
          error instanceof Error
            ? `${error.message} – Läuft der OpenFrame-Server? (npm run dev:server)`
            : "Unbekannter Fehler beim Laden.",
      });
    }
  },

  syncProjectFromUrl: async () => {
    const projectParam = new URLSearchParams(window.location.search).get("project")?.trim();
    if (!projectParam || projectParam === get().projectId) return;
    try {
      const projects = get().projects.length ? get().projects : await api.listProjects();
      const match = matchProject(projectParam, projects);
      const doc = await api.getProject(match?.id ?? projectParam);
      get().openProject(doc);
      set({ projects });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unbekannter Fehler";
      set({ bootError: `Projekt aus dem Link konnte nicht geöffnet werden: ${message}` });
    }
  },

  retryBootstrap: () => {
    bootStarted = false;
    set({ bootError: null });
    void get().bootstrap();
  },

  openProject: (doc) => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    set({
      doc,
      projectId: doc.id,
      bootError: null,
      selection: [],
      past: [],
      future: [],
      editingTextId: null,
      saveState: "saved",
      saveError: null,
      baseRevision: typeof doc.revision === "number" && Number.isFinite(doc.revision) ? doc.revision : 0,
      conflict: null,
      tool: "select",
      zoom: 1,
      pan: { x: 80, y: 80 },
      focusNodeId: null,
      contextMenu: null,
      exportPresets: {},
      exportIncludeEffects: true,
      focusExportTick: 0,
    });
    // Der geladene Stand entspricht dem Serverstand – nicht erneut PUTten.
    savedDocRef = doc;
    const url = new URL(window.location.href);
    url.searchParams.set("project", doc.id);
    window.history.replaceState(window.history.state, "", url);
  },

  refreshProjects: async () => {
    try {
      set({ projects: await api.listProjects() });
    } catch {
      /* Server nicht erreichbar – Liste bleibt */
    }
  },

  switchProject: async (id) => {
    if (id === get().projectId) return;
    await get().saveNow();
    const doc = await api.getProject(id);
    get().openProject(doc);
    await get().refreshProjects();
  },

  createProject: async (name) => {
    await get().saveNow();
    const doc = await api.createProject(name);
    get().openProject(doc);
    await get().refreshProjects();
  },

  importProject: async (doc) => {
    await get().saveNow();
    const imported = await api.importProject(doc);
    get().openProject(imported);
    await get().refreshProjects();
    return imported;
  },

  renameProject: async (name) => {
    const { doc, projectId } = get();
    if (!doc || !projectId) return;
    try {
      const { project } = await api.renameProject(projectId, name);
      set((state) => ({
        doc: state.doc ? { ...state.doc, name: project.name } : state.doc,
        projects: state.projects.map((p) => (p.id === projectId ? project : p)),
      }));
    } catch (error) {
      console.error("[openframe] Umbenennen fehlgeschlagen", error);
    }
  },

  duplicateProject: async (id) => {
    try {
      const copy = await api.duplicateProject(id);
      get().openProject(copy);
      await get().refreshProjects();
    } catch (error) {
      console.error("[openframe] Duplizieren fehlgeschlagen", error);
    }
  },

  removeProject: async (id) => {
    try {
      await api.deleteProject(id);
      const remaining = await api.listProjects();
      set({ projects: remaining });
      if (id === get().projectId) {
        if (remaining.length) {
          const doc = await api.getProject(remaining[0]!.id);
          get().openProject(doc);
        } else {
          const doc = await api.createProject("Unbenannt");
          get().openProject(doc);
        }
        await get().refreshProjects();
      }
    } catch (error) {
      console.error("[openframe] Löschen fehlgeschlagen", error);
    }
  },

  setSelection: (ids) => set({ selection: ids }),
  toggleSelection: (id) =>
    set((state) => ({
      selection: state.selection.includes(id) ? state.selection.filter((x) => x !== id) : [...state.selection, id],
    })),
  setTool: (tool) => set({ tool }),
  setViewport: (zoom, pan) => set({ zoom, pan }),
  setFocusNode: (id) => set({ focusNodeId: id }),
  setViewportSize: (size) => set({ viewportSize: size }),

  copySelected: () => {
    const { doc, selection } = get();
    if (!doc || !selection.length) return;
    // Nur Top-Level-Auswahl kopieren: Kinder kopierter Frames hängen bereits im geklonten Teilbaum.
    const entries: ClipboardEntry[] = topLevelSelection(doc, selection).map(({ node, path }) => ({
      node: structuredClone(node),
      parentId: path.length > 1 ? path[path.length - 2]!.id : null,
    }));
    if (entries.length) set({ clipboard: entries });
  },

  pasteClipboard: () => {
    const { clipboard, doc } = get();
    if (!clipboard.length || !doc) return;
    const page = getActivePage(doc);
    const copies = clipboard.map((entry) => ({
      node: cloneNode(entry.node, CLONE_OFFSET),
      // Elternstruktur erhalten, falls der Elternknoten noch existiert.
      parentId: entry.parentId && findNode(page.children, entry.parentId) ? entry.parentId : null,
    }));
    get().commit((d) => applyOps(d, copies.map((copy) => ({ op: "add_node", node: copy.node, parentId: copy.parentId }))));
    set({ selection: copies.map((copy) => copy.node.id) });
  },
  openContextMenu: (menu) => set({ contextMenu: menu }),
  closeContextMenu: () => {
    if (get().contextMenu) set({ contextMenu: null });
  },

  bringForward: () => get().reorderSelection("forward"),
  sendBackward: () => get().reorderSelection("backward"),
  bringToFront: () => get().reorderSelection("front"),
  sendToBack: () => get().reorderSelection("back"),
  reorderSelection: (action) => {
    const { doc, selection } = get();
    if (!doc || !selection.length) return;
    const entries = topLevelSelection(doc, selection);
    if (!entries.length) return;
    const ids = new Set(entries.map((entry) => entry.node.id));
    const next = structuredClone(doc);
    if (!reorderNodes(next, ids, action)) return;
    next.updatedAt = new Date().toISOString();
    get().commit(() => next);
  },

  alignSelection: (mode) => {
    const { doc, selection } = get();
    if (!doc || selection.length < 2) return;
    const entries = topLevelSelection(doc, selection);
    if (entries.length < 2) return;
    const items = entries.map((entry) => {
      const o = originOfPath(entry.path);
      const n = entry.node;
      return { id: n.id, x: n.x, y: n.y, w: n.width, h: n.height, ax: o.x + n.x, ay: o.y + n.y };
    });
    const minX = Math.min(...items.map((i) => i.ax));
    const maxX = Math.max(...items.map((i) => i.ax + i.w));
    const minY = Math.min(...items.map((i) => i.ay));
    const maxY = Math.max(...items.map((i) => i.ay + i.h));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const patches: Record<string, Record<string, unknown>> = {};
    for (const it of items) {
      let ax = it.ax;
      let ay = it.ay;
      if (mode === "left") ax = minX;
      else if (mode === "hcenter") ax = cx - it.w / 2;
      else if (mode === "right") ax = maxX - it.w;
      else if (mode === "top") ay = minY;
      else if (mode === "vcenter") ay = cy - it.h / 2;
      else if (mode === "bottom") ay = maxY - it.h;
      const nx = Math.round(ax - (it.ax - it.x));
      const ny = Math.round(ay - (it.ay - it.y));
      if (nx !== it.x || ny !== it.y) patches[it.id] = { x: nx, y: ny };
    }
    if (!Object.keys(patches).length) return;
    get().pushHistory();
    get().updateNodesSilent(patches);
  },

  distributeSelection: (axis) => {
    const { doc, selection } = get();
    if (!doc || selection.length < 3) return;
    const entries = topLevelSelection(doc, selection);
    if (entries.length < 3) return;
    const items = entries.map((entry) => {
      const o = originOfPath(entry.path);
      const n = entry.node;
      return { id: n.id, x: n.x, y: n.y, w: n.width, h: n.height, ax: o.x + n.x, ay: o.y + n.y };
    });
    const patches: Record<string, Record<string, unknown>> = {};
    if (axis === "horizontal") {
      const sorted = [...items].sort((a, b) => a.ax - b.ax);
      const min = sorted[0]!.ax;
      const max = sorted[sorted.length - 1]!.ax + sorted[sorted.length - 1]!.w;
      const totalW = sorted.reduce((s, i) => s + i.w, 0);
      const gap = (max - min - totalW) / (sorted.length - 1);
      let cursor = min;
      for (const it of sorted) {
        const nx = Math.round(cursor - (it.ax - it.x));
        if (nx !== it.x) patches[it.id] = { ...(patches[it.id] || {}), x: nx };
        cursor += it.w + gap;
      }
    } else {
      const sorted = [...items].sort((a, b) => a.ay - b.ay);
      const min = sorted[0]!.ay;
      const max = sorted[sorted.length - 1]!.ay + sorted[sorted.length - 1]!.h;
      const totalH = sorted.reduce((s, i) => s + i.h, 0);
      const gap = (max - min - totalH) / (sorted.length - 1);
      let cursor = min;
      for (const it of sorted) {
        const ny = Math.round(cursor - (it.ay - it.y));
        if (ny !== it.y) patches[it.id] = { ...(patches[it.id] || {}), y: ny };
        cursor += it.h + gap;
      }
    }
    if (!Object.keys(patches).length) return;
    get().pushHistory();
    get().updateNodesSilent(patches);
  },

  groupSelected: () => {
    const { doc, selection } = get();
    if (!doc) return;
    const entries = topLevelSelection(doc, selection);
    if (entries.length < 2) return;
    const wrapped = wrapSelection(doc, entries, (bounds, children) =>
      createNode("group", { name: "Gruppe", width: bounds.width, height: bounds.height, children }),
    );
    if (!wrapped) return;
    get().commit(() => wrapped.next);
    set({ selection: [wrapped.wrapper.id] });
  },

  ungroupSelected: () => {
    const { doc, selection } = get();
    if (!doc) return;
    const entries = topLevelSelection(doc, selection).filter((entry) => entry.node.type === "group");
    if (!entries.length) return;
    const next = structuredClone(doc);
    const nextPage = getActivePage(next);
    const lifted: string[] = [];
    for (const entry of entries) {
      const found = findListContaining(nextPage.children, entry.node.id);
      if (!found) continue;
      const group = found.list[found.index]!;
      if (group.type !== "group") continue;
      const children = group.children ?? [];
      if (!children.length) {
        found.list.splice(found.index, 1);
        continue;
      }
      for (const child of children) {
        child.x += group.x;
        child.y += group.y;
      }
      found.list.splice(found.index, 1, ...children);
      lifted.push(...children.map((child) => child.id));
    }
    if (!lifted.length) return;
    next.updatedAt = new Date().toISOString();
    get().commit(() => next);
    set({ selection: lifted });
  },

  convertSelectionToFrame: () => {
    const { doc, selection } = get();
    if (!doc) return;
    const entries = topLevelSelection(doc, selection);
    if (!entries.length) return;
    if (entries.length === 1 && entries[0]!.node.type === "frame") return;

    // Einzelne Gruppe: direkt in einen Frame umwandeln, Kinder bleiben erhalten.
    if (entries.length === 1 && entries[0]!.node.type === "group") {
      const next = structuredClone(doc);
      const nextPage = getActivePage(next);
      const found = findListContaining(nextPage.children, entries[0]!.node.id);
      if (!found) return;
      const node = found.list[found.index]!;
      node.type = "frame";
      node.clipsContent = true;
      if (!node.autoLayout) {
        node.autoLayout = {
          enabled: false,
          direction: "column",
          gap: 12,
          padding: { top: 16, right: 16, bottom: 16, left: 16 },
          alignItems: "start",
          justifyContent: "start",
        };
      }
      next.updatedAt = new Date().toISOString();
      get().commit(() => next);
      return;
    }

    const wrapped = wrapSelection(doc, entries, (bounds, children) =>
      createNode("frame", {
        name: "Frame",
        width: bounds.width,
        height: bounds.height,
        fills: [],
        clipsContent: true,
        children,
      }),
    );
    if (!wrapped) return;
    get().commit(() => wrapped.next);
    set({ selection: [wrapped.wrapper.id] });
  },

  toggleSelectedVisibility: () => {
    const { doc, selection } = get();
    if (!doc) return;
    const entries = topLevelSelection(doc, selection);
    if (!entries.length) return;
    const nextVisible = !entries.every((entry) => entry.node.visible);
    const patches: Record<string, Record<string, unknown>> = {};
    for (const entry of entries) patches[entry.node.id] = { visible: nextVisible };
    get().pushHistory();
    get().updateNodesSilent(patches);
  },

  toggleSelectedLock: () => {
    const { doc, selection } = get();
    if (!doc) return;
    const entries = topLevelSelection(doc, selection);
    if (!entries.length) return;
    const nextLocked = !entries.every((entry) => entry.node.locked);
    const patches: Record<string, Record<string, unknown>> = {};
    for (const entry of entries) patches[entry.node.id] = { locked: nextLocked };
    get().pushHistory();
    get().updateNodesSilent(patches);
  },

  createFrameAt: (x, y) => {
    const frame = createNode("frame", {
      name: "Frame",
      x: Math.round(x),
      y: Math.round(y),
      width: 400,
      height: 300,
    });
    get().addNode(frame, null);
  },

  addExportPreset: (key) => {
    const existing = get().exportPresets[key] ?? [];
    const preset: ExportPreset = { id: createId("export"), scale: 1, format: "PNG", previewOpen: false };
    set({ exportPresets: { ...get().exportPresets, [key]: [...existing, preset] } });
  },

  updateExportPreset: (key, id, patch) => {
    const existing = get().exportPresets[key] ?? [];
    set({
      exportPresets: {
        ...get().exportPresets,
        [key]: existing.map((preset) => (preset.id === id ? { ...preset, ...patch } : preset)),
      },
    });
  },

  removeExportPreset: (key, id) => {
    const existing = get().exportPresets[key] ?? [];
    set({
      exportPresets: {
        ...get().exportPresets,
        [key]: existing.filter((preset) => preset.id !== id),
      },
    });
  },

  setExportIncludeEffects: (value) => set({ exportIncludeEffects: value }),

  focusExport: () => set((state) => ({ focusExportTick: state.focusExportTick + 1 })),

  setEditingText: (id) => set({ editingTextId: id }),
  setLiveConnected: (connected, retryInMs = 0) =>
    set({ liveConnected: connected, liveRetryInMs: connected ? 0 : retryInMs }),

  setActivePage: (pageId) => {
    const doc = get().doc;
    if (!doc) return;
    set({ doc: { ...doc, activePageId: pageId }, selection: [], editingTextId: null });
    scheduleSave(get);
  },

  pushHistory: () => {
    const doc = get().doc;
    if (!doc) return;
    set({ past: [...get().past.slice(-49), doc], future: [] });
  },

  commit: (updater) => {
    const doc = get().doc;
    if (!doc) return;
    const next = updater(doc);
    if (next === doc) return;
    set({ doc: next, past: [...get().past.slice(-49), doc], future: [] });
    scheduleSave(get);
  },

  mutateSilent: (updater) => {
    const doc = get().doc;
    if (!doc) return;
    set({ doc: updater(doc) });
    scheduleSave(get);
  },

  updateNode: (id, patch, opts) => {
    if (opts?.history === false) {
      get().mutateSilent((doc) => applyOps(doc, [{ op: "update_node", nodeId: id, patch }]));
      return;
    }
    const key = `node:${id}:${Object.keys(patch).sort().join(",")}`;
    const now = Date.now();
    if (key !== lastHistoryKey || now - lastHistoryAt > 900) get().pushHistory();
    lastHistoryKey = key;
    lastHistoryAt = now;
    get().mutateSilent((doc) => applyOps(doc, [{ op: "update_node", nodeId: id, patch }]));
  },

  updateNodesSilent: (patches) => {
    const ops: SceneOp[] = Object.entries(patches).map(([nodeId, patch]) => ({
      op: "update_node",
      nodeId,
      patch,
    }));
    if (!ops.length) return;
    get().mutateSilent((doc) => applyOps(doc, ops));
  },

  addNode: (node, parentId = null) => {
    get().commit((doc) => applyOps(doc, [{ op: "add_node", node, parentId }]));
    set({ selection: [node.id], tool: "select" });
  },

  deleteSelected: () => {
    const { doc, selection } = get();
    if (!doc || !selection.length) return;
    const page = getActivePage(doc);
    const ids = selection.filter(
      (id) =>
        !selection.some((other) => {
          if (other === id) return false;
          const parentNode = findNode(page.children, other);
          return parentNode ? nodeContains(parentNode, id) : false;
        }),
    );
    const valid = ids.filter((id) => {
      const path = findNodePath(page.children, id);
      return !!path?.length && !path.some((node) => node.locked);
    });
    if (!valid.length) {
      // Gesperrte Auswahl bleibt markiert; nichts löschen.
      return;
    }
    get().commit((d) => applyOps(d, valid.map((nodeId) => ({ op: "delete_node", nodeId }))));
    set({ selection: [], editingTextId: null });
  },

  duplicateSelected: () => {
    const { doc, selection } = get();
    if (!doc || !selection.length) return;
    // Top-Level-Auswahl duplizieren (verhindert doppelte Kinder bei verschachtelter Auswahl),
    // Parent beibehalten, damit Duplikate nicht alle auf die Seitenwurzel wandern.
    const entries = topLevelSelection(doc, selection);
    if (!entries.length) return;
    const copies = entries.map(({ node, path }) => ({
      node: cloneNode(node, CLONE_OFFSET),
      parentId: path.length > 1 ? path[path.length - 2]!.id : null,
    }));
    get().commit((d) => applyOps(d, copies.map((copy) => ({ op: "add_node", node: copy.node, parentId: copy.parentId }))));
    set({ selection: copies.map((copy) => copy.node.id) });
  },

  nudgeSelection: (dx, dy) => {
    const { doc, selection } = get();
    if (!doc || !selection.length) return;
    const page = getActivePage(doc);
    const patches: Record<string, Record<string, unknown>> = {};
    for (const id of selection) {
      const path = findNodePath(page.children, id);
      const node = path?.[path.length - 1];
      if (!node || path!.some((n) => n.locked)) continue;
      patches[id] = { x: node.x + dx, y: node.y + dy };
    }
    if (!Object.keys(patches).length) return;
    const now = Date.now();
    if ("nudge" !== lastHistoryKey || now - lastHistoryAt > 900) get().pushHistory();
    lastHistoryKey = "nudge";
    lastHistoryAt = now;
    get().updateNodesSilent(patches);
  },

  undo: () => {
    const { past, doc } = get();
    if (!past.length || !doc) return;
    const previous = past[past.length - 1]!;
    set({
      doc: previous,
      past: past.slice(0, -1),
      future: [doc, ...get().future].slice(0, 50),
      selection: existingIds(previous, get().selection),
      editingTextId: null,
    });
    scheduleSave(get);
  },

  redo: () => {
    const { future, doc } = get();
    if (!future.length || !doc) return;
    const next = future[0]!;
    set({
      doc: next,
      future: future.slice(1),
      past: [...get().past.slice(-49), doc],
      selection: existingIds(next, get().selection),
      editingTextId: null,
    });
    scheduleSave(get);
  },

  applyRemoteOps: (ops) => {
    const doc = get().doc;
    if (!doc) throw new Error("Kein Dokument geöffnet");
    get().pushHistory();
    const next = applyOps(doc, ops);
    set({ doc: next, selection: existingIds(next, get().selection) });
    scheduleSave(get);
    return next;
  },

  saveNow: () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    // Alle Aufrufer (Autosave, Bridge, Projektwechsel, beforeunload) reihen
    // sich in dieselbe Kette ein – es gibt nie zwei parallele PUTs (#31).
    const run = saveChain.then(async (): Promise<SaveNowResult> => {
      const { doc, projectId, baseRevision, conflict } = get();
      if (!doc || !projectId) return { status: "skipped", revision: baseRevision };
      // Erst den Konflikt-Dialog entscheiden lassen – keine weiteren PUTs.
      if (conflict) return { status: "conflict", revision: conflict.revision, current: conflict.current };
      // Unveränderter Stand muss nicht erneut geschrieben werden.
      if (doc === savedDocRef) return { status: "skipped", revision: baseRevision };

      set({ saveState: "saving" });
      try {
        const result = await api.saveProject(projectId, doc, baseRevision);
        savedDocRef = doc;
        const revision = typeof result.revision === "number" ? result.revision : (baseRevision ?? 0);
        if (get().doc === doc) {
          set({ saveState: "saved", saveError: null, lastSavedAt: new Date().toISOString(), baseRevision: revision });
        } else {
          // Während des PUTs kamen weitere Edits: neue Basis merken und den
          // neueren Stand zeitnah sichern.
          set({ baseRevision: revision });
          scheduleSave(get);
        }
        return { status: "saved", revision };
      } catch (error) {
        if (error instanceof ProjectConflictError) {
          console.warn("[openframe] Speicherkonflikt (409)", error.revision);
          set({
            saveState: "error",
            saveError: error.message,
            baseRevision: error.revision,
            conflict: { revision: error.revision, current: error.current, message: error.message },
          });
          return { status: "conflict", revision: error.revision, current: error.current };
        }
        console.error("[openframe] Speichern fehlgeschlagen", error);
        const message =
          error instanceof Error ? error.message : "Unbekannter Speicherfehler – läuft der OpenFrame-Server?";
        set({ saveState: "error", saveError: message });
        return { status: "error", message };
      }
    });
    saveChain = run.catch(() => undefined);
    return run;
  },

  resolveConflict: async (mode) => {
    const { conflict, projectId, doc } = get();
    if (!conflict || !projectId) return;

    if (mode === "adopt") {
      // Serverstand übernehmen: wie ein frisches Laden des Projekts.
      get().openProject(conflict.current);
      return;
    }

    // Eigene Version bewusst erzwingen (If-Match: *).
    if (!doc) return;
    set({ saveState: "saving" });
    try {
      const result = await api.saveProject(projectId, doc, null, { force: true });
      savedDocRef = doc;
      set({
        conflict: null,
        saveState: "saved",
        saveError: null,
        lastSavedAt: new Date().toISOString(),
        baseRevision: typeof result.revision === "number" ? result.revision : conflict.revision + 1,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Überschreiben fehlgeschlagen";
      console.error("[openframe] Konflikt-Überschreiben fehlgeschlagen", error);
      set({ saveState: "error", saveError: message });
    }
  },
}));
