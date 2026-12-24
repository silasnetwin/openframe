import Fastify from "fastify";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import fastifyStatic from "@fastify/static";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { OpenFrameDocument } from "@openframe/shared";
import { Hub } from "./hub.js";
import { buildAgentConnect } from "./agentConnect.js";
import {
  assertDocument,
  createProject,
  deleteProject,
  duplicateProject,
  listProjects,
  readAsset,
  readProject,
  renameProject,
  saveAsset,
  saveExport,
  summarizeProject,
  writeProject,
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

await app.register(cors, { origin: true });
await app.register(websocket);

const hub = new Hub((message) => app.log.info(message));

app.get("/api/health", async () => ({ ok: true, name: "OpenFrame", version: "0.3.0" }));

/** Alle Pfade/Snippets/Prompt für „Connect to your agent“ (oben rechts im Editor). */
app.get("/api/agent-connect", async () => buildAgentConnect(hub.stats()));

app.get("/api/projects", async () => ({ projects: await listProjects() }));

app.post("/api/projects", async (request) => {
  const body = (request.body ?? {}) as { name?: string };
  return createProject(body.name ?? "Unbenannt");
});

app.get<{ Params: { id: string } }>("/api/projects/:id", async (request) => readProject(request.params.id));

app.put<{ Params: { id: string } }>("/api/projects/:id", async (request) => {
  const doc = request.body as OpenFrameDocument;
  assertDocument(doc);
  const saved = await writeProject(request.params.id, doc);
  return { ok: true, project: summarizeProject(saved) };
});

app.patch<{ Params: { id: string } }>("/api/projects/:id", async (request) => {
  const body = (request.body ?? {}) as { name?: string };
  const saved = await renameProject(request.params.id, body.name ?? "");
  return { ok: true, project: summarizeProject(saved) };
});

app.post<{ Params: { id: string } }>("/api/projects/:id/duplicate", async (request) => {
  const body = (request.body ?? {}) as { name?: string };
  return duplicateProject(request.params.id, body.name);
});

app.delete<{ Params: { id: string } }>("/api/projects/:id", async (request) => {
  await deleteProject(request.params.id);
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
  const raw = request.query as Record<string, unknown>;
  const firstString = (key: string): string | undefined => {
    const value = raw[key];
    if (Array.isArray(value)) return value[0];
    if (typeof value === "string") return value;
    return undefined;
  };
  const role = firstString("role") === "agent" ? "agent" : "editor";
  const projectId = firstString("projectId");
  const name = firstString("name") ?? firstString("agentName") ?? firstString("agent");
  hub.attach(socket, role, projectId, name);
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
