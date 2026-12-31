import type { RawData, WebSocket } from "ws";
import type { AgentRequest, OpenFrameDocument } from "@openframe/shared";
import { applyOps, renderNodeSvg } from "@openframe/shared";
import {
  createProject,
  deleteProject,
  duplicateProject,
  findNodeInDocument,
  listProjects,
  modifyProject,
  readProject,
  renameProject,
} from "./storage.js";

interface Client {
  id: string;
  socket: WebSocket;
  role: "editor" | "agent";
  projectId: string | null;
  /** Anzeigename (Agent: Client-Name aus MCP/Env, Editor: "Editor") */
  name: string;
  connectedAt: string;
}

export interface HubClientInfo {
  id: string;
  role: "editor" | "agent";
  name: string;
  projectId: string | null;
  connectedAt: string;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  /** Socket, für den der Request ursprünglich gesendet wurde (bei Forward-Requests). */
  client?: WebSocket;
}

const OPEN = 1;
const parsedTimeout = Number(process.env.OPENFRAME_WS_TIMEOUT ?? 20_000);
const WS_TIMEOUT = Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? Math.min(Math.max(parsedTimeout, 1_000), 60_000) : 20_000;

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

  /** Wer ist aktuell verbunden? (für „Connect Agent“-UI, mit Namen + Zeitpunkt) */
  stats(): {
    agentsConnected: number;
    editorsConnected: number;
    agents: HubClientInfo[];
    editors: HubClientInfo[];
  } {
    const agents: HubClientInfo[] = [];
    const editors: HubClientInfo[] = [];
    for (const client of this.clients.values()) {
      if (client.socket.readyState !== OPEN) continue;
      const info: HubClientInfo = {
        id: client.id,
        role: client.role,
        name: client.name,
        projectId: client.projectId,
        connectedAt: client.connectedAt,
      };
      if (client.role === "agent") agents.push(info);
      else editors.push(info);
    }
    const byTime = (a: HubClientInfo, b: HubClientInfo) => a.connectedAt.localeCompare(b.connectedAt);
    agents.sort(byTime);
    editors.sort(byTime);
    return { agentsConnected: agents.length, editorsConnected: editors.length, agents, editors };
  }

  attach(socket: WebSocket, role: Client["role"], projectId?: string, name?: string): void {
    const client: Client = {
      id: `${role}-${++this.seq}`,
      socket,
      role,
      projectId: projectId ?? null,
      name: (name ?? "").trim().slice(0, 80) || (role === "agent" ? "MCP Agent" : "Editor"),
      connectedAt: new Date().toISOString(),
    };
    this.clients.set(socket, client);
    this.log(`${role === "editor" ? "Frontend" : "Agent"} verbunden${client.projectId ? ` (Projekt ${client.projectId})` : ""}`);

    socket.on("message", (data: RawData) => {
      void this.handleMessage(client, data);
    });
    socket.on("close", () => {
      this.clients.delete(socket);
      // Ausstehende Forward-Requests an diesen Socket sofort ablehnen, statt bis zum Timeout zu hängen.
      for (const [id, pending] of this.pending) {
        if (pending.client === socket) {
          clearTimeout(pending.timer);
          this.pending.delete(id);
          pending.reject(new Error("Die Verbindung zum OpenFrame-Frontend wurde getrennt."));
        }
      }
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
      if (client.role === "agent" && typeof message.agentName === "string" && message.agentName.trim()) {
        client.name = message.agentName.trim().slice(0, 80);
      }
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
    if (request.kind === "rename_project") {
      const doc = await renameProject(request.projectId, request.name);
      return { project: { id: doc.id, name: doc.name, updatedAt: doc.updatedAt } };
    }
    if (request.kind === "duplicate_project") {
      const doc = await duplicateProject(request.projectId, request.name);
      return { project: doc, projectUrlId: doc.id };
    }
    if (request.kind === "delete_project") {
      // Soft-Delete (#54): landet im Papierkorb, nicht endgültig gelöscht.
      await deleteProject(request.projectId);
      return { deleted: request.projectId, trashed: true };
    }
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
    // headless: apply_ops durchläuft eine atomare, pro Projekt serialisierte
    // Read-Modify-Write-Sequenz in der Storage-Schicht (#31) – keine
    // verlorenen Updates bei parallelen Agent-Requests.
    if (request.kind === "apply_ops") {
      const saved = await modifyProject(request.projectId, (doc) => applyOps(doc, request.ops));
      return { document: saved, revision: saved.revision ?? 0 };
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
      this.pending.set(id, { resolve, reject, timer, client: client.socket });
      this.send(client.socket, { type: "request", id, request });
    });
  }

  private async headless(request: AgentRequest): Promise<unknown> {
    switch (request.kind) {
      case "get_document":
        return { document: await readProject(request.projectId) };

      case "apply_ops": {
        const saved = await modifyProject(request.projectId, (doc) => applyOps(doc, request.ops));
        return { document: saved, revision: saved.revision ?? 0 };
      }

      case "export_frame": {
        if (request.format === "png") {
          throw new Error("PNG-Export benötigt das geöffnete OpenFrame-Frontend (npm run dev).");
        }
        const doc: OpenFrameDocument = await readProject(request.projectId);
        const frame = findNodeInDocument(doc, request.frameId);
        if (!frame) throw new Error(`Frame ${request.frameId} nicht gefunden`);
        const rendered = renderNodeSvg(frame, {
          scale: request.scale ?? 2,
          // Dokument-Metadaten auch im headless/MCP-SVG-Export (#97).
          metadata: {
            title: frame.name,
            description: doc.name,
            createdAt: doc.createdAt,
            updatedAt: doc.updatedAt,
            generator: "OpenFrame MCP",
          },
        });
        return { svg: rendered.svg, width: rendered.width, height: rendered.height, name: frame.name };
      }

      default:
        throw new Error(`Nicht unterstützter Request: ${(request as { kind?: string }).kind ?? "unbekannt"}`);
    }
  }
}
