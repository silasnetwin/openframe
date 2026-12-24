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

  saveProject: (id: string, doc: OpenFrameDocument): Promise<{ ok: boolean }> =>
    request(`/api/projects/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: JSON_HEADERS,
      body: JSON.stringify(doc),
    }),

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
