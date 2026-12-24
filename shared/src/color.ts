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

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/;

export function parseColor(input: string): Rgba | null {
  const value = String(input).trim().toLowerCase();
  const hex = HEX_RE.exec(value);
  if (hex) {
    const h = hex[1]!;
    if (h.length === 3) {
      return {
        r: parseInt(h[0]! + h[0]!, 16),
        g: parseInt(h[1]! + h[1]!, 16),
        b: parseInt(h[2]! + h[2]!, 16),
        a: 1,
      };
    }
    if (h.length === 4) {
      // #rgba: je Kanal ein Hex-Ziffer
      return {
        r: parseInt(h[0]! + h[0]!, 16),
        g: parseInt(h[1]! + h[1]!, 16),
        b: parseInt(h[2]! + h[2]!, 16),
        a: parseInt(h[3]!, 16) / 15,
      };
    }
    if (h.length === 6) {
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
        a: 1,
      };
    }
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: parseInt(h.slice(6, 8), 16) / 255,
    };
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(value);
  if (rgb) {
    const parts = rgb[1]!.split(",").map((part) => parseFloat(part.trim()));
    if (parts.length < 3 || parts.slice(0, 3).some((n) => !Number.isFinite(n))) return null;
    const a = parts.length >= 4 ? parts[3]! : 1;
    if (!Number.isFinite(a)) return null;
    return { r: parts[0]!, g: parts[1]!, b: parts[2]!, a: Math.max(0, Math.min(1, a)) };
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
