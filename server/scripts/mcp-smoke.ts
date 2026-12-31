/**
 * End-to-End-Smoke-Test für den OpenFrame-MCP-Server.
 *
 * Voraussetzung: Der OpenFrame-Server läuft (npm run dev:server).
 * Für den PNG-Test muss zusätzlich das Frontend geöffnet sein.
 *
 *   npm run smoke:mcp
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import path from "node:path";

const SERVER_URL = process.env.OPENFRAME_URL ?? "http://127.0.0.1:4321";

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["--import", "tsx", "src/mcp.ts"],
  cwd: path.resolve(import.meta.dirname, ".."),
  env: { ...process.env, OPENFRAME_URL: SERVER_URL } as Record<string, string>,
  stderr: "inherit",
});

const client = new Client({ name: "openframe-smoke", version: "0.1.0" });
await client.connect(transport);

const tools = await client.listTools();
console.log(`\nTools (${tools.tools.length}): ${tools.tools.map((t) => t.name).join(", ")}`);

function parseResult(result: Awaited<ReturnType<typeof client.callTool>>): unknown {
  const content = Array.isArray(result.content) ? result.content : [];
  const first = content[0];
  if (first && "text" in first) {
    try {
      return JSON.parse(first.text);
    } catch {
      return first.text;
    }
  }
  return result;
}

async function call(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) {
    console.log(`\n[${name}] Fehler:`);
    console.log(parseResult(result));
    return null;
  }
  console.log(`\n[${name}] OK`);
  return parseResult(result);
}

await call("list_projects");

const created = (await call("create_project", { name: "MCP Smoke Test" })) as { projectId: string } | null;
const projectId = created?.projectId;
if (!projectId) throw new Error("create_project hat keine projectId geliefert");

const frame = (await call("create_frame", { name: "Smoke Frame", width: 640, height: 420 })) as { frameId: string } | null;
if (!frame) throw new Error("create_frame fehlgeschlagen");

await call("add_node", {
  type: "rectangle",
  parentId: frame.frameId,
  name: "Gradient Card",
  x: 40,
  y: 40,
  width: 320,
  height: 180,
  cornerRadius: 24,
  fills: [
    {
      type: "linear-gradient",
      angle: 135,
      stops: [
        { color: "#a78bfa", position: 0 },
        { color: "#22d3ee", position: 1 },
      ],
    },
  ],
  effects: [
    { type: "drop-shadow", blur: 32, y: 12, color: "rgba(0,0,0,0.35)" },
    { type: "background-blur", blur: 12 },
  ],
});

await call("add_node", {
  type: "text",
  parentId: frame.frameId,
  x: 40,
  y: 250,
  width: 400,
  height: 40,
  text: { content: "Hallo von MCP", fontSize: 28, fontWeight: 600, color: "#ffffff" },
});

await call("add_image", {
  parentId: frame.frameId,
  src: path.resolve(import.meta.dirname, "../../docs/screenshot-editor.png"),
  name: "Smoke Image",
  x: 400,
  y: 40,
  width: 200,
  height: 125,
  fit: "cover",
  cornerRadius: 12,
});

await call("add_node", {
  type: "text",
  parentId: frame.frameId,
  x: 40,
  y: 300,
  width: 240,
  text: {
    content: "Automatischer Textumbruch für lange Überschriften in Thumbnails",
    fontSize: 24,
    fontWeight: 800,
    lineHeight: 1.2,
  },
});

const doc = (await call("get_document", { projectId })) as { document: { pages: Array<{ children: unknown[] }> } } | null;
console.log(`Dokument: ${doc?.document.pages.length} Seite(n), ${doc?.document.pages[0]?.children.length} Root-Node(s)`);

const svgExport = await call("export_frame", { projectId, frameId: frame.frameId, format: "svg" });
if (!svgExport) throw new Error("SVG-Export fehlgeschlagen");

// PNG-Export testen, wenn das Frontend mit dem Projekt verbunden ist.
const live = await call("export_frame", { projectId, frameId: frame.frameId, format: "png", scale: 2 });
console.log(
  live
    ? "\nPNG-Export über das Live-Frontend erfolgreich."
    : "\nPNG-Export übersprungen (dafür muss das Frontend mit diesem Projekt geöffnet sein).",
);

// Optional: Live-Pfad gegen das geöffnete Frontend testen.
const liveProjectId = process.env.OPENFRAME_LIVE_PROJECT_ID;
if (liveProjectId) {
  await call("open_project", { projectId: liveProjectId });
  const liveFrame = (await call("create_frame", {
    projectId: liveProjectId,
    name: "Live Smoke",
    width: 420,
    height: 260,
  })) as { frameId: string } | null;
  if (liveFrame) {
    await call("add_node", {
      type: "card",
      projectId: liveProjectId,
      parentId: liveFrame.frameId,
      name: "Glass Card",
      x: 32,
      y: 32,
      width: 356,
      height: 196,
      cornerRadius: 28,
      fills: [
        {
          type: "linear-gradient",
          angle: 120,
          stops: [
            { color: "rgba(255,255,255,0.85)", position: 0 },
            { color: "rgba(167,139,250,0.55)", position: 1 },
          ],
        },
      ],
      effects: [
        { type: "drop-shadow", blur: 40, y: 18, color: "rgba(80,60,180,0.35)" },
        { type: "inner-shadow", blur: 6, y: 1, color: "rgba(255,255,255,0.6)" },
        { type: "background-blur", blur: 18 },
      ],
    });
    await call("export_frame", { projectId: liveProjectId, frameId: liveFrame.frameId, format: "png", scale: 2 });
  }
}

/* ------------------------------------------------------------------ */
/* Projekt-/Seiten-Tools (#66) an einem Wegwerf-Projekt                */
/* ------------------------------------------------------------------ */
const temp = (await call("create_project", { name: "Smoke Temp" })) as { projectId: string };
await call("rename_project", { projectId: temp.projectId, name: "Smoke Temp Renamed" });
const tempCopy = (await call("duplicate_project", { projectId: temp.projectId })) as { projectId: string };
const tempPage = (await call("add_page", { projectId: temp.projectId, name: "Smoke Seite" })) as { pageId: string };

// list_pages (#137)
const pagesResult = (await call("list_pages", { projectId: temp.projectId })) as { pages: Array<{ pageId: string }> } | null;
if (!pagesResult || !Array.isArray(pagesResult.pages) || pagesResult.pages.length < 2) {
  throw new Error("list_pages hat nicht mindestens 2 Seiten geliefert");
}

// Node-Tools: Frame anlegen, umbenennen, duplizieren, anordnen, verschieben (#145/#171/#163/#147)
const tempFrame = (await call("create_frame", { projectId: temp.projectId, name: "Temp Frame" })) as { frameId: string } | null;
if (!tempFrame) throw new Error("create_frame im Temp-Projekt fehlgeschlagen");
await call("rename_node", { projectId: temp.projectId, nodeId: tempFrame.frameId, name: "Temp Frame Renamed" });
const dupNode = (await call("duplicate_node", { projectId: temp.projectId, nodeId: tempFrame.frameId })) as { nodeId: string } | null;
if (!dupNode?.nodeId || dupNode.nodeId === tempFrame.frameId) throw new Error("duplicate_node hat keine neue ID geliefert");
await call("reorder_node", { projectId: temp.projectId, nodeId: tempFrame.frameId, position: "front" });
await call("reorder_node", { projectId: temp.projectId, nodeId: tempFrame.frameId, position: "back" });
await call("move_node", { projectId: temp.projectId, nodeId: dupNode.nodeId, index: 0 });

// convert_to_frame (#157): zwei Nodes in einen neuen Frame wrappen
const rectA = (await call("add_node", {
  type: "rectangle",
  projectId: temp.projectId,
  parentId: tempFrame.frameId,
  name: "Wrap A",
  x: 10,
  y: 10,
  width: 50,
  height: 50,
})) as { nodeId: string } | null;
const rectB = (await call("add_node", {
  type: "rectangle",
  projectId: temp.projectId,
  parentId: tempFrame.frameId,
  name: "Wrap B",
  x: 100,
  y: 100,
  width: 50,
  height: 50,
})) as { nodeId: string } | null;
if (!rectA?.nodeId || !rectB?.nodeId) throw new Error("Wrap-Test-Nodes konnten nicht angelegt werden");
const wrapped = (await call("convert_to_frame", {
  projectId: temp.projectId,
  nodeIds: [rectA.nodeId, rectB.nodeId],
  name: "Wrapped Frame",
})) as { frameId: string } | null;
if (!wrapped?.frameId || wrapped.frameId === rectA.nodeId) {
  throw new Error("convert_to_frame hat keine neue Frame-ID geliefert");
}
const afterWrap = (await call("get_document", { projectId: temp.projectId })) as {
  document: { pages: Array<{ children: unknown[] }> };
} | null;
function findDeep(nodes: unknown[], id: string): { type?: string; children?: Array<{ id: string }> } | null {
  for (const node of nodes as Array<Record<string, unknown>>) {
    if (node.id === id) return node as { type?: string; children?: Array<{ id: string }> };
    const kids = node.children as unknown[] | undefined;
    if (Array.isArray(kids)) {
      const hit = findDeep(kids, id);
      if (hit) return hit;
    }
  }
  return null;
}
const wrappedFrame = afterWrap
  ? afterWrap.document.pages.map((p) => findDeep(p.children, wrapped.frameId)).find(Boolean)
  : null;
if (!wrappedFrame || wrappedFrame.type !== "frame") throw new Error("Gewrappter Frame im Dokument nicht gefunden");
const wrappedChildIds = (wrappedFrame.children ?? []).map((c: { id: string }) => c.id);
if (!wrappedChildIds.includes(rectA.nodeId) || !wrappedChildIds.includes(rectB.nodeId)) {
  throw new Error("convert_to_frame hat die Nodes nicht in den Frame gewrappt");
}
console.log(`convert_to_frame OK: Frame ${wrapped.frameId} enthält ${wrappedChildIds.length} Nodes`);

// Seite duplizieren (#140) und wieder löschen
const dupPage = (await call("duplicate_page", { projectId: temp.projectId, pageId: tempPage.pageId })) as { pageId: string } | null;
if (!dupPage?.pageId || dupPage.pageId === tempPage.pageId) throw new Error("duplicate_page hat keine neue Seiten-ID geliefert");
await call("delete_page", { projectId: temp.projectId, pageId: dupPage.pageId });

await call("rename_page", { projectId: temp.projectId, pageId: tempPage.pageId, name: "Umbenannte Seite" });
await call("delete_page", { projectId: temp.projectId, pageId: tempPage.pageId });
await call("delete_project", { projectId: tempCopy.projectId });
await call("delete_project", { projectId: temp.projectId });

// import_project (#152): bestehendes Dokument als JSON importieren → neue ID
const sourceDoc = (await call("get_document", { projectId })) as { document: { id: string } } | null;
if (sourceDoc?.document) {
  const imported = (await call("import_project", { document: sourceDoc.document })) as { projectId: string } | null;
  if (!imported?.projectId || imported.projectId === projectId) {
    throw new Error("import_project hat keine neue Projekt-ID geliefert");
  }
  await call("delete_project", { projectId: imported.projectId });
}

/* ------------------------------------------------------------------ */
/* Negativfälle (#57): Fehler müssen als lesbares isError-Ergebnis     */
/* zurückkommen – keine Exceptions/Stacks, keine stillen Erfolge.     */
/* ------------------------------------------------------------------ */
async function expectError(name: string, args: Record<string, unknown>): Promise<void> {
  const result = await client.callTool({ name, arguments: args });
  const first = Array.isArray(result.content) ? result.content[0] : undefined;
  const text = first && "text" in first ? first.text : "";
  if (!result.isError) throw new Error(`[negativ] ${name} hätte fehlschlagen müssen, kam aber erfolgreich zurück`);
  if (!text.trim() || /^\s*at\s/m.test(text) || text.includes("node_modules")) {
    throw new Error(`[negativ] ${name}: Fehlermeldung nicht lesbar: ${text.slice(0, 200)}`);
  }
  console.log(`\n[${name}] erwarteter Fehler OK: ${text.split("\n")[0].slice(0, 140)}`);
}

await expectError("get_document", { projectId: "gibt-es-nicht-123" });
await expectError("export_frame", { projectId, frameId: "frame-gibt-es-nicht", format: "svg" });
await expectError("update_node", { projectId, nodeId: "node-gibt-es-nicht", patch: { x: 1 } });
await expectError("delete_node", { projectId, nodeId: "node-gibt-es-nicht" });
await expectError("open_project", { projectId: "gibt-es-nicht-123" });
await expectError("convert_to_frame", { projectId, nodeIds: ["node-gibt-es-nicht"] });

await client.close();
console.log("\nSmoke-Test abgeschlossen.");
