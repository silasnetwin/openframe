import type { OpenFrameDocument, ProjectSummary } from "@openframe/shared";

export interface AgentConnection {
  id: string;
  role: "agent" | "editor";
  name: string;
  projectId: string | null;
  connectedAt: string;
}

/** Antwort von GET /api/agent-connect – alles für „Connect to your agent“. */
export interface AgentConnectInfo {
  mode: "source" | "desktop";
  installDir: string;
  serverUrl: string;
  uiUrl: string;
  mcpEntry: string;
  mcpCwd: string;
  command: string;
  args: string[];
  env: Record<string, string>;
  agentsConnected: number;
  editorsConnected: number;
  agents: AgentConnection[];
  editors: AgentConnection[];
  prompt: string;
  snippets: {
    opencode: string;
    opencodeCli: string;
    claudeDesktop: string;
    generic: string;
  };
}

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? "";
const JSON_HEADERS = { "content-type": "application/json" };

/**
 * Fehler bei einer optimistischen Nebenläufigkeitsprüfung (#31, HTTP 409).
 * Trägt den aktuellen Serverstand, damit der Editor einen
 * „Übernehmen / Überschreiben“-Dialog anbieten kann.
 */
export class ProjectConflictError extends Error {
  readonly status = 409;
  readonly code = "revision_conflict";
  constructor(
    message: string,
    readonly revision: number,
    readonly current: OpenFrameDocument,
  ) {
    super(message);
    this.name = "ProjectConflictError";
  }
}

export interface SaveProjectResult {
  ok: boolean;
  revision: number;
  updatedAt?: string;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${url}`, init);
  if (!response.ok) {
    let message = response.statusText;
    try {
      const body = (await response.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      /* ignore */
    }
    throw new Error(message || `HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

export const api = {
  listProjects: async (): Promise<ProjectSummary[]> =>
    (await request<{ projects: ProjectSummary[] }>("/api/projects")).projects,

  createProject: (name: string): Promise<OpenFrameDocument> =>
    request("/api/projects", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ name }) }),

  getProject: (id: string): Promise<OpenFrameDocument> =>
    request(`/api/projects/${encodeURIComponent(id)}`),

  /**
   * Speichert ein Projekt. `expectedRevision` setzt den `If-Match`-Header für
   * die optimistische Sperre (#31). Bei einem veralteten Stand wirft die
   * Antwort einen {@link ProjectConflictError} mit dem aktuellen Serverdokument.
   * `force` (`If-Match: *`) überspringt die Prüfung nach expliziter Nutzerwahl.
   */
  saveProject: async (
    id: string,
    doc: OpenFrameDocument,
    expectedRevision?: number | null,
    options?: { force?: boolean },
  ): Promise<SaveProjectResult> => {
    const headers: Record<string, string> = { ...JSON_HEADERS };
    if (options?.force) headers["if-match"] = "*";
    else if (expectedRevision !== undefined && expectedRevision !== null) {
      headers["if-match"] = `"${expectedRevision}"`;
    }
    const response = await fetch(`${API_BASE}/api/projects/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers,
      body: JSON.stringify(doc),
    });
    if (response.status === 409) {
      const body = (await response.json().catch(() => null)) as
        | { error?: string; revision?: number; current?: OpenFrameDocument }
        | null;
      throw new ProjectConflictError(
        body?.error ?? "Das Projekt wurde zwischenzeitlich geändert.",
        typeof body?.revision === "number" ? body.revision : 0,
        body?.current ?? (doc as OpenFrameDocument),
      );
    }
    if (!response.ok) {
      let message = response.statusText;
      try {
        const body = (await response.json()) as { error?: string };
        if (body?.error) message = body.error;
      } catch {
        /* ignore */
      }
      throw new Error(message || `HTTP ${response.status}`);
    }
    return (await response.json()) as SaveProjectResult;
  },

  renameProject: (id: string, name: string): Promise<{ ok: boolean; project: ProjectSummary }> =>
    request(`/api/projects/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: JSON_HEADERS,
      body: JSON.stringify({ name }),
    }),

  duplicateProject: (id: string, name?: string): Promise<OpenFrameDocument> =>
    request(`/api/projects/${encodeURIComponent(id)}/duplicate`, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ name }),
    }),

  importProject: (doc: OpenFrameDocument): Promise<OpenFrameDocument> =>
    request("/api/projects/import", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(doc) }),

  deleteProject: (id: string): Promise<{ ok: boolean; trashed?: boolean }> =>
    request(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" }),

  listTrash: async (): Promise<
    Array<{ file: string; projectId: string; deletedAt: string; name: string; nodeCount: number }>
  > => (await request<{ items: Array<{ file: string; projectId: string; deletedAt: string; name: string; nodeCount: number }> }>("/api/projects/trash")).items,

  restoreTrash: (file: string): Promise<OpenFrameDocument> =>
    request(`/api/projects/trash/${encodeURIComponent(file)}/restore`, { method: "POST" }),

  deleteTrashPermanently: (file: string): Promise<{ ok: boolean }> =>
    request(`/api/projects/trash/${encodeURIComponent(file)}`, { method: "DELETE" }),

  uploadAsset: (filename: string, data: string): Promise<{ file: string; url: string }> =>
    request("/api/assets", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ filename, data }),
    }),

  getAgentConnect: (): Promise<AgentConnectInfo> => request("/api/agent-connect"),

  saveExport: (filename: string, data: string): Promise<{ file: string; bytes: number }> =>
    request("/api/exports", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ filename, data }),
    }),
};
