import Fastify from "fastify";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import fastifyStatic from "@fastify/static";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { OpenFrameDocument } from "@openframe/shared";
import { Hub } from "./hub.js";
import { assertDocument, createProject, deleteProject, listProjects, readProject, summarizeProject, writeProject } from "./storage.js";

const PORT = Number(process.env.PORT ?? 4321);
const HOST = process.env.HOST ?? "127.0.0.1";

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL ?? "info" },
  bodyLimit: 50 * 1024 * 1024,
});

await app.register(cors, { origin: true });
await app.register(websocket);

const hub = new Hub((message) => app.log.info(message));

app.get("/api/health", async () => ({ ok: true, name: "OpenFrame", version: "0.1.0" }));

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

app.delete<{ Params: { id: string } }>("/api/projects/:id", async (request) => {
  await deleteProject(request.params.id);
  return { ok: true };
});

app.get("/ws", { websocket: true }, (socket, request) => {
  const query = request.query as Record<string, string | undefined>;
  const role = query.role === "agent" ? "agent" : "editor";
  hub.attach(socket, role, query.projectId);
});

// Gebautes Frontend unter derselben URL ausliefern (npm run build).
const appDist = path.resolve(import.meta.dirname, "../../app/dist");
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
