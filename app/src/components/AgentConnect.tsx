import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Check, Copy, PlugZap, RefreshCw, X } from "lucide-react";
import { api, type AgentConnectInfo } from "../lib/api";

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

function useAgentConnect(open: boolean) {
  const [info, setInfo] = useState<AgentConnectInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setInfo(await api.getAgentConnect());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Server nicht erreichbar");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void load();
    // Status (Agent verbunden?) live nachladen, solange das Panel offen ist.
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [open, load]);

  return { info, loading, error, load };
}

function CopyButton({
  text,
  label,
  primary = false,
}: {
  text: string;
  label: string;
  primary?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return (
    <button
      onClick={async () => {
        if (await copyText(text)) {
          setCopied(true);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => setCopied(false), 2000);
        }
      }}
      className={
        primary
          ? "flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-accent-strong"
          : "flex items-center gap-1.5 rounded-md border border-line bg-panel-2 px-2.5 py-1.5 text-[11px] text-muted transition-colors hover:bg-panel-3 hover:text-text"
      }
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? "Kopiert!" : label}
    </button>
  );
}

type Tab = "opencode" | "claude" | "generic" | "cli";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "opencode", label: "OpenCode" },
  { id: "claude", label: "Claude Desktop" },
  { id: "generic", label: "MCP JSON" },
  { id: "cli", label: "CLI" },
];

export function AgentConnectButton() {
  const [open, setOpen] = useState(false);
  const { info, loading, error, load } = useAgentConnect(open);
  const [tab, setTab] = useState<Tab>("opencode");
  const [dotConnected, setDotConnected] = useState(false);

  // Status-Punkt am Button auch ohne geöffnetes Panel aktuell halten.
  useEffect(() => {
    let disposed = false;
    const poll = async () => {
      try {
        const data = await api.getAgentConnect();
        if (!disposed) setDotConnected(data.agentsConnected > 0);
      } catch {
        if (!disposed) setDotConnected(false);
      }
    };
    void poll();
    const t = setInterval(() => void poll(), 5000);
    return () => {
      disposed = true;
      clearInterval(t);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const agents = info?.agentsConnected ?? 0;
  const snippet =
    info == null
      ? ""
      : tab === "opencode"
        ? info.snippets.opencode
        : tab === "claude"
          ? info.snippets.claudeDesktop
          : tab === "cli"
            ? info.snippets.opencodeCli
            : info.snippets.generic;

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        title="OpenFrame mit deinem KI-Agenten verbinden (Prompt kopieren & einfügen)"
        className="ml-1 flex h-7 items-center gap-1.5 rounded-md bg-accent-soft px-2.5 text-[11px] font-medium text-accent transition-colors hover:bg-accent hover:text-white"
      >
        <PlugZap className="h-3.5 w-3.5" />
        <span className="hidden lg:inline">Connect Agent</span>
        <span
          className={`h-1.5 w-1.5 rounded-full ${dotConnected || agents > 0 ? "bg-success" : "bg-faint"}`}
          title={dotConnected ? "Agent verbunden" : "Kein Agent verbunden"}
        />
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="fade-in flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl shadow-black/60"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Agent verbinden"
          >
            <div className="flex items-center gap-3 border-b border-line px-5 py-4">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-soft text-accent">
                <Bot className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-[14px] font-semibold text-text">Connect to your Agent</h2>
                <p className="text-[11px] text-muted">Prompt kopieren, in deinen Agent einfügen – fertig, er ist connected.</p>
              </div>
              <button
                onClick={() => void load()}
                title="Status aktualisieren"
                className="flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-panel-3 hover:text-text"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              </button>
              <button
                onClick={() => setOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-panel-3 hover:text-text"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              {/* Status */}
              <div className="mb-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border border-line bg-panel-2 px-2 py-2.5">
                  <div className="text-[12px] font-semibold text-success">Verbunden</div>
                  <div className="mt-0.5 truncate text-[10px] text-faint">{info?.serverUrl ?? "…"}</div>
                </div>
                <div className="rounded-lg border border-line bg-panel-2 px-2 py-2.5">
                  <div className={`text-[12px] font-semibold ${agents > 0 ? "text-success" : "text-faint"}`}>
                    {agents > 0 ? `${agents} Agent aktiv` : "Kein Agent"}
                  </div>
                  <div className="mt-0.5 text-[10px] text-faint">
                    {info?.mode === "desktop" ? "Desktop-App" : "Dev / Source"}
                  </div>
                </div>
                <div className="rounded-lg border border-line bg-panel-2 px-2 py-2.5">
                  <div className="text-[12px] font-semibold text-text">{info?.editorsConnected ?? "–"} Editor</div>
                  <div className="mt-0.5 truncate text-[10px] text-faint" title={info?.mcpEntry}>
                    MCP-Server bereit
                  </div>
                </div>
              </div>

              {error && !info && (
                <p className="mb-4 rounded-lg border border-danger/30 bg-danger/10 p-3 text-[11px] text-danger">
                  Konnte die Verbindungsdaten nicht laden ({error}). Läuft der OpenFrame-Server unter
                  http://127.0.0.1:4321? In der Desktop-App startet er automatisch.
                </p>
              )}

              {/* Schritt 1: Prompt */}
              <h3 className="mb-1.5 text-[12px] font-semibold text-text">
                <span className="mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-accent text-[9px] font-bold text-white">1</span>
                Prompt kopieren
              </h3>
              <p className="mb-2 text-[11px] leading-relaxed text-muted">
                Füge diesen Prompt in OpenCode, Claude, Codex oder einen anderen Agenten ein. Er registriert den
                OpenFrame-MCP-Server selbst (mit deinen echten Pfaden), prüft die Verbindung mit{" "}
                <span className="font-mono text-text">list_projects</span> und meldet sich zurück.
              </p>
              {info ? (
                <CopyButton text={info.prompt} label="Connect-Prompt kopieren" primary />
              ) : (
                <div className="rounded-lg border border-line bg-panel-2 px-4 py-2.5 text-center text-[11px] text-faint">
                  Lade Prompt…
                </div>
              )}

              {/* Schritt 2: Snippets */}
              <h3 className="mb-1.5 mt-5 text-[12px] font-semibold text-text">
                <span className="mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-accent text-[9px] font-bold text-white">2</span>
                Oder selbst eintragen
              </h3>
              <p className="mb-2 text-[11px] text-muted">
                Kein Prompt nötig, wenn du die Config lieber direkt einfügst:
              </p>
              <div className="overflow-hidden rounded-lg border border-line">
                <div className="flex items-center gap-1 border-b border-line bg-panel-2 px-2 py-1.5">
                  {TABS.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => setTab(t.id)}
                      className={`rounded-md px-2.5 py-1 text-[11px] transition-colors ${
                        tab === t.id ? "bg-accent text-white" : "text-muted hover:bg-panel-3 hover:text-text"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                  <span className="flex-1" />
                  {info && <CopyButton text={snippet} label="Kopieren" />}
                </div>
                <pre className="max-h-64 overflow-auto bg-canvas p-3 font-mono text-[10.5px] leading-relaxed text-muted">
                  {info ? snippet : "Lade Snippet…"}
                </pre>
              </div>

              {/* Schritt 3: Prüfen */}
              <h3 className="mb-1.5 mt-5 text-[12px] font-semibold text-text">
                <span className="mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-accent text-[9px] font-bold text-white">3</span>
                Prüfen
              </h3>
              <ol className="list-decimal space-y-1 pl-5 text-[11px] leading-relaxed text-muted">
                <li>Agenten-Client neu laden (MCP-Server werden neu erkannt).</li>
                <li>
                  Sag dem Agenten z.&nbsp;B.: <em>„Liste meine OpenFrame-Projekte“</em> – grüner Punkt hier oben = verbunden.
                </li>
                <li>Änderungen des Agenten erscheinen sofort live auf der Leinwand.</li>
              </ol>
              {info?.installDir && (
                <p className="mt-4 truncate font-mono text-[10px] text-faint" title={info.installDir}>
                  Installiert in: {info.installDir}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
