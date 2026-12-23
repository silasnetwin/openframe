import type { OpenFrameDocument, Page, SceneNode } from "@openframe/shared";
import { renderNodeSvg, renderPageSvg } from "@openframe/shared";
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

export function downloadText(filename: string, text: string, mime = "text/plain"): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadDataUrl(filename: string, dataUrl: string): void {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  link.click();
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Ersetzt lokale Asset-Referenzen durch Data-URLs, damit Exporte eigenständig sind. */
async function inlineAssets(node: SceneNode): Promise<SceneNode> {
  const copy: SceneNode = { ...node };
  if (copy.type === "image" && copy.image?.src.startsWith("/api/assets/")) {
    try {
      const response = await fetch(copy.image.src);
      if (response.ok) {
        const dataUrl = await blobToDataUrl(await response.blob());
        copy.image = { ...copy.image, src: dataUrl };
      }
    } catch {
      /* Referenz bleibt */
    }
  }
  if (node.children) copy.children = await Promise.all(node.children.map(inlineAssets));
  return copy;
}

async function inlinePage(page: Page): Promise<Page> {
  return { ...page, children: await Promise.all(page.children.map(inlineAssets)) };
}

/** Rendert eine Node als eigenständiges SVG (Assets eingebettet, exakte Textmessung). */
export async function nodeSvg(node: SceneNode, scale = 2) {
  const prepared = await inlineAssets(node);
  return renderNodeSvg(prepared, { scale, padding: 0, measureText: measureTextInBrowser });
}

export async function pageSvg(page: Page, scale = 2) {
  const prepared = await inlinePage(page);
  return renderPageSvg(prepared, { scale, padding: 48, measureText: measureTextInBrowser });
}

/** SVG-String im Browser zu einem PNG rastern. */
export async function rasterizeSvg(svg: string): Promise<{ dataUrl: string; width: number; height: number }> {
  const size = /<svg[^>]*\swidth="([\d.]+)"[^>]*\sheight="([\d.]+)"/i.exec(svg);
  const width = Math.max(1, Math.round(size ? Number(size[1]) : 1200));
  const height = Math.max(1, Math.round(size ? Number(size[2]) : 800));

  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("SVG konnte nicht gerastert werden."));
      image.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas-Kontext nicht verfügbar.");
    ctx.drawImage(image, 0, 0, width, height);
    return { dataUrl: canvas.toDataURL("image/png"), width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function exportDocumentJson(doc: OpenFrameDocument): void {
  downloadText(`${slugify(doc.name)}.openframe.json`, JSON.stringify(doc, null, 2), "application/json");
}
