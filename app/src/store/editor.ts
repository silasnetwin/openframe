import { create } from "zustand";
import type { OpenFrameDocument, ProjectSummary, SceneNode, SceneOp, Tool } from "@openframe/shared";
import { applyOps, cloneNode, findNode, getActivePage, nodeContains } from "@openframe/shared";
import { api } from "../lib/api";

export type SaveState = "idle" | "saving" | "saved" | "error";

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
  liveConnected: boolean;
  /** Node, auf den nach dem Laden zentriert werden soll (?frame=<id>). */
  focusNodeId: string | null;
  /** Größe des Canvas-Viewports in CSS-Pixeln (für Einfüge-Positionen). */
  viewportSize: { width: number; height: number };
  /** Interner Node-Zwischenablage-Speicher für Strg+C/Strg+V. */
  clipboard: SceneNode[];
  past: OpenFrameDocument[];
  future: OpenFrameDocument[];

  bootstrap: () => Promise<void>;
  retryBootstrap: () => void;
  openProject: (doc: OpenFrameDocument) => void;
  refreshProjects: () => Promise<void>;
  switchProject: (id: string) => Promise<void>;
  createProject: (name: string) => Promise<void>;
  renameProject: (name: string) => Promise<void>;
  duplicateProject: (id: string) => Promise<void>;
  removeProject: (id: string) => Promise<void>;

  setSelection: (ids: string[]) => void;
  toggleSelection: (id: string) => void;
  setTool: (tool: Tool) => void;
  setViewport: (zoom: number, pan: Viewport) => void;
  setEditingText: (id: string | null) => void;
  setLiveConnected: (connected: boolean) => void;
  setActivePage: (pageId: string) => void;
  setFocusNode: (id: string | null) => void;
  setViewportSize: (size: { width: number; height: number }) => void;
  copySelected: () => void;
  pasteClipboard: () => void;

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
  saveNow: () => Promise<void>;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let lastHistoryKey = "";
let lastHistoryAt = 0;
let bootStarted = false;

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
  liveConnected: false,
  focusNodeId: null,
  viewportSize: { width: 0, height: 0 },
  clipboard: [],
  past: [],
  future: [],

  bootstrap: async () => {
    if (bootStarted) return;
    bootStarted = true;
    try {
      const params = new URLSearchParams(window.location.search);
      const projectParam = params.get("project");
      const frameParam = params.get("frame");
      const selectParam = params.get("select");

      const projects = await api.listProjects();
      let doc: OpenFrameDocument;
      if (projects.length) {
        const match = projectParam ? matchProject(projectParam, projects) : null;
        doc = await api.getProject((match ?? projects[0]!).id);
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
      selection: [],
      past: [],
      future: [],
      editingTextId: null,
      saveState: "saved",
      tool: "select",
      zoom: 1,
      pan: { x: 80, y: 80 },
      focusNodeId: null,
    });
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
    const page = getActivePage(doc);
    const nodes = selection
      .map((id) => findNode(page.children, id))
      .filter((node): node is SceneNode => node !== null);
    if (nodes.length) set({ clipboard: structuredClone(nodes) });
  },

  pasteClipboard: () => {
    const { clipboard } = get();
    if (!clipboard.length) return;
    const copies = clipboard.map((node) => cloneNode(node, 24));
    get().commit((doc) => applyOps(doc, copies.map((node) => ({ op: "add_node", node, parentId: null }))));
    set({ selection: copies.map((node) => node.id) });
  },
  setEditingText: (id) => set({ editingTextId: id }),
  setLiveConnected: (connected) => set({ liveConnected: connected }),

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
    const valid = ids.filter((id) => findNode(page.children, id) !== null);
    if (!valid.length) {
      set({ selection: [] });
      return;
    }
    get().commit((d) => applyOps(d, valid.map((nodeId) => ({ op: "delete_node", nodeId }))));
    set({ selection: [], editingTextId: null });
  },

  duplicateSelected: () => {
    const { doc, selection } = get();
    if (!doc || !selection.length) return;
    const page = getActivePage(doc);
    const originals = selection.map((id) => findNode(page.children, id)).filter((n): n is SceneNode => n !== null);
    if (!originals.length) return;
    const copies = originals.map((node) => cloneNode(node, 16));
    get().commit((d) => applyOps(d, copies.map((node) => ({ op: "add_node", node, parentId: null }))));
    set({ selection: copies.map((c) => c.id) });
  },

  nudgeSelection: (dx, dy) => {
    const { doc, selection } = get();
    if (!doc || !selection.length) return;
    const page = getActivePage(doc);
    const patches: Record<string, Record<string, unknown>> = {};
    for (const id of selection) {
      const node = findNode(page.children, id);
      if (node) patches[id] = { x: node.x + dx, y: node.y + dy };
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

  saveNow: async () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    const { doc, projectId } = get();
    if (!doc || !projectId) return;
    set({ saveState: "saving" });
    try {
      await api.saveProject(projectId, doc);
      if (get().doc === doc) set({ saveState: "saved" });
      else scheduleSave(get);
    } catch (error) {
      console.error("[openframe] Speichern fehlgeschlagen", error);
      set({ saveState: "error" });
    }
  },
}));
