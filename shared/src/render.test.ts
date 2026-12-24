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

describe("normalize", () => {
  it("normalizes loose paint input and builds nodes from input", () => {
    expect(normalizePaint("#ff0000")).toEqual({ type: "solid", color: "#ff0000" });
    const node = nodeFromInput({ type: "rectangle", name: "Box", width: 10, height: 10, fill: "#00ff00" });
    expect(node.type).toBe("rectangle");
    expect(node.fills[0]).toEqual({ type: "solid", color: "#00ff00" });
  });
});
