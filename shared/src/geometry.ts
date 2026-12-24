import type { SceneNode } from "./types";

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Absolute Bounds einer Node (übersetzt Elternpositionen, ignoriert Rotation der Eltern). */
export function absoluteBounds(node: SceneNode, originX = 0, originY = 0): Bounds {
  return { x: originX + node.x, y: originY + node.y, width: node.width, height: node.height };
}

function pointInRotatedBox(
  px: number,
  py: number,
  boxX: number,
  boxY: number,
  width: number,
  height: number,
  rotation: number,
): boolean {
  let x = px;
  let y = py;
  if (rotation) {
    const cx = boxX + width / 2;
    const cy = boxY + height / 2;
    const rad = (-rotation * Math.PI) / 180;
    const dx = px - cx;
    const dy = py - cy;
    x = cx + dx * Math.cos(rad) - dy * Math.sin(rad);
    y = cy + dx * Math.sin(rad) + dy * Math.cos(rad);
  }
  return x >= boxX && x <= boxX + width && y >= boxY && y <= boxY + height;
}

/** Trifft der Punkt diese Node oder eines ihrer Kinder? Liefert die oberste getroffene Node. */
export function hitTest(
  nodes: SceneNode[],
  px: number,
  py: number,
  originX = 0,
  originY = 0,
): SceneNode | null {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i]!;
    if (!node.visible || node.locked) continue;
    const x = originX + node.x;
    const y = originY + node.y;

    if (node.children?.length) {
      const child = hitTest(node.children, px, py, x, y);
      if (child) return child;
    }

    if (node.type === "group") continue;

    if (pointInRotatedBox(px, py, x, y, node.width, node.height, node.rotation)) {
      return node;
    }
  }
  return null;
}

/** Tiefster Frame, der den Punkt enthält (zum Einfügen gezeichneter Nodes). */
export function findFrameAt(
  nodes: SceneNode[],
  px: number,
  py: number,
  originX = 0,
  originY = 0,
): { frame: SceneNode; origin: { x: number; y: number } } | null {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i]!;
    if (!node.visible || node.locked || node.type !== "frame") continue;
    const x = originX + node.x;
    const y = originY + node.y;
    if (node.children?.length) {
      const inner = findFrameAt(node.children, px, py, x, y);
      if (inner) return inner;
    }
    if (pointInRotatedBox(px, py, x, y, node.width, node.height, node.rotation)) {
      return { frame: node, origin: { x, y } };
    }
  }
  return null;
}

/** Absolute Bounds einer Node über die gesamte Elternkette hinweg. */
export function nodeBoundsById(nodes: SceneNode[], id: string, originX = 0, originY = 0): Bounds | null {
  for (const node of nodes) {
    const x = originX + node.x;
    const y = originY + node.y;
    if (node.id === id) return { x, y, width: node.width, height: node.height };
    if (node.children) {
      const found = nodeBoundsById(node.children, id, x, y);
      if (found) return found;
    }
  }
  return null;
}

/** Alle Nodes einer Seite mit ihren absoluten Bounds. */
export function collectNodeBounds(
  nodes: SceneNode[],
  originX = 0,
  originY = 0,
): Array<{ node: SceneNode; bounds: Bounds }> {
  const out: Array<{ node: SceneNode; bounds: Bounds }> = [];
  for (const node of nodes) {
    const bounds = { x: originX + node.x, y: originY + node.y, width: node.width, height: node.height };
    out.push({ node, bounds });
    if (node.children) out.push(...collectNodeBounds(node.children, bounds.x, bounds.y));
  }
  return out;
}

export function unionBounds(bounds: Bounds[]): Bounds | null {
  if (!bounds.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of bounds) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function intersect(a: Bounds, b: Bounds): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

export interface IntersectOptions {
  includeEffects?: boolean;
  padding?: number;
}

function expandBounds(bounds: Bounds, padding: number): Bounds {
  const pad = Math.max(0, padding);
  return {
    x: bounds.x - pad,
    y: bounds.y - pad,
    width: bounds.width + pad * 2,
    height: bounds.height + pad * 2,
  };
}

/**
 * Lokale Export-Bounds einer Node (Ursprung = unrotierte Node-Box oben links).
 * Berücksichtigt Rotation sowie sichtbare Drop-Shadows und Layer-Blurs, damit
 * weiche Schatten/Glows nicht hart abgeschnitten werden. Mit
 * `includeEffects: false` wird exakt auf die Node-Größe zugeschnitten.
 */
export function nodeExportBounds(node: SceneNode, opts: IntersectOptions = {}): Bounds {
  const includeEffects = opts.includeEffects ?? true;
  const pad = Math.max(0, opts.padding ?? 0);
  const w = Math.max(0, node.width);
  const h = Math.max(0, node.height);

  if (!includeEffects) {
    return { x: -pad, y: -pad, width: w + pad * 2, height: h + pad * 2 };
  }

  let minX = 0;
  let minY = 0;
  let maxX = w;
  let maxY = h;

  for (const effect of node.effects ?? []) {
    if (!effect.visible) continue;
    if (effect.type === "drop-shadow") {
      // SVG feDropShadow nutzt stdDeviation = blur / 2; 3σ deckt den weichen Rand ab.
      const spread = (Math.max(0, effect.blur) / 2) * 3;
      minX = Math.min(minX, effect.x - spread);
      maxX = Math.max(maxX, w + effect.x + spread);
      minY = Math.min(minY, effect.y - spread);
      maxY = Math.max(maxY, h + effect.y + spread);
    } else if (effect.type === "inner-shadow") {
      // Inner Shadow liegt innerhalb der Node-Form, aber mit Blur-Ausdehnung.
      const spread = (Math.max(0, effect.blur) / 2) * 3;
      minX = Math.min(minX, effect.x - spread);
      maxX = Math.max(maxX, w + effect.x + spread);
      minY = Math.min(minY, effect.y - spread);
      maxY = Math.max(maxY, h + effect.y + spread);
    } else if (effect.type === "layer-blur") {
      const spread = (Math.max(0, effect.blur) / 2) * 3;
      minX -= spread;
      maxX += spread;
      minY -= spread;
      maxY += spread;
    }
  }

  let bounds: Bounds;

  if (node.rotation) {
    // Node-Box [0..w]x[0..h] sowie Effekt-Zonen rotieren um die Node-Mitte (w/2, h/2).
    const rad = (node.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const cx = w / 2;
    const cy = h / 2;
    const points: Array<[number, number]> = [
      [0, 0],
      [w, 0],
      [w, h],
      [0, h],
      [minX, minY],
      [maxX, minY],
      [maxX, maxY],
      [minX, maxY],
    ];
    let rxMin = Infinity;
    let ryMin = Infinity;
    let rxMax = -Infinity;
    let ryMax = -Infinity;
    for (const [x, y] of points) {
      const dx = x - cx;
      const dy = y - cy;
      const px = cx + dx * cos - dy * sin;
      const py = cy + dx * sin + dy * cos;
      rxMin = Math.min(rxMin, px);
      ryMin = Math.min(ryMin, py);
      rxMax = Math.max(rxMax, px);
      ryMax = Math.max(ryMax, py);
    }
    bounds = { x: rxMin, y: ryMin, width: rxMax - rxMin, height: ryMax - ryMin };
  } else {
    bounds = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  return expandBounds(bounds, pad);
}

/** Gemeinsame Export-Bounds mehrerer Nodes in derselben Eltern-Koordinate. */
export function nodesExportBounds(nodes: SceneNode[], opts: IntersectOptions = {}): Bounds | null {
  const list = nodes
    .filter((node) => node.visible)
    .map((node) => {
      const b = nodeExportBounds(node, { includeEffects: opts.includeEffects ?? true, padding: 0 });
      return { x: node.x + b.x, y: node.y + b.y, width: b.width, height: b.height };
    });
  const union = unionBounds(list);
  return union ? expandBounds(union, opts.padding ?? 0) : null;
}

export function normalizeRect(x: number, y: number, width: number, height: number): Bounds {
  return {
    x: width < 0 ? x + width : x,
    y: height < 0 ? y + height : y,
    width: Math.abs(width),
    height: Math.abs(height),
  };
}
