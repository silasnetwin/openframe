import { createNode, findFrameAt, getActivePage } from "@openframe/shared";
import { api } from "./api";
import { useEditor } from "../store/editor";

function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve(result.includes(",") ? result.slice(result.indexOf(",") + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function naturalSize(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth || 320, height: image.naturalHeight || 200 });
    image.onerror = () => resolve({ width: 320, height: 200 });
    image.src = url;
  });
}

/** Lädt eine Bilddatei auf den Server und liefert die Asset-URL. */
export async function uploadImageFile(file: File): Promise<string> {
  const data = await fileToBase64(file);
  const asset = await api.uploadAsset(file.name || "image.png", data);
  return asset.url;
}

/**
 * Lädt Bilddateien auf den Server (./projects/assets) und legt sie als
 * image-Node ab – an Drop-Position oder in der Mitte des Viewports.
 */
export async function insertImageFiles(files: File[], position?: { x: number; y: number }): Promise<string[]> {
  const created: string[] = [];

  for (const file of files) {
    if (!file.type.startsWith("image/")) continue;
    try {
      const url = await uploadImageFile(file);
      const asset = { url };
      const natural = await naturalSize(asset.url);
      const scale = Math.min(1, 480 / Math.max(natural.width, natural.height));
      const width = Math.max(1, Math.round(natural.width * scale));
      const height = Math.max(1, Math.round(natural.height * scale));

      const state = useEditor.getState();
      const viewport = state.viewportSize;
      const center = position ?? {
        x: (viewport.width / 2 - state.pan.x) / state.zoom,
        y: (viewport.height / 2 - state.pan.y) / state.zoom,
      };

      let parentId: string | null = null;
      let origin = { x: 0, y: 0 };
      const doc = state.doc;
      if (doc) {
        const page = getActivePage(doc);
        const parent = findFrameAt(page.children, center.x, center.y);
        if (parent) {
          parentId = parent.frame.id;
          origin = parent.origin;
        }
      }

      const node = createNode("image", {
        x: center.x - origin.x - width / 2,
        y: center.y - origin.y - height / 2,
        width,
        height,
        name: file.name.replace(/\.[^.]+$/, "") || "Bild",
        image: { src: asset.url, fit: "cover" },
      });
      state.addNode(node, parentId);
      created.push(node.id);
    } catch (error) {
      console.error("[openframe] Bild einfügen fehlgeschlagen", error);
    }
  }

  return created;
}
