import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Bounds, SceneNode } from "@openframe/shared";
import {
  absoluteBounds,
  createNode,
  findFrameAt,
  findNode,
  findNodePath,
  getActivePage,
  hitTest,
  intersect,
  nodeBoundsById,
  normalizeRect,
  renderPageMarkup,
  unionBounds,
  walkNodes,
} from "@openframe/shared";
import { Maximize2, Minus, Plus } from "lucide-react";
import { useEditor } from "../store/editor";
import { insertImageFiles } from "../lib/imageInsert";
import { measureTextInBrowser } from "../lib/text";
import { TextEditOverlay } from "./TextEditOverlay";
import { Breadcrumb } from "./Breadcrumb";

/* ------------------------------------------------------------------ */
/* Typen                                                              */
/* ------------------------------------------------------------------ */

const HANDLES = [
  ["nw", 0, 0],
  ["n", 0.5, 0],
  ["ne", 1, 0],
  ["e", 1, 0.5],
  ["se", 1, 1],
  ["s", 0.5, 1],
  ["sw", 0, 1],
  ["w", 0, 0.5],
] as const;

type HandleId = (typeof HANDLES)[number][0];

const HANDLE_CURSORS: Record<HandleId, string> = {
  nw: "nwse-resize",
  n: "ns-resize",
  ne: "nesw-resize",
  e: "ew-resize",
  se: "nwse-resize",
  s: "ns-resize",
  sw: "nesw-resize",
  w: "ew-resize",
};

type DrawTool = "frame" | "rectangle" | "ellipse" | "text";

type DragState =
  | { mode: "pan"; startClientX: number; startClientY: number; startPan: { x: number; y: number } }
  | { mode: "draw"; start: { x: number; y: number }; tool: DrawTool }
  | { mode: "move"; start: { x: number; y: number }; initial: Map<string, { x: number; y: number }>; pushed: boolean }
  | {
      mode: "resize";
      start: { x: number; y: number };
      handle: HandleId;
      nodeId: string;
      initial: { x: number; y: number; width: number; height: number };
      pushed: boolean;
    }
  | { mode: "marquee"; start: { x: number; y: number }; base: string[] };

type Preview = { kind: "draw" | "marquee"; rect: Bounds } | null;

const DRAW_TYPES: Record<DrawTool, SceneNode["type"]> = {
  frame: "frame",
  rectangle: "rectangle",
  ellipse: "ellipse",
  text: "text",
};

const TYPE_LABELS: Record<SceneNode["type"], string> = {
  frame: "Frame",
  group: "Gruppe",
  rectangle: "Rechteck",
  ellipse: "Ellipse",
  text: "Text",
  vector: "Vektor",
  image: "Bild",
};

const DEFAULT_SIZE: Record<DrawTool, [number, number]> = {
  frame: [400, 300],
  rectangle: [160, 100],
  ellipse: [120, 120],
  text: [240, 24],
};

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/* ------------------------------------------------------------------ */
/* Canvas                                                             */
/* ------------------------------------------------------------------ */

export function Canvas() {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const tool = useEditor((s) => s.tool);
  const zoom = useEditor((s) => s.zoom);
  const pan = useEditor((s) => s.pan);
  const editingTextId = useEditor((s) => s.editingTextId);
  const projectId = useEditor((s) => s.projectId);
  const setSelection = useEditor((s) => s.setSelection);
  const setViewport = useEditor((s) => s.setViewport);
  const setEditingText = useEditor((s) => s.setEditingText);
  const pushHistory = useEditor((s) => s.pushHistory);
  const updateNodesSilent = useEditor((s) => s.updateNodesSilent);
  const addNode = useEditor((s) => s.addNode);
  const openContextMenu = useEditor((s) => s.openContextMenu);

  const page = doc ? getActivePage(doc) : null;

  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const spaceRef = useRef(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [activeMode, setActiveMode] = useState<DragState["mode"] | null>(null);
  const [preview, setPreview] = useState<Preview>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  /* ------------------------------- Render ------------------------------- */

  const markup = useMemo(
    () => (page ? renderPageMarkup(page, "cv", measureTextInBrowser) : { markup: "", defs: "" }),
    [page],
  );

  const selectedNodes = useMemo(() => {
    if (!page) return [];
    return selection
      .map((id) => findNode(page.children, id))
      .filter((node): node is SceneNode => node !== null);
  }, [page, selection]);

  const selectionBounds = useMemo(() => {
    if (!page || !selectedNodes.length) return null;
    const bounds = selectedNodes
      .map((node) => nodeBoundsById(page.children, node.id))
      .filter((b): b is Bounds => b !== null);
    return unionBounds(bounds);
  }, [page, selectedNodes]);

  const toScreenRect = useCallback(
    (b: Bounds) => ({
      x: b.x * zoom + pan.x,
      y: b.y * zoom + pan.y,
      width: b.width * zoom,
      height: b.height * zoom,
    }),
    [zoom, pan],
  );

  const selectionScreen = selectionBounds ? toScreenRect(selectionBounds) : null;

  const singleRotation = selectedNodes.length === 1 ? (selectedNodes[0]!.rotation ?? 0) : 0;

  const handlePoints = useMemo(() => {
    if (!selectionScreen || selectedNodes.length !== 1) return [];
    const cx = selectionScreen.x + selectionScreen.width / 2;
    const cy = selectionScreen.y + selectionScreen.height / 2;
    const rad = (singleRotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return HANDLES.map(([id, fx, fy]) => {
      const px = selectionScreen.x + fx * selectionScreen.width - cx;
      const py = selectionScreen.y + fy * selectionScreen.height - cy;
      return {
        id,
        x: cx + px * cos - py * sin,
        y: cy + px * sin + py * cos,
      };
    });
  }, [selectionScreen, selectedNodes.length, singleRotation]);

  const hoveredBounds = useMemo(() => {
    if (!page || !hoveredId || selection.includes(hoveredId)) return null;
    return nodeBoundsById(page.children, hoveredId);
  }, [page, hoveredId, selection]);

  /**
   * Figma-artiges Durchklicken: normaler Klick wählt die oberste Ebene,
   * ist ein Vorfahr bereits ausgewählt, geht es eine Ebene tiefer.
   * Strg/Cmd + Klick wählt direkt die tiefste Node.
   */
  const resolveTarget = (hit: SceneNode, deep: boolean): SceneNode => {
    if (!page || deep) return hit;
    const path = findNodePath(page.children, hit.id);
    if (!path?.length) return hit;
    let index = -1;
    for (let i = path.length - 1; i >= 0; i--) {
      if (selection.includes(path[i]!.id)) {
        index = i;
        break;
      }
    }
    if (index >= 0 && index < path.length - 1) return path[index + 1]!;
    return path[0]!;
  };

  const editingNode = useMemo(() => {
    if (!page || !editingTextId) return null;
    const node = findNode(page.children, editingTextId);
    return node?.type === "text" ? node : null;
  }, [page, editingTextId]);

  const editingRect = useMemo(() => {
    if (!page || !editingNode) return null;
    const bounds = nodeBoundsById(page.children, editingNode.id);
    return bounds ? toScreenRect(bounds) : null;
  }, [page, editingNode, toScreenRect]);

  /* ------------------------------- Koordinaten ------------------------------- */

  const toWorld = (clientX: number, clientY: number) => {
    const rect = containerRef.current!.getBoundingClientRect();
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const hitHandle = (sx: number, sy: number): HandleId | null => {
    for (const point of handlePoints) {
      if (Math.abs(point.x - sx) <= 6 && Math.abs(point.y - sy) <= 6) return point.id;
    }
    return null;
  };

  /* ------------------------------- Viewport ------------------------------- */

  const zoomTo = (nextZoom: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const clamped = Math.min(8, Math.max(0.05, nextZoom));
    const k = clamped / zoom;
    setViewport(clamped, { x: cx - (cx - pan.x) * k, y: cy - (cy - pan.y) * k });
  };

  const fitView = () => {
    const el = containerRef.current;
    const state = useEditor.getState();
    const activePage = state.doc ? getActivePage(state.doc) : null;
    if (!el || !activePage) return;
    const rect = el.getBoundingClientRect();

    // ?frame=<id>: direkt auf die Node zoomen und zentrieren
    if (state.focusNodeId) {
      const focusBounds = nodeBoundsById(activePage.children, state.focusNodeId);
      state.setFocusNode(null);
      if (focusBounds) {
        const pad = 120;
        const focusZoom = Math.max(
          0.05,
          Math.min(
            2,
            Math.min(
              (rect.width - pad * 2) / Math.max(1, focusBounds.width),
              (rect.height - pad * 2) / Math.max(1, focusBounds.height),
            ),
          ),
        );
        state.setViewport(focusZoom, {
          x: rect.width / 2 - (focusBounds.x + focusBounds.width / 2) * focusZoom,
          y: rect.height / 2 - (focusBounds.y + focusBounds.height / 2) * focusZoom,
        });
        return;
      }
    }

    const bounds = unionBounds(activePage.children.map((node) => absoluteBounds(node)));
    if (!bounds) {
      state.setViewport(1, { x: rect.width / 2 - 200, y: rect.height / 2 - 150 });
      return;
    }
    const pad = 90;
    const nextZoom = Math.max(
      0.05,
      Math.min(2, Math.min((rect.width - pad * 2) / Math.max(1, bounds.width), (rect.height - pad * 2) / Math.max(1, bounds.height))),
    );
    state.setViewport(nextZoom, {
      x: rect.width / 2 - (bounds.x + bounds.width / 2) * nextZoom,
      y: rect.height / 2 - (bounds.y + bounds.height / 2) * nextZoom,
    });
  };

  const fitViewRef = useRef(fitView);
  useEffect(() => {
    fitViewRef.current = fitView;
  });

  const zoomToSelection = () => {
    const el = containerRef.current;
    const state = useEditor.getState();
    const doc = state.doc;
    if (!el || !doc || !state.selection.length) return;
    const activePage = getActivePage(doc);
    const bounds = unionBounds(
      state.selection
        .map((id) => nodeBoundsById(activePage.children, id))
        .filter((b): b is Bounds => b !== null),
    );
    if (!bounds) return;
    const rect = el.getBoundingClientRect();
    const pad = 100;
    const nextZoom = Math.max(
      0.05,
      Math.min(
        4,
        Math.min(
          (rect.width - pad * 2) / Math.max(1, bounds.width),
          (rect.height - pad * 2) / Math.max(1, bounds.height),
        ),
      ),
    );
    state.setViewport(nextZoom, {
      x: rect.width / 2 - (bounds.x + bounds.width / 2) * nextZoom,
      y: rect.height / 2 - (bounds.y + bounds.height / 2) * nextZoom,
    });
  };

  const zoomToSelectionRef = useRef(zoomToSelection);
  useEffect(() => {
    zoomToSelectionRef.current = zoomToSelection;
  });

  const zoomToRef = useRef(zoomTo);
  useEffect(() => {
    zoomToRef.current = zoomTo;
  });

  useEffect(() => {
    const onFit = () => fitViewRef.current();
    const onZoomSelection = () => zoomToSelectionRef.current();
    const onZoomReset = () => zoomToRef.current(1);
    const onZoomIn = () => zoomToRef.current(useEditor.getState().zoom * 1.25);
    const onZoomOut = () => zoomToRef.current(useEditor.getState().zoom / 1.25);
    window.addEventListener("openframe:fit", onFit);
    window.addEventListener("openframe:zoom-selection", onZoomSelection);
    window.addEventListener("openframe:zoom-reset", onZoomReset);
    window.addEventListener("openframe:zoom-in", onZoomIn);
    window.addEventListener("openframe:zoom-out", onZoomOut);
    return () => {
      window.removeEventListener("openframe:fit", onFit);
      window.removeEventListener("openframe:zoom-selection", onZoomSelection);
      window.removeEventListener("openframe:zoom-reset", onZoomReset);
      window.removeEventListener("openframe:zoom-in", onZoomIn);
      window.removeEventListener("openframe:zoom-out", onZoomOut);
    };
  }, []);

  // Viewport-Größe für Einfüge-Positionen und Zoom-Shortcuts
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => useEditor.getState().setViewportSize({ width: el.clientWidth, height: el.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Einfügen: Bild aus der Zwischenablage oder kopierte Nodes
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      const items = Array.from(event.clipboardData?.items ?? []);
      const files = items
        .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
        .map((item) => item.getAsFile())
        .filter((file): file is File => file !== null);
      if (files.length) {
        event.preventDefault();
        void insertImageFiles(files);
        return;
      }
      if (useEditor.getState().clipboard.length) {
        event.preventDefault();
        useEditor.getState().pasteClipboard();
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  useEffect(() => {
    const timer = setTimeout(fitView, 40);
    return () => clearTimeout(timer);
  }, [projectId]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = event.clientX - rect.left;
      const my = event.clientY - rect.top;
      const state = useEditor.getState();
      const factor = Math.exp(-event.deltaY * 0.0015);
      const next = Math.min(8, Math.max(0.05, state.zoom * factor));
      const k = next / state.zoom;
      state.setViewport(next, { x: mx - (mx - state.pan.x) * k, y: my - (my - state.pan.y) * k });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    const isTyping = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return !!el?.tagName && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
    };
    const down = (event: KeyboardEvent) => {
      if (event.code === "Space" && !isTyping(event.target)) {
        event.preventDefault();
        if (!spaceRef.current) {
          spaceRef.current = true;
          setSpaceHeld(true);
        }
      }
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === "Space") {
        spaceRef.current = false;
        setSpaceHeld(false);
      }
    };
    const blur = () => {
      spaceRef.current = false;
      setSpaceHeld(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  /* ------------------------------- Zeichnen ------------------------------- */

  const createFromDraw = (drawTool: DrawTool, rect: Bounds) => {
    if (!page) return;
    const type = DRAW_TYPES[drawTool];
    const parent = findFrameAt(page.children, rect.x, rect.y);
    const origin = parent?.origin ?? { x: 0, y: 0 };

    let count = 0;
    walkNodes(page.children, (node) => {
      if (node.type === type) count += 1;
    });

    const node = createNode(type, {
      x: round(rect.x - origin.x),
      y: round(rect.y - origin.y),
      width: Math.max(1, round(rect.width)),
      height: Math.max(1, round(rect.height)),
      name: `${TYPE_LABELS[type]} ${count + 1}`,
    });
    addNode(node, parent?.frame.id ?? null);
    if (node.type === "text") {
      pushHistory();
      setEditingText(node.id);
    }
  };

  /* ------------------------------- Pointer ------------------------------- */

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!page) return;
    if ((event.target as HTMLElement).closest("[data-ui]")) return;
    const world = toWorld(event.clientX, event.clientY);

    if (event.button === 1 || (event.button === 0 && (spaceRef.current || tool === "hand"))) {
      event.preventDefault();
      dragRef.current = {
        mode: "pan",
        startClientX: event.clientX,
        startClientY: event.clientY,
        startPan: pan,
      };
      setActiveMode("pan");
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        /* synthetische Events / bereits freigegebener Pointer */
      }
      return;
    }
    if (event.button !== 0) return;

    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* synthetische Events / bereits freigegebener Pointer */
    }
    setHoveredId(null);

    if (tool !== "select") {
      const drawTool = tool as DrawTool;
      dragRef.current = { mode: "draw", start: world, tool: drawTool };
      setPreview({ kind: "draw", rect: normalizeRect(world.x, world.y, 0, 0) });
      setActiveMode("draw");
      return;
    }

    if (selectedNodes.length === 1 && !selectedNodes[0]!.locked) {
      const rect = containerRef.current!.getBoundingClientRect();
      const handle = hitHandle(event.clientX - rect.left, event.clientY - rect.top);
      if (handle && selectionBounds) {
        const node = selectedNodes[0]!;
        dragRef.current = {
          mode: "resize",
          start: world,
          handle,
          nodeId: node.id,
          initial: { x: node.x, y: node.y, width: node.width, height: node.height },
          pushed: false,
        };
        setActiveMode("resize");
        return;
      }
    }

    const hit = hitTest(page.children, world.x, world.y);
    if (hit) {
      const target = resolveTarget(hit, event.ctrlKey || event.metaKey);
      let ids: string[];
      if (event.shiftKey) {
        ids = selection.includes(target.id)
          ? selection.filter((id) => id !== target.id)
          : [...selection, target.id];
        setSelection(ids);
      } else if (!selection.includes(target.id)) {
        ids = [target.id];
        setSelection(ids);
      } else {
        ids = selection;
      }

      // Alt+Ziehen dupliziert die Auswahl und verschiebt die Kopie.
      let pushed = false;
      if (event.altKey) {
        useEditor.getState().duplicateSelected();
        ids = useEditor.getState().selection;
        pushed = true;
      }

      const freshDoc = useEditor.getState().doc;
      const freshPage = freshDoc ? getActivePage(freshDoc) : page;
      const initial = new Map<string, { x: number; y: number }>();
      for (const id of ids) {
        const node = findNode(freshPage.children, id);
        if (node && !node.locked) initial.set(id, { x: node.x, y: node.y });
      }
      dragRef.current = { mode: "move", start: world, initial, pushed };
      setActiveMode("move");
      return;
    }

    if (!event.shiftKey) setSelection([]);
    dragRef.current = { mode: "marquee", start: world, base: event.shiftKey ? selection : [] };
    setPreview({ kind: "marquee", rect: normalizeRect(world.x, world.y, 0, 0) });
    setActiveMode("marquee");
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!page) return;
    const drag = dragRef.current;

    if (!drag) {
      if (tool !== "select") {
        if (hoveredId) setHoveredId(null);
        return;
      }
      const world = toWorld(event.clientX, event.clientY);
      const hit = hitTest(page.children, world.x, world.y);
      const next = hit ? resolveTarget(hit, false).id : null;
      setHoveredId((prev) => (prev === next ? prev : next));
      return;
    }

    const world = toWorld(event.clientX, event.clientY);

    switch (drag.mode) {
      case "pan": {
        setViewport(zoom, {
          x: drag.startPan.x + (event.clientX - drag.startClientX),
          y: drag.startPan.y + (event.clientY - drag.startClientY),
        });
        break;
      }
      case "draw": {
        setPreview({ kind: "draw", rect: normalizeRect(drag.start.x, drag.start.y, world.x - drag.start.x, world.y - drag.start.y) });
        break;
      }
      case "marquee": {
        const rect = normalizeRect(drag.start.x, drag.start.y, world.x - drag.start.x, world.y - drag.start.y);
        setPreview({ kind: "marquee", rect });
        const ids = page.children.filter((node) => intersect(absoluteBounds(node), rect)).map((node) => node.id);
        setSelection([...new Set([...drag.base, ...ids])]);
        break;
      }
      case "move": {
        const dx = world.x - drag.start.x;
        const dy = world.y - drag.start.y;
        if (!drag.pushed && (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01)) {
          pushHistory();
          drag.pushed = true;
        }
        if (!drag.pushed) break;
        // Raster-Snapping: Positionen auf 8px einrasten, Shift schaltet es temporär aus (#8, Teil)
        const snap = (value: number) => (event.shiftKey ? round(value) : Math.round(value / 8) * 8);
        const patches: Record<string, Record<string, unknown>> = {};
        for (const [id, position] of drag.initial) {
          patches[id] = { x: snap(position.x + dx), y: snap(position.y + dy) };
        }
        updateNodesSilent(patches);
        break;
      }
      case "resize": {
        // Bei rotierten Nodes das Delta in das lokale (rotierte) Koordinatensystem transformieren (#11).
        const rotation = findNode(page.children, drag.nodeId)?.rotation ?? 0;
        let dx = world.x - drag.start.x;
        let dy = world.y - drag.start.y;
        if (rotation) {
          const rad = (-rotation * Math.PI) / 180;
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);
          const rx = dx * cos - dy * sin;
          const ry = dx * sin + dy * cos;
          dx = rx;
          dy = ry;
        }
        if (!drag.pushed && (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01)) {
          pushHistory();
          drag.pushed = true;
        }
        if (!drag.pushed) break;
        const { initial, handle } = drag;
        let { x, y, width, height } = initial;
        if (handle.includes("e")) width = Math.max(1, initial.width + dx);
        if (handle.includes("s")) height = Math.max(1, initial.height + dy);
        if (handle.includes("w")) {
          width = Math.max(1, initial.width - dx);
          x = initial.x + (initial.width - width);
        }
        if (handle.includes("n")) {
          height = Math.max(1, initial.height - dy);
          y = initial.y + (initial.height - height);
        }
        updateNodesSilent({ [drag.nodeId]: { x: round(x), y: round(y), width: round(width), height: round(height) } });
        break;
      }
    }
  };

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag?.mode === "draw" && page) {
      const world = toWorld(event.clientX, event.clientY);
      let rect = normalizeRect(drag.start.x, drag.start.y, world.x - drag.start.x, world.y - drag.start.y);
      if (rect.width < 3 || rect.height < 3) {
        const [width, height] = DEFAULT_SIZE[drag.tool];
        rect = { x: drag.start.x, y: drag.start.y, width, height };
      }
      createFromDraw(drag.tool, rect);
    }
    dragRef.current = null;
    setPreview(null);
    setActiveMode(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onPointerCancel = (event: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    setPreview(null);
    setActiveMode(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!page) return;
    if ((event.target as HTMLElement).closest("[data-ui]")) return;
    const world = toWorld(event.clientX, event.clientY);
    const hit = hitTest(page.children, world.x, world.y);
    if (hit) {
      if (!selection.includes(hit.id)) setSelection([hit.id]);
      openContextMenu({ x: event.clientX, y: event.clientY, kind: "node", nodeId: hit.id });
    } else {
      openContextMenu({
        x: event.clientX,
        y: event.clientY,
        kind: "canvas",
        world: { x: round(world.x), y: round(world.y) },
      });
    }
  };

  const onDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!page || tool !== "select") return;
    const world = toWorld(event.clientX, event.clientY);
    const hit = hitTest(page.children, world.x, world.y);
    if (!hit) return;
    const path = findNodePath(page.children, hit.id) ?? [hit];
    const current = selection[0];
    const index = current ? path.findIndex((node) => node.id === current) : -1;

    if (hit.type === "text" && (index === path.length - 1 || index === path.length - 2 || path.length === 1)) {
      pushHistory();
      setSelection([hit.id]);
      setEditingText(hit.id);
      return;
    }

    const next =
      index >= 0 && index < path.length - 1
        ? path[index + 1]!
        : index === -1
          ? path[0]!
          : path[path.length - 1]!;
    setSelection([next.id]);
  };

  /* ------------------------------- Cursor ------------------------------- */

  const cursor =
    activeMode === "pan"
      ? "grabbing"
      : spaceHeld || tool === "hand"
        ? "grab"
        : tool === "select"
          ? "default"
          : "crosshair";

  /* ------------------------------- JSX ------------------------------- */

  return (
    <div className="relative min-w-0 flex-1 overflow-hidden bg-canvas">
      <Breadcrumb />
      <div
        ref={containerRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onDoubleClick={onDoubleClick}
        onContextMenu={onContextMenu}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(event) => {
          event.preventDefault();
          const files = Array.from(event.dataTransfer.files).filter((file) => file.type.startsWith("image/"));
          if (!files.length) return;
          const world = toWorld(event.clientX, event.clientY);
          void insertImageFiles(files, world);
        }}
        className="absolute inset-0 touch-none select-none bg-canvas"
        style={{ cursor }}
      >
        {/* Szene */}
        <svg className="pointer-events-none absolute inset-0 h-full w-full">
          <g
            transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}
            dangerouslySetInnerHTML={{ __html: markup.defs + markup.markup }}
          />
        </svg>

        {/* Frame-Titel über Top-Level-Frames */}
        {page?.children
          .filter((node) => node.type === "frame")
          .map((frame) => {
            const bounds = nodeBoundsById(page.children, frame.id);
            if (!bounds) return null;
            const rect = toScreenRect(bounds);
            const isSelected = selection.includes(frame.id);
            return (
              <button
                key={`title-${frame.id}`}
                data-ui
                onClick={() => setSelection([frame.id])}
                className={`absolute max-w-[260px] truncate text-left text-[11px] leading-none transition-colors ${
                  isSelected ? "text-accent" : "text-faint hover:text-accent"
                }`}
                style={{ left: rect.x, top: rect.y - 18 }}
                title={frame.name}
              >
                {frame.name}
              </button>
            );
          })}

        {/* Hover */}
        {hoveredBounds && (
          <div
            className="pointer-events-none absolute border-[1.5px] border-accent"
            style={{
              left: toScreenRect(hoveredBounds).x,
              top: toScreenRect(hoveredBounds).y,
              width: toScreenRect(hoveredBounds).width,
              height: toScreenRect(hoveredBounds).height,
            }}
          />
        )}

        {/* Auswahl */}
        {selectionScreen && (
          <div
            className="pointer-events-none absolute border border-accent"
            style={{
              left: selectionScreen.x,
              top: selectionScreen.y,
              width: selectionScreen.width,
              height: selectionScreen.height,
              transform: singleRotation ? `rotate(${singleRotation}deg)` : undefined,
            }}
          />
        )}

        {/* Maß-Badge wie in Figma */}
        {selectionScreen && selectedNodes.length === 1 && (
          <div
            className="pointer-events-none absolute -translate-x-1/2 rounded-sm bg-accent px-1 py-0.5 text-[10px] font-medium leading-none text-white"
            style={{ left: selectionScreen.x + selectionScreen.width / 2, top: selectionScreen.y + selectionScreen.height + 7 }}
          >
            {Math.round(selectedNodes[0]!.width)} × {Math.round(selectedNodes[0]!.height)}
          </div>
        )}

        {/* Resize-Handles: 8x8 weiß mit blauer Kontur */}
        {handlePoints.map((point) => (
          <div
            key={point.id}
            className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 border border-accent bg-white"
            style={{ left: point.x, top: point.y, cursor: HANDLE_CURSORS[point.id] }}
          />
        ))}

        {/* Zeichen-/Marquee-Vorschau */}
        {preview && (
          <div
            className="pointer-events-none absolute border border-accent bg-accent/10"
            style={{
              left: preview.rect.x * zoom + pan.x,
              top: preview.rect.y * zoom + pan.y,
              width: preview.rect.width * zoom,
              height: preview.rect.height * zoom,
            }}
          />
        )}

        {/* Text-Editor */}
        {editingNode && editingRect && (
          <TextEditOverlay key={editingNode.id} node={editingNode} rect={editingRect} zoom={zoom} />
        )}

        {/* Leerer Zustand */}
        {page && page.children.length === 0 && !preview && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="max-w-[320px] rounded-2xl border border-line bg-panel/70 p-5 text-center shadow-2xl backdrop-blur">
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                  <rect x="3" y="3" width="12" height="12" rx="3" stroke="currentColor" strokeWidth="1.6" />
                  <rect x="9" y="9" width="12" height="12" rx="3" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="1.6" />
                </svg>
              </div>
              <p className="text-[13px] font-medium text-text">Leere Seite</p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted">
                Zeichne mit <kbd className="rounded border border-line bg-panel-3 px-1 font-mono text-[9px]">F</kbd> Frame,{" "}
                <kbd className="rounded border border-line bg-panel-3 px-1 font-mono text-[9px]">R</kbd> Rechteck,{" "}
                <kbd className="rounded border border-line bg-panel-3 px-1 font-mono text-[9px]">O</kbd> Ellipse oder{" "}
                <kbd className="rounded border border-line bg-panel-3 px-1 font-mono text-[9px]">T</kbd> Text – oder lass dir von
                einem KI-Agenten über MCP etwas bauen.
              </p>
            </div>
          </div>
        )}

        {/* Zoom-Steuerung */}
        <div
          data-ui
          onPointerDown={(event) => event.stopPropagation()}
          className="absolute bottom-3 right-3 flex items-center gap-0.5 rounded-lg border border-line bg-panel/95 p-1 shadow-xl backdrop-blur"
        >
          <button onClick={() => zoomTo(zoom / 1.25)} className="flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-panel-3 hover:text-text" title="Verkleinern">
            <Minus className="h-3 w-3" />
          </button>
          <button onClick={() => zoomTo(1)} className="h-6 w-12 rounded text-center text-[10px] tabular-nums text-muted hover:bg-panel-3 hover:text-text" title="Zoom zurücksetzen">
            {Math.round(zoom * 100)}%
          </button>
          <button onClick={() => zoomTo(zoom * 1.25)} className="flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-panel-3 hover:text-text" title="Vergrößern">
            <Plus className="h-3 w-3" />
          </button>
          <div className="mx-0.5 h-4 w-px bg-line" />
          <button onClick={fitView} className="flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-panel-3 hover:text-text" title="Alles einpassen (Shift+1)">
            <Maximize2 className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
}
