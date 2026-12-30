import { describe, expect, it } from "vitest";
import { createDocument, createNode } from "./defaults";
import { applyOp, applyOps, cloneNode, countNodes, findNode, getActivePage } from "./ops";

describe("ops", () => {
  it("adds a node immutably", () => {
    const doc = createDocument("T");
    const node = createNode("rectangle", { name: "Box", x: 10, y: 20, width: 100, height: 50 });
    const next = applyOps(doc, [{ op: "add_node", node, parentId: null }]);
    expect(next).not.toBe(doc);
    expect(getActivePage(doc).children).toHaveLength(0);
    expect(findNode(getActivePage(next).children, node.id)?.name).toBe("Box");
    expect(countNodes(getActivePage(next).children)).toBe(1);
  });

  it("adds and updates a nested node", () => {
    const doc = createDocument("T");
    const frame = createNode("frame", { name: "F", width: 400, height: 300 });
    const child = createNode("rectangle", { name: "Inner", width: 10, height: 10 });
    const next = applyOps(doc, [
      { op: "add_node", node: frame, parentId: null },
      { op: "add_node", node: child, parentId: frame.id },
      { op: "update_node", nodeId: child.id, patch: { x: 42, text: "hi" } },
    ]);
    const found = findNode(getActivePage(next).children, child.id)!;
    expect(found.x).toBe(42);
  });

  it("merges nested objects but replaces arrays", () => {
    const doc = createDocument("T");
    const text = createNode("text", { name: "Headline" });
    const withText = applyOps(doc, [
      { op: "add_node", node: text, parentId: null },
      { op: "update_node", nodeId: text.id, patch: { text: { content: "Alt", fontSize: 20 } } },
    ]);
    const next = applyOp(withText, { op: "update_node", nodeId: text.id, patch: { text: { fontSize: 32 } } });
    const found = findNode(getActivePage(next).children, text.id)!;
    expect(found.text?.content).toBe("Alt");
    expect(found.text?.fontSize).toBe(32);
  });

  it("deletes a node with its children", () => {
    const doc = createDocument("T");
    const frame = createNode("frame", { name: "F" });
    const child = createNode("rectangle", { name: "Inner" });
    const withBoth = applyOps(doc, [
      { op: "add_node", node: frame, parentId: null },
      { op: "add_node", node: child, parentId: frame.id },
    ]);
    const next = applyOp(withBoth, { op: "delete_node", nodeId: frame.id });
    expect(countNodes(getActivePage(next).children)).toBe(0);
  });

  it("throws a readable error when deleting or updating an unknown node (#57)", () => {
    const doc = createDocument("T");
    expect(() => applyOp(doc, { op: "delete_node", nodeId: "gibt-es-nicht" })).toThrow(/nicht gefunden/);
    expect(() => applyOp(doc, { op: "update_node", nodeId: "gibt-es-nicht", patch: { x: 1 } })).toThrow(/nicht gefunden/);
  });

  it("reflows auto-layout children when a child is added or resized (#12)", () => {
    const doc = createDocument("T");
    const frame = createNode("frame", {
      name: "Row",
      width: 300,
      height: 100,
      autoLayout: {
        enabled: true,
        direction: "row",
        gap: 10,
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
        alignItems: "start",
        justifyContent: "start",
      },
    });
    const a = createNode("rectangle", { name: "A", width: 50, height: 20 });
    const b = createNode("rectangle", { name: "B", width: 50, height: 20 });
    const withFrame = applyOps(doc, [
      { op: "add_node", node: frame, parentId: null },
      { op: "add_node", node: a, parentId: frame.id },
      { op: "add_node", node: b, parentId: frame.id },
    ]);
    const row = findNode(getActivePage(withFrame).children, frame.id)!;
    // B sits right after A (50 + gap 10), regardless of its insertion position.
    expect(row.children![1]!.x).toBe(60);

    const resized = applyOp(withFrame, { op: "update_node", nodeId: a.id, patch: { width: 80 } });
    const row2 = findNode(getActivePage(resized).children, frame.id)!;
    expect(row2.children![1]!.x).toBe(90);
  });

  it("reorders and moves nodes between parents via move_node (#67)", () => {
    const doc = createDocument("T");
    const frameA = createNode("frame", { name: "A" });
    const frameB = createNode("frame", { name: "B" });
    const n1 = createNode("rectangle", { name: "N1" });
    const n2 = createNode("rectangle", { name: "N2" });
    const n3 = createNode("rectangle", { name: "N3" });
    const built = applyOps(doc, [
      { op: "add_node", node: frameA, parentId: null },
      { op: "add_node", node: frameB, parentId: null },
      { op: "add_node", node: n1, parentId: frameA.id },
      { op: "add_node", node: n2, parentId: frameA.id },
      { op: "add_node", node: n3, parentId: frameA.id },
    ]);
    // Reorder within A: N3 to the front
    const reordered = applyOp(built, { op: "move_node", nodeId: n3.id, index: 0 });
    expect(findNode(getActivePage(reordered).children, frameA.id)!.children!.map((n) => n.name)).toEqual(["N3", "N1", "N2"]);
    // Move N1 into B at index 0
    const moved = applyOp(reordered, { op: "move_node", nodeId: n1.id, parentId: frameB.id, index: 0 });
    expect(findNode(getActivePage(moved).children, frameB.id)!.children!.map((n) => n.name)).toEqual(["N1"]);
    expect(findNode(getActivePage(moved).children, frameA.id)!.children!.map((n) => n.name)).toEqual(["N3", "N2"]);
    // Moving a frame into its own descendant is rejected
    expect(() => applyOp(moved, { op: "move_node", nodeId: frameA.id, parentId: n2.id })).toThrow(/Nachfahren|selbst/);
  });

  it("reorders pages via move_page (#67)", () => {
    const doc = createDocument("T");
    const withPage = applyOps(doc, [
      { op: "add_page", page: { id: "page_2", name: "Zwei", children: [] } },
      { op: "add_page", page: { id: "page_3", name: "Drei", children: [] } },
    ]);
    const moved = applyOp(withPage, { op: "move_page", pageId: "page_3", index: 0 });
    expect(moved.pages.map((p) => p.id)).toEqual(["page_3", doc.pages[0]!.id, "page_2"]);
  });

  it("clones a node with fresh ids and offset", () => {
    const node = createNode("frame", { name: "F", x: 5, y: 5 });
    node.children = [createNode("rectangle", { name: "C" })];
    const copy = cloneNode(node, 24);
    expect(copy.id).not.toBe(node.id);
    expect(copy.x).toBe(node.x + 24);
    expect(copy.children?.[0]!.id).not.toBe(node.children[0]!.id);
  });

  it("adds and deletes pages, keeping at least one", () => {
    const doc = createDocument("T");
    const next = applyOps(doc, [
      { op: "add_page", page: { id: "page_2", name: "Seite 2", children: [] }, setActive: true },
    ]);
    expect(next.pages).toHaveLength(2);
    expect(next.activePageId).toBe("page_2");
    const back = applyOp(next, { op: "delete_page", pageId: "page_2" });
    expect(back.pages).toHaveLength(1);
    expect(() => applyOp(back, { op: "delete_page", pageId: back.pages[0]!.id })).toThrow(/letzte Seite/);
  });
});

describe("ops validation (#70)", () => {
  it("wirft bei unbekannten Operationen", () => {
    const doc = createDocument("T");
    expect(() => applyOp(doc, { op: "frobnicate" } as never)).toThrow(/Unbekannte Operation/);
  });

  it("lehnt update_node-Patches mit nicht erlaubten Schlüsseln ab", () => {
    const doc = createDocument("T");
    const node = createNode("rectangle", { name: "Box" });
    const withNode = applyOps(doc, [{ op: "add_node", node, parentId: null }]);
    // Struktur-Schlüssel wie id/children dürfen nicht per Patch überschrieben werden.
    expect(() =>
      applyOp(withNode, { op: "update_node", nodeId: node.id, patch: { id: "gehackt" } }),
    ).toThrow(/Patch-Schlüssel nicht erlaubt/);
    expect(() =>
      applyOp(withNode, { op: "update_node", nodeId: node.id, patch: { children: [] } }),
    ).toThrow(/Patch-Schlüssel nicht erlaubt/);
    // Erlaubte Schlüssel funktionieren weiterhin.
    expect(() => applyOp(withNode, { op: "update_node", nodeId: node.id, patch: { x: 5, name: "Neu" } })).not.toThrow();
  });

  it("lehnt add_node mit unbekannter pageId ab", () => {
    const doc = createDocument("T");
    const node = createNode("rectangle", { name: "Box" });
    expect(() =>
      applyOp(doc, { op: "add_node", node, parentId: null, pageId: "seite-gibt-es-nicht" }),
    ).toThrow(/Seite .* nicht gefunden/);
  });
});
