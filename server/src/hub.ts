import type { RawData, WebSocket } from "ws";
import type { AgentRequest, OpenFrameDocument } from "@openframe/shared";
import { applyOps, renderNodeSvg } from "@openframe/shared";
import {
  createProject,
  findNodeInDocument,
  listProjects,
  readProject,
  writeProject,
} from "./storage.js";

interface Client {
  socket: WebSocket;
  role: "editor" | "agent";
  projectId: string | null;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const OPEN = 1;
const WS_TIMEOUT = Number(process.env.OPENFRAME_WS_TIMEOUT ?? 20_000);

/**
 * Vermittelt Requests von MCP-Agenten an das offene Frontend.
 * Ist kein Frontend verbunden, werden Dokument-Operationen direkt auf der
 * Projektdatei ausgeführt (headless).
 */
export class Hub {
  private clients = new Map<WebSocket, Client>();
  private pending = new Map<string, Pending>();
  private seq = 0;

  constructor(private log: (message: string) => void = () => {}) {}

  /** Wie viele Editoren/Agenten aktuell verbunden sind (für „Connect Agent“-UI). */
  stats(): { agentsConnected: number; editorsConnected: number } {
    let agentsConnected = 0;
    let editorsConnected = 0;
    for (const client of this.clients.values()) {
      if (client.socket.readyState !== OPEN) continue;
      if (client.role === "agent") agentsConnected++;
      else editorsConnected++;
    }
    return { agentsConnected, editorsConnected };
  }

  attach(socket: WebSocket, role: Client["role"], projectId?: string): void {
    const client: Client = { socket, role, projectId: projectId ?? null };
    this.clients.set(socket, client);
    this.log(`${role === "editor" ? "Frontend" : "Agent"} verbunden${client.projectId ? ` (Projekt ${client.projectId})` : ""}`);

    socket.on("message", (data: RawData) => {
      void this.handleMessage(client, data);
    });
    socket.on("close", () => {
      this.clients.delete(socket);
      this.log(`${role === "editor" ? "Frontend" : "Agent"} getrennt`);
    });
    socket.on("error", () => {
      this.clients.delete(socket);
    });

    this.send(socket, { type: "hello", role, projectId: client.projectId });
  }

  private send(socket: WebSocket, message: unknown): void {
    if (socket.readyState === OPEN) socket.send(JSON.stringify(message));
  }

  private async handleMessage(client: Client, data: RawData): Promise<void> {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(data.toString()) as Record<string, unknown>;
    } catch {
      return;
    }

    if (message.type === "hello") {
      if (typeof message.projectId === "string") client.projectId = message.projectId;
      return;
    }

    if (message.type === "response") {
      const id = String(message.id ?? "");
      const pending = this.pending.get(id);
      if (!pending) return;
      this.pending.delete(id);
      clearTimeout(pending.timer);
      if (message.ok) pending.resolve(message.result);
      else pending.reject(new Error(String(message.error ?? "Unbekannter Fehler im Frontend")));
      return;
    }

    if (message.type === "request" && client.role === "agent") {
      const id = String(message.id ?? "");
      try {
        const result = await this.handleAgentRequest(message.request as AgentRequest);
        this.send(client.socket, { type: "response", id, ok: true, result });
      } catch (error) {
        this.send(client.socket, {
          type: "response",
          id,
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  private async handleAgentRequest(request: AgentRequest): Promise<unknown> {
    if (request.kind === "list_projects") return { projects: await listProjects() };
    if (request.kind === "create_project") return { project: await createProject(request.name) };
    if (request.kind === "open_project") {
      const doc = await readProject(request.projectId);
      return { project: { id: doc.id, name: doc.name, updatedAt: doc.updatedAt } };
    }

    const editor = [...this.clients.values()].find(
      (client) => client.role === "editor" && client.projectId === request.projectId && client.socket.readyState === OPEN,
    );

    if (editor) {
      const timeout = request.kind === "export_frame" ? Math.max(WS_TIMEOUT, 30_000) : WS_TIMEOUT;
      return this.forward(editor, request, timeout);
    }
    return this.headless(request);
  }

  private forward(client: Client, request: AgentRequest, timeoutMs: number): Promise<unknown> {
    const id = `fwd_${++this.seq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("Zeitüberschreitung: Das OpenFrame-Frontend hat nicht geantwortet."));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.send(client.socket, { type: "request", id, request });
    });
  }

  private async headless(request: AgentRequest): Promise<unknown> {
    switch (request.kind) {
      case "get_document":
        return { document: await readProject(request.projectId) };

      case "apply_ops": {
        const doc = await readProject(request.projectId);
        const next = applyOps(doc, request.ops);
        await writeProject(request.projectId, next);
        return { document: next };
      }

      case "export_frame": {
        if (request.format === "png") {
          throw new Error("PNG-Export benötigt das geöffnete OpenFrame-Frontend (npm run dev).");
        }
        const doc: OpenFrameDocument = await readProject(request.projectId);
        const frame = findNodeInDocument(doc, request.frameId);
        if (!frame) throw new Error(`Frame ${request.frameId} nicht gefunden`);
        const rendered = renderNodeSvg(frame, { scale: request.scale ?? 2 });
        return { svg: rendered.svg, width: rendered.width, height: rendered.height, name: frame.name };
      }

      default:
        throw new Error(`Nicht unterstützter Request: ${(request as { kind?: string }).kind ?? "unbekannt"}`);
    }
  }
}
