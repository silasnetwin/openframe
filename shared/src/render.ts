import type { CornerRadius, Effect, Page, Paint, SceneNode, Stroke, TextProps } from "./types";
import { absoluteBounds, unionBounds } from "./geometry";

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
   * Im Browser (Live-Canvas) darf Background-Blur als foreignObject mit
   * backdrop-filter gerendert werden. Exporte bleiben reines SVG.
   */
  interactive: boolean;
  measureText?: TextMeasurer;
}

let renderCount = 0;

function createCtx(prefix = "of", interactive = false, measureText?: TextMeasurer): RenderCtx {
  renderCount += 1;
  return { defs: [], prefix: `${prefix}${renderCount}`, seq: 0, interactive, measureText };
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
  return `${markup} stroke-opacity="${num(opacity)}" stroke-width="${num(Math.max(0, stroke.width) * widthMultiplier)}" fill="none" stroke-linejoin="round"`;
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
      const offset = `io${index}`;
      const blur = `ib${index}`;
      const inverted = `ii${index}`;
      const color = `ic${index}`;
      const shadow = `is${index}`;
      const merged = `im${index}`;
      prims.push(
        `<feOffset in="SourceAlpha" dx="${num(effect.x)}" dy="${num(effect.y)}" result="${offset}"/>`,
        `<feGaussianBlur in="${offset}" stdDeviation="${num(Math.max(0, effect.blur) / 2)}" result="${blur}"/>`,
        `<feComposite in="${blur}" in2="SourceAlpha" operator="out" result="${inverted}"/>`,
        `<feFlood flood-color="${escapeXml(effect.color)}" result="${color}"/>`,
        `<feComposite in="${color}" in2="${inverted}" operator="in" result="${shadow}"/>`,
        `<feMerge result="${merged}"><feMergeNode in="${shadow}"/><feMergeNode in="${prev}"/></feMerge>`,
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
    for (const word of paragraph.split(" ")) {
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

  const transform =
    `translate(${num(node.x)} ${num(node.y)})` +
    (node.rotation ? ` rotate(${num(node.rotation)} ${num(node.width / 2)} ${num(node.height / 2)})` : "");

  const filterId = buildFilter(node.effects, ctx);
  const opacity = node.opacity < 1 ? ` opacity="${num(node.opacity)}"` : "";
  const parts: string[] = [];

  // Glass-Ebene: hinter der Node-Geometrie, damit Kinder/Textlinien
  // darüber scharf gezeichnet werden.
  let glass = "";
  const backgroundBlur = node.effects.find((effect) => effect.type === "background-blur" && effect.visible);
  if (backgroundBlur && backgroundBlur.type === "background-blur" && ctx.interactive) {
    const glassClip = ensureClip(node, ctx);
    glass = `<g clip-path="url(#${glassClip})">${glassMarkup(node, backgroundBlur.blur)}</g>`;
  }

  if (node.type === "text") {
    parts.push(renderText(node, ctx));
  } else if (node.type === "image") {
    parts.push(renderImage(node, ctx));
  } else if (node.type === "vector") {
    parts.push(renderVector(node));
  } else if (node.type === "group") {
    parts.push((node.children ?? []).map((child) => renderNode(child, ctx)).join(""));
  } else {
    // frame / rectangle / ellipse
    for (const stroke of [...node.strokes].reverse()) {
      if (stroke.visible === false || stroke.align !== "outside") continue;
      parts.push(shapeElement(node, strokeAttrs(stroke, ctx, 2)));
    }

    parts.push(renderFills(node, ctx));

    const needsClip =
      node.strokes.some((s) => s.visible !== false && s.align === "inside") ||
      (node.type === "frame" && node.clipsContent !== false && (node.children?.length ?? 0) > 0);
    const clipId = needsClip ? ensureClip(node, ctx) : null;

    for (const stroke of [...node.strokes].reverse()) {
      if (stroke.visible === false) continue;
      if (stroke.align === "inside" && clipId) {
        parts.push(shapeElement(node, `${strokeAttrs(stroke, ctx, 2)} clip-path="url(#${clipId})"`));
      } else if (stroke.align === "center") {
        parts.push(shapeElement(node, strokeAttrs(stroke, ctx, 1)));
      }
    }

    if (node.children?.length) {
      const children = node.children.map((child) => renderNode(child, ctx)).join("");
      parts.push(
        node.type === "frame" && clipId ? `<g clip-path="url(#${clipId})">${children}</g>` : children,
      );
    }
  }

  const content = filterId ? `<g filter="url(#${filterId})">${parts.join("")}</g>` : parts.join("");
  return `<g transform="${transform}"${opacity}>${glass}${content}</g>`;
}

/* ------------------------------------------------------------------ */
/* Öffentliche Render-Einstiegspunkte                                   */
/* ------------------------------------------------------------------ */

export interface PageMarkup {
  markup: string;
  defs: string;
}

export function renderPageMarkup(page: Page, prefix = "page", measureText?: TextMeasurer): PageMarkup {
  const ctx = createCtx(prefix, true, measureText);
  const markup = page.children.map((node) => renderNode(node, ctx)).join("");
  return { markup, defs: ctx.defs.join("") };
}

export interface RenderedSvg {
  svg: string;
  width: number;
  height: number;
}

export function renderNodeSvg(
  node: SceneNode,
  opts: { scale?: number; padding?: number; background?: string; measureText?: TextMeasurer } = {},
): RenderedSvg {
  const scale = Math.max(0.1, opts.scale ?? 1);
  const pad = Math.max(0, opts.padding ?? 0);
  const ctx = createCtx("exp", false, opts.measureText);
  const clone: SceneNode = { ...node, x: 0, y: 0 };
  const body = renderNode(clone, ctx);
  const w = Math.max(1, node.width);
  const h = Math.max(1, node.height);
  const viewW = w + pad * 2;
  const viewH = h + pad * 2;
  const background = opts.background
    ? `<rect x="${num(-pad)}" y="${num(-pad)}" width="${num(viewW)}" height="${num(viewH)}" fill="${escapeXml(opts.background)}"/>`
    : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${num(viewW * scale)}" height="${num(viewH * scale)}" viewBox="${num(-pad)} ${num(-pad)} ${num(viewW)} ${num(viewH)}"><defs>${ctx.defs.join("")}</defs>${background}${body}</svg>`;
  return { svg, width: w, height: h };
}

export function renderPageSvg(
  page: Page,
  opts: { scale?: number; padding?: number; background?: string; measureText?: TextMeasurer } = {},
): RenderedSvg {
  const scale = Math.max(0.1, opts.scale ?? 1);
  const pad = Math.max(0, opts.padding ?? 48);
  const ctx = createCtx("pg", false, opts.measureText);
  const body = page.children.map((node) => renderNode(node, ctx)).join("");
  const bounds = unionBounds(page.children.map((node) => absoluteBounds(node))) ?? {
    x: 0,
    y: 0,
    width: 640,
    height: 480,
  };
  const x = bounds.x - pad;
  const y = bounds.y - pad;
  const w = Math.max(1, bounds.width + pad * 2);
  const h = Math.max(1, bounds.height + pad * 2);
  const background = opts.background
    ? `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" fill="${escapeXml(opts.background)}"/>`
    : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${num(w * scale)}" height="${num(h * scale)}" viewBox="${num(x)} ${num(y)} ${num(w)} ${num(h)}"><defs>${ctx.defs.join("")}</defs>${background}${body}</svg>`;
  return { svg, width: w, height: h };
}
