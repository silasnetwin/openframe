import { useState, type ReactNode } from "react";
import type { Bounds, BlendMode, EffectType, Paint, SceneNode, Stroke, StrokeLinecap, StrokeLinejoin } from "@openframe/shared";
import { allRadius, createEffect, createNode, findNode, getActivePage, isUniformRadius, nodeBoundsById, unionBounds } from "@openframe/shared";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Circle,
  Copy,
  CornerDownRight,
  FlipHorizontal2,
  FlipVertical2,
  Frame,
  Image as ImageIcon,
  Layers,
  PenTool,
  Plus,
  Square,
  Trash2,
  Type,
} from "lucide-react";
import { useEditor } from "../store/editor";
import { uploadImageFile } from "../lib/imageInsert";
import { ColorInput, NumberInput, Section, Segmented, SelectInput, Switch } from "./inspector/Controls";
import { PaintEditor } from "./inspector/PaintEditor";
import { EFFECT_LABELS, EffectCard } from "./inspector/EffectEditor";
import { ExportSection } from "./inspector/ExportSection";

const TYPE_ICONS: Record<SceneNode["type"], ReactNode> = {
  frame: <Frame className="h-3.5 w-3.5" />,
  group: <Layers className="h-3.5 w-3.5" />,
  rectangle: <Square className="h-3.5 w-3.5" />,
  ellipse: <Circle className="h-3.5 w-3.5" />,
  text: <Type className="h-3.5 w-3.5" />,
  vector: <PenTool className="h-3.5 w-3.5" />,
  image: <ImageIcon className="h-3.5 w-3.5" />,
};

const FRAME_PRESETS: Array<{ group: string; items: Array<{ name: string; width: number; height: number }> }> = [
  {
    group: "Thumbnails & Social",
    items: [
      { name: "YouTube Thumbnail", width: 1280, height: 720 },
      { name: "Instagram Post", width: 1080, height: 1080 },
      { name: "Story / TikTok", width: 1080, height: 1920 },
      { name: "X / OpenGraph Banner", width: 1200, height: 630 },
    ],
  },
  {
    group: "App Icons",
    items: [
      { name: "Windows / macOS Icon", width: 256, height: 256 },
      { name: "Windows / macOS Icon HD", width: 1024, height: 1024 },
      { name: "iOS App Icon", width: 1024, height: 1024 },
      { name: "Favicon", width: 64, height: 64 },
    ],
  },
  {
    group: "UI Devices",
    items: [
      { name: "Desktop", width: 1440, height: 900 },
      { name: "Mobile", width: 390, height: 844 },
    ],
  },
];

const BLEND_OPTIONS: Array<{ value: BlendMode; label: string }> = [
  { value: "normal", label: "Mischmodus: Normal" },
  { value: "multiply", label: "Multiplizieren" },
  { value: "screen", label: "Negativ multiplizieren" },
  { value: "overlay", label: "Ineinander kopieren" },
  { value: "darken", label: "Abdunkeln" },
  { value: "lighten", label: "Aufhellen" },
  { value: "color-dodge", label: "Abwedeln" },
  { value: "color-burn", label: "Nachbelichten" },
  { value: "hard-light", label: "Hartes Licht" },
  { value: "soft-light", label: "Weiches Licht" },
  { value: "difference", label: "Differenz" },
  { value: "exclusion", label: "Ausschluss" },
  { value: "hue", label: "Farbton" },
  { value: "saturation", label: "Sättigung" },
  { value: "color", label: "Farbe" },
  { value: "luminosity", label: "Luminanz" },
];

const DASH_PRESETS: Record<string, number[] | null> = {
  solid: null,
  dash: [7, 5],
  dot: [1, 4],
  long: [13, 6],
};

function dashPresetKey(dash?: number[] | null): string {
  if (!dash?.length) return "solid";
  if (dash[0]! <= 2) return "dot";
  if (dash[0]! >= 10) return "long";
  return "dash";
}

const FONT_FAMILIES = [
  "Segoe UI",
  "Segoe UI Variable",
  "Inter",
  "Arial",
  "Helvetica",
  "Georgia",
  "Times New Roman",
  "Courier New",
  "Cascadia Code",
  "Consolas",
];

/* ------------------------------------------------------------------ */
/* Shell                                                              */
/* ------------------------------------------------------------------ */

function Shell({ children }: { children: ReactNode }) {
  return (
    <aside className="flex w-[300px] shrink-0 flex-col overflow-y-auto border-l border-line bg-panel">{children}</aside>
  );
}

export function Inspector() {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const tool = useEditor((s) => s.tool);

  if (!doc) return null;
  const page = getActivePage(doc);
  const nodes = selection
    .map((id) => findNode(page.children, id))
    .filter((node): node is SceneNode => node !== null);

  if (nodes.length === 0) return tool === "frame" ? <FramePresets /> : <EmptyInspector />;
  if (nodes.length > 1) return <MultiInspector nodes={nodes} />;
  return <NodeInspector key={nodes[0]!.id} node={nodes[0]!} />;
}

/* ------------------------------------------------------------------ */
/* Frame-Presets (bei aktivem Frame-Werkzeug)                          */
/* ------------------------------------------------------------------ */

function FramePresets() {
  const addNode = useEditor((s) => s.addNode);
  const setTool = useEditor((s) => s.setTool);
  const setFocusNode = useEditor((s) => s.setFocusNode);

  const createPreset = (preset: { name: string; width: number; height: number }) => {
    const doc = useEditor.getState().doc;
    if (!doc) return;
    const page = getActivePage(doc);
    const maxBottom = page.children.reduce((max, node) => Math.max(max, node.y + node.height), 0);
    const frame = createNode("frame", {
      name: preset.name,
      width: preset.width,
      height: preset.height,
      x: 0,
      y: page.children.length ? maxBottom + 80 : 0,
    });
    addNode(frame, null);
    setFocusNode(frame.id);
    window.dispatchEvent(new CustomEvent("openframe:fit"));
    setTool("select");
  };

  return (
    <Shell>
      <header className="flex h-[52px] shrink-0 items-center gap-2 border-b border-line px-3">
        <div className="flex h-7 w-7 items-center justify-center rounded-md bg-accent-soft text-accent">
          <Frame className="h-3.5 w-3.5" />
        </div>
        <div>
          <div className="text-[12px] font-medium">Neuer Frame</div>
          <div className="text-[10px] text-faint">Vorlage wählen oder auf Canvas ziehen</div>
        </div>
      </header>
      <div className="space-y-4 p-3">
        {FRAME_PRESETS.map((group) => (
          <div key={group.group}>
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-faint">{group.group}</div>
            <div className="grid grid-cols-2 gap-1.5">
              {group.items.map((item) => (
                <button
                  key={item.name}
                  onClick={() => createPreset(item)}
                  className="flex flex-col items-start gap-0.5 rounded-lg border border-line bg-panel-2 px-2 py-1.5 text-left transition-colors hover:border-accent/60 hover:bg-accent-soft"
                >
                  <span className="w-full truncate text-[11px] text-text">{item.name}</span>
                  <span className="text-[9px] tabular-nums text-faint">
                    {item.width} × {item.height}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <ExportSection />
    </Shell>
  );
}

/* ------------------------------------------------------------------ */
/* Leer / Mehrfach                                                     */
/* ------------------------------------------------------------------ */

function EmptyInspector() {
  const doc = useEditor((s) => s.doc);
  const page = doc ? getActivePage(doc) : null;
  const shortcuts: Array<[string, string]> = [
    ["V", "Auswahl"],
    ["F", "Frame"],
    ["R", "Rechteck"],
    ["O", "Ellipse"],
    ["T", "Text"],
    ["Leertaste", "Pan"],
    ["Mausrad", "Zoom"],
    ["Strg+Z", "Undo"],
  ];

  return (
    <Shell>
      <header className="flex h-[52px] shrink-0 items-center gap-2 border-b border-line px-3">
        <div className="flex h-7 w-7 items-center justify-center rounded-md bg-panel-3 text-muted">
          <Layers className="h-3.5 w-3.5" />
        </div>
        <div>
          <div className="text-[12px] font-medium">{page?.name ?? "Design"}</div>
          <div className="text-[10px] text-faint">{page?.children.length ?? 0} Objekte auf der Seite</div>
        </div>
      </header>
      <div className="p-4 text-[11px] leading-relaxed text-muted">
        <p className="text-text">Nichts ausgewählt</p>
        <p className="mt-1">Wähle ein Objekt auf dem Canvas oder in der Ebenen-Liste aus, um es zu bearbeiten.</p>
        <div className="mt-4 space-y-1.5 rounded-lg border border-line bg-panel-2 p-3">
          {shortcuts.map(([key, label]) => (
            <div key={key} className="flex items-center justify-between gap-2">
              <span className="text-muted">{label}</span>
              <kbd className="rounded border border-line bg-panel-3 px-1.5 py-0.5 font-mono text-[9px] text-text">{key}</kbd>
            </div>
          ))}
        </div>
      </div>
      <ExportSection />
    </Shell>
  );
}

function MultiInspector({ nodes }: { nodes: SceneNode[] }) {
  const doc = useEditor((s) => s.doc);
  const deleteSelected = useEditor((s) => s.deleteSelected);
  const duplicateSelected = useEditor((s) => s.duplicateSelected);
  const pushHistory = useEditor((s) => s.pushHistory);
  const updateNodesSilent = useEditor((s) => s.updateNodesSilent);

  let bounds: Bounds | null = null;
  if (doc) {
    const page = getActivePage(doc);
    const all = nodes
      .map((node) => nodeBoundsById(page.children, node.id))
      .filter((b): b is Bounds => b !== null);
    bounds = unionBounds(all);
  }

  /** X/Y verschiebt alle ausgewählten Nodes um das jeweilige Delta. */
  const moveSelection = (axis: "x" | "y", value: number) => {
    if (!bounds) return;
    const delta = value - bounds[axis];
    if (!Number.isFinite(delta) || delta === 0) return;
    const patches: Record<string, Record<string, unknown>> = {};
    for (const node of nodes) {
      if (node.locked) continue;
      patches[node.id] = axis === "x" ? { x: node.x + delta } : { y: node.y + delta };
    }
    if (Object.keys(patches).length) {
      pushHistory();
      updateNodesSilent(patches);
    }
  };

  /** W/H skaliert die Auswahl proportional ab der oberen linken Kante der Auswahlbox. */
  const scaleSelection = (axis: "width" | "height", value: number) => {
    if (!doc || !bounds || value <= 0) return;
    const factor = value / bounds[axis];
    if (!Number.isFinite(factor) || factor === 1) return;
    const page = getActivePage(doc);
    const patches: Record<string, Record<string, unknown>> = {};
    for (const node of nodes) {
      if (node.locked) continue;
      const abs = nodeBoundsById(page.children, node.id);
      if (!abs) continue;
      // Eltern-Ursprung = absolute Position minus lokaler Position der Node.
      const originX = abs.x - node.x;
      const originY = abs.y - node.y;
      patches[node.id] = {
        x: bounds.x + (abs.x - bounds.x) * factor - originX,
        y: bounds.y + (abs.y - bounds.y) * factor - originY,
        width: Math.max(1, node.width * (axis === "width" ? factor : 1)),
        height: Math.max(1, node.height * (axis === "height" ? factor : 1)),
      };
      if (axis === "width") delete patches[node.id]!.y;
      if (axis === "height") delete patches[node.id]!.x;
      // Auf der nicht skalierten Achse bleibt die Position unverändert (s.o. gelöscht),
      // die Größe auf dieser Achse wird durch den width/height-Eintrag oben nicht skaliert.
    }
    if (Object.keys(patches).length) {
      pushHistory();
      updateNodesSilent(patches);
    }
  };

  return (
    <Shell>
      <header className="flex h-[52px] shrink-0 items-center gap-2 border-b border-line px-3">
        <div className="flex h-7 w-7 items-center justify-center rounded-md bg-accent-soft text-accent">
          <Layers className="h-3.5 w-3.5" />
        </div>
        <div>
          <div className="text-[12px] font-medium">{nodes.length} Objekte</div>
          <div className="text-[10px] text-faint">Mehrfachauswahl</div>
        </div>
      </header>
      <div className="space-y-3 p-3">
        {bounds && (
          <div className="grid grid-cols-2 gap-1.5">
            <NumberInput label="X" value={bounds.x} onChange={(value) => moveSelection("x", value)} />
            <NumberInput label="Y" value={bounds.y} onChange={(value) => moveSelection("y", value)} />
            <NumberInput label="W" value={bounds.width} min={1} onChange={(value) => scaleSelection("width", value)} />
            <NumberInput label="H" value={bounds.height} min={1} onChange={(value) => scaleSelection("height", value)} />
          </div>
        )}
        <div className="flex gap-1.5">
          <button
            onClick={duplicateSelected}
            className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md border border-line bg-panel-2 text-[11px] text-muted transition-colors hover:text-text"
          >
            <Copy className="h-3 w-3" /> Duplizieren
          </button>
          <button
            onClick={deleteSelected}
            className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md border border-line bg-panel-2 text-[11px] text-muted transition-colors hover:border-danger/40 hover:text-danger"
          >
            <Trash2 className="h-3 w-3" /> Löschen
          </button>
        </div>
      </div>
      <ExportSection />
    </Shell>
  );
}

/* ------------------------------------------------------------------ */
/* Einzelne Node                                                       */
/* ------------------------------------------------------------------ */

function NodeInspector({ node }: { node: SceneNode }) {
  const update = useEditor((s) => s.updateNode);
  const pushHistory = useEditor((s) => s.pushHistory);
  const updateNodesSilent = useEditor((s) => s.updateNodesSilent);
  const [cornersOpen, setCornersOpen] = useState(false);

  const set = (patch: Record<string, unknown>) => update(node.id, patch);
  const uniform = isUniformRadius(node.cornerRadius);

  const setPaint = (index: number, paint: Paint) =>
    set({ fills: node.fills.map((p, i) => (i === index ? paint : p)) });
  const removePaint = (index: number) => set({ fills: node.fills.filter((_, i) => i !== index) });
  const addPaint = () => set({ fills: [...node.fills, { type: "solid", color: "#a78bfa" }] });

  const setStrokePaint = (index: number, paint: Paint) =>
    set({ strokes: node.strokes.map((s, i) => (i === index ? { ...s, paint } : s)) });
  const updateStroke = (index: number, patch: Partial<Stroke>) =>
    set({ strokes: node.strokes.map((s, i) => (i === index ? { ...s, ...patch } : s)) });
  const addStroke = () => set({ strokes: [...node.strokes, { paint: { type: "solid", color: "#a78bfa" }, width: 1, align: "inside" }] });
  const addEffect = (type: EffectType) => set({ effects: [...node.effects, createEffect(type)] });

  const applyLayout = () => {
    const layout = node.autoLayout;
    if (!layout || !node.children?.length) return;
    const isRow = layout.direction === "row";
    const innerW = Math.max(0, node.width - layout.padding.left - layout.padding.right);
    const innerH = Math.max(0, node.height - layout.padding.top - layout.padding.bottom);
    const sizes = node.children.map((child) => (isRow ? child.width : child.height));
    const total = sizes.reduce((a, b) => a + b, 0) + layout.gap * Math.max(0, node.children.length - 1);
    const available = isRow ? innerW : innerH;

    let cursor = isRow ? layout.padding.left : layout.padding.top;
    if (layout.justifyContent === "center") cursor += (available - total) / 2;
    if (layout.justifyContent === "end") cursor += available - total;

    const gap =
      layout.justifyContent === "space-between" && node.children.length > 1
        ? layout.gap + (available - total) / (node.children.length - 1)
        : layout.gap;

    const patches: Record<string, Record<string, unknown>> = {};
    node.children.forEach((child, index) => {
      const childSize = sizes[index]!;
      const crossSpace = isRow ? innerH : innerW;
      const childCross = isRow ? child.height : child.width;
      let cross = isRow ? layout.padding.top : layout.padding.left;
      if (layout.alignItems === "center") cross += (crossSpace - childCross) / 2;
      if (layout.alignItems === "end") cross += crossSpace - childCross;

      const patch: Record<string, unknown> = isRow
        ? { x: cursor, y: cross }
        : { x: cross, y: cursor };
      if (layout.alignItems === "stretch") {
        if (isRow) patch.height = innerH;
        else patch.width = innerW;
      }
      patches[child.id] = patch;
      cursor += childSize + gap;
    });

    pushHistory();
    updateNodesSilent(patches);
  };

  return (
    <Shell>
      <header className="flex h-[52px] shrink-0 items-center gap-2 border-b border-line px-3">
        <div className="flex h-7 w-7 items-center justify-center rounded-md bg-accent-soft text-accent">
          {TYPE_ICONS[node.type]}
        </div>
        <div className="min-w-0 flex-1">
          <input
            value={node.name}
            aria-label="Node-Name"
            onChange={(event) => set({ name: event.target.value })}
            className="w-full bg-transparent text-[12px] font-medium text-text outline-none"
          />
          <div className="text-[10px] text-faint">{node.type}</div>
        </div>
      </header>

      <Section title="Position & Größe">
        <div className="grid grid-cols-2 gap-1.5">
          <NumberInput label="X" value={node.x} onChange={(x) => set({ x })} />
          <NumberInput label="Y" value={node.y} onChange={(y) => set({ y })} />
          <NumberInput label="W" value={node.width} onChange={(width) => set({ width })} min={1} />
          <NumberInput label="H" value={node.height} onChange={(height) => set({ height })} min={1} />
          <NumberInput label="∠" value={node.rotation} onChange={(rotation) => set({ rotation })} suffix="°" />
          <NumberInput
            label="O"
            value={Math.round(node.opacity * 100)}
            onChange={(value) => set({ opacity: value / 100 })}
            min={0}
            max={100}
            suffix="%"
          />
        </div>
        <div className="mt-1.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => set({ flipH: !node.flipH })}
            aria-pressed={!!node.flipH}
            title="Horizontal spiegeln (#71)"
            className={`flex h-7 w-8 shrink-0 items-center justify-center rounded-md border transition-colors ${
              node.flipH
                ? "border-accent/60 bg-accent-soft text-accent"
                : "border-line bg-panel-2 text-muted hover:text-text"
            }`}
          >
            <FlipHorizontal2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => set({ flipV: !node.flipV })}
            aria-pressed={!!node.flipV}
            title="Vertikal spiegeln (#71)"
            className={`flex h-7 w-8 shrink-0 items-center justify-center rounded-md border transition-colors ${
              node.flipV
                ? "border-accent/60 bg-accent-soft text-accent"
                : "border-line bg-panel-2 text-muted hover:text-text"
            }`}
          >
            <FlipVertical2 className="h-3.5 w-3.5" />
          </button>
          <SelectInput
            value={node.blendMode ?? "normal"}
            onChange={(blendMode) => set({ blendMode })}
            options={BLEND_OPTIONS}
            className="min-w-0 flex-1"
          />
        </div>
      </Section>

      <Section title="Ecken & Darstellung">
        <div className="flex items-center gap-1.5">
          <NumberInput
            label="R"
            value={uniform ? node.cornerRadius.topLeft : 0}
            onChange={(value) => set({ cornerRadius: allRadius(value) })}
            min={0}
          />
          <button
            onClick={() => setCornersOpen((o) => !o)}
            title="Einzelne Ecken"
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition-colors ${
              cornersOpen ? "border-accent/60 bg-accent-soft text-accent" : "border-line bg-panel-2 text-muted hover:text-text"
            }`}
          >
            <CornerDownRight className="h-3.5 w-3.5" />
          </button>
        </div>
        {cornersOpen && (
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            <NumberInput label="↖" value={node.cornerRadius.topLeft} min={0} onChange={(v) => set({ cornerRadius: { topLeft: v } })} />
            <NumberInput label="↗" value={node.cornerRadius.topRight} min={0} onChange={(v) => set({ cornerRadius: { topRight: v } })} />
            <NumberInput label="↙" value={node.cornerRadius.bottomLeft} min={0} onChange={(v) => set({ cornerRadius: { bottomLeft: v } })} />
            <NumberInput label="↘" value={node.cornerRadius.bottomRight} min={0} onChange={(v) => set({ cornerRadius: { bottomRight: v } })} />
          </div>
        )}
      </Section>

      {node.type === "image" && node.image && (
        <Section title="Bild">
          <div className="overflow-hidden rounded-md border border-line bg-panel-2">
            {node.image.src ? (
              <img src={node.image.src} alt="" className="max-h-32 w-full object-contain" />
            ) : (
              <div className="flex h-20 items-center justify-center text-[10px] text-faint">Kein Bild</div>
            )}
          </div>
          <input
            value={node.image.src}
            aria-label="Bild-URL oder Asset-Pfad"
            onChange={(event) => set({ image: { src: event.target.value } })}
            placeholder="/api/assets/… oder https://…"
            className="mt-1.5 h-7 w-full rounded-md border border-line bg-panel-2 px-2 text-[10px] text-muted outline-none focus:border-accent/60"
          />
          <div className="mt-1.5">
            <Segmented
              value={node.image.fit}
              onChange={(fit) => set({ image: { fit } })}
              options={[
                { value: "cover", label: "Füllen" },
                { value: "contain", label: "Einpassen" },
                { value: "fill", label: "Strecken" },
              ]}
            />
          </div>
          <label className="mt-1.5 flex h-7 cursor-pointer items-center justify-center rounded-md border border-dashed border-line text-[10px] text-muted transition-colors hover:border-accent/50 hover:text-accent">
            Bild ersetzen…
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                void uploadImageFile(file).then((src) => set({ image: { src } }));
              }}
            />
          </label>
        </Section>
      )}

      <Section
        title="Füllung"
        actions={
          <button onClick={addPaint} title="Füllung hinzufügen" className="text-muted transition-colors hover:text-accent">
            <Plus className="h-3.5 w-3.5" />
          </button>
        }
      >
        <div className="space-y-1.5">
          {node.fills.length === 0 && <p className="text-[10px] text-faint">Keine Füllung</p>}
          {node.fills.map((paint, index) => (
            <PaintEditor
              key={index}
              paint={paint}
              onChange={(next) => setPaint(index, next)}
              onRemove={() => removePaint(index)}
            />
          ))}
        </div>
      </Section>

      <Section
        title="Kontur"
        actions={
          <button onClick={addStroke} title="Kontur hinzufügen" className="text-muted transition-colors hover:text-accent">
            <Plus className="h-3.5 w-3.5" />
          </button>
        }
      >
        <div className="space-y-2">
          {node.strokes.length === 0 && <p className="text-[10px] text-faint">Keine Kontur</p>}
          {node.strokes.map((stroke, index) => (
            <div key={index} className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <NumberInput
                  label="W"
                  value={stroke.width}
                  min={0}
                  onChange={(width) =>
                    set({ strokes: node.strokes.map((s, i) => (i === index ? { ...s, width } : s)) })
                  }
                  className="w-[70px]"
                />
                <Segmented
                  value={stroke.align}
                  onChange={(align) =>
                    set({ strokes: node.strokes.map((s, i) => (i === index ? { ...s, align } : s)) })
                  }
                  options={[
                    { value: "inside", label: "Innen" },
                    { value: "center", label: "Mitte" },
                    { value: "outside", label: "Außen" },
                  ]}
                  className="flex-1"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <SelectInput
                  value={dashPresetKey(stroke.dash)}
                  onChange={(key) => updateStroke(index, { dash: DASH_PRESETS[key] ?? null })}
                  options={[
                    { value: "solid", label: "Linie: Durchgezogen" },
                    { value: "dash", label: "Linie: Gestrichelt" },
                    { value: "dot", label: "Linie: Gepunktet" },
                    { value: "long", label: "Linie: Langstrich" },
                  ]}
                  className="min-w-0 flex-1"
                />
                <SelectInput
                  value={stroke.linecap ?? "butt"}
                  onChange={(linecap) => updateStroke(index, { linecap: linecap as StrokeLinecap })}
                  options={[
                    { value: "butt", label: "Ende: Flach" },
                    { value: "round", label: "Ende: Rund" },
                    { value: "square", label: "Ende: Quadrat" },
                  ]}
                  className="w-[104px] shrink-0"
                />
              </div>
              <SelectInput
                value={stroke.linejoin ?? "round"}
                onChange={(linejoin) => updateStroke(index, { linejoin: linejoin as StrokeLinejoin })}
                options={[
                  { value: "round", label: "Ecken: Rund" },
                  { value: "miter", label: "Ecken: Spitz" },
                  { value: "bevel", label: "Ecken: Abgeflacht" },
                ]}
              />
              <PaintEditor
                paint={stroke.paint}
                onChange={(paint) => setStrokePaint(index, paint)}
                onRemove={() => set({ strokes: node.strokes.filter((_, i) => i !== index) })}
              />
            </div>
          ))}
        </div>
      </Section>

      <Section title="Effekte">
        <div className="space-y-1.5">
          {node.effects.map((effect) => (
            <EffectCard
              key={effect.id}
              effect={effect}
              onChange={(next) =>
                set({ effects: node.effects.map((e) => (e.id === effect.id ? next : e)) })
              }
              onRemove={() => set({ effects: node.effects.filter((e) => e.id !== effect.id) })}
            />
          ))}
          <select
            value=""
            onChange={(event) => {
              if (event.target.value) addEffect(event.target.value as EffectType);
              event.target.value = "";
            }}
            className="w-full cursor-pointer rounded-md border border-dashed border-line bg-transparent px-2 py-1.5 text-[10px] text-muted outline-none transition-colors hover:border-accent/50 hover:text-accent"
          >
            <option value="" className="bg-panel-2">+ Effekt hinzufügen…</option>
            {(Object.keys(EFFECT_LABELS) as EffectType[]).map((type) => (
              <option key={type} value={type} className="bg-panel-2">
                {EFFECT_LABELS[type]}
              </option>
            ))}
          </select>
        </div>
      </Section>

      {node.type === "text" && node.text && (
        <Section title="Typografie">
          <textarea
            value={node.text.content}
            aria-label="Textinhalt"
            onChange={(event) => set({ text: { content: event.target.value } })}
            rows={2}
            className="w-full resize-y rounded-md border border-line bg-panel-2 px-2 py-1.5 text-[11px] text-text outline-none focus:border-accent/60"
          />
          <input
            list="openframe-fonts"
            value={node.text.fontFamily}
            aria-label="Schriftart"
            onChange={(event) => set({ text: { fontFamily: event.target.value } })}
            className="mt-1.5 h-7 w-full rounded-md border border-line bg-panel-2 px-2 text-[11px] outline-none focus:border-accent/60"
          />
          <datalist id="openframe-fonts">
            {FONT_FAMILIES.map((font) => (
              <option key={font} value={font} />
            ))}
          </datalist>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            <NumberInput label="Gr" value={node.text.fontSize} min={1} onChange={(fontSize) => set({ text: { fontSize } })} />
            <SelectInput
              value={String(node.text.fontWeight)}
              onChange={(value) => set({ text: { fontWeight: Number(value) } })}
              options={["300", "400", "500", "600", "700", "800", "900"].map((w) => ({ value: w, label: w }))}
            />
            <NumberInput label="ZH" value={node.text.lineHeight} step={0.05} min={0.5} onChange={(lineHeight) => set({ text: { lineHeight } })} />
            <NumberInput label="LS" value={node.text.letterSpacing} onChange={(letterSpacing) => set({ text: { letterSpacing } })} />
          </div>
          <div className="mt-1.5 flex gap-1.5">
            <Segmented
              value={node.text.align}
              onChange={(align) => set({ text: { align } })}
              options={[
                { value: "left", icon: <AlignLeft className="h-3 w-3" />, title: "Links" },
                { value: "center", icon: <AlignCenter className="h-3 w-3" />, title: "Mitte" },
                { value: "right", icon: <AlignRight className="h-3 w-3" />, title: "Rechts" },
              ]}
              className="flex-1"
            />
            <Segmented
              value={node.text.verticalAlign}
              onChange={(verticalAlign) => set({ text: { verticalAlign } })}
              options={[
                { value: "top", label: "Oben" },
                { value: "middle", label: "Mitte" },
                { value: "bottom", label: "Unten" },
              ]}
              className="flex-1"
            />
          </div>
          <div className="mt-1.5">
            <ColorInput
              value={node.fills[0]?.type === "solid" ? node.fills[0].color : "#111318"}
              onChange={(color) => set({ fills: [{ type: "solid", color }] })}
            />
          </div>
        </Section>
      )}

      {node.autoLayout && (node.type === "frame" || node.type === "group") && (
        <Section title="Auto-Layout" defaultOpen={false}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-muted">Aktiv</span>
            <Switch checked={node.autoLayout.enabled} onChange={(enabled) => set({ autoLayout: { enabled } })} />
          </div>
          <Segmented
            value={node.autoLayout.direction}
            onChange={(direction) => set({ autoLayout: { direction } })}
            options={[
              { value: "row", label: "Horizontal" },
              { value: "column", label: "Vertikal" },
            ]}
            className="mt-2"
          />
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            <NumberInput label="Gap" value={node.autoLayout.gap} min={0} onChange={(gap) => set({ autoLayout: { gap } })} />
            <SelectInput
              value={node.autoLayout.alignItems}
              onChange={(alignItems) => set({ autoLayout: { alignItems } })}
              options={[
                { value: "start", label: "Start" },
                { value: "center", label: "Zentriert" },
                { value: "end", label: "Ende" },
                { value: "stretch", label: "Strecken" },
              ]}
            />
          </div>
          <div className="mt-1.5">
            <SelectInput
              value={node.autoLayout.justifyContent}
              onChange={(justifyContent) => set({ autoLayout: { justifyContent } })}
              options={[
                { value: "start", label: "Justify: Start" },
                { value: "center", label: "Justify: Zentriert" },
                { value: "end", label: "Justify: Ende" },
                { value: "space-between", label: "Justify: Space between" },
              ]}
            />
          </div>
          <div className="mt-1.5 grid grid-cols-4 gap-1">
            {(["top", "right", "bottom", "left"] as const).map((side) => (
              <NumberInput
                key={side}
                label={side[0]!.toUpperCase()}
                value={node.autoLayout!.padding[side]}
                min={0}
                onChange={(value) => set({ autoLayout: { padding: { [side]: value } } })}
              />
            ))}
          </div>
          <button
            onClick={applyLayout}
            disabled={!node.children?.length}
            className="mt-2 w-full rounded-md bg-panel-3 py-1.5 text-[10px] text-text transition-colors hover:bg-accent/20 hover:text-accent disabled:opacity-40"
          >
            Auf Kinder anwenden
          </button>
        </Section>
      )}

      {node.type === "frame" && (
        <Section title="Frame">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-muted">Inhalt beschneiden</span>
            <Switch checked={node.clipsContent !== false} onChange={(clipsContent) => set({ clipsContent })} />
          </div>
        </Section>
      )}

      <ExportSection />
    </Shell>
  );
}
