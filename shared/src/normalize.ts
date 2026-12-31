import { ACCENT, createId, createNode, DEFAULT_TEXT } from "./defaults";
import type { CornerRadius, Effect, GradientStop, Paint, SceneNode, Stroke, TextProps } from "./types";

function num(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

export function normalizeGradientStops(input: unknown): GradientStop[] {
  const fallback: GradientStop[] = [
    { position: 0, color: "rgba(167,139,250,0.9)" },
    { position: 1, color: "rgba(96,165,250,0.9)" },
  ];
  if (!Array.isArray(input) || input.length === 0) return fallback;
  return input
    .map((stop, index) => {
      if (typeof stop === "string") {
        return { color: stop, position: input.length === 1 ? 0 : index / (input.length - 1) };
      }
      const s = (stop ?? {}) as Record<string, unknown>;
      return {
        color: String(s.color ?? "#ffffff"),
        position: clamp01(num(s.position ?? s.offset, 0)),
      };
    })
    .sort((a, b) => a.position - b.position);
}

export function normalizePaint(input: unknown, fallback: Paint = { type: "solid", color: ACCENT }): Paint {
  if (input === undefined || input === null) return fallback;
  if (typeof input === "string") return { type: "solid", color: input };
  const o = input as Record<string, unknown>;
  const rawType = String(o.type ?? (o.stops ? "linear-gradient" : "solid"));
  const opacity = o.opacity === undefined ? undefined : clamp01(num(o.opacity, 1));
  const visible = o.visible === undefined ? undefined : Boolean(o.visible);

  if (rawType === "solid" || rawType === "color" || rawType === "fill") {
    return { type: "solid", color: String(o.color ?? (o.value as string) ?? "#ffffff"), opacity, visible };
  }
  if (rawType === "linear-gradient" || rawType === "linearGradient" || rawType === "gradient") {
    return { type: "linear-gradient", stops: normalizeGradientStops(o.stops), angle: num(o.angle, 90), opacity, visible };
  }
  if (rawType === "radial-gradient" || rawType === "radialGradient") {
    return {
      type: "radial-gradient",
      stops: normalizeGradientStops(o.stops),
      cx: num(o.cx ?? o.centerX, 0.5),
      cy: num(o.cy ?? o.centerY, 0.5),
      radius: num(o.radius ?? o.r, 0.5),
      opacity,
      visible,
    };
  }
  return fallback;
}

export function normalizeStroke(input: unknown): Stroke {
  if (typeof input === "string") {
    return { paint: { type: "solid", color: input }, width: 1, align: "inside" };
  }
  const o = (input ?? {}) as Record<string, unknown>;
  const align = o.align === "center" || o.align === "outside" ? o.align : "inside";
  const linecap = o.linecap === "round" || o.linecap === "square" || o.linecap === "butt" ? o.linecap : undefined;
  const linejoin = o.linejoin === "round" || o.linejoin === "bevel" || o.linejoin === "miter" ? o.linejoin : undefined;
  let dash: number[] | undefined;
  if (Array.isArray(o.dash)) {
    const parsed = o.dash.map((value) => Number(value)).filter((value) => Number.isFinite(value) && value >= 0);
    if (parsed.some((value) => value > 0)) dash = parsed;
  }
  return {
    paint: normalizePaint(o.paint ?? o, { type: "solid", color: "#ffffff" }),
    width: Math.max(0, num(o.width, 1)),
    align,
    visible: o.visible === undefined ? undefined : Boolean(o.visible),
    ...(linecap ? { linecap } : {}),
    ...(linejoin ? { linejoin } : {}),
    ...(dash ? { dash } : {}),
  };
}

export function normalizeEffect(input: unknown): Effect | null {
  const o = typeof input === "string" ? { type: input } : ((input ?? {}) as Record<string, unknown>);
  const type = String(o.type ?? "drop-shadow");
  const base = { id: String(o.id ?? createId("fx")), visible: o.visible !== false };
  switch (type) {
    case "drop-shadow":
      return { ...base, type, color: String(o.color ?? "rgba(0,0,0,0.35)"), x: num(o.x, 0), y: num(o.y, 8), blur: num(o.blur, 24) };
    case "inner-shadow":
      return { ...base, type, color: String(o.color ?? "rgba(255,255,255,0.25)"), x: num(o.x, 0), y: num(o.y, 1), blur: num(o.blur, 2) };
    case "layer-blur":
      return { ...base, type, blur: num(o.blur, 8) };
    case "background-blur":
      return { ...base, type, blur: num(o.blur, 16) };
    default:
      return null;
  }
}

export function normalizeText(input: unknown): Partial<TextProps> & { color?: string } {
  if (typeof input === "string") return { content: input };
  const o = (input ?? {}) as Record<string, unknown>;
  const out: Partial<TextProps> & { color?: string } = {};
  if (o.content !== undefined) out.content = String(o.content);
  if (o.fontFamily !== undefined) out.fontFamily = String(o.fontFamily);
  if (o.fontSize !== undefined) out.fontSize = num(o.fontSize, 16);
  if (o.fontWeight !== undefined) out.fontWeight = num(o.fontWeight, 400);
  if (o.lineHeight !== undefined) out.lineHeight = num(o.lineHeight, 1.35);
  if (o.letterSpacing !== undefined) out.letterSpacing = num(o.letterSpacing, 0);
  if (o.align === "left" || o.align === "center" || o.align === "right") out.align = o.align;
  if (o.verticalAlign === "top" || o.verticalAlign === "middle" || o.verticalAlign === "bottom") {
    out.verticalAlign = o.verticalAlign;
  }
  if (o.color !== undefined) out.color = String(o.color);
  return out;
}

const DEFAULT_VECTOR_SVG = `<svg viewBox="0 0 24 24"><defs><linearGradient id="of-vector-default" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse"><stop stop-color="#a78bfa"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs><path d="M12 2.5 21.5 12 12 21.5 2.5 12Z" fill="url(#of-vector-default)"/></svg>`;

export interface NodeInput {
  type?: SceneNode["type"] | "card";
  name?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rotation?: number;
  opacity?: number;
  visible?: boolean;
  locked?: boolean;
  clipsContent?: boolean;
  fill?: unknown;
  fills?: unknown[];
  stroke?: unknown;
  strokes?: unknown[];
  cornerRadius?: number | Partial<CornerRadius>;
  effects?: unknown[];
  text?: unknown;
  svg?: string;
  image?: { src?: string; fit?: "fill" | "contain" | "cover" };
  src?: string;
  fit?: "fill" | "contain" | "cover";
}

export function nodeFromInput(input: NodeInput): SceneNode {
  const isCard = input.type === "card";
  const rawType = input.type ?? "rectangle";
  const type: SceneNode["type"] = rawType === "card" ? "rectangle" : rawType;

  // Text ist nur für type="text" erlaubt; bei anderen Typen wird es abgelehnt.
  if (input.text !== undefined && type !== "text") {
    throw new Error(`Field "text" is not allowed for node type "${type}"`);
  }

  const overrides: Partial<SceneNode> = {};
  if (input.name) overrides.name = input.name;
  if (input.x !== undefined) overrides.x = num(input.x, 0);
  if (input.y !== undefined) overrides.y = num(input.y, 0);
  if (input.width !== undefined) overrides.width = Math.max(1, num(input.width, 100));
  if (input.height !== undefined) overrides.height = Math.max(1, num(input.height, 100));
  if (input.rotation !== undefined) overrides.rotation = num(input.rotation, 0);
  if (input.opacity !== undefined) overrides.opacity = clamp01(num(input.opacity, 1));
  if (input.visible !== undefined) overrides.visible = input.visible;
  if (input.locked !== undefined) overrides.locked = input.locked;
  if (input.clipsContent !== undefined) overrides.clipsContent = input.clipsContent;

  let fills: Paint[] | undefined;
  if (Array.isArray(input.fills) && input.fills.length) fills = input.fills.map((p) => normalizePaint(p));
  else if (input.fill !== undefined) fills = [normalizePaint(input.fill)];

  let strokes: Stroke[] | undefined;
  if (Array.isArray(input.strokes) && input.strokes.length) strokes = input.strokes.map(normalizeStroke);
  else if (input.stroke !== undefined) strokes = [normalizeStroke(input.stroke)];

  let effects: Effect[] | undefined;
  if (Array.isArray(input.effects)) {
    effects = input.effects.map(normalizeEffect).filter((e): e is Effect => e !== null);
  }

  let text: Partial<TextProps> | undefined;
  let textColor: string | undefined;
  if (input.text !== undefined) {
    const normalized = normalizeText(input.text);
    textColor = normalized.color;
    delete normalized.color;
    text = normalized;
  }

  if (isCard) {
    overrides.cornerRadius = { topLeft: 20, topRight: 20, bottomRight: 20, bottomLeft: 20 };
    if (fills === undefined) fills = [{ type: "solid", color: "#ffffff" }];
    if (effects === undefined) {
      effects = [
        { id: createId("fx"), type: "drop-shadow", visible: true, color: "rgba(10,12,20,0.18)", x: 0, y: 12, blur: 32 },
      ];
    }
  } else if (input.cornerRadius !== undefined) {
    overrides.cornerRadius =
      typeof input.cornerRadius === "number"
        ? { topLeft: input.cornerRadius, topRight: input.cornerRadius, bottomRight: input.cornerRadius, bottomLeft: input.cornerRadius }
        : {
            topLeft: num(input.cornerRadius.topLeft, 0),
            topRight: num(input.cornerRadius.topRight, 0),
            bottomRight: num(input.cornerRadius.bottomRight, 0),
            bottomLeft: num(input.cornerRadius.bottomLeft, 0),
          };
  }

  if (fills) overrides.fills = fills;
  if (strokes) overrides.strokes = strokes;
  if (effects) overrides.effects = effects;
  if (input.svg !== undefined) overrides.svg = input.svg;
  else if (type === "vector") overrides.svg = DEFAULT_VECTOR_SVG;

  if (type === "image") {
    const src = input.image?.src ?? input.src ?? "";
    const fit = input.image?.fit ?? input.fit ?? "cover";
    overrides.image = { src, fit };
  }

  if (text) {
    overrides.text = { ...DEFAULT_TEXT, ...text };
    if (textColor && !fills) overrides.fills = [{ type: "solid", color: textColor }];
  }

  const node = createNode(type, overrides);

  if (text && type === "text") {
    node.text = { ...DEFAULT_TEXT, ...text };
    if (input.height === undefined) {
      const lines = Math.max(1, node.text.content.split("\n").length);
      node.height = Math.ceil(lines * node.text.fontSize * node.text.lineHeight);
    }
  }
  return node;
}
