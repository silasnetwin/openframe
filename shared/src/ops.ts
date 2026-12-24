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
      for (const page of next.pages) removeFrom(page.children, op.nodeId);
      break;
    }

    case "add_page": {
      next.pages.push(structuredClone(op.page));
      if (op.setActive) next.activePageId = op.page.id;
      break;
    }

    case "update_page": {
      const page = next.pages.find((p) => p.id === op.pageId);
      if (!page) throw new Error(`Seite ${op.pageId} nicht gefunden`);
      Object.assign(page, deepMerge(page, op.patch));
      break;
    }

    case "delete_page": {
      if (!next.pages.some((p) => p.id === op.pageId)) throw new Error(`Seite ${op.pageId} nicht gefunden`);
      if (next.pages.length <= 1) throw new Error("Die letzte Seite kann nicht gelöscht werden");
      next.pages = next.pages.filter((p) => p.id !== op.pageId);
      if (next.activePageId === op.pageId) next.activePageId = next.pages[0]!.id;
      break;
    }

    case "set_active_page": {
      if (!next.pages.some((p) => p.id === op.pageId)) throw new Error(`Seite ${op.pageId} nicht gefunden`);
      next.activePageId = op.pageId;
      break;
    }

    default:
      throw new Error(`Unbekannte Operation: ${String((op as { op?: unknown }).op)}`);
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
