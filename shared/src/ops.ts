import type { OpenFrameDocument, Page, SceneNode, SceneOp } from "./types";

/** Erlaubte Patch-Schlüssel für `update_node` (Node-Properties; keine Struktur-Keys wie id/type/children). */
const NODE_PATCH_KEYS: ReadonlySet<string> = new Set([
  "name",
  "x",
  "y",
  "width",
  "height",
  "rotation",
  "opacity",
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
