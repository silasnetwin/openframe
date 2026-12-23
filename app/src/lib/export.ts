import type { OpenFrameDocument, Page, SceneNode } from "@openframe/shared";
import { renderNodeSvg, renderPageSvg } from "@openframe/shared";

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

/** Rendert eine Node (Frame o.ä.) als eigenständiges SVG. */
export function nodeSvg(node: SceneNode, scale = 2) {
  return renderNodeSvg(node, { scale, padding: 0 });
}

export function pageSvg(page: Page, scale = 2) {
  return renderPageSvg(page, { scale, padding: 48 });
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
