import type { BackgroundBlurEffect, CornerRadius, Effect, Page, Paint, SceneNode, Stroke, TextProps } from "./types";
import { nodeExportBounds, nodesExportBounds } from "./geometry";
import type { Bounds } from "./geometry";

/* ------------------------------------------------------------------ */
/* Helfer                                                              */
/* ------------------------------------------------------------------ */

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeXml(value: string): string {
  return String(value).replace(/[&<>"']/g, (ch) => ESCAPES[ch]!);
}

function num(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return String(Math.round(value * 1000) / 1000);
}

export interface TextMeasureStyle {
  fontSize: number;
  fontWeight: number;
  fontFamily: string;
  letterSpacing: number;
}

/** Exakte Textmessung im Browser (Canvas), Näherung serverseitig. */
export type TextMeasurer = (text: string, style: TextMeasureStyle) => number;

interface RenderCtx {
  defs: string[];
  prefix: string;
  seq: number;
  /**
   * Im Browser (Live-Canvas) wird Background-Blur als foreignObject mit
   * backdrop-filter gerendert. Exporte simulieren ihn mit einem SVG-Filter
   * über einer Kopie der bereits gezeichneten Hintergrund-Ebenen.
   */
  interactive: boolean;
  measureText?: TextMeasurer;
  /** Exportmodus: bereits gezeichnete Ebenen (Root-Koordinaten) für Glass-Blur. */
  trackBackground: boolean;
  background: string[];
  /** Akkumulierte Transformationsmatrix zur lokalen Ausrichtung von Glass-Snapshots. */
  matrix: Matrix;
}

interface Matrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

const IDENTITY_MATRIX: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

function multiplyMatrices(m1: Matrix, m2: Matrix): Matrix {
  return {
    a: m1.a * m2.a + m1.c * m2.b,
    b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d,
    d: m1.b * m2.c + m1.d * m2.d,
    e: m1.a * m2.e + m1.c * m2.f + m1.e,
    f: m1.b * m2.e + m1.d * m2.f + m1.f,
  };
}

function translateMatrix(x: number, y: number): Matrix {
  return { a: 1, b: 0, c: 0, d: 1, e: x, f: y };
}

function rotationMatrix(angle: number, cx: number, cy: number): Matrix {
  const rad = (angle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return multiplyMatrices(
    translateMatrix(cx, cy),
    multiplyMatrices(
      { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 },
      translateMatrix(-cx, -cy),
    ),
  );
}

/** Spiegelung um die Node-Mitte als Matrix (#71). */
function flipMatrix(node: SceneNode): Matrix {
  const sx = node.flipH ? -1 : 1;
  const sy = node.flipV ? -1 : 1;
  const aroundCenter = multiplyMatrices(
    { a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 },
    translateMatrix(-node.width / 2, -node.height / 2),
  );
  return multiplyMatrices(translateMatrix(node.width / 2, node.height / 2), aroundCenter);
}

function nodeMatrix(node: SceneNode): Matrix {
  let matrix = translateMatrix(node.x, node.y);
  if (node.rotation) {
    matrix = multiplyMatrices(matrix, rotationMatrix(node.rotation, node.width / 2, node.height / 2));
  }
  if (node.flipH || node.flipV) {
    matrix = multiplyMatrices(matrix, flipMatrix(node));
  }
  return matrix;
}

function invertMatrix(m: Matrix): Matrix {
  const det = m.a * m.d - m.b * m.c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return IDENTITY_MATRIX;
  const ia = m.d / det;
  const ib = -m.b / det;
  const ic = -m.c / det;
  const id = m.a / det;
  return {
    a: ia,
    b: ib,
    c: ic,
    d: id,
    e: -(ia * m.e + ic * m.f),
    f: -(ib * m.e + id * m.f),
  };
}

function matrixAttr(m: Matrix): string {
  return `matrix(${num(m.a)} ${num(m.b)} ${num(m.c)} ${num(m.d)} ${num(m.e)} ${num(m.f)})`;
}

let renderCount = 0;

function createCtx(
  prefix = "of",
  interactive = false,
  measureText?: TextMeasurer,
  trackBackground = false,
): RenderCtx {
  renderCount += 1;
  return {
    defs: [],
    prefix: `${prefix}${renderCount}`,
    seq: 0,
    interactive,
    measureText,
    trackBackground,
    background: [],
    matrix: IDENTITY_MATRIX,
  };
}

function nextId(ctx: RenderCtx, kind: string): string {
  ctx.seq += 1;
  return `${ctx.prefix}-${kind}-${ctx.seq}`;
}

/* ------------------------------------------------------------------ */
/* Paint -> SVG                                                        */
/* ------------------------------------------------------------------ */

function paintToAttr(paint: Paint, ctx: RenderCtx, attr: "fill" | "stroke"): { markup: string; opacity: number } {
  const opacity = paint.opacity ?? 1;
  if (paint.type === "solid") {
    return { markup: `${attr}="${escapeXml(paint.color)}"`, opacity };
  }

  const id = nextId(ctx, paint.type === "linear-gradient" ? "lg" : "rg");
  const stops = [...paint.stops]
    .sort((a, b) => a.position - b.position)
    .map((s) => `<stop offset="${num(Math.max(0, Math.min(1, s.position)))}" stop-color="${escapeXml(s.color)}"/>`)
    .join("");

  if (paint.type === "linear-gradient") {
    const rad = (paint.angle * Math.PI) / 180;
    const dx = Math.sin(rad);
    const dy = -Math.cos(rad);
    ctx.defs.push(
      `<linearGradient id="${id}" x1="${num(0.5 - dx / 2)}" y1="${num(0.5 - dy / 2)}" x2="${num(0.5 + dx / 2)}" y2="${num(0.5 + dy / 2)}">${stops}</linearGradient>`,
    );
  } else {
    ctx.defs.push(
      `<radialGradient id="${id}" cx="${num(paint.cx)}" cy="${num(paint.cy)}" r="${num(Math.max(0.001, paint.radius))}">${stops}</radialGradient>`,
    );
  }
  return { markup: `${attr}="url(#${id})"`, opacity };
}

/* ------------------------------------------------------------------ */
/* Geometrie                                                           */
/* ------------------------------------------------------------------ */

function roundedRectPath(w: number, h: number, c: CornerRadius): string {
  const limit = Math.max(0, Math.min(w, h) / 2);
  const tl = Math.max(0, Math.min(c.topLeft, limit));
  const tr = Math.max(0, Math.min(c.topRight, limit));
  const br = Math.max(0, Math.min(c.bottomRight, limit));
  const bl = Math.max(0, Math.min(c.bottomLeft, limit));
  return [
    `M ${num(tl)} 0`,
    `H ${num(w - tr)}`,
    tr ? `Q ${num(w)} 0 ${num(w)} ${num(tr)}` : "",
    `V ${num(h - br)}`,
    br ? `Q ${num(w)} ${num(h)} ${num(w - br)} ${num(h)}` : "",
    `H ${num(bl)}`,
    bl ? `Q 0 ${num(h)} 0 ${num(h - bl)}` : "",
    `V ${num(tl)}`,
    tl ? `Q 0 0 ${num(tl)} 0` : "",
    "Z",
  ]
    .filter(Boolean)
    .join(" ");
}

function shapeElement(node: SceneNode, attrs: string): string {
  const w = Math.max(0, node.width);
  const h = Math.max(0, node.height);
  if (node.type === "ellipse") {
    return `<ellipse cx="${num(w / 2)}" cy="${num(h / 2)}" rx="${num(w / 2)}" ry="${num(h / 2)}" ${attrs}/>`;
  }
  return `<path d="${roundedRectPath(w, h, node.cornerRadius)}" ${attrs}/>`;
}

function ensureClip(node: SceneNode, ctx: RenderCtx): string {
  const id = nextId(ctx, "clip");
  ctx.defs.push(`<clipPath id="${id}">${shapeElement(node, "")}</clipPath>`);
  return id;
}

/**
 * Echtes Acrylic/Glass: wird als foreignObject VOR der Node-Geometrie
 * eingefügt, damit nur der Hintergrund geblurrt wird – nicht die Kinder
 * oder Textlinien der Node. Funktioniert nur im Live-Browser, nicht im Export.
 */
function glassMarkup(node: SceneNode, blur: number): string {
  const c = node.cornerRadius;
  const radius = `${num(c.topLeft)}px ${num(c.topRight)}px ${num(c.bottomRight)}px ${num(c.bottomLeft)}px`;
  return (
    `<foreignObject x="0" y="0" width="${num(node.width)}" height="${num(node.height)}" pointer-events="none">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" style="width:100%;height:100%;` +
    `backdrop-filter:blur(${num(Math.max(0, blur))}px);-webkit-backdrop-filter:blur(${num(Math.max(0, blur))}px);` +
    `border-radius:${radius};background:rgba(255,255,255,0.03);pointer-events:none"></div>` +
    `</foreignObject>`
  );
}

/* ------------------------------------------------------------------ */
/* Fills / Strokes / Effekte                                            */
/* ------------------------------------------------------------------ */

function renderFills(node: SceneNode, ctx: RenderCtx): string {
  const out: string[] = [];
  for (const paint of [...node.fills].reverse()) {
    if (paint.visible === false) continue;
    const { markup, opacity } = paintToAttr(paint, ctx, "fill");
    out.push(shapeElement(node, `${markup}${opacity < 1 ? ` fill-opacity="${num(opacity)}"` : ""}`));
  }
  return out.join("");
}

function strokeAttrs(stroke: Stroke, ctx: RenderCtx, widthMultiplier: number): string {
  const { markup, opacity } = paintToAttr(stroke.paint, ctx, "stroke");
  // Bisheriges Verhalten (runde Ecken) als Default beibehalten, damit
  // Bestandsdokumente/Snapshots unverändert bleiben (#73).
  const linejoin = stroke.linejoin ?? "round";
  const linecap = stroke.linecap ? ` stroke-linecap="${stroke.linecap}"` : "";
  const dash =
    Array.isArray(stroke.dash) && stroke.dash.some((value) => Number.isFinite(value) && value > 0)
      ? ` stroke-dasharray="${stroke.dash.map((value) => num(Math.max(0, value))).join(" ")}"`
      : "";
  return `${markup} stroke-opacity="${num(opacity)}" stroke-width="${num(Math.max(0, stroke.width) * widthMultiplier)}" fill="none" stroke-linejoin="${linejoin}"${linecap}${dash}`;
}

function buildFilter(effects: Effect[], ctx: RenderCtx): string | null {
  const active = effects.filter((e) => e.visible && e.type !== "background-blur");
  if (!active.length) return null;

  const id = nextId(ctx, "fx");
  const prims: string[] = [];
  let prev = "SourceGraphic";

  active.forEach((effect, index) => {
    if (effect.type === "drop-shadow") {
      const result = `ds${index}`;
      prims.push(
        `<feDropShadow in="${prev}" dx="${num(effect.x)}" dy="${num(effect.y)}" stdDeviation="${num(Math.max(0, effect.blur) / 2)}" flood-color="${escapeXml(effect.color)}" result="${result}"/>`,
      );
      prev = result;
    } else if (effect.type === "inner-shadow") {
      // Korrekte Inner-Shadow-Rezeptur (vgl. CSS `box-shadow: inset`):
      // versetzte+geblurrte Alpha-Maske von der Original-Form abziehen (`out`),
      // sodass nur der weiche Randstreifen innerhalb der Form bleibt; Farbe
      // hineinfluten und den Schatten ÜBER die Quelle legen (nicht darunter,
      // sonst verdeckt die opake Füllung ihn). Mit Effekt-Ketten bleibt
      // `prev` (Quelle + vorherige Effekte) im Merge erhalten.
      const offset = `io${index}`;
      const blur = `ib${index}`;
      const band = `ii${index}`;
      const color = `ic${index}`;
      const shadow = `is${index}`;
      const merged = `im${index}`;
      prims.push(
        `<feOffset in="SourceAlpha" dx="${num(effect.x)}" dy="${num(effect.y)}" result="${offset}"/>`,
        `<feGaussianBlur in="${offset}" stdDeviation="${num(Math.max(0, effect.blur) / 2)}" result="${blur}"/>`,
        `<feComposite in="SourceAlpha" in2="${blur}" operator="out" result="${band}"/>`,
        `<feFlood flood-color="${escapeXml(effect.color)}" result="${color}"/>`,
        `<feComposite in="${color}" in2="${band}" operator="in" result="${shadow}"/>`,
        `<feMerge result="${merged}"><feMergeNode in="${prev}"/><feMergeNode in="${shadow}"/></feMerge>`,
      );
      prev = merged;
    } else if (effect.type === "layer-blur") {
      const result = `lb${index}`;
      prims.push(`<feGaussianBlur in="${prev}" stdDeviation="${num(Math.max(0, effect.blur) / 2)}" result="${result}"/>`);
      prev = result;
    }
  });

  ctx.defs.push(
    `<filter id="${id}" x="-60%" y="-60%" width="220%" height="220%" color-interpolation-filters="sRGB">${prims.join("")}</filter>`,
  );
  return id;
}

/* ------------------------------------------------------------------ */
/* Text / Vector                                                       */
/* ------------------------------------------------------------------ */

const TEXT_FALLBACK: TextProps = {
  content: "",
  fontFamily: "Segoe UI",
  fontSize: 16,
  fontWeight: 400,
  lineHeight: 1.35,
  letterSpacing: 0,
  align: "left",
  verticalAlign: "top",
};

function approximateTextWidth(text: string, style: TextMeasureStyle): number {
  let em = 0;
  for (const ch of text) {
    if ("il.,'!:;|".includes(ch)) em += 0.3;
    else if ("mwMW@%".includes(ch)) em += 0.85;
    else if (ch === " ") em += 0.3;
    else if (ch >= "A" && ch <= "Z") em += 0.64;
    else em += 0.54;
  }
  return em * style.fontSize + Math.max(0, text.length - 1) * style.letterSpacing;
}

function wrapText(
  content: string,
  maxWidth: number,
  measure: (text: string) => number,
): string[] {
  const result: string[] = [];
  for (const paragraph of content.split("\n")) {
    if (!paragraph) {
      result.push("");
      continue;
    }
    if (maxWidth <= 1) {
      result.push(paragraph);
      continue;
    }
    let line = "";
    const breakLongWord = (word: string): string[] => {
      const chunks: string[] = [];
      let rest = word;
      while (rest.length > 1 && measure(rest) > maxWidth) {
        let cut = 1;
        for (let i = 2; i <= rest.length; i++) {
          if (measure(rest.slice(0, i)) <= maxWidth) cut = i;
          else break;
        }
        chunks.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      if (rest) chunks.push(rest);
      return chunks;
    };
    for (const word of paragraph.split(" ")) {
      if (word && measure(word) > maxWidth) {
        if (line) result.push(line);
        const chunks = breakLongWord(word);
        result.push(...chunks.slice(0, -1));
        line = chunks[chunks.length - 1] ?? "";
        continue;
      }
      const candidate = line ? `${line} ${word}` : word;
      if (line && measure(candidate) > maxWidth) {
        result.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    result.push(line);
  }
  return result.length ? result : [""];
}

function renderText(node: SceneNode, ctx: RenderCtx): string {
  const t = node.text ?? TEXT_FALLBACK;
  const style: TextMeasureStyle = {
    fontSize: t.fontSize,
    fontWeight: t.fontWeight,
    fontFamily: t.fontFamily,
    letterSpacing: t.letterSpacing,
  };
  const measure = (text: string) => (ctx.measureText ?? approximateTextWidth)(text, style);
  const lines = t.content.length ? wrapText(t.content, node.width, measure) : [""];
  const lineHeight = t.fontSize * t.lineHeight;
  const totalHeight = lines.length * lineHeight;

  let firstBaseline = t.fontSize * 0.82;
  if (t.verticalAlign === "middle") firstBaseline = (node.height - totalHeight) / 2 + t.fontSize * 0.82;
  if (t.verticalAlign === "bottom") firstBaseline = node.height - totalHeight + t.fontSize * 0.82;

  const anchor = t.align === "center" ? "middle" : t.align === "right" ? "end" : "start";
  const tx = t.align === "center" ? node.width / 2 : t.align === "right" ? node.width : 0;

  const fillPaint = node.fills.find((p) => p.visible !== false) ?? { type: "solid" as const, color: "#111318" };
  const { markup: fillMarkup, opacity: fillOpacity } = paintToAttr(fillPaint, ctx, "fill");
  const stroke = node.strokes.find((s) => s.visible !== false);
  let strokeMarkup = "";
  if (stroke) {
    const { markup, opacity } = paintToAttr(stroke.paint, ctx, "stroke");
    strokeMarkup = `${markup} stroke-opacity="${num(opacity)}" stroke-width="${num(Math.max(0, stroke.width))}" stroke-linejoin="round"`;
  }

  const tspans = lines
    .map((line, i) => `<tspan x="${num(tx)}" y="${num(firstBaseline + i * lineHeight)}">${escapeXml(line) || " "}</tspan>`)
    .join("");

  return `<text font-family="${escapeXml(t.fontFamily)}" font-size="${num(t.fontSize)}" font-weight="${num(t.fontWeight)}" letter-spacing="${num(t.letterSpacing)}" text-anchor="${anchor}" ${fillMarkup} fill-opacity="${num(fillOpacity)}"${strokeMarkup ? ` ${strokeMarkup}` : ""}>${tspans}</text>`;
}

export function sanitizeSvg(markup: string): string {
  return String(markup)
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, "")
    .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, "")
    .replace(/javascript\s*:/gi, "")
    .trim();
}

function unwrapSvg(markup: string): { inner: string; viewBox?: string } {
  const match = /<svg\b([^>]*)>([\s\S]*)<\/svg>/i.exec(markup);
  if (!match) return { inner: markup };
  const viewBox = /viewBox\s*=\s*["']([^"']+)["']/i.exec(match[1] ?? "")?.[1];
  return { inner: match[2] ?? "", viewBox };
}

function renderImage(node: SceneNode, ctx: RenderCtx): string {
  const image = node.image;
  if (!image?.src) {
    return shapeElement(
      node,
      `fill="#26262b" stroke="#4a4a52" stroke-width="1" stroke-dasharray="4 4"`,
    );
  }
  const preserve =
    image.fit === "fill" ? "none" : image.fit === "contain" ? "xMidYMid meet" : "xMidYMid slice";
  const hasRadius =
    node.cornerRadius.topLeft > 0 ||
    node.cornerRadius.topRight > 0 ||
    node.cornerRadius.bottomRight > 0 ||
    node.cornerRadius.bottomLeft > 0;
  const clipId = hasRadius ? ensureClip(node, ctx) : null;
  return `<image x="0" y="0" width="${num(node.width)}" height="${num(node.height)}" href="${escapeXml(image.src)}" preserveAspectRatio="${preserve}"${clipId ? ` clip-path="url(#${clipId})"` : ""}/>`;
}

function renderVector(node: SceneNode): string {
  const raw = sanitizeSvg(node.svg ?? "");
  if (!raw) return "";
  const { inner, viewBox } = unwrapSvg(raw);
  const vb = viewBox ?? `0 0 ${num(node.width)} ${num(node.height)}`;
  return `<svg x="0" y="0" width="${num(node.width)}" height="${num(node.height)}" viewBox="${escapeXml(vb)}" preserveAspectRatio="xMidYMid meet" overflow="visible">${inner}</svg>`;
}

/* ------------------------------------------------------------------ */
/* Node -> SVG                                                         */
/* ------------------------------------------------------------------ */

export function renderNode(node: SceneNode, ctx: RenderCtx): string {
  if (!node.visible) return "";

  const bgStart = ctx.trackBackground ? ctx.background.length : 0;
  const prevMatrix = ctx.matrix;
  ctx.matrix = multiplyMatrices(prevMatrix, nodeMatrix(node));

  try {
    // Reihenfolge: Position → Rotation um die Mitte → Spiegelung um die Mitte.
    // Die Flip-Transformation wird zuerst auf lokale Punkte angewendet (#71).
    const flipTransform =
      node.flipH || node.flipV
        ? ` translate(${num(node.width / 2)} ${num(node.height / 2)}) scale(${node.flipH ? -1 : 1} ${
            node.flipV ? -1 : 1
          }) translate(${num(-node.width / 2)} ${num(-node.height / 2)})`
        : "";
    const transform =
      `translate(${num(node.x)} ${num(node.y)})` +
      (node.rotation ? ` rotate(${num(node.rotation)} ${num(node.width / 2)} ${num(node.height / 2)})` : "") +
      flipTransform;

    const filterId = buildFilter(node.effects, ctx);
    const opacity = node.opacity < 1 ? ` opacity="${num(node.opacity)}"` : "";
    const blend =
      node.blendMode && node.blendMode !== "normal" ? ` style="mix-blend-mode:${node.blendMode}"` : "";
    const parts: string[] = [];

    // Glass-Ebene: hinter der Node-Geometrie, damit Kinder/Textlinien
    // darüber scharf gezeichnet werden.
    let glass = "";
    const backgroundBlur = node.effects.find(
      (effect): effect is BackgroundBlurEffect => effect.type === "background-blur" && effect.visible,
    );
    if (backgroundBlur) {
      if (ctx.interactive) {
        const glassClip = ensureClip(node, ctx);
        glass = `<g clip-path="url(#${glassClip})">${glassMarkup(node, backgroundBlur.blur)}</g>`;
      } else if (ctx.trackBackground && ctx.background.length) {
        const snapshot = ctx.background.join("");
        if (snapshot) {
          const blurId = nextId(ctx, "bgblur");
          ctx.defs.push(
            `<filter id="${blurId}" x="-60%" y="-60%" width="220%" height="220%" color-interpolation-filters="sRGB">` +
              `<feGaussianBlur stdDeviation="${num(Math.max(0, backgroundBlur.blur))}"/></filter>`,
          );
          const glassClip = ensureClip(node, ctx);
          const inverse = invertMatrix(ctx.matrix);
          // Der Snapshot liegt in Seiten-/Root-Koordinaten vor. Die inverse
          // Matrix rechnet ihn in das lokale Koordinatensystem der Node um.
          glass =
            `<g clip-path="url(#${glassClip})">` +
            `<g transform="${matrixAttr(inverse)}">` +
            `<g filter="url(#${blurId})">${snapshot}</g>` +
            `</g></g>`;
        }
      }
    }

    if (node.type === "text") {
      parts.push(renderText(node, ctx));
    } else if (node.type === "image") {
      parts.push(renderImage(node, ctx));
    } else if (node.type === "vector") {
      parts.push(renderVector(node));
    } else if (node.type === "group") {
      if (node.children?.length) {
        parts.push(node.children.map((child) => renderNode(child, ctx)).join(""));
      }
    } else {
      // frame / rectangle / ellipse
      const ownParts: string[] = [];

      for (const stroke of [...node.strokes].reverse()) {
        if (stroke.visible === false || stroke.align !== "outside") continue;
        ownParts.push(shapeElement(node, strokeAttrs(stroke, ctx, 2)));
      }

      const fillMarkup = renderFills(node, ctx);
      if (fillMarkup) ownParts.push(fillMarkup);

      const needsClip =
        node.strokes.some((s) => s.visible !== false && s.align === "inside") ||
        (node.type === "frame" && node.clipsContent !== false && (node.children?.length ?? 0) > 0);
      const clipId = needsClip ? ensureClip(node, ctx) : null;

      for (const stroke of [...node.strokes].reverse()) {
        if (stroke.visible === false) continue;
        if (stroke.align === "inside" && clipId) {
          ownParts.push(shapeElement(node, `${strokeAttrs(stroke, ctx, 2)} clip-path="url(#${clipId})"`));
        } else if (stroke.align === "center") {
          ownParts.push(shapeElement(node, strokeAttrs(stroke, ctx, 1)));
        }
      }

      const ownMarkup = ownParts.join("");
      if (ownMarkup) {
        parts.push(ownMarkup);
        // Für Glass-Kinder innerhalb dieser Node ist die eigene Füllung Teil
        // des Hintergrunds, der geblurrt werden muss.
        if (ctx.trackBackground) ctx.background.push(ownMarkup);
      }

      if (node.children?.length) {
        const children = node.children.map((child) => renderNode(child, ctx)).join("");
        if (children) {
          parts.push(
            node.type === "frame" && clipId ? `<g clip-path="url(#${clipId})">${children}</g>` : children,
          );
        }
      }
    }

    const content = filterId ? `<g filter="url(#${filterId})">${parts.join("")}</g>` : parts.join("");
    const result = `<g transform="${transform}"${opacity}${blend}>${glass}${content}</g>`;

    if (ctx.trackBackground) {
      // Alle während dieser Node gezeichneten Ebenen zu einem komponierten
      // Layer zusammenfassen – Folge-Nodes sehen ihn als Hintergrund.
      ctx.background.splice(bgStart, ctx.background.length - bgStart, ...(result ? [result] : []));
    }
    return result;
  } finally {
    ctx.matrix = prevMatrix;
  }
}

/* ------------------------------------------------------------------ */
/* Öffentliche Render-Einstiegspunkte                                   */
/* ------------------------------------------------------------------ */

export interface PageMarkup {
  markup: string;
  defs: string;
}

export function renderPageMarkup(page: Page, prefix = "page", measureText?: TextMeasurer): PageMarkup {
  const ctx = createCtx(prefix, true, measureText, false);
  const markup = page.children.map((node) => renderNode(node, ctx)).join("");
  return { markup, defs: ctx.defs.join("") };
}

export interface RenderedSvg {
  svg: string;
  /** Logische Breite/Höhe (viewBox) inkl. Effekt-Padding. */
  width: number;
  height: number;
  bounds: Bounds;
  scale: number;
  pixelWidth: number;
  pixelHeight: number;
}

/**
 * Optionale Dokument-Metadaten für den SVG-Export (#97). Alle Felder sind
 * optional; nur gesetzte Werte werden ausgegeben.
 */
export interface SvgMetadata {
  /** Titel des exportierten Artefakts (üblicherweise Frame-/Seitenname). */
  title?: string;
  /** Beschreibung (üblicherweise der Dokumentname). */
  description?: string;
  /** Autor des Dokuments, falls gepflegt. */
  author?: string;
  /** Erstellungszeitpunkt (ISO 8601). */
  createdAt?: string;
  /** Letzte Änderung (ISO 8601). */
  updatedAt?: string;
  /** Name des erzeugenden Programms (Standard: OpenFrame). */
  generator?: string;
}

export interface RenderExportOptions {
  scale?: number;
  /** Zusätzliches gleichmäßiges Padding außen herum. */
  padding?: number;
  /** Schatten/Glows/Rotation in die Export-Bounds einrechnen (Standard: true). */
  includeEffects?: boolean;
  background?: string;
  measureText?: TextMeasurer;
  /** Optionale SVG-Metadaten (#97); ohne Angabe bleibt die Ausgabe unverändert. */
  metadata?: SvgMetadata;
}

/**
 * Erzeugt die zugänglichen `<title>`/`<desc>`-Elemente plus einen
 * RDF-/Dublin-Core-Metadatenblock für den SVG-Export (#97).
 */
function metadataHead(metadata?: SvgMetadata): string {
  if (!metadata) return "";
  const title = metadata.title?.trim();
  const description = metadata.description?.trim();
  const author = metadata.author?.trim();
  const created = metadata.createdAt?.trim();
  const modified = metadata.updatedAt?.trim();
  const generator = metadata.generator?.trim() || "OpenFrame";

  const titleEl = title ? `<title>${escapeXml(title)}</title>` : "";
  const descEl = description ? `<desc>${escapeXml(description)}</desc>` : "";

  const fields: string[] = [];
  if (title) fields.push(`<dc:title>${escapeXml(title)}</dc:title>`);
  if (description) fields.push(`<dc:description>${escapeXml(description)}</dc:description>`);
  if (author) fields.push(`<dc:creator>${escapeXml(author)}</dc:creator>`);
  if (created) fields.push(`<dcterms:created>${escapeXml(created)}</dcterms:created>`);
  if (modified) fields.push(`<dcterms:modified>${escapeXml(modified)}</dcterms:modified>`);
  fields.push(`<xmp:CreatorTool>${escapeXml(generator)}</xmp:CreatorTool>`);

  const metadataEl =
    `<metadata>` +
    `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" ` +
    `xmlns:dc="http://purl.org/dc/elements/1.1/" ` +
    `xmlns:dcterms="http://purl.org/dc/terms/" ` +
    `xmlns:xmp="http://ns.adobe.com/xap/1.0/">` +
    `<rdf:Description>${fields.join("")}</rdf:Description>` +
    `</rdf:RDF></metadata>`;

  return `${titleEl}${descEl}${metadataEl}`;
}

function pixelSize(bounds: Bounds, scale: number): { pixelWidth: number; pixelHeight: number } {
  return {
    pixelWidth: Math.max(1, Math.round(bounds.width * scale)),
    pixelHeight: Math.max(1, Math.round(bounds.height * scale)),
  };
}

function buildExportSvg(
  ctx: RenderCtx,
  body: string,
  bounds: Bounds,
  scale: number,
  background?: string,
  metadata?: SvgMetadata,
): RenderedSvg {
  const { pixelWidth, pixelHeight } = pixelSize(bounds, scale);
  const bg = background
    ? `<rect x="${num(bounds.x)}" y="${num(bounds.y)}" width="${num(bounds.width)}" height="${num(bounds.height)}" fill="${escapeXml(background)}"/>`
    : "";
  // Titel/Beschreibung/Metadaten stehen direkt am Anfang des SVG-Baums (#97).
  const head = metadataHead(metadata);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${pixelWidth}" height="${pixelHeight}" ` +
    `viewBox="${num(bounds.x)} ${num(bounds.y)} ${num(bounds.width)} ${num(bounds.height)}">` +
    `${head}<defs>${ctx.defs.join("")}</defs>${bg}${body}</svg>`;
  return {
    svg,
    width: bounds.width,
    height: bounds.height,
    bounds,
    scale,
    pixelWidth,
    pixelHeight,
  };
}

export function renderNodeSvg(node: SceneNode, opts: RenderExportOptions = {}): RenderedSvg {
  const scale = Math.max(0.1, opts.scale ?? 1);
  const bounds = nodeExportBounds(node, {
    includeEffects: opts.includeEffects ?? true,
    padding: opts.padding ?? 0,
  });
  const ctx = createCtx("exp", false, opts.measureText, true);
  const clone: SceneNode = { ...node, x: 0, y: 0 };
  const body = renderNode(clone, ctx);
  return buildExportSvg(ctx, body, bounds, scale, opts.background, opts.metadata);
}

export function renderNodesSvg(nodes: SceneNode[], opts: RenderExportOptions = {}): RenderedSvg {
  const scale = Math.max(0.1, opts.scale ?? 1);
  const bounds =
    nodesExportBounds(nodes, { includeEffects: opts.includeEffects ?? true, padding: opts.padding ?? 0 }) ?? {
      x: 0,
      y: 0,
      width: 640,
      height: 480,
    };
  const ctx = createCtx("sel", false, opts.measureText, true);
  const body = nodes.map((node) => renderNode(node, ctx)).join("");
  return buildExportSvg(ctx, body, bounds, scale, opts.background, opts.metadata);
}

export function renderPageSvg(page: Page, opts: RenderExportOptions = {}): RenderedSvg {
  const scale = Math.max(0.1, opts.scale ?? 1);
  const padding = opts.padding ?? 48;
  const bounds =
    nodesExportBounds(page.children, { includeEffects: opts.includeEffects ?? true, padding }) ?? {
      x: 0,
      y: 0,
      width: 640,
      height: 480,
    };
  const ctx = createCtx("pg", false, opts.measureText, true);
  const body = page.children.map((node) => renderNode(node, ctx)).join("");
  return buildExportSvg(ctx, body, bounds, scale, opts.background, opts.metadata);
}
