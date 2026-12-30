import type {
  AutoLayout,
  CornerRadius,
  Effect,
  OpenFrameDocument,
  Page,
  SceneNode,
  TextProps,
} from "./types";

export const ACCENT = "#8b7cf6";

let idCounter = 0;

export function createId(prefix = "node"): string {
  idCounter = (idCounter + 1) % 1_000_000;
  const time = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${time}${idCounter.toString(36)}${rand}`;
}

export function zeroRadius(): CornerRadius {
  return { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 };
}

export function allRadius(value: number): CornerRadius {
  return { topLeft: value, topRight: value, bottomRight: value, bottomLeft: value };
}

export function isUniformRadius(c: CornerRadius): boolean {
  return c.topLeft === c.topRight && c.topRight === c.bottomRight && c.bottomRight === c.bottomLeft;
}

export const DEFAULT_TEXT: TextProps = {
  content: "Text",
  fontFamily: "Segoe UI",
  fontSize: 16,
  fontWeight: 400,
  lineHeight: 1.35,
  letterSpacing: 0,
  align: "left",
  verticalAlign: "top",
};

export const DEFAULT_AUTO_LAYOUT: AutoLayout = {
  enabled: false,
  direction: "column",
  gap: 12,
  padding: { top: 16, right: 16, bottom: 16, left: 16 },
  alignItems: "start",
  justifyContent: "start",
};

export function createEffect(type: Effect["type"]): Effect {
  const id = createId("fx");
  switch (type) {
    case "drop-shadow":
      return { id, type, visible: true, color: "rgba(0,0,0,0.35)", x: 0, y: 8, blur: 24 };
    case "inner-shadow":
      return { id, type, visible: true, color: "rgba(255,255,255,0.25)", x: 0, y: 1, blur: 2 };
    case "layer-blur":
      return { id, type, visible: true, blur: 8 };
    case "background-blur":
      return { id, type, visible: true, blur: 16 };
  }
}

export function textHeight(text: TextProps): number {
  const lines = Math.max(1, text.content.split("\n").length);
  return Math.ceil(lines * text.fontSize * text.lineHeight);
}

interface NodeDefaults {
  width: number;
  height: number;
  fills: SceneNode["fills"];
  name: string;
}

function defaultsFor(type: SceneNode["type"]): NodeDefaults {
  switch (type) {
    case "frame":
      return {
        name: "Frame",
        width: 400,
        height: 300,
        fills: [{ type: "solid", color: "#ffffff" }],
      };
    case "rectangle":
      return {
        name: "Rechteck",
        width: 160,
        height: 100,
        fills: [{ type: "solid", color: ACCENT }],
      };
    case "ellipse":
      return {
        name: "Ellipse",
        width: 120,
        height: 120,
        fills: [{ type: "solid", color: ACCENT }],
      };
    case "text":
      return {
        name: "Text",
        width: 240,
        height: 24,
        fills: [{ type: "solid", color: "#111318" }],
      };
    case "vector":
      return {
        name: "Vektor",
        width: 160,
        height: 160,
        fills: [],
      };
    case "image":
      return {
        name: "Bild",
        width: 320,
        height: 200,
        fills: [],
      };
    case "group":
      return { name: "Gruppe", width: 300, height: 200, fills: [] };
  }
}

export function createNode(
  type: SceneNode["type"],
  overrides: Partial<SceneNode> = {},
): SceneNode {
  const d = defaultsFor(type);
  const node: SceneNode = {
    id: createId(type),
    type,
    name: d.name,
    x: 0,
    y: 0,
    width: d.width,
    height: d.height,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fills: d.fills,
    strokes: [],
    cornerRadius: zeroRadius(),
    effects: [],
    ...overrides,
  };

  if (type === "text") {
    node.text = { ...DEFAULT_TEXT, ...(overrides.text ?? {}) };
    node.height = overrides.height ?? textHeight(node.text);
  }
  if (type === "frame") {
    node.clipsContent = overrides.clipsContent ?? true;
  }
  if (type === "frame" || type === "group") {
    node.children = overrides.children ?? [];
    node.autoLayout = overrides.autoLayout ?? { ...DEFAULT_AUTO_LAYOUT };
  }
  // Text-Props gibt es nur bei echten Text-Nodes; bei anderen Typen werden sie
  // nicht stillschweigend gesetzt (Konsistenz mit nodeFromInput-Validierung).
  if (type === "image") {
    node.image = { src: "", fit: "cover", ...(overrides.image ?? {}) };
  }
  return node;
}

export function createFrame(overrides: Partial<SceneNode> = {}): SceneNode {
  return createNode("frame", overrides);
}

export function createText(overrides: Partial<SceneNode> = {}): SceneNode {
  return createNode("text", overrides);
}

export function createPage(name = "Seite 1"): Page {
  return { id: createId("page"), name, children: [] };
}

export function createDocument(name = "Unbenannt"): OpenFrameDocument {
  const page = createPage("Seite 1");
  const now = new Date().toISOString();
  return {
    version: 1,
    id: createId("doc"),
    name,
    createdAt: now,
    updatedAt: now,
    activePageId: page.id,
    pages: [page],
  };
}
