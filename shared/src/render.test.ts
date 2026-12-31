import { describe, expect, it } from "vitest";
import { createDocument, createNode, DEFAULT_TEXT } from "./defaults";
import { applyOps } from "./ops";
import { renderNodeSvg } from "./render";
import { nodeFromInput, normalizePaint } from "./normalize";

describe("render", () => {
  it("renders a frame with a child rect to SVG", () => {
    const doc = createDocument("T");
    const frame = createNode("frame", { name: "Mein Frame", width: 200, height: 100 });
    const child = createNode("rectangle", { name: "Box", x: 10, y: 10, width: 50, height: 40 });
    const next = applyOps(doc, [
      { op: "add_node", node: frame, parentId: null },
      { op: "add_node", node: child, parentId: frame.id },
    ]);
    const rendered = renderNodeSvg(next.pages[0]!.children[0]!, { scale: 2 });
    expect(rendered.width).toBe(200);
    expect(rendered.height).toBe(100);
    expect(rendered.svg).toContain("<svg");
    expect(rendered.svg).toContain('width="400"');
  });
});

/**
 * Snapshot-Regressionstest für den SVG-Renderer (#43).
 * Nach bewussten Renderer-Änderungen mit `npm test -- -u` aktualisieren
 * und den Snapshot-Diff im PR prüfen.
 */
describe("render snapshot", () => {
  it("renders a representative frame deterministically", () => {
    const frame = createNode("frame", { name: "Fixture", width: 320, height: 200 });
    const gradientCard = createNode("rectangle", {
      name: "Card",
      x: 20,
      y: 20,
      width: 160,
      height: 90,
      rotation: 8,
      fills: [
        {
          type: "linear-gradient",
          angle: 135,
          stops: [
            { color: "#8b7cf6", position: 0 },
            { color: "#22d3ee", position: 1 },
          ],
        },
      ],
      effects: [{ id: "fx-fixture", type: "drop-shadow", visible: true, color: "rgba(0,0,0,0.35)", x: 0, y: 8, blur: 24 }],
    });
    const label = createNode("text", {
      name: "Label",
      x: 20,
      y: 140,
      width: 200,
      height: 30,
      text: { ...DEFAULT_TEXT, content: "Snapshot", fontSize: 20 },
    });
    frame.children = [gradientCard, label];
    const rendered = renderNodeSvg(frame, { scale: 1 });
    expect(rendered.svg).toMatchSnapshot();
  });
});

describe("render text wrapping", () => {
  it("bricht überlange Einzelwörter zeichenweise um, statt sie überlaufen zu lassen", () => {
    const text = createNode("text", {
      name: "Long",
      x: 0,
      y: 0,
      width: 60,
      height: 200,
      text: { ...DEFAULT_TEXT, content: "Supercalifragilisticexpialidocious", fontSize: 14 },
    });
    const { svg } = renderNodeSvg(text, { scale: 1 });
    const tspanCount = (svg.match(/<tspan/g) ?? []).length;
    expect(tspanCount).toBeGreaterThan(1);
    // Keine Zeile darf das komplette Wort unverändert enthalten.
    expect(svg).not.toContain("Supercalifragilisticexpialidocious");
  });

  it("bricht normale Wörter weiterhin an Leerzeichen um", () => {
    const text = createNode("text", {
      name: "Wrap",
      x: 0,
      y: 0,
      width: 80,
      height: 200,
      text: { ...DEFAULT_TEXT, content: "kurze Wörter hier", fontSize: 14 },
    });
    const { svg } = renderNodeSvg(text, { scale: 1 });
    expect((svg.match(/<tspan/g) ?? []).length).toBeGreaterThan(1);
  });
});

describe("render effects", () => {
  it("rendert Inner-Shadow als echten inneren Schatten (out-Maske, Schatten über Quelle)", () => {
    const rect = createNode("rectangle", {
      name: "Inner",
      x: 0,
      y: 0,
      width: 120,
      height: 120,
      fills: [{ type: "solid", color: "#7c6cf0" }],
      effects: [{ id: "fx-in", type: "inner-shadow", visible: true, color: "rgba(0,0,0,0.5)", x: 0, y: 6, blur: 16 }],
    });
    const { svg } = renderNodeSvg(rect, { scale: 1 });
    // Die weiche Kante wird per `out` aus der Original-Alpha minus versetzter Blur-Maske geschnitten.
    expect(svg).toContain('operator="out"');
    // Schatten muss NACH der Quelle gemerged werden (sonst verdeckt die opake Füllung ihn).
    const merge = /<feMerge[^>]*>([\s\S]*?)<\/feMerge>/.exec(svg)?.[1] ?? "";
    const sourceAt = merge.indexOf('in="SourceGraphic"');
    const shadowAt = merge.indexOf('in="is0"');
    expect(sourceAt).toBeGreaterThanOrEqual(0);
    expect(shadowAt).toBeGreaterThan(sourceAt);
  });
});

describe("normalize", () => {
  it("normalizes loose paint input and builds nodes from input", () => {
    expect(normalizePaint("#ff0000")).toEqual({ type: "solid", color: "#ff0000" });
    const node = nodeFromInput({ type: "rectangle", name: "Box", width: 10, height: 10, fill: "#00ff00" });
    expect(node.type).toBe("rectangle");
    expect(node.fills[0]).toEqual({ type: "solid", color: "#00ff00" });
  });
});

describe("SVG metadata (#97)", () => {
  it("bettet Titel, Beschreibung, Autor, Daten und Generator ein", () => {
    const frame = createNode("frame", { name: "Hero", width: 120, height: 80 });
    const { svg } = renderNodeSvg(frame, {
      scale: 1,
      metadata: {
        title: "Hero",
        description: "Mein Projekt",
        author: "Silas",
        createdAt: "2026-12-31T10:00:00.000Z",
        updatedAt: "2026-12-31T12:00:00.000Z",
      },
    });
    expect(svg).toContain("<title>Hero</title>");
    expect(svg).toContain("<desc>Mein Projekt</desc>");
    expect(svg).toContain("<metadata>");
    expect(svg).toContain("<dc:creator>Silas</dc:creator>");
    expect(svg).toContain("<dcterms:created>2026-12-31T10:00:00.000Z</dcterms:created>");
    expect(svg).toContain("<dcterms:modified>2026-12-31T12:00:00.000Z</dcterms:modified>");
    expect(svg).toContain("<xmp:CreatorTool>OpenFrame</xmp:CreatorTool>");
    // Titel/Metadaten müssen vor den Defs stehen (zugänglicher SVG-Baum).
    expect(svg.indexOf("<title>")).toBeLessThan(svg.indexOf("<defs>"));
  });

  it("gibt ohne Metadaten keine title/desc/metadata-Elemente aus (Snapshot-stabil)", () => {
    const frame = createNode("frame", { name: "Nackt", width: 40, height: 40 });
    const { svg } = renderNodeSvg(frame, { scale: 1 });
    expect(svg).not.toContain("<title");
    expect(svg).not.toContain("<desc");
    expect(svg).not.toContain("<metadata");
  });

  it("escaped Metadaten-Sonderzeichen", () => {
    const frame = createNode("frame", { width: 10, height: 10 });
    const { svg } = renderNodeSvg(frame, { metadata: { title: "<b>&\"" } });
    expect(svg).toContain("&lt;b&gt;&amp;&quot;");
    expect(svg).not.toContain("<b>");
  });
});

describe("node appearance (#69 #71 #73)", () => {
  it("rendert blendMode als mix-blend-mode (#69)", () => {
    const rect = createNode("rectangle", { width: 40, height: 40, blendMode: "multiply" });
    const { svg } = renderNodeSvg(rect, { scale: 1 });
    expect(svg).toContain('mix-blend-mode:multiply');
  });

  it("gibt bei normalem blendMode keinen Style aus", () => {
    const rect = createNode("rectangle", { width: 40, height: 40, blendMode: "normal" });
    const { svg } = renderNodeSvg(rect, { scale: 1 });
    expect(svg).not.toContain("mix-blend-mode");
  });

  it("rendert Flip als negative Skalierung um die Mitte (#71)", () => {
    const rect = createNode("rectangle", { width: 100, height: 60, flipH: true });
    const { svg } = renderNodeSvg(rect, { scale: 1 });
    expect(svg).toContain("scale(-1 1)");
    expect(svg).toContain("translate(50 30)");
  });

  it("rendert Strichmuster, Endkappen und Ecken (#73)", () => {
    const rect = createNode("rectangle", {
      width: 80,
      height: 40,
      strokes: [
        {
          paint: { type: "solid", color: "#000000" },
          width: 2,
          align: "center",
          dash: [6, 4],
          linecap: "round",
          linejoin: "miter",
        },
      ],
    });
    const { svg } = renderNodeSvg(rect, { scale: 1 });
    expect(svg).toContain('stroke-dasharray="6 4"');
    expect(svg).toContain('stroke-linecap="round"');
    expect(svg).toContain('stroke-linejoin="miter"');
  });
});
