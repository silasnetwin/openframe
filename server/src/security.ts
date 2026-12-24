/**
 * Lokale Sicherheits-Grenzen für REST-API und WebSocket-Hub (#5, #6).
 *
 * OpenFrame ist ein lokales Tool (Bind 127.0.0.1). Browser-Originen werden
 * nur von Loopback-Hosts akzeptiert (Editor unter localhost:5173, Produktiv-
 * /Desktop-Modus auf derselben Origin wie der Server). Requests ohne
 * Origin (MCP-Server, curl, Desktop-intern) gelten als vertrauenswürdige
 * lokale Clients. Zusätzlich kann per OPENFRAME_CORS_ORIGINS (Komma-
 * getrennt) explizit weitere Originen freigegeben werden, und per
 * OPENFRAME_HUB_TOKEN ein geteiltes Geheimnis für WebSocket-Verbindungen
 * verlangt werden.
 */

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function extraOrigins(): Set<string> {
  const raw = process.env.OPENFRAME_CORS_ORIGINS ?? "";
  return new Set(raw.split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean));
}

export function isAllowedOrigin(origin: string | undefined | null): boolean {
  if (!origin) return true; // nicht-browser Client (MCP, curl, Tests)
  const normalized = origin.replace(/\/$/, "");
  if (extraOrigins().has(normalized)) return true;
  try {
    const url = new URL(normalized);
    return LOOPBACK_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** CORS-Origin-Funktion für @fastify/cors (async-Variante): erlaubt Loopback + explizit konfigurierte Originen. */
export async function corsOrigin(origin: string | undefined): Promise<boolean> {
  return isAllowedOrigin(origin);
}

/** Geteiltes Geheimnis für den WS-Hub (optional, per Env gesetzt). */
export function hubToken(): string | null {
  const token = (process.env.OPENFRAME_HUB_TOKEN ?? "").trim();
  return token ? token : null;
}

/**
 * Prüft eine WS-Verbindung: Origin-Regel wie oben, plus – falls ein Token
 * konfiguriert ist – Token aus Query (`?token=`) oder Header
 * (`x-openframe-token`). Gibt null zurück, wenn erlaubt, sonst eine
 * Ablehnungsbegründung (wird geloggt und als Close-Grund gemeldet).
 */
export function checkWebSocketRequest(
  origin: string | undefined,
  queryToken: string | undefined,
  headerToken: string | string[] | undefined,
): string | null {
  if (!isAllowedOrigin(origin)) {
    return `Origin ${origin ?? "(keine)"} ist für den WebSocket-Hub nicht zugelassen`;
  }
  const expected = hubToken();
  if (expected) {
    const given = queryToken ?? (Array.isArray(headerToken) ? headerToken[0] : headerToken) ?? "";
    if (given !== expected) return "Ungültiges oder fehlendes OPENFRAME_HUB_TOKEN";
  }
  return null;
}
