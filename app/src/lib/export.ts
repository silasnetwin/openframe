import type {
  Bounds,
  ExportFormat,
  ExportPreset,
  OpenFrameDocument,
  Page,
  SceneNode,
  TextMeasureStyle,
} from "@openframe/shared";
import {
  findNode,
  findNodePath,
  getActivePage,
  nodeExportBounds,
  nodesExportBounds,
  renderNodeSvg,
  renderNodesSvg,
  renderPageSvg,
  type SvgMetadata,
} from "@openframe/shared";
import { api } from "./api";
import { measureTextInBrowser } from "./text";

export function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "openframe"
  );
}

/* ------------------------------------------------------------------ */
/* Export-Ziele                                                        */
/* ------------------------------------------------------------------ */

export type ExportTarget =
  | { kind: "node"; node: SceneNode; name: string }
  /** Bereits auf Seiten-Koordinaten hochgezogene Nodes (Mehrfachauswahl). */
  | { kind: "multi"; nodes: SceneNode[]; name: string }
  | { kind: "page"; page: Page; name: string };

export interface ResolvedExportTarget {
  target: ExportTarget;
  key: string;
  ids: string[];
}

export function resolveExportTarget(doc: OpenFrameDocument, selection: string[]): ResolvedExportTarget {
  const page = getActivePage(doc);
  const ids = selection.filter((id) => findNode(page.children, id) !== null);

  if (ids.length === 0) {
    return {
      target: { kind: "page", page, name: page.name },
      key: `page:${doc.id}:${page.id}`,
      ids: [],
    };
  }
  if (ids.length === 1) {
    const node = findNode(page.children, ids[0]!)!;
    return {
      target: { kind: "node", node, name: node.name },
      key: `node:${doc.id}:${node.id}`,
      ids,
    };
  }

  const elevated: SceneNode[] = [];
  for (const id of ids) {
    const path = findNodePath(page.children, id);
    if (!path?.length) continue;
    const node = path[path.length - 1]!;
    const clone = structuredClone(node);
    let ox = 0;
    let oy = 0;
    for (const ancestor of path.slice(0, -1)) {
      ox += ancestor.x;
      oy += ancestor.y;
    }
    clone.x = node.x + ox;
    clone.y = node.y + oy;
    elevated.push(clone);
  }
  return {
    target: { kind: "multi", nodes: elevated, name: `${elevated.length} Objekte` },
    key: `multi:${doc.id}:${ids.slice().sort().join(",")}`,
    ids,
  };
}

export function exportTargetKey(doc: OpenFrameDocument, selection: string[]): string {
  return resolveExportTarget(doc, selection).key;
}

/** Logische Bounds eines Exportziels (synchron, für Live-Pixelmaße). */
export function targetBounds(target: ExportTarget, includeEffects = true): Bounds {
  if (target.kind === "node") {
    return nodeExportBounds(target.node, { includeEffects, padding: 0 });
  }
  if (target.kind === "multi") {
    return nodesExportBounds(target.nodes, { includeEffects, padding: 0 }) ?? { x: 0, y: 0, width: 1, height: 1 };
  }
  return nodesExportBounds(target.page.children, { includeEffects, padding: 48 }) ?? { x: 0, y: 0, width: 640, height: 480 };
}

export function exportPixelSize(target: ExportTarget, scale: number, includeEffects = true): { width: number; height: number } {
  const bounds = targetBounds(target, includeEffects);
  return {
    width: Math.max(1, Math.round(bounds.width * scale)),
    height: Math.max(1, Math.round(bounds.height * scale)),
  };
}

/* ------------------------------------------------------------------ */
/* Downloads / Blobs                                                   */
/* ------------------------------------------------------------------ */

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function downloadText(filename: string, text: string, mime = "text/plain"): void {
  downloadBlob(filename, new Blob([text], { type: `${mime};charset=utf-8` }));
}

export function downloadDataUrl(filename: string, dataUrl: string): void {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/* ------------------------------------------------------------------ */
/* ZIP (store, dependency-free)                                        */
/* ------------------------------------------------------------------ */

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

function crc32(buf: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()): { time: number; date: number } {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

function strBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function u16(v: number): number[] {
  return [v & 0xff, (v >>> 8) & 0xff];
}
function u32(v: number): number[] {
  return [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
}

function concatChunks(chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function buildZip(entries: ZipEntry[]): Blob {
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const { time, date } = dosDateTime();

  for (const entry of entries) {
    const name = strBytes(entry.name.replace(/\\/g, "/"));
    const data = entry.data;
    const crc = crc32(data);
    const localHeader = new Uint8Array([
      ...u32(0x04034b50),
      ...u16(20), // version needed
      ...u16(0x0800), // utf-8 flag
      ...u16(0), // store
      ...u16(time),
      ...u16(date),
      ...u32(crc),
      ...u32(data.length),
      ...u32(data.length),
      ...u16(name.length),
      ...u16(0), // extra
    ]);
    local.push(localHeader, name, data);

    const centralHeader = new Uint8Array([
      ...u32(0x02014b50),
      ...u16(20), // version made by
      ...u16(20), // version needed
      ...u16(0x0800),
      ...u16(0),
      ...u16(time),
      ...u16(date),
      ...u32(crc),
      ...u32(data.length),
      ...u32(data.length),
      ...u16(name.length),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u32(0),
      ...u32(offset),
    ]);
    central.push(centralHeader, name);
    offset += localHeader.length + name.length + data.length;
  }

  const centralSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array([
    ...u32(0x06054b50),
    ...u16(0),
    ...u16(0),
    ...u16(entries.length),
    ...u16(entries.length),
    ...u32(centralSize),
    ...u32(offset),
    ...u16(0),
  ]);

  return new Blob([concatChunks([...local, ...central, end]) as BlobPart], { type: "application/zip" });
}

export async function blobToUint8Array(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/* ------------------------------------------------------------------ */
/* Assets & Webfonts inline                                            */
/* ------------------------------------------------------------------ */

async function urlToDataUrl(url: string): Promise<string | null> {
  if (!url || url.startsWith("data:") || url.startsWith("blob:")) return url || null;
  try {
    const absolute = typeof document !== "undefined" ? new URL(url, document.baseURI).href : url;
    const response = await fetch(absolute);
    if (!response.ok) return null;
    const blob = await response.blob();
    /* Leerer MIME-Typ (z. B. bei manchen Font-CDNs) → aus Endung ableiten. */
    let typed = blob;
    if (!blob.type) {
      const ext = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase();
      const mime =
        ext === "woff2"
          ? "font/woff2"
          : ext === "woff"
            ? "font/woff"
            : ext === "ttf"
              ? "font/ttf"
              : ext === "otf"
                ? "font/otf"
                : ext === "svg"
                  ? "image/svg+xml"
                  : ext === "png"
                    ? "image/png"
                    : ext === "jpg" || ext === "jpeg"
                      ? "image/jpeg"
                      : ext === "webp"
                        ? "image/webp"
                        : "application/octet-stream";
      typed = new Blob([await blob.arrayBuffer()], { type: mime });
    }
    return await blobToDataUrl(typed);
  } catch {
    return null;
  }
}

/** Ersetzt lokale/externe Asset-Referenzen durch Data-URLs für eigenständige Exporte. */
async function inlineAssets(node: SceneNode): Promise<SceneNode> {
  const copy: SceneNode = { ...node };
  if (copy.type === "image" && copy.image?.src) {
    const inlined = await urlToDataUrl(copy.image.src);
    if (inlined) copy.image = { ...copy.image, src: inlined };
  }
  if (node.children) copy.children = await Promise.all(node.children.map(inlineAssets));
  return copy;
}

async function inlinePage(page: Page): Promise<Page> {
  return { ...page, children: await Promise.all(page.children.map(inlineAssets)) };
}

async function inlineSvgImageHrefs(svg: string): Promise<string> {
  const regex = /(<image\b[^>]*?\bhref=")([^"]+)(")/g;
  const matches = [...svg.matchAll(regex)];
  if (!matches.length) return svg;
  let out = svg;
  for (const match of matches) {
    const url = match[2]!;
    if (url.startsWith("data:")) continue;
    const dataUrl = await urlToDataUrl(url);
    if (dataUrl) out = out.split(match[0]).join(`${match[1]}${dataUrl}${match[3]}`);
  }
  return out;
}

function unquote(value: string): string {
  return value.trim().replace(/^['"]|['"]$/g, "");
}

async function inlineCssUrls(src: string): Promise<string> {
  const regex = /url\((['"]?)([^'")]+)\1\)/g;
  const matches = [...src.matchAll(regex)];
  if (!matches.length) return src;
  let out = src;
  for (const match of matches) {
    const url = match[2]!;
    if (url.startsWith("data:")) continue;
    const dataUrl = await urlToDataUrl(url);
    if (dataUrl) out = out.split(match[0]).join(`url("${dataUrl}")`);
  }
  return out;
}

interface RawFontFace {
  family: string;
  weight: string;
  style: string;
  stretch?: string;
  unicodeRange?: string;
  src: string;
}

function parseCssFontFaces(cssText: string): RawFontFace[] {
  const faces: RawFontFace[] = [];
  const blocks = cssText.match(/@font-face\s*\{[^}]*\}/gi) ?? [];
  for (const block of blocks) {
    const body = block.slice(block.indexOf("{") + 1, block.lastIndexOf("}"));
    const props: Record<string, string> = {};
    for (const line of body.split(";")) {
      const colon = line.indexOf(":");
      if (colon < 0) continue;
      props[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
    }
    if (!props["font-family"] || !props["src"]) continue;
    faces.push({
      family: unquote(props["font-family"]),
      weight: props["font-weight"] ?? "400",
      style: props["font-style"] ?? "normal",
      stretch: props["font-stretch"],
      unicodeRange: props["unicode-range"],
      src: props["src"],
    });
  }
  return faces;
}

async function collectFontFaces(usedFamilies: Set<string>): Promise<RawFontFace[]> {
  if (typeof document === "undefined") return [];
  const found: RawFontFace[] = [];
  const considerCssText = (cssText: string) => {
    for (const face of parseCssFontFaces(cssText)) {
      if (usedFamilies.has(face.family.toLowerCase())) found.push(face);
    }
  };
  const considerSheet = (sheet: CSSStyleSheet) => {
    let rules: CSSRuleList | null;
    try {
      rules = sheet.cssRules;
    } catch {
      /* Cross-Origin-Stylesheet – wird separat per fetch versucht. */
      return false;
    }
    if (!rules) return true;
    const walk = (list: CSSRuleList) => {
      for (const rule of Array.from(list)) {
        const maybeGroup = rule as CSSRule & { cssRules?: CSSRuleList };
        if (maybeGroup.cssRules) {
          try {
            walk(maybeGroup.cssRules);
          } catch {
            /* ignore */
          }
        }
        const isFontFace =
          (typeof CSSRule !== "undefined" && rule.type === CSSRule.FONT_FACE_RULE) ||
          rule.constructor?.name === "CSSFontFaceRule";
        if (!isFontFace) continue;
        const style = (rule as CSSFontFaceRule).style;
        const family = unquote(style.getPropertyValue("font-family"));
        if (!family || !usedFamilies.has(family.toLowerCase())) continue;
        const src = style.getPropertyValue("src");
        if (!src) continue;
        found.push({
          family,
          weight: style.getPropertyValue("font-weight") || "400",
          style: style.getPropertyValue("font-style") || "normal",
          stretch: style.getPropertyValue("font-stretch") || undefined,
          unicodeRange: style.getPropertyValue("unicode-range") || undefined,
          src,
        });
      }
    };
    walk(rules);
    return true;
  };

  const pending: Array<Promise<void>> = [];
  for (const sheet of Array.from(document.styleSheets)) {
    if (considerSheet(sheet)) continue;
    if (sheet.href) {
      const href = sheet.href;
      pending.push(
        fetch(href)
          .then((response) => (response.ok ? response.text() : ""))
          .then((text) => {
            if (text) considerCssText(text);
          })
          .catch(() => {}),
      );
    }
  }
  if (pending.length) await Promise.all(pending);
  return found;
}

/** Bettet passende @font-face-Regeln (mit Data-URL-Fonts) in das SVG ein. */
async function embedWebfonts(svg: string): Promise<string> {
  if (typeof document === "undefined") return svg;
  const usedFamilies = new Set<string>();
  for (const textTag of svg.match(/<text\b[^>]*>/g) ?? []) {
    const family = /\bfont-family="([^"]+)"/.exec(textTag)?.[1];
    if (family) usedFamilies.add(family.trim().toLowerCase());
  }
  if (!usedFamilies.size) return svg;

  const faces = (await collectFontFaces(usedFamilies)).filter((face) => usedFamilies.has(face.family.toLowerCase()));
  if (!faces.length) return svg;

  const declarations: string[] = [];
  const seen = new Set<string>();
  for (const face of faces) {
    const src = await inlineCssUrls(face.src);
    const key = `${face.family}|${face.weight}|${face.style}|${face.unicodeRange ?? ""}|${src}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const parts = [
      `font-family:${JSON.stringify(face.family)}`,
      `font-style:${face.style}`,
      `font-weight:${face.weight}`,
      `src:${src}`,
    ];
    if (face.stretch) parts.push(`font-stretch:${face.stretch}`);
    if (face.unicodeRange) parts.push(`unicode-range:${face.unicodeRange}`);
    declarations.push(`@font-face{${parts.join(";")}}`);
  }
  if (!declarations.length) return svg;

  const style = `<style type="text/css"><![CDATA[${declarations.join("").replace(/]]>/g, "]]]]><![CDATA[>")}]]></style>`;
  return svg.replace(/(<svg\b[^>]*>)/, `$1${style}`);
}

/* ------------------------------------------------------------------ */
/* SVG-Rendering                                                       */
/* ------------------------------------------------------------------ */

export interface BuildSvgOptions {
  scale?: number;
  includeEffects?: boolean;
  padding?: number;
  background?: string;
  metadata?: SvgMetadata;
}

interface BuiltSvg {
  svg: string;
  /** Pixelmaße des gerasterten SVG (width/height-Attribute). */
  pixelWidth: number;
  pixelHeight: number;
  logicalWidth: number;
  logicalHeight: number;
}

async function buildTargetSvg(target: ExportTarget, opts: BuildSvgOptions = {}): Promise<BuiltSvg> {
  const scale = opts.scale ?? 1;
  const includeEffects = opts.includeEffects ?? true;
  const padding = opts.padding ?? 0;
  const common = {
    scale,
    includeEffects,
    padding,
    background: opts.background,
    metadata: opts.metadata,
    measureText: measureTextInBrowser,
  };

  let svg: string;
  let pixelWidth: number;
  let pixelHeight: number;
  let logicalWidth: number;
  let logicalHeight: number;

  if (target.kind === "node") {
    const prepared = await inlineAssets(target.node);
    const rendered = renderNodeSvg(prepared, common);
    svg = rendered.svg;
    pixelWidth = rendered.pixelWidth;
    pixelHeight = rendered.pixelHeight;
    logicalWidth = rendered.width;
    logicalHeight = rendered.height;
  } else if (target.kind === "multi") {
    const prepared = await Promise.all(target.nodes.map(inlineAssets));
    const rendered = renderNodesSvg(prepared, common);
    svg = rendered.svg;
    pixelWidth = rendered.pixelWidth;
    pixelHeight = rendered.pixelHeight;
    logicalWidth = rendered.width;
    logicalHeight = rendered.height;
  } else {
    const prepared = await inlinePage(target.page);
    const rendered = renderPageSvg(prepared, { ...common, padding: opts.padding ?? 48 });
    svg = rendered.svg;
    pixelWidth = rendered.pixelWidth;
    pixelHeight = rendered.pixelHeight;
    logicalWidth = rendered.width;
    logicalHeight = rendered.height;
  }

  svg = await embedWebfonts(svg);
  svg = await inlineSvgImageHrefs(svg);
  return { svg, pixelWidth, pixelHeight, logicalWidth, logicalHeight };
}

/** Rendert eine Node als eigenständiges SVG (Assets + Webfonts eingebettet). */
export async function nodeSvg(
  node: SceneNode,
  scale = 2,
  opts: { includeEffects?: boolean; padding?: number; background?: string } = {},
) {
  const prepared = await inlineAssets(node);
  let svg = renderNodeSvg(prepared, {
    scale,
    includeEffects: opts.includeEffects ?? true,
    padding: opts.padding ?? 0,
    background: opts.background,
    measureText: measureTextInBrowser,
  }).svg;
  svg = await embedWebfonts(svg);
  svg = await inlineSvgImageHrefs(svg);
  return { svg };
}

/** Rendert eine ganze Seite als eigenständiges SVG (Standard: 48 px Padding). */
export async function pageSvg(page: Page, scale = 2, opts: { includeEffects?: boolean; padding?: number; background?: string } = {}) {
  const prepared = await inlinePage(page);
  let svg = renderPageSvg(prepared, {
    scale,
    includeEffects: opts.includeEffects ?? true,
    padding: opts.padding ?? 48,
    background: opts.background,
    measureText: measureTextInBrowser,
  }).svg;
  svg = await embedWebfonts(svg);
  svg = await inlineSvgImageHrefs(svg);
  return { svg };
}

/* ------------------------------------------------------------------ */
/* Rasterisierung (OffscreenCanvas / HTMLCanvasElement)                */
/* ------------------------------------------------------------------ */

function parseSvgSize(svg: string): { width: number; height: number } {
  const root = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? svg;
  const w = /\bwidth="([\d.]+)(?:px)?"/i.exec(root)?.[1];
  const h = /\bheight="([\d.]+)(?:px)?"/i.exec(root)?.[1];
  return {
    width: Math.max(1, Math.round(w ? Number(w) : 1200)),
    height: Math.max(1, Math.round(h ? Number(h) : 800)),
  };
}

function loadSvgImage(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    const image = new Image();
    image.decoding = "async";
    const cleanup = () => URL.revokeObjectURL(url);
    image.onload = () => {
      cleanup();
      resolve(image);
    };
    image.onerror = () => {
      cleanup();
      reject(new Error("SVG konnte nicht gerastert werden."));
    };
    image.src = url;
  });
}

interface RasterOptions {
  mime?: string;
  quality?: number;
  background?: string;
}

async function rasterizeSvgToBlob(
  svg: string,
  opts: RasterOptions = {},
): Promise<{ blob: Blob; width: number; height: number }> {
  const parsed = parseSvgSize(svg);
  const image = await loadSvgImage(svg);
  const width = parsed.width || image.naturalWidth || 1;
  const height = parsed.height || image.naturalHeight || 1;

  let ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  let encode: (mime: string, quality?: number) => Promise<Blob>;

  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas-Kontext nicht verfügbar.");
    ctx = context;
    encode = (mime, quality) => canvas.convertToBlob({ type: mime, quality });
  } else {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas-Kontext nicht verfügbar.");
    ctx = context;
    encode = (mime, quality) =>
      new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error("Rasterisierung fehlgeschlagen."))),
          mime,
          quality,
        );
      });
  }

  /* Hohe Qualität beim Skalieren der Vektorgrafik auf die Zielpixel. */
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (opts.background) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(image, 0, 0, width, height);

  const blob = await encode(opts.mime ?? "image/png", opts.quality);
  return { blob, width, height };
}

function encodeIco(png: Uint8Array<ArrayBuffer>, width: number, height: number): Blob {
  const header = new ArrayBuffer(22);
  const view = new DataView(header);
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type: icon
  view.setUint16(4, 1, true); // count
  view.setUint8(6, width >= 256 ? 0 : width); // 0 bedeutet 256 px
  view.setUint8(7, height >= 256 ? 0 : height);
  view.setUint8(8, 0); // palette colors
  view.setUint8(9, 0); // reserved
  view.setUint16(10, 1, true); // color planes
  view.setUint16(12, 32, true); // bits per pixel
  view.setUint32(14, png.byteLength, true);
  view.setUint32(18, 22, true); // offset
  return new Blob([header, png], { type: "image/x-icon" });
}

export async function rasterizeSvg(svg: string, opts: RasterOptions = {}): Promise<{ dataUrl: string; blob: Blob; width: number; height: number }> {
  const { blob, width, height } = await rasterizeSvgToBlob(svg, opts);
  return { dataUrl: await blobToDataUrl(blob), blob, width, height };
}

export interface ExportArtifact {
  filename: string;
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
  format: ExportFormat;
}

const FORMAT_EXT: Record<ExportFormat, string> = {
  PNG: "png",
  SVG: "svg",
  JPG: "jpg",
  WEBP: "webp",
  ICO: "ico",
};

export async function createExportArtifact(
  target: ExportTarget,
  preset: Pick<ExportPreset, "scale" | "format" | "quality">,
  includeEffects = true,
  metadata?: SvgMetadata,
): Promise<ExportArtifact> {
  const format = preset.format;
  const scale = preset.scale;
  const background = format === "JPG" ? "#ffffff" : undefined;
  const built = await buildTargetSvg(target, { scale, includeEffects, background, metadata });
  const base = `${slugify(target.name)}@${scale}x`;
  const filename = `${base}.${FORMAT_EXT[format]}`;

  if (format === "SVG") {
    const blob = new Blob([built.svg], { type: "image/svg+xml;charset=utf-8" });
    return {
      filename,
      blob,
      dataUrl: await blobToDataUrl(blob),
      width: built.pixelWidth,
      height: built.pixelHeight,
      format,
    };
  }

  if (format === "ICO") {
    const { blob: pngBlob, width, height } = await rasterizeSvgToBlob(built.svg, { mime: "image/png" });
    const png = new Uint8Array(await pngBlob.arrayBuffer());
    const blob = encodeIco(png, width, height);
    return {
      filename,
      blob,
      dataUrl: await blobToDataUrl(blob),
      width,
      height,
      format,
    };
  }

  const mime = format === "PNG" ? "image/png" : format === "JPG" ? "image/jpeg" : "image/webp";
  // Qualität aus der Vorgabe (#128); sinnvolle Format-Defaults beibehalten.
  const fallbackQuality = format === "JPG" ? 0.92 : 0.95;
  const quality =
    format === "PNG"
      ? undefined
      : typeof preset.quality === "number" && Number.isFinite(preset.quality)
        ? Math.min(1, Math.max(0.1, preset.quality))
        : fallbackQuality;
  const raster = await rasterizeSvg(built.svg, {
    mime,
    quality,
    background: format === "JPG" ? "#ffffff" : undefined,
  });
  return {
    filename,
    blob: raster.blob,
    dataUrl: raster.dataUrl,
    width: raster.width,
    height: raster.height,
    format,
  };
}

/** Speichert zusätzlich eine Kopie in ./exports (best effort). */
export async function persistExportCopy(filename: string, dataUrl: string): Promise<void> {
  try {
    await api.saveExport(filename, dataUrl);
  } catch {
    /* Browser-Download hat Vorrang; Serverkopie ist optional. */
  }
}

/** Kopiert das Ziel als hochauflösendes PNG (2×, inkl. Schatten) in die Zwischenablage. */
export async function copyTargetAsPng(target: ExportTarget, opts: { scale?: number; includeEffects?: boolean } = {}): Promise<void> {
  const built = await buildTargetSvg(target, {
    scale: opts.scale ?? 2,
    includeEffects: opts.includeEffects ?? true,
  });
  if (typeof navigator === "undefined" || !navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
    throw new Error("Zwischenablage wird von diesem Browser nicht unterstützt.");
  }
  const rasterPromise = rasterizeSvgToBlob(built.svg, { mime: "image/png" }).then((r) => r.blob);
  try {
    const item = new ClipboardItem({ "image/png": rasterPromise });
    await navigator.clipboard.write([item]);
  } catch {
    const blob = await rasterPromise;
    const item = new ClipboardItem({ "image/png": blob });
    await navigator.clipboard.write([item]);
  }
}

/**
 * Kopiert das Ziel als SVG in die Zwischenablage (#83). Es werden sowohl
 * das SVG-Bild (image/svg+xml) als auch der SVG-Quelltext (text/plain)
 * angeboten; Browser ohne SVG-Clipboard-Unterstützung erhalten den Quelltext.
 */
export async function copyTargetAsSvg(
  target: ExportTarget,
  opts: { includeEffects?: boolean; metadata?: SvgMetadata } = {},
): Promise<void> {
  const built = await buildTargetSvg(target, {
    scale: 2,
    includeEffects: opts.includeEffects ?? true,
    metadata: opts.metadata,
  });
  if (typeof navigator === "undefined" || !navigator.clipboard) {
    throw new Error("Zwischenablage wird von diesem Browser nicht unterstützt.");
  }
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
    try {
      const item = new ClipboardItem({
        "image/svg+xml": new Blob([built.svg], { type: "image/svg+xml" }),
        "text/plain": new Blob([built.svg], { type: "text/plain" }),
      });
      await navigator.clipboard.write([item]);
      return;
    } catch {
      /* Manche Browser verweigern image/svg+xml – dann Quelltext kopieren. */
    }
  }
  await navigator.clipboard.writeText(built.svg);
}

export function exportDocumentJson(doc: OpenFrameDocument): void {
  downloadText(`${slugify(doc.name)}.openframe.json`, JSON.stringify(doc, null, 2), "application/json");
}

/** Kompatibilitäts-Helfer für Textmaße (nicht Teil des Export-UI). */
export type { TextMeasureStyle };
