import type { TextMeasureStyle } from "@openframe/shared";

let context: CanvasRenderingContext2D | null = null;

/**
 * Exakte Textmessung im Browser über ein Offscreen-Canvas.
 * Wird dem SVG-Renderer übergeben, damit Textumbruch exakt zur
 * tatsächlichen Schriftbreite passt.
 */
export function measureTextInBrowser(text: string, style: TextMeasureStyle): number {
  if (typeof document === "undefined") return text.length * style.fontSize * 0.55;
  if (!context) context = document.createElement("canvas").getContext("2d");
  if (!context) return text.length * style.fontSize * 0.55;
  context.font = `${style.fontWeight} ${style.fontSize}px "${style.fontFamily}", sans-serif`;
  return context.measureText(text).width + Math.max(0, text.length - 1) * style.letterSpacing;
}
