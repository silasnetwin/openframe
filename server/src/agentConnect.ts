/**
 * Baut alle "Connect to your agent"-Snippets aus den echten lokalen Pfaden.
 * Der Prompt wird 1:1 in einen beliebigen KI-Agenten (OpenCode, Claude,
 * Codex, ...) eingefügt – der Agent registriert den MCP-Server damit selbst.
 */
import path from "node:path";
import { existsSync } from "node:fs";
import type { HubClientInfo } from "./hub.js";

export interface AgentConnectInfo {
  /** "source" = npm-Checkout (tsx), "desktop" = gepackte Desktop-App (gebündeltes mcp.mjs) */
  mode: "source" | "desktop";
  installDir: string;
  serverUrl: string;
  uiUrl: string;
  mcpEntry: string;
  mcpCwd: string;
  /** Befehl + Args, wie ein MCP-Client ihn starten soll (ohne Env) */
  command: string;
  args: string[];
  env: Record<string, string>;
  agentsConnected: number;
  editorsConnected: number;
  /** Wer genau verbunden ist (Name + Verbindungszeitpunkt) */
  agents: HubClientInfo[];
  editors: HubClientInfo[];
  prompt: string;
  snippets: {
    opencode: string;
    opencodeCli: string;
    claudeDesktop: string;
    generic: string;
  };
}

function toSlashes(p: string): string {
  return p.split(path.sep).join("/");
}

export function buildAgentConnect({
  agentsConnected,
  editorsConnected,
  agents = [],
  editors = [],
}: {
  agentsConnected: number;
  editorsConnected: number;
  agents?: HubClientInfo[];
  editors?: HubClientInfo[];
}): AgentConnectInfo {
  const serverUrl = (
    process.env.OPENFRAME_URL ?? `http://${process.env.HOST ?? "127.0.0.1"}:${process.env.PORT ?? 4321}`
  ).replace(/\/$/, "");
  const desktop = process.env.OPENFRAME_DESKTOP === "1";

  // MCP-Einstieg: explizit gesetzt (Desktop-App) > gebündeltes mcp.mjs > Source-Datei.
  const bundledEntry = path.resolve(import.meta.dirname, "mcp.mjs");
  const sourceEntry = path.resolve(import.meta.dirname, "../src/mcp.ts");
  const mcpEntry = process.env.OPENFRAME_MCP_ENTRY
    ? path.resolve(process.env.OPENFRAME_MCP_ENTRY)
    : desktop || !sourceEntryExists(sourceEntry)
      ? bundledEntry
      : sourceEntry;
  const mode: AgentConnectInfo["mode"] = desktop || process.env.OPENFRAME_MCP_ENTRY ? "desktop" : "source";

  // installDir: Source = Repo-Wurzel, Desktop = Ordner des gebündelten Servers.
  const installDir = mode === "source" ? path.resolve(import.meta.dirname, "../..") : path.dirname(mcpEntry);
  const mcpCwd = mode === "source" ? installDir : installDir;
  const uiUrl = (process.env.OPENFRAME_UI_URL ?? (mode === "desktop" ? serverUrl : "http://localhost:5173")).replace(/\/$/, "");

  const command = "node";
  const args = mode === "source" ? ["--import", "tsx", mcpEntry] : [mcpEntry];
  const env: Record<string, string> = {
    OPENFRAME_URL: serverUrl,
    OPENFRAME_UI_URL: uiUrl,
    // Wird angezeigt, sobald der Agent verbunden ist – der Agent soll hier seinen echten Namen eintragen.
    OPENFRAME_AGENT_NAME: "AI-Agent",
  };
  if (mode === "desktop") env.OPENFRAME_DESKTOP = "1";

  const entryFwd = toSlashes(mcpEntry);
  const cwdFwd = toSlashes(mcpCwd);
  const cfgDir =
    process.platform === "win32"
      ? "%USERPROFILE%\\.config\\opencode\\opencode.json"
      : "~/.config/opencode/opencode.json";

  const opencode = JSON.stringify(
    {
      $schema: "https://opencode.ai/config.json",
      mcp: {
        servers: {
          openframe: {
            type: "local",
            command: [command, ...args],
            ...(mode === "source" ? { cwd: cwdFwd } : {}),
            environment: env,
          },
        },
      },
    },
    null,
    2,
  );

  const claudeDesktop = JSON.stringify(
    {
      mcpServers: {
        openframe: {
          command,
          args,
          ...(mode === "source" ? { cwd: cwdFwd } : {}),
          env,
        },
      },
    },
    null,
    2,
  );

  const generic = claudeDesktop;
  const opencodeCli =
    mode === "source"
      ? `opencode mcp add openframe --env OPENFRAME_URL=${serverUrl} --env OPENFRAME_UI_URL=${uiUrl} --cwd ${cwdFwd} -- node --import tsx ${entryFwd}`
      : `opencode mcp add openframe --env OPENFRAME_URL=${serverUrl} --env OPENFRAME_UI_URL=${uiUrl} --env OPENFRAME_DESKTOP=1 -- node ${entryFwd}`;

  const prompt = [
    "Connect OpenFrame to you as an MCP server, then confirm the connection.",
    "",
    "OpenFrame is a local design tool that is already running:",
    `- Server:  ${serverUrl}`,
    `- Editor:  ${uiUrl}`,
    `- MCP entry: ${entryFwd}`,
    "",
    "Do this now, step by step:",
    "",
    "1. Register OpenFrame as an MCP server in YOUR MCP/agent configuration",
    "   (merge it in — do not delete or overwrite existing servers).",
    mode === "source"
      ? `   - OpenCode (global): add this to ${cfgDir} — or run the CLI below inside ${cwdFwd}:`
      : `   - OpenCode (global): add this to ${cfgDir}:`,
    "   - Claude Desktop / other MCP clients: use the mcpServers block below.",
    "   - If you don't know your config format, ask me where your MCP config lives,",
    "     then show me the exact snippet to paste.",
    "",
    "   Command to run the MCP server:",
    `     ${command} ${args.join(" ")}`,
    `     cwd: ${cwdFwd}`,
    `     env: OPENFRAME_URL=${serverUrl} OPENFRAME_UI_URL=${uiUrl} OPENFRAME_AGENT_NAME=<your name, e.g. OpenCode, Claude Code or Codex>${mode === "desktop" ? " OPENFRAME_DESKTOP=1" : ""}`,
    "   IMPORTANT: set OPENFRAME_AGENT_NAME to YOUR real name (not 'AI-Agent'),",
    "   so OpenFrame can show 'Agent Connected: <your name>' in its Connect panel.",
    "",
    "2. Reload/restart your MCP connections if your client needs it, so the",
    "   `openframe` tools become available to you.",
    "",
    "3. Verify the connection: call the OpenFrame tool `list_projects`.",
    "   If it fails because nothing is running, start OpenFrame first",
    mode === "source"
      ? `   (in ${cwdFwd}: \`npm run dev\`) and retry.`
      : "   (open the OpenFrame desktop app) and retry.",
    "",
    "4. Reply with exactly this information:",
    "   - \"OpenFrame connected: yes/no\"",
    "   - the project list from `list_projects` (or the exact error, if any)",
    `   - the editor link for the first project: ${uiUrl}/?project=<projectId>`,
    "",
    "After that, wait for my design request. Typical flow:",
    "create_project (or open_project) → get_document → create_frame → add_node / add_image → export_frame.",
    "",
    "--- OpenCode config (merge into your config, keep existing servers) ---",
    opencode,
    "",
    "--- Claude Desktop / generic MCP client config ---",
    claudeDesktop,
    "",
    "--- OpenCode CLI (alternative) ---",
    opencodeCli,
  ].join("\n");

  return {
    mode,
    installDir,
    serverUrl,
    uiUrl,
    mcpEntry,
    mcpCwd,
    command,
    args,
    env,
    agentsConnected,
    editorsConnected,
    agents,
    editors,
    prompt,
    snippets: { opencode, opencodeCli, claudeDesktop, generic },
  };
}

function sourceEntryExists(p: string): boolean {
  return existsSync(p);
}
