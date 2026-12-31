import Fastify from "fastify";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import fastifyStatic from "@fastify/static";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { OpenFrameDocument } from "@openframe/shared";
import { Hub } from "./hub.js";
import { buildAgentConnect } from "./agentConnect.js";
import { APP_VERSION } from "./version.js";
import { checkWebSocketRequest, corsOrigin, isAllowedOrigin } from "./security.js";
import {
  assertDocument,
  createProject,
  deleteProject,
  deleteTrashItemPermanently,
  duplicateProject,
  importProject,
  listProjects,
  listTrash,
  restoreTrashItem,
  readAsset,
  readProject,
  renameProject,
  RevisionConflictError,
  saveAsset,
  saveExport,
  saveProjectWithRevision,
  summarizeProject,
  docRevision,
} from "./storage.js";

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".avif": "image/avif",
};

const PORT = Number(process.env.PORT ?? 4321);
const HOST = process.env.HOST ?? "127.0.0.1";

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL ?? "info" },
  bodyLimit: 50 * 1024 * 1024,
});

await app.register(cors, { origin: corsOrigin });
await app.register(websocket);

// Sicherheits-Header für alle Antworten (#79). Die App ist ein lokales Tool;
// die CSP erlaubt neben 'self' data:/blob:-Medien, Inline-Styles (React style-
// Attribute) sowie WS-Verbindungen zum lokalen Server.
const SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "SAMEORIGIN",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "content-security-policy": [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "media-src 'self' data: blob:",
    "connect-src 'self' ws: wss: http://127.0.0.1:* http://localhost:*",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
  ].join("; "),
};

app.addHook("onRequest", async (request, reply) => {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) reply.header(key, value);
  const url = request.url.split("?")[0] ?? "";
  if (!(url.startsWith("/api") || url === "/ws")) return;
  // CORS allein verhindert serverseitig keine Ausführung (nur das Lesen der
  // Antwort im Browser) – fremde Browser-Originen daher hart abweisen (#5).
  if (!isAllowedOrigin(request.headers.origin)) {
    request.log.warn(`[security] Origin ${request.headers.origin} für ${url} abgelehnt`);
    await reply.status(403).send({ error: "Origin ist für die lokale OpenFrame-API nicht zugelassen" });
  }
});

const hub = new Hub((message) => app.log.info(message));

app.get("/api/health", async () => ({ ok: true, name: "OpenFrame", version: APP_VERSION }));

/** Alle Pfade/Snippets/Prompt für „Connect to your agent“ (oben rechts im Editor). */
app.get("/api/agent-connect", async () => buildAgentConnect(hub.stats()));

app.get("/api/projects", async () => ({ projects: await listProjects() }));

app.post("/api/projects", async (request) => {
  const body = (request.body ?? {}) as { name?: string };
  return createProject(body.name ?? "Unbenannt");
});

app.get<{ Params: { id: string } }>("/api/projects/:id", async (request, reply) => {
  const doc = await readProject(request.params.id);
  const revision = docRevision(doc);
  // Revision für Clients sichtbar machen (If-Match-Basis, #31).
  reply.header("etag", `"${revision}"`);
  reply.header("x-revision", String(revision));
  return doc;
});

/**
 * Parst den `If-Match`-Header: `"3"`/`W/"3"`/`3` → 3, `*` → null (erzwingen),
 * nicht vorhanden → undefined (keine Prüfung für ältere Clients/Skripte).
 */
function parseIfMatch(header: string | string[] | undefined): number | null | undefined {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return undefined;
  const first = value.split(",")[0]!.trim();
  if (first === "*") return null;
  const match = /^(?:W\/)?"?(\d+)"?$/.exec(first);
  return match ? Number(match[1]) : undefined;
}

app.put<{ Params: { id: string } }>("/api/projects/:id", async (request, reply) => {
  const doc = request.body as OpenFrameDocument;
  assertDocument(doc);
  const expected = parseIfMatch(request.headers["if-match"]);
  try {
    const saved = await saveProjectWithRevision(request.params.id, doc, expected ?? null);
    reply.header("etag", `"${saved.revision ?? 0}"`);
    reply.header("x-revision", String(saved.revision ?? 0));
    return { ok: true, revision: saved.revision ?? 0, updatedAt: saved.updatedAt, project: summarizeProject(saved) };
  } catch (error) {
    if (error instanceof RevisionConflictError) {
      reply
        .code(409)
        .header("etag", `"${error.revision}"`)
        .header("x-revision", String(error.revision));
      return {
        error: error.message,
        code: "revision_conflict",
        revision: error.revision,
        // Aktuellen Serverstand mitliefern, damit der Editor einen
        // Übernehmen/Überschreiben-Dialog zeigen kann (#31).
        current: error.current,
        project: summarizeProject(error.current),
      };
    }
    throw error;
  }
});

app.patch<{ Params: { id: string } }>("/api/projects/:id", async (request) => {
  const body = (request.body ?? {}) as { name?: string };
  const saved = await renameProject(request.params.id, body.name ?? "");
  return { ok: true, project: summarizeProject(saved) };
});

app.post("/api/projects/import", async (request) => {
  const doc = (request.body ?? {}) as OpenFrameDocument;
  return importProject(doc);
});

app.post<{ Params: { id: string } }>("/api/projects/:id/duplicate", async (request) => {
  const body = (request.body ?? {}) as { name?: string };
  return duplicateProject(request.params.id, body.name);
});

app.delete<{ Params: { id: string } }>("/api/projects/:id", async (request) => {
  await deleteProject(request.params.id);
  return { ok: true, trashed: true };
});

// ---- Papierkorb (#54) ----
app.get("/api/projects/trash", async () => ({ items: await listTrash() }));

app.post<{ Params: { name: string } }>("/api/projects/trash/:name/restore", async (request) =>
  restoreTrashItem(request.params.name),
);

app.delete<{ Params: { name: string } }>("/api/projects/trash/:name", async (request) => {
  await deleteTrashItemPermanently(request.params.name);
  return { ok: true };
});

// ---- Assets (Bilder) ----

app.post("/api/assets", async (request) => {
  const body = (request.body ?? {}) as { filename?: string; mime?: string; data?: string };
  if (!body.data) throw Object.assign(new Error("data (Base64 oder Data-URL) fehlt"), { statusCode: 400 });
  const base64 = body.data.includes(",") ? body.data.slice(body.data.indexOf(",") + 1) : body.data;
  const buffer = Buffer.from(base64, "base64");
  return saveAsset(body.filename ?? "image.png", buffer);
});

app.get<{ Params: { name: string } }>("/api/assets/:name", async (request, reply) => {
  const { name } = request.params;
  const data = await readAsset(name);
  const ext = path.extname(name).toLowerCase();
  reply.header("cache-control", "public, max-age=31536000, immutable");
  reply.type(MIME_BY_EXT[ext] ?? "application/octet-stream");
  return reply.send(data);
});

// ---- Exporte (optionale Kopie unter ./exports) ----

app.post("/api/exports", async (request) => {
  const body = (request.body ?? {}) as { filename?: string; data?: string; dataUrl?: string };
  const data = body.data ?? body.dataUrl ?? "";
  if (!data) throw Object.assign(new Error("data (Base64 oder Data-URL) fehlt"), { statusCode: 400 });
  return saveExport(body.filename ?? "export.png", data);
});

app.get("/ws", { websocket: true }, (socket, request) => {
  const query = request.query as Record<string, string | undefined>;
  const rejection = checkWebSocketRequest(
    request.headers.origin,
    query.token,
    request.headers["x-openframe-token"],
  );
  if (rejection) {
    app.log.warn(`[ws] Verbindung abgelehnt: ${rejection}`);
    socket.close(4403, rejection);
    return;
  }
  const role = query.role === "agent" ? "agent" : "editor";
  hub.attach(socket, role, query.projectId, query.name ?? query.agentName ?? query.agent);
});

// Gebautes Frontend unter derselben URL ausliefern (npm run build).
// In der Desktop-App zeigt OPENFRAME_APP_DIST auf das mitgelieferte Build.
const appDist = process.env.OPENFRAME_APP_DIST
  ? path.resolve(process.env.OPENFRAME_APP_DIST)
  : path.resolve(import.meta.dirname, "../../app/dist");
try {
  await fs.access(path.join(appDist, "index.html"));
  await app.register(fastifyStatic, { root: appDist, prefix: "/" });
  app.log.info(`Frontend-Build gefunden: ${appDist}`);
} catch {
  app.log.info("Kein Frontend-Build – im Dev-Modus läuft das UI unter http://localhost:5173");
}

app.setErrorHandler((error, request, reply) => {
  const err = error as Error & { statusCode?: number };
  const status = err.statusCode ?? 500;
  request.log.warn(err.message);
  reply.status(status).send({ error: err.message });
});

await app.listen({ port: PORT, host: HOST });
app.log.info(`OpenFrame-Server läuft auf http://${HOST}:${PORT}`);

/* ------------------------------------------------------------------ */
/* Graceful Shutdown (#77/#185): SIGINT/SIGTERM fahren den Server      */
/* geordnet herunter – laufende Requests/Schreibvorgänge dürfen        */
/* abschließen; nach 8 s wird erzwungen beendet.                       */
/* ------------------------------------------------------------------ */
let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info(`${signal} empfangen – OpenFrame-Server wird geordnet beendet …`);
  const force = setTimeout(() => {
    app.log.error("Erzwungenes Beenden nach Timeout (laufende Vorgänge zu lange offen).");
    process.exit(1);
  }, 8_000);
  force.unref();
  try {
    await app.close();
    app.log.info("Server sauber beendet.");
    process.exit(0);
  } catch (error) {
    app.log.error({ err: error }, "Fehler beim Herunterfahren");
    process.exit(1);
  }
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
