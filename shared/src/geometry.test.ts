import { describe, expect, it } from "vitest";
import { createNode } from "./defaults";
import { hitTest, nodeBoundsById, normalizeRect, unionBounds } from "./geometry";

describe("geometry", () => {
  it("hit-tests nested nodes using absolute offsets", () => {
    const frame = createNode("frame", { name: "F", x: 100, y: 100, width: 400, height: 300 });
    const child = createNode("rectangle", { name: "Box", x: 10, y: 20, width: 50, height: 50 });
    frame.children = [child];
    expect(hitTest([frame], 120, 130)?.id).toBe(child.id);
    expect(hitTest([frame], 0, 0)).toBeNull();
  });

  it("hit-tests rotated nodes in rotated space", () => {
    // 100x20 box rotated 90° around its center: a point far above the
    // axis-aligned box but inside the rotated box must hit.
    const node = createNode("rectangle", { name: "Bar", x: 0, y: 0, width: 100, height: 20, rotation: 90 });
    expect(hitTest([node], 50, -30)?.id).toBe(node.id);
    expect(hitTest([node], 90, 10)).toBeNull();
  });

  it("resolves absolute bounds through parents", () => {
    const frame = createNode("frame", { name: "F", x: 100, y: 100, width: 400, height: 300 });
    const child = createNode("rectangle", { name: "Box", x: 10, y: 20, width: 50, height: 60 });
    frame.children = [child];
    expect(nodeBoundsById([frame], child.id)).toEqual({ x: 110, y: 120, width: 50, height: 60 });
  });

  it("unions bounds and normalizes negative rects", () => {
    expect(
      unionBounds([
        { x: 0, y: 0, width: 10, height: 10 },
        { x: 5, y: 20, width: 10, height: 5 },
      ]),
    ).toEqual({ x: 0, y: 0, width: 15, height: 25 });
    expect(unionBounds([])).toBeNull();
    expect(normalizeRect(10, 10, -20, -30)).toEqual({ x: -10, y: -20, width: 20, height: 30 });
  });
});
