import { describe, expect, it } from "vitest";
import { applyOps, createDocument, createNode, getActivePage, wrapNodesInFrame } from "./index";
import type { OpenFrameDocument, SceneNode } from "./index";

function rect(id: string, x: number, y: number, width = 50, height = 60): SceneNode {
  return createNode("rectangle", { id, name: id, x, y, width, height });
}

function docWithFrame(): { doc: OpenFrameDocument; frame: SceneNode } {
  const doc = createDocument("Wrap Test");
  const frame = createNode("frame", {
    id: "frame_parent",
    name: "Parent",
    x: 100,
    y: 100,
    width: 400,
    height: 400,
    children: [rect("a", 10, 20, 50, 60), rect("b", 80, 90, 30, 40)],
  });
  getActivePage(doc).children.push(frame);
  return { doc, frame };
}

describe("wrap_in_frame (#157)", () => {
  it("wrappt zwei Geschwister in einem gemeinsamen Parent und rechnet Koordinaten um", () => {
    const { doc } = docWithFrame();
    const next = applyOps(doc, [{ op: "wrap_in_frame", nodeIds: ["a", "b"], frameId: "wrap1" }]);
    const parent = getActivePage(next).children.find((n) => n.id === "frame_parent")!;

    expect(parent.children ?? []).toHaveLength(1);
    const frame = parent.children![0]!;
    expect(frame.id).toBe("wrap1");
    expect(frame.type).toBe("frame");
    // Union der absoluten Bounds: (110,120)-(210,230), Parent-Ursprung (100,100)
    expect(frame.x).toBe(10);
    expect(frame.y).toBe(20);
    expect(frame.width).toBe(100);
    expect(frame.height).toBe(110);

    expect(frame.children?.map((c) => c.id)).toEqual(["a", "b"]);
    // Kinder relativ zum neuen Frame: A (110,120) - (110,120) = 0/0; B (180,190) - (110,120) = 70/70
    expect(frame.children?.[0]!.x).toBe(0);
    expect(frame.children?.[0]!.y).toBe(0);
    expect(frame.children?.[1]!.x).toBe(70);
    expect(frame.children?.[1]!.y).toBe(70);
  });

  it("wandelt eine einzelne Gruppe direkt in einen Frame um (gleiche ID, Kinder bleiben)", () => {
    const doc = createDocument("Group");
    const group = createNode("group", {
      id: "g1",
      x: 5,
      y: 6,
      width: 120,
      height: 80,
      children: [rect("c1", 0, 0, 40, 40)],
    });
    getActivePage(doc).children.push(group);

    const next = applyOps(doc, [{ op: "wrap_in_frame", nodeIds: ["g1"] }]);
    const result = getActivePage(next).children.find((n) => n.id === "g1")!;
    expect(result.type).toBe("frame");
    expect(result.clipsContent).toBe(true);
    expect(result.children?.map((c) => c.id)).toEqual(["c1"]);
    expect(result.x).toBe(5);
    expect(result.y).toBe(6);
  });

  it("ist für einen einzelnen Frame ein No-Op und gibt dessen ID zurück", () => {
    const { doc } = docWithFrame();
    const returned = wrapNodesInFrame(doc, ["frame_parent"]);
    expect(returned).toBe("frame_parent");
    // Kein zweiter Frame entstanden, Parent und Kind bleiben unverändert.
    const page = getActivePage(doc);
    expect(page.children.filter((n) => n.type === "frame")).toHaveLength(1);
    expect(page.children[0]!.id).toBe("frame_parent");
    expect(page.children[0]!.children?.map((c) => c.id)).toEqual(["a", "b"]);
  });

  it("wirft bei unbekannten IDs", () => {
    const { doc } = docWithFrame();
    expect(() => applyOps(doc, [{ op: "wrap_in_frame", nodeIds: ["gibt-es-nicht"] }])).toThrow(/existiert/);
  });

  it("wrappt nodes über verschiedene Parent-Ebenen an die Seitenwurzel", () => {
    const doc = createDocument("Cross");
    const f1 = createNode("frame", {
      id: "f1",
      x: 0,
      y: 0,
      width: 200,
      height: 200,
      children: [rect("inside", 10, 10, 50, 50)],
    });
    const rootRect = rect("root", 300, 300, 80, 80);
    getActivePage(doc).children.push(f1, rootRect);

    const next = applyOps(doc, [{ op: "wrap_in_frame", nodeIds: ["inside", "root"], frameId: "cross-wrap" }]);
    const page = getActivePage(next);
    const frame = page.children.find((n) => n.id === "cross-wrap")!;
    expect(frame).toBeDefined();
    // Frame an der Seitenwurzel, Union (10,10)-(380,380)
    expect(frame.x).toBe(10);
    expect(frame.y).toBe(10);
    expect(frame.width).toBe(370);
    expect(frame.height).toBe(370);
    expect(frame.children?.map((c) => c.id)).toEqual(["inside", "root"]);
    expect(frame.children?.[0]!.x).toBe(0);
    expect(frame.children?.[1]!.x).toBe(290);
    expect(frame.children?.[1]!.y).toBe(290);
    // Die alte Frame bleibt (jetzt ohne das umgehängte Kind).
    expect(page.children.find((n) => n.id === "f1")?.children).toHaveLength(0);
  });
});
