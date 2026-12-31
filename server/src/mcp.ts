/**
 * OpenFrame MCP-Server
 *
 * Startet als stdio-MCP-Server und verbindet sich per WebSocket mit dem
 * lokalen OpenFrame-Server. Ist das Frontend geöffnet, werden Änderungen
 * live auf dem Canvas sichtbar; sonst werden sie direkt in die
 * .openframe.json geschrieben.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import WebSocket from "ws";
import path from "node:path";
import { promises as fs } from "node:fs";
import { spawn } from "node:child_process";
import { APP_VERSION } from "./version.js";
import {
  cloneNode,
  contrastingTextColor,
  countNodes,
  createFrame,
  createId,
  createPage,
  findNode,
  findPageContaining,
  findParent,
  getActivePage,
  nodeFromInput,
  normalizeEffect,
  normalizePaint,
  normalizeStroke,
  type AgentRequest,
  type NodeInput,
  type OpenFrameDocument,
  type Page,
  type Paint,
  type SceneNode,
} from "@openframe/shared";

const SERVER_URL = (process.env.OPENFRAME_URL ?? "http://127.0.0.1:4321").replace(/\/$/, "");
const UI_URL = (process.env.OPENFRAME_UI_URL ?? "http://localhost:5173").replace(/\/$/, "");
/** Wurzel des OpenFrame-Checkouts – unabhängig vom aktuellen Arbeitsordner. */
const OPENFRAME_ROOT = path.resolve(import.meta.dirname, "../..");

/* ------------------------------------------------------------------ */
/* Lokale Dienste sicherstellen (Auto-Start)                            */
/* ------------------------------------------------------------------ */

async function probe(url: string, timeoutMs = 1500): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    return response.ok;
  } catch {
    return false;
  }
}

/** "up" = OpenFrame antwortet, "foreign" = Port belegt durch etwas anderes, "down" = nichts da. */
async function probeServer(): Promise<"up" | "foreign" | "down"> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const response = await fetch(`${SERVER_URL}/api/health`, { signal: controller.signal });
    clearTimeout(timer);
    if (!response.ok) return "foreign";
    const body = (await response.json().catch(() => null)) as { name?: string } | null;
    return body?.name === "OpenFrame" ? "up" : "foreign";
  } catch {
    return "down";
  }
}

async function waitFor(check: () => Promise<boolean>, timeoutMs: number): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await check()) return true;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

function startDetached(script: string, label: string): void {
  try {
    const child = spawn("npm", ["run", script], {
      cwd: OPENFRAME_ROOT,
      detached: true,
      stdio: "ignore",
      shell: true,
      windowsHide: true,
    });
    child.unref();
    console.error(`[openframe-mcp] ${label} automatisch gestartet (npm run ${script}).`);
  } catch (error) {
    console.error(`[openframe-mcp] ${label} konnte nicht gestartet werden:`, error);
  }
}

let ensuringBackend: Promise<void> | null = null;

/**
 * Stellt sicher, dass Server (4321) und UI (5173) laufen.
 * Startet fehlende Dienste detached im Hintergrund und wartet auf Bereitschaft.
 */
function ensureBackend(): Promise<void> {
  if (ensuringBackend) return ensuringBackend;
  ensuringBackend = (async () => {
    const healthUrl = `${SERVER_URL}/api/health`;
    const serverState = await probeServer();
    if (serverState === "foreign") {
      throw new Error(
        `Port von ${SERVER_URL} ist belegt, antwortet aber nicht als OpenFrame-Server (/api/health). Bitte den anderen Prozess beenden oder OPENFRAME_URL auf einen freien Port zeigen lassen. Es wurde kein zweiter Server gestartet.`,
      );
    }
    const serverUp = serverState === "up";
    const uiUp = await probe(UI_URL);

    // Desktop-App: kein npm-Autostart – die App selbst muss laufen.
    if (process.env.OPENFRAME_DESKTOP === "1" && !serverUp) {
      throw new Error(
        `OpenFrame-Server läuft nicht unter ${SERVER_URL}. Bitte die OpenFrame-Desktop-App öffnen (sie startet den Server automatisch) und es erneut versuchen.`,
      );
    }

    if (!serverUp) startDetached("dev:server", "OpenFrame-Server");
    if (!uiUp) startDetached("dev:app", "OpenFrame-UI");

    if (!serverUp && !(await waitFor(() => probe(healthUrl), 45_000))) {
      throw new Error(
        `OpenFrame-Server konnte unter ${SERVER_URL} nicht gestartet werden. Bitte manuell starten: npm run dev (im Ordner ${OPENFRAME_ROOT}).`,
      );
    }
    if (!uiUp) {
      // UI ist für den Link nötig, darf aber etwas länger brauchen.
      await waitFor(() => probe(UI_URL), 30_000);
    }
  })().finally(() => {
    ensuringBackend = null;
  });
  return ensuringBackend;
}

/* ------------------------------------------------------------------ */
/* WebSocket-Bridge zum OpenFrame-Server                                */
/* ------------------------------------------------------------------ */

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

class Bridge {
  private ws: WebSocket | null = null;
  private connecting: Promise<WebSocket> | null = null;
  private pending = new Map<string, PendingRequest>();
  private seq = 0;
  private helloName: string | null = null;

  private connect(): Promise<WebSocket> {
    if (this.ws?.readyState === WebSocket.OPEN) return Promise.resolve(this.ws);
    if (this.connecting) return this.connecting;

    this.connecting = (async () => {
      await ensureBackend();
      return new Promise<WebSocket>((resolve, reject) => {
        const hubToken = (process.env.OPENFRAME_HUB_TOKEN ?? "").trim();
        const url = `${SERVER_URL.replace(/^http/, "ws")}/ws?role=agent&name=${encodeURIComponent(agentDisplayName())}${hubToken ? `&token=${encodeURIComponent(hubToken)}` : ""}`;
        const ws = new WebSocket(url);
        const timer = setTimeout(() => {
          ws.terminate();
          reject(new Error(`OpenFrame-Server nicht erreichbar unter ${SERVER_URL}.`));
        }, 10_000);

        ws.once("open", () => {
          clearTimeout(timer);
          this.ws = ws;
          resolve(ws);
        });
        ws.once("error", (error) => {
          clearTimeout(timer);
          this.ws = null;
          reject(new Error(`Verbindung zum OpenFrame-Server fehlgeschlagen (${SERVER_URL}): ${error.message}`));
        });
        ws.on("message", (data) => this.handleMessage(data.toString()));
        ws.on("close", () => {
          this.ws = null;
          for (const [id, pending] of this.pending) {
            clearTimeout(pending.timer);
            pending.reject(new Error("Verbindung zum OpenFrame-Server verloren."));
            this.pending.delete(id);
          }
        });
      });
    })().finally(() => {
      this.connecting = null;
    });

    return this.connecting;
  }

  private handleMessage(raw: string): void {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    if (message.type !== "response") return;
    const id = String(message.id ?? "");
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    clearTimeout(pending.timer);
    if (message.ok) pending.resolve(message.result);
    else pending.reject(new Error(String(message.error ?? "Unbekannter Fehler")));
  }

  async request(request: AgentRequest, timeoutMs = 30_000): Promise<unknown> {
    const ws = await this.connect();
    // Namen aktuell halten (MCP-Clientname steht evtl. erst nach der ersten Verbindung fest).
    const name = agentDisplayName();
    if (name !== this.helloName) {
      this.helloName = name;
      ws.send(JSON.stringify({ type: "hello", agentName: name }));
    }
    const id = `mcp_${++this.seq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("Zeitüberschreitung: OpenFrame hat nicht geantwortet."));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ type: "request", id, request }));
    });
  }

  async close(): Promise<void> {
    this.ws?.close();
    this.ws = null;
  }
}

const bridge = new Bridge();

/** Anzeigename dieses Agenten (Env > MCP-Client-Name > Fallback). Wird im Connect-Panel gezeigt. */
let mcpClientName: string | null = null;
function agentDisplayName(): string {
  return (
    (process.env.OPENFRAME_AGENT_NAME ?? "").trim() ||
    mcpClientName ||
    "MCP Agent"
  );
}

/* ------------------------------------------------------------------ */
/* Projekt-Kontext                                                     */
/* ------------------------------------------------------------------ */

let activeProjectId: string | null = process.env.OPENFRAME_PROJECT_ID ?? null;

async function resolveProject(explicit?: string): Promise<string> {
  if (explicit) {
    activeProjectId = explicit;
    return explicit;
  }
  if (activeProjectId) return activeProjectId;

  const { projects } = (await bridge.request({ kind: "list_projects" })) as {
    projects: Array<{ id: string }>;
  };
  if (projects.length) {
    activeProjectId = projects[0]!.id;
    return activeProjectId;
  }

  // Immer ein echtes Projekt anlegen, statt fehlzuschlagen.
  const { project } = (await bridge.request({ kind: "create_project", name: "OpenFrame Design" })) as {
    project: { id: string };
  };
  activeProjectId = project.id;
  return activeProjectId;
}

/** Direkt anklickbarer Browser-Link für ein Projekt. */
function projectUrl(projectId: string): string {
  return `${UI_URL}/?project=${encodeURIComponent(projectId)}`;
}

const linkHint = ` Gib dem Nutzer am Ende immer den zurückgegebenen OpenFrame-Link (${UI_URL}/?project=...) aus, damit er das Projekt direkt mit einem Klick im Browser öffnen kann.`;

/* ------------------------------------------------------------------ */
/* Schema-Bausteine                                                    */
/* ------------------------------------------------------------------ */

const projectIdSchema = z
  .string()
  .optional()
  .describe("Projekt-ID. Ohne Angabe wird das aktive bzw. zuletzt geänderte Projekt genutzt.");

const paintInput = z.object({
  type: z.enum(["solid", "linear-gradient", "radial-gradient"]).optional(),
  color: z.string().optional().describe("z.B. #8b7cf6 oder rgba(139,124,246,0.4)"),
  opacity: z.number().min(0).max(1).optional(),
  angle: z.number().optional().describe("Verlaufswinkel in Grad (nur linear), 90 = links nach rechts"),
  stops: z
    .array(
      z.object({
        color: z.string(),
        position: z.number().min(0).max(1).optional(),
        offset: z.number().min(0).max(1).optional(),
      }),
    )
    .optional(),
  cx: z.number().optional(),
  cy: z.number().optional(),
  radius: z.number().optional(),
});

const paintSchema = z.union([z.string(), paintInput]);

const strokeInput = z.union([
  paintSchema,
  z.object({
    color: z.string().optional(),
    paint: paintInput.optional(),
    width: z.number().optional(),
    align: z.enum(["inside", "center", "outside"]).optional(),
    visible: z.boolean().optional(),
  }),
]);

const effectInput = z.object({
  type: z.enum(["drop-shadow", "inner-shadow", "layer-blur", "background-blur"]),
  color: z.string().optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  blur: z.number().optional(),
  visible: z.boolean().optional(),
});

const textInput = z.union([
  z.string(),
  z.object({
    content: z.string().optional(),
    fontFamily: z.string().optional(),
    fontSize: z.number().optional(),
    fontWeight: z.number().optional(),
    lineHeight: z.number().optional(),
    letterSpacing: z.number().optional(),
    align: z.enum(["left", "center", "right"]).optional(),
    verticalAlign: z.enum(["top", "middle", "bottom"]).optional(),
    color: z.string().optional(),
  }),
]);

const cornerInput = z.union([
  z.number(),
  z.object({
    topLeft: z.number().optional(),
    topRight: z.number().optional(),
    bottomRight: z.number().optional(),
    bottomLeft: z.number().optional(),
  }),
]);

const nodeModelHint =
  "Node-Felder: x,y,width,height,rotation,opacity,fills[],strokes[],cornerRadius,effects[],text,svg,children. Positionen sind relativ zum Eltern-Frame.";

/** Fills des nächsten gefüllten Vorfahren – für kontrastreiche Text-Standardfarbe. */
function backgroundFillsFor(nodes: SceneNode[], id: string | undefined): Paint[] {
  if (!id) return [];
  const trail: SceneNode[] = [];
  const walk = (list: SceneNode[], ancestors: SceneNode[]): boolean => {
    for (const node of list) {
      const next = [...ancestors, node];
      if (node.id === id) {
        trail.push(...next);
        return true;
      }
      if (node.children && walk(node.children, next)) return true;
    }
    return false;
  };
  walk(nodes, []);
  for (let i = trail.length - 1; i >= 0; i--) {
    const fills = trail[i]!.fills;
    if (fills.length) return fills;
  }
  return [];
}

/* ------------------------------------------------------------------ */
/* Ergebnis-Helfer                                                     */
/* ------------------------------------------------------------------ */

function textResult(value: unknown) {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  const url =
    value && typeof value === "object" && typeof (value as { projectUrl?: unknown }).projectUrl === "string"
      ? (value as { projectUrl: string }).projectUrl
      : null;
  const content: Array<{ type: "text"; text: string }> = [{ type: "text", text }];
  if (url) content.push({ type: "text", text: `Direkt in OpenFrame öffnen: ${url}` });
  return { content };
}

function errorResult(error: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: `Fehler: ${error instanceof Error ? error.message : String(error)}`,
      },
    ],
    isError: true,
  };
}

async function run(fn: () => Promise<unknown>) {
  try {
    return textResult(await fn());
  } catch (error) {
    return errorResult(error);
  }
}

function normalizePatch(patch: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...patch };
  if (Array.isArray(next.fills)) next.fills = next.fills.map((p) => normalizePaint(p));
  if (Array.isArray(next.strokes)) next.strokes = next.strokes.map((s) => normalizeStroke(s));
  if (Array.isArray(next.effects)) {
    next.effects = next.effects.map((e) => normalizeEffect(e)).filter((e) => e !== null);
  }
  if (typeof next.text === "string") next.text = { content: next.text };
  if (typeof next.fill === "string" || (next.fill && typeof next.fill === "object")) {
    next.fills = [normalizePaint(next.fill)];
    delete next.fill;
  }
  return next;
}

/* ------------------------------------------------------------------ */
/* MCP-Server                                                          */
/* ------------------------------------------------------------------ */

const server = new McpServer(
  { name: "openframe", version: APP_VERSION },
  {
    instructions:
      "OpenFrame ist ein lokales Design- und Prototyping-Tool. Üblicher Ablauf: list_projects oder create_project, dann get_document, dann create_frame und add_node (oder add_image für Bilder) für Inhalte, schließlich export_frame für SVG/PNG. Das Frontend (npm run dev) sollte geöffnet sein, damit Änderungen live erscheinen und PNG exportiert werden kann. " +
      nodeModelHint,
  },
);

server.registerTool(
  "list_projects",
  {
    title: "Projekte auflisten",
    description: "Listet alle lokalen OpenFrame-Projekte (.openframe.json) mit ID, Name und Änderungsdatum.",
    inputSchema: {},
  },
  async () =>
    run(async () => {
      const { projects } = (await bridge.request({ kind: "list_projects" })) as {
        projects: Array<{ id: string; name: string; updatedAt: string; nodeCount?: number }>;
      };
      if (!activeProjectId && projects[0]) activeProjectId = projects[0].id;
      return { activeProjectId, projects };
    }),
);

server.registerTool(
  "create_project",
  {
    title: "Projekt erstellen",
    description: "Erstellt ein neues lokales OpenFrame-Projekt und aktiviert es." + linkHint,
    inputSchema: { name: z.string().describe("Projektname, z.B. 'Landing Page'") },
  },
  async (args) =>
    run(async () => {
      const { project } = (await bridge.request({ kind: "create_project", name: args.name })) as {
        project: OpenFrameDocument;
      };
      activeProjectId = project.id;
      return { projectId: project.id, name: project.name, createdAt: project.createdAt, projectUrl: projectUrl(project.id) };
    }),
);

server.registerTool(
  "open_project",
  {
    title: "Projekt öffnen",
    description: "Wählt ein bestehendes Projekt als aktives Projekt für die folgenden Tool-Aufrufe." + linkHint,
    inputSchema: { projectId: z.string() },
  },
  async (args) =>
    run(async () => {
      const { project } = (await bridge.request({ kind: "open_project", projectId: args.projectId })) as {
        project: { id: string; name: string; updatedAt: string };
      };
      activeProjectId = project.id;
      return { ...project, active: true, projectUrl: projectUrl(project.id) };
    }),
);

server.registerTool(
  "get_document",
  {
    title: "Dokument lesen",
    description:
      "Liefert das komplette Szenengraph-Dokument (Seiten und Nodes) des aktiven Projekts als JSON. Vor Änderungen aufrufen, um bestehende Node-IDs zu kennen.",
    inputSchema: { projectId: projectIdSchema },
  },
  async (args) =>
    run(async () => {
      const projectId = await resolveProject(args.projectId);
      const { document } = (await bridge.request({ kind: "get_document", projectId })) as {
        document: OpenFrameDocument;
      };
      return { projectId, projectUrl: projectUrl(projectId), document };
    }),
);

server.registerTool(
  "create_frame",
  {
    title: "Frame erstellen",
    description:
      "Erstellt einen Frame (Artboard) auf der aktiven Seite. Ohne x/y wird er unter vorhandenen Inhalten platziert." +
      linkHint,
    inputSchema: {
      projectId: projectIdSchema,
      name: z.string().optional(),
      width: z.number().positive().optional().describe("Standard 1200"),
      height: z.number().positive().optional().describe("Standard 800"),
      x: z.number().optional(),
      y: z.number().optional(),
      fill: paintSchema.optional().describe("Hintergrund, Standard #ffffff"),
    },
  },
  async (args) =>
    run(async () => {
      const projectId = await resolveProject(args.projectId);
      const { document } = (await bridge.request({ kind: "get_document", projectId })) as {
        document: OpenFrameDocument;
      };
      const page = getActivePage(document);
      const frameCount = page.children.filter((n) => n.type === "frame").length;
      const maxBottom = page.children.reduce((max, n) => Math.max(max, n.y + n.height), 0);
      const frame = createFrame({
        name: args.name ?? `Frame ${frameCount + 1}`,
        x: args.x ?? 0,
        y: args.y ?? (page.children.length ? maxBottom + 80 : 0),
        width: args.width ?? 1200,
        height: args.height ?? 800,
        fills: args.fill ? [normalizePaint(args.fill)] : [{ type: "solid", color: "#ffffff" }],
      });
      await bridge.request({
        kind: "apply_ops",
        projectId,
        ops: [{ op: "add_node", node: frame, parentId: null }],
      });
      return {
        projectId,
        frameId: frame.id,
        name: frame.name,
        x: frame.x,
        y: frame.y,
        width: frame.width,
        height: frame.height,
        projectUrl: projectUrl(projectId),
      };
    }),
);

server.registerTool(
  "add_node",
  {
    title: "Node hinzufügen",
    description:
      "Fügt eine Node hinzu: frame, rectangle, ellipse, text, vector, group oder card (Karte mit Radius + Schatten). " +
      "Fills akzeptieren Farbstrings, Verlaufs-Objekte oder Effekt-Arrays. " +
      nodeModelHint +
      linkHint,
    inputSchema: {
      type: z.enum(["frame", "rectangle", "ellipse", "text", "vector", "group", "card"]),
      projectId: projectIdSchema,
      parentId: z.string().optional().describe("ID des Eltern-Frames. Ohne Angabe auf Seitenebene."),
      name: z.string().optional(),
      x: z.number().optional(),
      y: z.number().optional(),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
      rotation: z.number().optional(),
      opacity: z.number().min(0).max(1).optional(),
      fill: paintSchema.optional(),
      fills: z.array(paintSchema).optional(),
      stroke: strokeInput.optional(),
      strokes: z.array(strokeInput).optional(),
      cornerRadius: cornerInput.optional(),
      effects: z.array(effectInput).optional(),
      text: textInput.optional(),
      svg: z.string().optional().describe("SVG-Markup für type=vector"),
    },
  },
  async (args) =>
    run(async () => {
      const projectId = await resolveProject(args.projectId);
      const { projectId: _p, parentId, ...rest } = args;
      const node = nodeFromInput(rest as NodeInput);

      // Ohne explizite Farbe: Textfarbe passend zum Hintergrund des Eltern-Frames wählen.
      const textColorGiven =
        args.fill !== undefined ||
        args.fills !== undefined ||
        (typeof args.text === "object" && args.text !== null && (args.text as { color?: string }).color !== undefined);
      if (node.type === "text" && !textColorGiven) {
        const { document } = (await bridge.request({ kind: "get_document", projectId })) as {
          document: OpenFrameDocument;
        };
        const page = getActivePage(document);
        node.fills = [
          { type: "solid", color: contrastingTextColor(backgroundFillsFor(page.children, parentId), "#F5F5F7") },
        ];
      }

      await bridge.request({
        kind: "apply_ops",
        projectId,
        ops: [{ op: "add_node", node, parentId: parentId ?? null }],
      });
      return {
        projectId,
        nodeId: node.id,
        type: node.type,
        name: node.name,
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
        projectUrl: projectUrl(projectId),
      };
    }),
);

server.registerTool(
  "add_image",
  {
    title: "Bild hinzufügen",
    description:
      "Fügt ein Bild (Screenshot, Logo, Freisteller) als image-Node hinzu. src akzeptiert einen lokalen Dateipfad, eine Data-URL oder Base64. " +
      "Die Datei wird unter ./projects/assets gespeichert und im Dokument referenziert." +
      linkHint,
    inputSchema: {
      projectId: projectIdSchema,
      parentId: z.string().optional().describe("ID des Eltern-Frames. Ohne Angabe auf Seitenebene."),
      src: z.string().describe("Lokaler Dateipfad, Data-URL (data:image/png;base64,...) oder Base64"),
      name: z.string().optional(),
      x: z.number().optional(),
      y: z.number().optional(),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
      fit: z.enum(["fill", "contain", "cover"]).optional(),
      cornerRadius: cornerInput.optional(),
      effects: z.array(effectInput).optional(),
      opacity: z.number().min(0).max(1).optional(),
    },
  },
  async (args) =>
    run(async () => {
      const projectId = await resolveProject(args.projectId);
      await ensureBackend();

      let buffer: Buffer;
      let filename = args.name ? `${args.name}.png` : "image.png";

      if (/^https?:\/\//i.test(args.src) || args.src.startsWith("/api/assets/")) {
        const node = nodeFromInput({
          type: "image",
          name: args.name ?? "Bild",
          x: args.x ?? 0,
          y: args.y ?? 0,
          width: args.width ?? 320,
          height: args.height ?? 200,
          fit: args.fit ?? "cover",
          cornerRadius: args.cornerRadius,
          effects: args.effects,
          opacity: args.opacity,
          image: { src: args.src, fit: args.fit ?? "cover" },
        });
        await bridge.request({ kind: "apply_ops", projectId, ops: [{ op: "add_node", node, parentId: args.parentId ?? null }] });
        return { projectId, nodeId: node.id, src: args.src, projectUrl: projectUrl(projectId) };
      }

      if (args.src.startsWith("data:")) {
        const match = /^data:([^;,]+)(;base64)?,([\s\S]*)$/.exec(args.src);
        if (!match) throw new Error("Ungültige Data-URL");
        const mime = match[1]!;
        const payload = match[3]!;
        buffer = match[2] ? Buffer.from(payload, "base64") : Buffer.from(decodeURIComponent(payload), "utf8");
        const ext = (mime.split("/")[1] ?? "png").split("+")[0];
        filename = `${args.name ?? "image"}.${ext}`;
      } else if (/^[A-Za-z0-9+/=\s]+$/.test(args.src) && args.src.length > 64 && !path.isAbsolute(args.src)) {
        buffer = Buffer.from(args.src, "base64");
      } else {
        const resolved = path.resolve(args.src);
        buffer = await fs.readFile(resolved);
        if (!args.name) filename = path.basename(resolved);
      }

      // Upload-Timeout, damit ein hängender Server den MCP-Call nicht ewig blockiert (#70).
      const uploadController = new AbortController();
      const uploadTimer = setTimeout(() => uploadController.abort(), 20_000);
      let response: Response;
      try {
        response = await fetch(`${SERVER_URL}/api/assets`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ filename, data: buffer.toString("base64") }),
          signal: uploadController.signal,
        });
      } finally {
        clearTimeout(uploadTimer);
      }
      if (!response.ok) {
        throw new Error(`Asset-Upload fehlgeschlagen (${response.status}): ${await response.text()}`);
      }
      const asset = (await response.json()) as { url: string; file: string };

      const node = nodeFromInput({
        type: "image",
        name: args.name ?? "Bild",
        x: args.x ?? 0,
        y: args.y ?? 0,
        width: args.width ?? 320,
        height: args.height ?? 200,
        fit: args.fit ?? "cover",
        cornerRadius: args.cornerRadius,
        effects: args.effects,
        opacity: args.opacity,
        image: { src: asset.url, fit: args.fit ?? "cover" },
      });
      await bridge.request({ kind: "apply_ops", projectId, ops: [{ op: "add_node", node, parentId: args.parentId ?? null }] });

      return {
        projectId,
        nodeId: node.id,
        asset: asset.file,
        src: asset.url,
        projectUrl: projectUrl(projectId),
      };
    }),
);

server.registerTool(
  "update_node",
  {
    title: "Node aktualisieren",
    description:
      "Ändert Eigenschaften einer Node per Teil-Update, z.B. { x: 40, fills: ['#22d3ee'], cornerRadius: 16, effects: [{ type: 'drop-shadow', blur: 32 }], text: { fontSize: 24 } }.",
    inputSchema: {
      projectId: projectIdSchema,
      nodeId: z.string(),
      patch: z
        .record(z.string(), z.unknown())
        .describe("Node-Teil-Update. Verschachtelte Objekte (text, cornerRadius) werden gemerged, Arrays ersetzt."),
    },
  },
  async (args) =>
    run(async () => {
      const projectId = await resolveProject(args.projectId);
      const patch = normalizePatch(args.patch);
      await bridge.request({
        kind: "apply_ops",
        projectId,
        ops: [{ op: "update_node", nodeId: args.nodeId, patch }],
      });
      return { projectId, nodeId: args.nodeId, updated: Object.keys(patch) };
    }),
);

server.registerTool(
  "delete_node",
  {
    title: "Node löschen",
    description: "Löscht eine Node inklusive aller Kinder.",
    inputSchema: { projectId: projectIdSchema, nodeId: z.string() },
  },
  async (args) =>
    run(async () => {
      const projectId = await resolveProject(args.projectId);
      await bridge.request({
        kind: "apply_ops",
        projectId,
        ops: [{ op: "delete_node", nodeId: args.nodeId }],
      });
      return { projectId, deleted: args.nodeId };
    }),
);

server.registerTool(
  "add_page",
  {
    title: "Seite hinzufügen",
    description: "Legt eine neue Seite im aktiven Projekt an und aktiviert sie.",
    inputSchema: { projectId: projectIdSchema, name: z.string().optional() },
  },
  async (args) =>
    run(async () => {
      const projectId = await resolveProject(args.projectId);
      const page = createPage(args.name ?? "Neue Seite");
      await bridge.request({
        kind: "apply_ops",
        projectId,
        ops: [{ op: "add_page", page, setActive: true }],
      });
      return { projectId, pageId: page.id, name: page.name, projectUrl: projectUrl(projectId) };
    }),
);

server.registerTool(
  "rename_project",
  {
    title: "Projekt umbenennen",
    description: "Benennt ein bestehendes Projekt um (entspricht PATCH /api/projects/:id).",
    inputSchema: { projectId: z.string(), name: z.string().min(1) },
  },
  async (args) =>
    run(async () => {
      const { project } = (await bridge.request({ kind: "rename_project", projectId: args.projectId, name: args.name })) as {
        project: { id: string; name: string };
      };
      if (activeProjectId === args.projectId) activeProjectId = project.id;
      return { projectId: project.id, name: project.name, projectUrl: projectUrl(project.id) };
    }),
);

server.registerTool(
  "duplicate_project",
  {
    title: "Projekt duplizieren",
    description: "Dupliziert ein Projekt (inkl. aller Seiten/Nodes) unter neuem Namen." + linkHint,
    inputSchema: { projectId: z.string(), name: z.string().optional() },
  },
  async (args) =>
    run(async () => {
      const { project } = (await bridge.request({ kind: "duplicate_project", projectId: args.projectId, name: args.name })) as {
        project: OpenFrameDocument;
      };
      return { projectId: project.id, name: project.name, createdAt: project.createdAt, projectUrl: projectUrl(project.id) };
    }),
);

server.registerTool(
  "delete_project",
  {
    title: "Projekt löschen (Papierkorb)",
    description:
      "DESTRUKTIV: Verschiebt ein Projekt in den Papierkorb (projects/.trash/, 30 Tage Aufbewahrung) – aus dem Editor heraus wiederherstellbar, nicht sofort endgültig gelöscht (#54).",
    inputSchema: { projectId: z.string() },
  },
  async (args) =>
    run(async () => {
      await bridge.request({ kind: "delete_project", projectId: args.projectId });
      if (activeProjectId === args.projectId) activeProjectId = null;
      return { deleted: args.projectId, trashed: true, note: "Im Papierkorb wiederherstellbar (Editor-Projektmenü), endgültige Löschung nach 30 Tagen." };
    }),
);

server.registerTool(
  "import_project",
  {
    title: "Projekt aus JSON importieren",
    description:
      "Importiert ein OpenFrame-Dokument (.openframe.json) – entweder aus einer lokalen Datei (path) oder als JSON-Objekt (document). " +
      "Der Import vergibt eine neue Projekt-ID und kennzeichnet Namens-Kollisionen mit „(importiert)“. Entspricht dem Projektmenü-Import bzw. POST /api/projects/import.",
    inputSchema: {
      path: z.string().optional().describe("Absoluter oder relativ zum Server-Prozess aufgelöster Pfad zu einer .openframe.json-Datei"),
      document: z.record(z.string(), z.unknown()).optional().describe("Bereits eingelesenes Dokument-Objekt (Alternative zu path)"),
    },
  },
  async (args) =>
    run(async () => {
      let doc: unknown = args.document;
      if (!doc && args.path) {
        const file = path.resolve(args.path);
        const raw = await fs.readFile(file, "utf8");
        doc = JSON.parse(raw);
      }
      if (!doc) throw new Error("Bitte entweder `path` (Datei) oder `document` (JSON-Objekt) angeben.");
      const response = await fetch(`${SERVER_URL}/api/projects/import`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(doc),
      });
      if (!response.ok) {
        throw new Error(`Import fehlgeschlagen (${response.status}): ${await response.text()}`);
      }
      const imported = (await response.json()) as OpenFrameDocument;
      activeProjectId = imported.id;
      return { projectId: imported.id, name: imported.name, createdAt: imported.createdAt, projectUrl: projectUrl(imported.id) };
    }),
);

server.registerTool(
  "rename_page",
  {
    title: "Seite umbenennen",
    description: "Benennt eine Seite eines Projekts um (update_page mit name).",
    inputSchema: { projectId: projectIdSchema, pageId: z.string(), name: z.string().min(1) },
  },
  async (args) =>
    run(async () => {
      const projectId = await resolveProject(args.projectId);
      await bridge.request({
        kind: "apply_ops",
        projectId,
        ops: [{ op: "update_page", pageId: args.pageId, patch: { name: args.name } }],
      });
      return { projectId, pageId: args.pageId, name: args.name, projectUrl: projectUrl(projectId) };
    }),
);

server.registerTool(
  "delete_page",
  {
    title: "Seite löschen",
    description: "Löscht eine Seite inklusive aller Nodes darauf. Die letzte Seite eines Projekts kann nicht gelöscht werden.",
    inputSchema: { projectId: projectIdSchema, pageId: z.string() },
  },
  async (args) =>
    run(async () => {
      const projectId = await resolveProject(args.projectId);
      await bridge.request({ kind: "apply_ops", projectId, ops: [{ op: "delete_page", pageId: args.pageId }] });
      return { projectId, deletedPageId: args.pageId, projectUrl: projectUrl(projectId) };
    }),
);

server.registerTool(
  "list_pages",
  {
    title: "Seiten auflisten",
    description: "Listet alle Seiten eines Projekts mit Seiten-ID, Name, Node-Anzahl und Aktiv-Status.",
    inputSchema: { projectId: projectIdSchema },
  },
  async (args) =>
    run(async () => {
      const projectId = await resolveProject(args.projectId);
      const { document } = (await bridge.request({ kind: "get_document", projectId })) as {
        document: OpenFrameDocument;
      };
      const pages = document.pages.map((page) => ({
        pageId: page.id,
        name: page.name,
        nodeCount: countNodes(page.children),
        active: page.id === document.activePageId,
      }));
      return { projectId, activePageId: document.activePageId, pages, projectUrl: projectUrl(projectId) };
    }),
);

server.registerTool(
  "rename_node",
  {
    title: "Node umbenennen",
    description: "Benennt eine einzelne Node um, ohne sie zu löschen oder neu anzulegen.",
    inputSchema: { projectId: projectIdSchema, nodeId: z.string(), name: z.string().min(1) },
  },
  async (args) =>
    run(async () => {
      const projectId = await resolveProject(args.projectId);
      await bridge.request({
        kind: "apply_ops",
        projectId,
        ops: [{ op: "update_node", nodeId: args.nodeId, patch: { name: args.name } }],
      });
      return { projectId, nodeId: args.nodeId, name: args.name, projectUrl: projectUrl(projectId) };
    }),
);

server.registerTool(
  "move_node",
  {
    title: "Node verschieben / umgruppieren",
    description:
      "Verschiebt eine Node an eine andere Position innerhalb ihres Parents oder in einen anderen Parent (auch seitenübergreifend). " +
      "parentId weglassen = nur Reihenfolge ändern; parentId=null = an die Seitenwurzel; index = Einfügeposition (ohne Angabe: ans Ende).",
    inputSchema: {
      projectId: projectIdSchema,
      nodeId: z.string(),
      parentId: z.string().nullable().optional(),
      index: z.number().int().min(0).optional(),
    },
  },
  async (args) =>
    run(async () => {
      const projectId = await resolveProject(args.projectId);
      await bridge.request({
        kind: "apply_ops",
        projectId,
        ops: [
          {
            op: "move_node",
            nodeId: args.nodeId,
            ...(args.parentId !== undefined ? { parentId: args.parentId } : {}),
            ...(args.index !== undefined ? { index: args.index } : {}),
          },
        ],
      });
      return { projectId, nodeId: args.nodeId, parentId: args.parentId ?? "unverändert", index: args.index ?? "Ende", projectUrl: projectUrl(projectId) };
    }),
);

server.registerTool(
  "reorder_node",
  {
    title: "Node in Stapelreihenfolge anordnen",
    description:
      "Bringt eine Node ganz nach vorne (front = oberste/letzte Position im Parent) oder ganz nach hinten (back = unterste/erste Position). " +
      "Für feinere Positionen move_node mit index nutzen.",
    inputSchema: {
      projectId: projectIdSchema,
      nodeId: z.string(),
      position: z.enum(["front", "back"]).describe("front = nach ganz vorne/oben, back = nach ganz hinten/unten"),
    },
  },
  async (args) =>
    run(async () => {
      const projectId = await resolveProject(args.projectId);
      const { document } = (await bridge.request({ kind: "get_document", projectId })) as {
        document: OpenFrameDocument;
      };
      const page = findPageContaining(document, args.nodeId);
      if (!page) throw new Error(`Node ${args.nodeId} nicht gefunden`);
      const parent = findParent(page.children, args.nodeId);
      const list = parent ? parent.children! : page.children;
      // front = Ende der Kinderliste (wird zuletzt/oben gerendert), back = Index 0.
      const index = args.position === "front" ? list.length : 0;
      await bridge.request({
        kind: "apply_ops",
        projectId,
        ops: [{ op: "move_node", nodeId: args.nodeId, index }],
      });
      return { projectId, nodeId: args.nodeId, position: args.position, index, projectUrl: projectUrl(projectId) };
    }),
);

server.registerTool(
  "duplicate_node",
  {
    title: "Node duplizieren",
    description:
      "Dupliziert eine Node inklusive aller Kinder mit neuen IDs. Das Duplikat liegt im selben Parent, um 24 px versetzt. " +
      "Funktioniert für Frames, Gruppen und einfache Nodes.",
    inputSchema: { projectId: projectIdSchema, nodeId: z.string() },
  },
  async (args) =>
    run(async () => {
      const projectId = await resolveProject(args.projectId);
      const { document } = (await bridge.request({ kind: "get_document", projectId })) as {
        document: OpenFrameDocument;
      };
      const page = findPageContaining(document, args.nodeId);
      if (!page) throw new Error(`Node ${args.nodeId} nicht gefunden`);
      const source = findNode(page.children, args.nodeId);
      if (!source) throw new Error(`Node ${args.nodeId} nicht gefunden`);
      const parent = findParent(page.children, args.nodeId);
      const copy = cloneNode(source, 24);
      await bridge.request({
        kind: "apply_ops",
        projectId,
        ops: [{ op: "add_node", node: copy, parentId: parent?.id ?? null, pageId: page.id }],
      });
      return {
        projectId,
        originalNodeId: args.nodeId,
        nodeId: copy.id,
        parentId: parent?.id ?? null,
        projectUrl: projectUrl(projectId),
      };
    }),
);

server.registerTool(
  "convert_to_frame",
  {
    title: "Auswahl in Frame umwandeln",
    description:
      "Wandelt die angegebenen Nodes in einen Frame um (#157): Eine Mehrfachauswahl wird in einen neuen Frame gewrappt " +
      "(Kinder werden relativ zum Frame positioniert), eine einzelne Gruppe wird direkt zum Frame. " +
      "Entspricht der Editor-Funktion Strg+Alt+G (convertSelectionToFrame). Gibt die ID des resultierenden Frames zurück.",
    inputSchema: {
      projectId: projectIdSchema,
      nodeIds: z
        .array(z.string())
        .min(1)
        .describe("IDs der umzuwandelnden Nodes (die aktuelle Auswahl). Verschachtelte Nachkommen werden automatisch als Teil ihrer Vorfahren behandelt."),
      name: z.string().optional().describe("Name des neuen Frames (Standard: „Frame“)."),
    },
  },
  async (args) =>
    run(async () => {
      const projectId = await resolveProject(args.projectId);
      // Für den Wrap-Fall vergeben wir die neue Frame-ID vorab, damit das
      // Ergebnis eindeutig adressierbar ist. Bei Einzel-Frame/Gruppe behält
      // die Op die bestehende ID – das lösen wir über das Ergebnisdokument auf.
      const newFrameId = createId("frame");
      const result = (await bridge.request({
        kind: "apply_ops",
        projectId,
        ops: [
          {
            op: "wrap_in_frame",
            nodeIds: args.nodeIds,
            frameId: newFrameId,
            ...(args.name ? { name: args.name } : {}),
          },
        ],
      })) as { document?: OpenFrameDocument };

      let frameId = newFrameId;
      const resultDoc = result?.document;
      if (resultDoc && !findNode(getActivePage(resultDoc).children, newFrameId)) {
        // Kein neuer Frame angelegt → Einzel-Frame/Gruppe: bestehende ID nutzen.
        const existing = args.nodeIds
          .map((id) => findNode(getActivePage(resultDoc).children, id))
          .find((node): node is SceneNode => !!node && node.type === "frame");
        if (existing) frameId = existing.id;
      }

      return { projectId, frameId, sourceNodeIds: args.nodeIds, projectUrl: projectUrl(projectId) };
    }),
);

server.registerTool(
  "duplicate_page",
  {
    title: "Seite duplizieren",
    description: "Dupliziert eine Seite inklusive aller Nodes mit neuen IDs und hängt „Kopie“ an den Namen.",
    inputSchema: { projectId: projectIdSchema, pageId: z.string() },
  },
  async (args) =>
    run(async () => {
      const projectId = await resolveProject(args.projectId);
      const { document } = (await bridge.request({ kind: "get_document", projectId })) as {
        document: OpenFrameDocument;
      };
      const source = document.pages.find((p) => p.id === args.pageId);
      if (!source) throw new Error(`Seite ${args.pageId} nicht gefunden`);
      const copy: Page = {
        id: createId("page"),
        name: `${source.name} Kopie`,
        children: source.children.map((child) => cloneNode(child, 0)),
      };
      await bridge.request({
        kind: "apply_ops",
        projectId,
        ops: [{ op: "add_page", page: copy }],
      });
      return { projectId, originalPageId: args.pageId, pageId: copy.id, name: copy.name, projectUrl: projectUrl(projectId) };
    }),
);

server.registerTool(
  "apply_ops",
  {
    title: "Mehrere Operationen atomar anwenden",
    description:
      "Führt mehrere Szenegraph-Operationen in einem Tool-Call aus (add_node, update_node, delete_node, move_node, wrap_in_frame, add_page, update_page, delete_page, set_active_page, move_page). " +
      "move_node verschiebt eine Node in einen anderen Parent / an eine andere Position (parentId + index), move_page ordnet Seiten neu, wrap_in_frame wrappt Nodes in einen Frame. " +
      "Effizientester Weg für größere Änderungen: ein Call statt vieler add_node/update_node-Aufrufe. Operationen werden nacheinander angewendet; schlägt eine fehl, meldet das Tool den Fehler." +
      linkHint,
    inputSchema: {
      projectId: projectIdSchema,
      ops: z
        .array(z.record(z.string(), z.unknown()))
        .min(1)
        .describe(
          "SceneOps, z.B. { op: 'add_node', node: {...}, parentId: '...' }, { op: 'update_node', nodeId: '...', patch: {...} }, { op: 'delete_node', nodeId: '...' }",
        ),
    },
  },
  async (args) =>
    run(async () => {
      const projectId = await resolveProject(args.projectId);
      const ops = args.ops.map((op) => {
        const next: Record<string, unknown> = { ...op };
        if (next.op === "update_node" && next.patch && typeof next.patch === "object") {
          next.patch = normalizePatch(next.patch as Record<string, unknown>);
        }
        if (next.op === "add_node" && next.node && typeof next.node === "object") {
          next.node = normalizePatch(next.node as Record<string, unknown>);
        }
        return next;
      });
      await bridge.request({ kind: "apply_ops", projectId, ops: ops as never });
      return { projectId, applied: ops.length, ops: ops.map((o) => String(o.op ?? "unbekannt")), projectUrl: projectUrl(projectId) };
    }),
);

server.registerTool(
  "export_frame",
  {
    title: "Frame exportieren",
    description:
      "Exportiert einen Frame als SVG oder hochauflösendes PNG (scale, Standard 2) nach ./exports und gibt den Dateipfad zurück. PNG benötigt das geöffnete Frontend." +
      linkHint,
    inputSchema: {
      projectId: projectIdSchema,
      frameId: z.string(),
      format: z.enum(["svg", "png"]).optional().describe("Standard svg"),
      scale: z.number().positive().optional().describe("Auflösungsfaktor, Standard 2"),
    },
  },
  async (args) =>
    run(async () => {
      const projectId = await resolveProject(args.projectId);
      const format = args.format ?? "svg";
      const scale = args.scale ?? 2;
      const result = (await bridge.request(
        { kind: "export_frame", projectId, frameId: args.frameId, format, scale },
        45_000,
      )) as { svg?: string; png?: string; width: number; height: number; name?: string };

      const exportsDir = process.env.OPENFRAME_EXPORTS_DIR
        ? path.resolve(process.env.OPENFRAME_EXPORTS_DIR)
        : path.resolve(import.meta.dirname, "../../exports");
      await fs.mkdir(exportsDir, { recursive: true });
      const safeName = `${(result.name ?? "frame")
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || "frame"}-${args.frameId.slice(-5)}`;

      if (format === "svg") {
        if (!result.svg) throw new Error("Kein SVG vom Renderer erhalten.");
        const file = path.join(exportsDir, `${safeName}.svg`);
        await fs.writeFile(file, result.svg, "utf8");
        return {
          path: file,
          format,
          width: result.width,
          height: result.height,
          svgPreview: result.svg.slice(0, 1200),
          projectUrl: projectUrl(projectId),
        };
      }

      if (!result.png) throw new Error("Kein PNG vom Frontend erhalten.");
      const file = path.join(exportsDir, `${safeName}.png`);
      const base64 = result.png.replace(/^data:image\/png;base64,/, "");
      await fs.writeFile(file, Buffer.from(base64, "base64"));
      return { path: file, format, width: result.width, height: result.height, projectUrl: projectUrl(projectId) };
    }),
);

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */

const transport = new StdioServerTransport();
await server.connect(transport);
// Client-Name (z.B. "opencode", "claude-code") fürs Connect-Panel übernehmen, sobald bekannt.
const refreshClientName = () => {
  try {
    const info = (
      server as unknown as {
        server?: { getClientVersion?: () => { name?: string; version?: string } | undefined };
      }
    ).server?.getClientVersion?.();
    if (info?.name) mcpClientName = info.version ? `${info.name} ${info.version}` : info.name;
  } catch {
    /* Fallback bleibt Env/"MCP Agent" */
  }
};
refreshClientName();
setInterval(refreshClientName, 3000).unref?.();
console.error(`[openframe-mcp] MCP-Server bereit (stdio) als "${agentDisplayName()}"`);
