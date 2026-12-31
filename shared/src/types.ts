/**
 * OpenFrame – gemeinsames Szenengraph-Modell
 *
 * Dokument -> Seiten -> Nodes (Frame, Rectangle, Ellipse, Text, Group, Vector).
 * Koordinaten von Kindern sind relativ zum Eltern-Frame.
 */

export type NodeType = "frame" | "group" | "rectangle" | "ellipse" | "text" | "vector" | "image";

export type Tool = "select" | "frame" | "rectangle" | "ellipse" | "text" | "hand";

export type ExportFormat = "PNG" | "SVG" | "JPG" | "WEBP" | "ICO";

export interface ExportPreset {
  id: string;
  scale: number;
  format: ExportFormat;
  previewOpen?: boolean;
  /** Raster-Qualität 0..1 für verlustbehaftete Formate (JPG/WEBP, #128). */
  quality?: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

/* ------------------------------------------------------------------ */
/* Fills / Paint                                                       */
/* ------------------------------------------------------------------ */

export interface GradientStop {
  color: string;
  /** 0..1 */
  position: number;
}

export interface SolidPaint {
  type: "solid";
  color: string;
  opacity?: number;
  visible?: boolean;
}

export interface LinearGradientPaint {
  type: "linear-gradient";
  stops: GradientStop[];
  /** CSS-Winkel in Grad: 0 = nach oben, 90 = nach rechts */
  angle: number;
  opacity?: number;
  visible?: boolean;
}

export interface RadialGradientPaint {
  type: "radial-gradient";
  stops: GradientStop[];
  /** Mittelpunkt relativ zur Node-Box (0..1) */
  cx: number;
  cy: number;
  /** Radius relativ zur Node-Box (0..1) */
  radius: number;
  opacity?: number;
  visible?: boolean;
}

export type Paint = SolidPaint | LinearGradientPaint | RadialGradientPaint;
export type PaintType = Paint["type"];

/* ------------------------------------------------------------------ */
/* Konturen                                                            */
/* ------------------------------------------------------------------ */

export type StrokeAlign = "inside" | "center" | "outside";
export type StrokeLinecap = "butt" | "round" | "square";
export type StrokeLinejoin = "miter" | "round" | "bevel";

export interface Stroke {
  paint: Paint;
  width: number;
  align: StrokeAlign;
  visible?: boolean;
  /** Strichmuster als Folge von Strich-/Lückenlängen (#73), z. B. [6, 4]. */
  dash?: number[] | null;
  /** Endkappenform (#73). */
  linecap?: StrokeLinecap;
  /** Verbindungsform an Ecken (#73). */
  linejoin?: StrokeLinejoin;
}

/** CSS/SVG-Mischmodi für Nodes (#69). */
export type BlendMode =
  | "normal"
  | "multiply"
  | "screen"
  | "overlay"
  | "darken"
  | "lighten"
  | "color-dodge"
  | "color-burn"
  | "hard-light"
  | "soft-light"
  | "difference"
  | "exclusion"
  | "hue"
  | "saturation"
  | "color"
  | "luminosity";

/* ------------------------------------------------------------------ */
/* Eckenradien                                                         */
/* ------------------------------------------------------------------ */

export interface CornerRadius {
  topLeft: number;
  topRight: number;
  bottomRight: number;
  bottomLeft: number;
}

/* ------------------------------------------------------------------ */
/* Effekte                                                             */
/* ------------------------------------------------------------------ */

export interface DropShadowEffect {
  id: string;
  type: "drop-shadow";
  visible: boolean;
  color: string;
  x: number;
  y: number;
  blur: number;
}

export interface InnerShadowEffect {
  id: string;
  type: "inner-shadow";
  visible: boolean;
  color: string;
  x: number;
  y: number;
  blur: number;
}

export interface LayerBlurEffect {
  id: string;
  type: "layer-blur";
  visible: boolean;
  blur: number;
}

export interface BackgroundBlurEffect {
  id: string;
  type: "background-blur";
  visible: boolean;
  blur: number;
}

export type Effect =
  | DropShadowEffect
  | InnerShadowEffect
  | LayerBlurEffect
  | BackgroundBlurEffect;

export type EffectType = Effect["type"];

/* ------------------------------------------------------------------ */
/* Auto-Layout                                                         */
/* ------------------------------------------------------------------ */

export interface AutoLayoutPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface AutoLayout {
  enabled: boolean;
  direction: "row" | "column";
  gap: number;
  padding: AutoLayoutPadding;
  alignItems: "start" | "center" | "end" | "stretch";
  justifyContent: "start" | "center" | "end" | "space-between";
}

/* ------------------------------------------------------------------ */
/* Text                                                                */
/* ------------------------------------------------------------------ */

export interface ImageProps {
  /** Data-URL, http(s)-URL oder /api/assets/<datei> */
  src: string;
  fit: "fill" | "contain" | "cover";
}

export interface TextProps {
  content: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  /** Zeilenhöhe als Multiplikator der Schriftgröße */
  lineHeight: number;
  letterSpacing: number;
  align: "left" | "center" | "right";
  verticalAlign: "top" | "middle" | "bottom";
}

/* ------------------------------------------------------------------ */
/* Node                                                                */
/* ------------------------------------------------------------------ */

export interface SceneNode {
  id: string;
  type: NodeType;
  name: string;

  x: number;
  y: number;
  width: number;
  height: number;
  /** Grad, Drehung um die Mitte */
  rotation: number;
  opacity: number;
  /** Mischmodus der Node gegenüber den darunterliegenden Ebenen (#69). */
  blendMode?: BlendMode;
  /** Horizontale/vertikale Spiegelung um die Node-Mitte (#71). */
  flipH?: boolean;
  flipV?: boolean;

  visible: boolean;
  locked: boolean;

  fills: Paint[];
  strokes: Stroke[];
  cornerRadius: CornerRadius;
  effects: Effect[];

  children?: SceneNode[];
  clipsContent?: boolean;
  autoLayout?: AutoLayout;

  text?: TextProps;
  /** Bildquelle + Fit-Modus für Image-Nodes */
  image?: ImageProps;
  /** Rohes SVG-Markup (oder inneres Markup) für Vector-Nodes */
  svg?: string;
}

/* ------------------------------------------------------------------ */
/* Dokument                                                            */
/* ------------------------------------------------------------------ */

export interface Page {
  id: string;
  name: string;
  children: SceneNode[];
}

export interface OpenFrameDocument {
  version: 1;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  /**
   * Server-verwalteter, monoton wachsender Revisionszähler für optimistische
   * Nebenläufigkeitsprüfung (#31). Wird vom Server bei jedem Schreibvorgang
   * vergeben/erhöht; Clients dürfen ihn nicht selbst setzen. Optionale Felder
   * alter Dateien werden als Revision 0 gelesen.
   */
  revision?: number;
  activePageId: string;
  pages: Page[];
}

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
  nodeCount?: number;
}

/* ------------------------------------------------------------------ */
/* Live-Bridge / MCP                                                   */
/* ------------------------------------------------------------------ */

export type AgentRequest =
  | { kind: "list_projects" }
  | { kind: "create_project"; name: string }
  | { kind: "rename_project"; projectId: string; name: string }
  | { kind: "duplicate_project"; projectId: string; name?: string }
  | { kind: "delete_project"; projectId: string }
  | { kind: "open_project"; projectId: string }
  | { kind: "get_document"; projectId: string }
  | { kind: "apply_ops"; projectId: string; ops: SceneOp[] }
  | {
      kind: "export_frame";
      projectId: string;
      frameId: string;
      format: "svg" | "png";
      scale?: number;
    };

export type SceneOp =
  | {
      op: "add_node";
      node: SceneNode;
      parentId?: string | null;
      pageId?: string;
      index?: number;
    }
  | { op: "update_node"; nodeId: string; patch: Record<string, unknown> }
  | { op: "delete_node"; nodeId: string }
  | { op: "move_node"; nodeId: string; parentId?: string | null; index?: number }
  | { op: "move_page"; pageId: string; index: number }
  | {
      /**
       * Wandelt die ausgewählten Nodes in einen Frame um (#157): Mehrfachauswahl
       * wird in einen neuen Frame gewrappt, eine einzelne Gruppe wird direkt zum
       * Frame. Entspricht `convertSelectionToFrame` im Editor.
       */
      op: "wrap_in_frame";
      nodeIds: string[];
      /** Optionale vorgegebene ID des neuen Frames (sonst wird eine erzeugt). */
      frameId?: string;
      name?: string;
    }
  | { op: "add_page"; page: Page; setActive?: boolean }
  | { op: "update_page"; pageId: string; patch: Partial<Page> }
  | { op: "delete_page"; pageId: string }
  | { op: "set_active_page"; pageId: string };

export interface AgentBridgeMessage {
  type: "request" | "response" | "hello";
  id?: string;
  request?: AgentRequest;
  ok?: boolean;
  result?: unknown;
  error?: string;
  role?: "editor" | "agent";
  projectId?: string;
}
