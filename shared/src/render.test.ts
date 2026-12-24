import { describe, expect, it } from "vitest";
import { createDocument, createNode } from "./defaults";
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

describe("normalize", () => {
  it("normalizes loose paint input and builds nodes from input", () => {
    expect(normalizePaint("#ff0000")).toEqual({ type: "solid", color: "#ff0000" });
    const node = nodeFromInput({ type: "rectangle", name: "Box", width: 10, height: 10, fill: "#00ff00" });
    expect(node.type).toBe("rectangle");
    expect(node.fills[0]).toEqual({ type: "solid", color: "#00ff00" });
  });
});
