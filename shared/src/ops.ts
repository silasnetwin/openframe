import type { OpenFrameDocument, Page, SceneNode, SceneOp } from "./types";
import { createNode } from "./defaults";

/** Erlaubte Patch-Schlüssel für `update_node` (Node-Properties; keine Struktur-Keys wie id/type/children). */
const NODE_PATCH_KEYS: ReadonlySet<string> = new Set([
  "name",
  "x",
  "y",
  "width",
  "height",
  "rotation",
  "opacity",
  "blendMode",
  "flipH",
  "flipV",
  "visible",
  "locked",
  "fills",
  "strokes",
  "cornerRadius",
  "effects",
  "text",
  "svg",
  "image",
  "clipsContent",
  "autoLayout",
]);

export function assertPatchKeys(patch: Record<string, unknown>): void {
  for (const key of Object.keys(patch)) {
    if (!NODE_PATCH_KEYS.has(key)) {
      throw new Error(`Patch-Schlüssel nicht erlaubt: ${key}`);
    }
  }
}

/** Rekursiv alle Nodes einer Seite durchlaufen. */
export function walkNodes(nodes: SceneNode[], visit: (node: SceneNode, parent: SceneNode | null) => void): void {
  const recurse = (list: SceneNode[], parent: SceneNode | null) => {
    for (const node of list) {
      visit(node, parent);
      if (node.children?.length) recurse(node.children, node);
    }
  };
  recurse(nodes, null);
}

export function countNodes(nodes: SceneNode[]): number {
  let count = 0;
  walkNodes(nodes, () => {
    count += 1;
  });
  return count;
}

export function findNode(nodes: SceneNode[], id: string): SceneNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    if (node.children) {
      const found = findNode(node.children, id);
      if (found) return found;
    }
  }
  return null;
}

/** Enthält `node` die Node mit der ID `id` (inkl. sich selbst)? */
export function nodeContains(node: SceneNode, id: string): boolean {
  if (node.id === id) return true;
  return node.children?.some((child) => nodeContains(child, id)) ?? false;
}

/** Pfad von der Wurzel bis zur Node (inklusive aller Vorfahren). */
export function findNodePath(nodes: SceneNode[], id: string, trail: SceneNode[] = []): SceneNode[] | null {
  for (const node of nodes) {
    const next = [...trail, node];
    if (node.id === id) return next;
    if (node.children) {
      const found = findNodePath(node.children, id, next);
      if (found) return found;
    }
  }
  return null;
}

export function findParent(nodes: SceneNode[], id: string): SceneNode | null {
  for (const node of nodes) {
    if (node.children) {
      if (node.children.some((c) => c.id === id)) return node;
      const found = findParent(node.children, id);
      if (found) return found;
    }
  }
  return null;
}

export function findPageContaining(doc: OpenFrameDocument, nodeId: string): Page | null {
  for (const page of doc.pages) {
    if (findNode(page.children, nodeId)) return page;
  }
  return null;
}

export function getActivePage(doc: OpenFrameDocument): Page {
  return doc.pages.find((p) => p.id === doc.activePageId) ?? doc.pages[0];
}

/**
 * Merged `patch` in `base`: Arrays ersetzen, Objekte werden rekursiv gemerged,
 * `undefined` wird ignoriert, alles andere überschreibt.
 */
export function deepMerge<T>(base: T, patch: unknown): T {
  if (Array.isArray(patch)) return patch as unknown as T;
  if (patch !== null && typeof patch === "object") {
    const baseObj = base !== null && typeof base === "object" && !Array.isArray(base) ? (base as Record<string, unknown>) : {};
    const out: Record<string, unknown> = { ...baseObj };
    for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
      if (value === undefined) continue;
      out[key] = deepMerge(out[key], value);
    }
    return out as T;
  }
  return patch as T;
}

function removeFrom(nodes: SceneNode[], id: string): SceneNode | null {
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    if (node.id === id) {
      nodes.splice(i, 1);
      return node;
    }
    if (node.children) {
      const removed = removeFrom(node.children, id);
      if (removed) return removed;
    }
  }
  return null;
}

function insertInto(doc: OpenFrameDocument, node: SceneNode, parentId: string | null | undefined, pageId?: string, index?: number): void {
  if (pageId && !doc.pages.some((p) => p.id === pageId)) {
    throw new Error(`Seite ${pageId} nicht gefunden`);
  }
  const page = pageId ? doc.pages.find((p) => p.id === pageId) ?? getActivePage(doc) : getActivePage(doc);
  if (parentId) {
    const parent = findNode(page.children, parentId);
    if (!parent) throw new Error(`Eltern-Node ${parentId} nicht gefunden`);
    parent.children = parent.children ?? [];
    if (index === undefined) parent.children.push(node);
    else parent.children.splice(Math.max(0, Math.min(index, parent.children.length)), 0, node);
  } else {
    if (index === undefined) page.children.push(node);
    else page.children.splice(Math.max(0, Math.min(index, page.children.length)), 0, node);
  }
}

/**
 * Ordnet die Kinder einer Auto-Layout-Node neu an (in-place auf der geklonten
 * Struktur in applyOp). Gleiche Mathematik wie der manuelle „Auf Kinder
 * anwenden“-Button im Inspector. Läuft als Teil derselben Operation, damit
 * ein Undo-Schritt Kindänderung + Reflow gemeinsam zurücknimmt (#12).
 */
export function layoutAutoLayoutChildren(node: SceneNode): void {
  const layout = node.autoLayout;
  if (!layout?.enabled || !node.children?.length) return;
  const isRow = layout.direction === "row";
  const innerW = Math.max(0, node.width - layout.padding.left - layout.padding.right);
  const innerH = Math.max(0, node.height - layout.padding.top - layout.padding.bottom);
  const sizes = node.children.map((child) => (isRow ? child.width : child.height));
  const total = sizes.reduce((a, b) => a + b, 0) + layout.gap * Math.max(0, node.children.length - 1);
  const available = isRow ? innerW : innerH;

  let cursor = isRow ? layout.padding.left : layout.padding.top;
  if (layout.justifyContent === "center") cursor += (available - total) / 2;
  if (layout.justifyContent === "end") cursor += available - total;
  const gap =
    layout.justifyContent === "space-between" && node.children.length > 1
      ? layout.gap + (available - total) / (node.children.length - 1)
      : layout.gap;

  node.children.forEach((child, index) => {
    const childSize = sizes[index]!;
    const crossSpace = isRow ? innerH : innerW;
    const childCross = isRow ? child.height : child.width;
    let cross = isRow ? layout.padding.top : layout.padding.left;
    if (layout.alignItems === "center") cross += (crossSpace - childCross) / 2;
    if (layout.alignItems === "end") cross += crossSpace - childCross;
    if (isRow) {
      child.x = cursor;
      child.y = cross;
      if (layout.alignItems === "stretch") child.height = innerH;
    } else {
      child.x = cross;
      child.y = cursor;
      if (layout.alignItems === "stretch") child.width = innerW;
    }
    cursor += childSize + gap;
  });
}

/** Reflow aller aktivierten Auto-Layout-Nodes einer Seite, Eltern vor Kindern (Stretch kaskadiert). */
export function reflowAutoLayout(nodes: SceneNode[]): void {
  for (const node of nodes) {
    layoutAutoLayoutChildren(node);
    if (node.children?.length) reflowAutoLayout(node.children);
  }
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

export interface WrapInFrameOptions {
  /** ID für den neu entstehenden Frame (sonst wird eine erzeugt). */
  frameId?: string;
  name?: string;
}

/**
 * Wandelt die übergebenen Nodes der aktiven Seite in einen Frame um (#157).
 * Arbeitet in-place auf dem (von `applyOp` geklonten) Dokument und gibt die ID
 * des (neuen oder bestehenden) Frames zurück.
 *
 * Semantik wie `convertSelectionToFrame` im Editor:
 * - einzelner Frame → No-Op (dessen ID),
 * - einzelne Gruppe → wird direkt zum Frame (Kinder bleiben erhalten),
 * - sonst → Top-Level-Auswahl in einen neuen Frame wrappen; die Kinderkoordinaten
 *   werden relativ zum Frame-Ursprung umgerechnet.
 */
export function wrapNodesInFrame(
  doc: OpenFrameDocument,
  requestedIds: string[],
  options: WrapInFrameOptions = {},
): string {
  const page = getActivePage(doc);
  const requested = new Set(requestedIds);

  // Pfade auflösen und auf Top-Level-Einträge reduzieren: ist ein Vorfahr
  // ebenfalls in der Auswahl, wird der Nachkomme nicht einzeln gewrappt.
  const entries: Array<{ node: SceneNode; path: SceneNode[] }> = [];
  for (const id of requested) {
    const path = findNodePath(page.children, id);
    if (!path?.length) continue;
    if (path.slice(0, -1).some((ancestor) => requested.has(ancestor.id))) continue;
    entries.push({ node: path[path.length - 1]!, path });
  }
  if (!entries.length) throw new Error("Keine der angegebenen Nodes existiert auf der aktiven Seite");

  // Einzelner Frame: bereits ein Frame → idempotent zurück.
  if (entries.length === 1 && entries[0]!.node.type === "frame") {
    return entries[0]!.node.id;
  }

  // Einzelne Gruppe: direkt in einen Frame umwandeln (kein Umhängen nötig).
  if (entries.length === 1 && entries[0]!.node.type === "group") {
    const group = entries[0]!.node;
    group.type = "frame";
    group.clipsContent = true;
    if (!group.autoLayout) {
      group.autoLayout = {
        enabled: false,
        direction: "column",
        gap: 12,
        padding: { top: 16, right: 16, bottom: 16, left: 16 },
        alignItems: "start",
        justifyContent: "start",
      };
    }
    return group.id;
  }

  // --- Mehrfachauswahl (oder einzelne Nicht-Frame-Node) in neuen Frame wrappen ---
  const ids = new Set(entries.map((entry) => entry.node.id));
  const paths = entries.map((entry) => entry.path);

  const pathKey = (path: SceneNode[]): string => path.slice(0, -1).map((node) => node.id).join("/");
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
    let originX = 0;
    let originY = 0;
    for (let i = 0; i < path.length - 1; i++) {
      originX += path[i]!.x;
      originY += path[i]!.y;
    }
    const abs = { x: originX + node.x, y: originY + node.y };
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
    const originalList = parent ? parent.children ?? [] : page.children;
    orderedIds = originalList.filter((node) => ids.has(node.id)).map((node) => node.id);
    const topIndex = originalList.reduce((acc, node, index) => (ids.has(node.id) ? index : acc), -1);
    // Anzahl der nicht ausgewählten Nodes vor der obersten Auswahl – das ist
    // nach dem Entfernen der Auswahl der korrekte Einfügeindex.
    insertAt = originalList.slice(0, topIndex + 1).filter((node) => !ids.has(node.id)).length;
  } else {
    const order = new Map<string, number>();
    let index = 0;
    walkNodes(page.children, (node) => {
      order.set(node.id, index);
      index += 1;
    });
    orderedIds = [...ids].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  }

  for (const id of ids) {
    const found = findListContaining(page.children, id);
    if (found) found.list.splice(found.index, 1);
  }

  const children = orderedIds.map((id) => {
    const node = nodeById.get(id)!;
    const abs = absById.get(id)!;
    node.x = abs.x - minX;
    node.y = abs.y - minY;
    return node;
  });

  const bounds = {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
  const frame = createNode("frame", {
    name: options.name?.trim() || "Frame",
    width: bounds.width,
    height: bounds.height,
    fills: [],
    clipsContent: true,
    children,
  });
  if (options.frameId) frame.id = options.frameId;

  if (sameParent) {
    const targetList = parent ? (parent.children ??= []) : page.children;
    targetList.splice(Math.max(0, Math.min(insertAt, targetList.length)), 0, frame);
    frame.x = bounds.x - parentAbs.x;
    frame.y = bounds.y - parentAbs.y;
  } else {
    frame.x = bounds.x;
    frame.y = bounds.y;
    page.children.push(frame);
  }

  return frame.id;
}

export function applyOp(doc: OpenFrameDocument, op: SceneOp): OpenFrameDocument {
  const next = structuredClone(doc);

  switch (op.op) {
    case "add_node":
      insertInto(next, structuredClone(op.node), op.parentId, op.pageId, op.index);
      break;

    case "update_node": {
      assertPatchKeys(op.patch);
      const page = findPageContaining(next, op.nodeId);
      if (!page) throw new Error(`Node ${op.nodeId} nicht gefunden`);
      const node = findNode(page.children, op.nodeId)!;
      let patch = op.patch;
      if (patch.cornerRadius !== undefined && typeof patch.cornerRadius === "number") {
        patch = { ...patch, cornerRadius: { topLeft: patch.cornerRadius, topRight: patch.cornerRadius, bottomRight: patch.cornerRadius, bottomLeft: patch.cornerRadius } };
      }
      if (typeof patch.text === "string") patch = { ...patch, text: { content: patch.text } };
      Object.assign(node, deepMerge(node, patch));
      break;
    }

    case "delete_node": {
      let removed: SceneNode | null = null;
      for (const page of next.pages) {
        removed = removeFrom(page.children, op.nodeId) ?? removed;
      }
      if (!removed) throw new Error(`Node ${op.nodeId} nicht gefunden`);
      break;
    }

    case "move_node": {
      // Node heraustrennen, dann (ggf. in anderem Parent) an Position `index` einfügen (#67).
      // parentId === undefined: nur Reihenfolge im bisherigen Parent ändern;
      // parentId === null: an die Seitenwurzel verschieben;
      // parentId = <id>: in diesen Parent verschieben (auch seitenübergreifend).
      const sourcePage = findPageContaining(next, op.nodeId);
      if (!sourcePage) throw new Error(`Node ${op.nodeId} nicht gefunden`);
      const sourceParent = findParent(sourcePage.children, op.nodeId);
      const sourceList = sourceParent ? sourceParent.children! : sourcePage.children;
      const fromIndex = sourceList.findIndex((n) => n.id === op.nodeId);
      const [node] = sourceList.splice(fromIndex, 1);

      let targetList: SceneNode[];
      if (op.parentId === undefined) {
        targetList = sourceList;
      } else if (op.parentId === null) {
        targetList = sourcePage.children;
      } else {
        if (nodeContains(node!, op.parentId)) {
          throw new Error("Eine Node kann nicht in sich selbst oder einen ihrer Nachfahren verschoben werden");
        }
        const parentPage = findPageContaining(next, op.parentId);
        if (!parentPage) throw new Error(`Ziel-Parent ${op.parentId} nicht gefunden`);
        const parent = findNode(parentPage.children, op.parentId)!;
        parent.children = parent.children ?? [];
        targetList = parent.children;
      }
      const at = op.index === undefined ? targetList.length : Math.max(0, Math.min(op.index, targetList.length));
      targetList.splice(at, 0, node!);
      break;
    }

    case "move_page": {
      const from = next.pages.findIndex((p) => p.id === op.pageId);
      if (from < 0) throw new Error(`Seite ${op.pageId} nicht gefunden`);
      const [page] = next.pages.splice(from, 1);
      const at = Math.max(0, Math.min(op.index, next.pages.length));
      next.pages.splice(at, 0, page!);
      break;
    }

    case "wrap_in_frame": {
      wrapNodesInFrame(next, op.nodeIds, { frameId: op.frameId, name: op.name });
      break;
    }

    case "add_page": {
      next.pages.push(structuredClone(op.page));
      if (op.setActive) next.activePageId = op.page.id;
      break;
    }

    case "update_page": {
      const page = next.pages.find((p) => p.id === op.pageId);
      if (page) Object.assign(page, deepMerge(page, op.patch));
      break;
    }

    case "delete_page": {
      if (next.pages.length <= 1) throw new Error("Die letzte Seite kann nicht gelöscht werden");
      next.pages = next.pages.filter((p) => p.id !== op.pageId);
      if (next.activePageId === op.pageId) next.activePageId = next.pages[0]!.id;
      break;
    }

    case "set_active_page": {
      if (next.pages.some((p) => p.id === op.pageId)) next.activePageId = op.pageId;
      break;
    }

    default:
      // Unbekannte Ops (z. B. aus älteren/fehlerhaften Clients) nicht stillschweigend schlucken.
      throw new Error(`Unbekannte Operation: ${String((op as { op?: unknown }).op)}`);
  }

  // Auto-Layout: betroffene Frames sofort neu anordnen (Teil dieser Operation, #12).
  if (op.op === "add_node" || op.op === "update_node" || op.op === "delete_node" || op.op === "move_node") {
    for (const page of next.pages) reflowAutoLayout(page.children);
  }

  next.updatedAt = new Date().toISOString();
  return next;
}

export function applyOps(doc: OpenFrameDocument, ops: SceneOp[]): OpenFrameDocument {
  return ops.reduce((acc, op) => applyOp(acc, op), doc);
}

/** Kopie einer Node (inkl. Kinder) mit neuen IDs, verschoben um `offset`. */
export function cloneNode(node: SceneNode, offset = 0): SceneNode {
  const copy: SceneNode = structuredClone(node);
  const reId = (n: SceneNode) => {
    n.id = `${n.type}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    n.children?.forEach(reId);
  };
  reId(copy);
  copy.x += offset;
  copy.y += offset;
  return copy;
}

/** Vereinheitlicht eine Eckenradien-Angabe zu einem vollständigen Objekt. */
export function normalizeCornerRadius(input: unknown): SceneNode["cornerRadius"] {
  if (typeof input === "number") {
    return { topLeft: input, topRight: input, bottomRight: input, bottomLeft: input };
  }
  const obj = (input ?? {}) as Partial<SceneNode["cornerRadius"]>;
  return {
    topLeft: Number(obj.topLeft ?? 0),
    topRight: Number(obj.topRight ?? 0),
    bottomRight: Number(obj.bottomRight ?? 0),
    bottomLeft: Number(obj.bottomLeft ?? 0),
  };
}
