/**
 * Performance-Baseline für große Dokumente (#44).
 *
 *   npm run bench            (im Root oder im server-Workspace)
 *
 * Erzeugt synthetische Szenegraphen (1.000 / 5.000 Nodes) und misst:
 * SVG-Render (Editor+Export), eine Op (update_node + structuredClone in
 * applyOp) und den kompletten Clone. Rein informativ, kein CI-Fail.
 */
import { createDocument, createNode, applyOps, renderNodeSvg } from "@openframe/shared";

function buildDocument(nodeCount: number) {
  const doc = createDocument("Bench");
  const frame = createNode("frame", { name: "Bench Frame", width: 2000, height: 2000 });
  const children = Array.from({ length: nodeCount }, (_, i) =>
    createNode("rectangle", {
      name: `Node ${i}`,
      x: (i % 50) * 40,
      y: Math.floor(i / 50) * 40,
      width: 30,
      height: 30,
    }),
  );
  frame.children = children;
  doc.pages[0]!.children = [frame];
  return { doc, frame, firstChildId: children[0]!.id };
}

function measure(label: string, fn: () => void): number {
  const started = performance.now();
  fn();
  const ms = performance.now() - started;
  console.log(`  ${label.padEnd(28)} ${ms.toFixed(1)} ms`);
  return ms;
}

for (const count of [1000, 5000]) {
  const { doc, frame, firstChildId } = buildDocument(count);
  console.log(`\n=== ${count} Nodes ===`);
  measure("renderNodeSvg (frame)", () => renderNodeSvg(frame));
  measure("structuredClone(document)", () => structuredClone(doc));
  measure("applyOps update_node", () =>
    applyOps(doc, [{ op: "update_node", nodeId: firstChildId, patch: { x: 999 } }]),
  );
  const json = JSON.stringify(doc);
  console.log(`  ${"JSON-Größe".padEnd(28)} ${(json.length / 1024).toFixed(0)} KB`);
  console.log(`  ${"Heap (Node)".padEnd(28)} ${(process.memoryUsage().heapUsed / 1024 / 1024).toFixed(1)} MB`);
}
console.log("\nBaseline: siehe Ausgabe oben (Maschinenabhängig – als Trendbasis dokumentiert).");
