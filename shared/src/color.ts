import type { Paint } from "./types";

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const NAMED: Record<string, string> = {
  white: "#ffffff",
  black: "#000000",
  transparent: "rgba(0,0,0,0)",
};

export function parseColor(input: string): Rgba | null {
  const value = String(input).trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,8})$/.exec(value);
  if (hex) {
    let h = hex[1]!;
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    if (h.length === 6 || h.length === 8) {
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
        a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
      };
    }
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(value);
  if (rgb) {
    const parts = rgb[1]!.split(",").map((part) => parseFloat(part.trim()));
    if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
      return { r: parts[0]!, g: parts[1]!, b: parts[2]!, a: parts[3] ?? 1 };
    }
  }
  const named = NAMED[value];
  return named ? parseColor(named) : null;
}

function linearChannel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(color: string): number {
  const rgba = parseColor(color);
  if (!rgba) return 0.5;
  return 0.2126 * linearChannel(rgba.r) + 0.7152 * linearChannel(rgba.g) + 0.0722 * linearChannel(rgba.b);
}

export function paintColor(paint: Paint | undefined): string | null {
  if (!paint) return null;
  if (paint.type === "solid") return paint.color;
  return paint.stops[0]?.color ?? null;
}

/** Wählt eine gut lesbare Textfarbe passend zu den Hintergrund-Fills. */
export function contrastingTextColor(fills: Paint[] | undefined, fallback = "#111318"): string {
  const first = fills?.find((paint) => paint.visible !== false);
  const color = paintColor(first);
  if (!color) return fallback;
  return relativeLuminance(color) > 0.42 ? "#111318" : "#F5F5F7";
}
