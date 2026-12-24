import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Check, CheckCircle2, Copy, Monitor, PlugZap, RefreshCw, X } from "lucide-react";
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
      /* Clipboard nicht verfügbar – Rückgabewert bleibt false */
    }
    ta.remove();
    return ok;
  }
}

function useAgentConnect() {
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
    void load();
    // Status ständig aktuell halten – Button UND Panel zeigen Änderungen sofort.
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [load]);

  return { info, loading, error, load };
}

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff) || diff < 0) return "";
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "gerade eben verbunden";
  if (minutes < 60) return `vor ${minutes} Min. verbunden`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `vor ${hours} Std. verbunden`;
  return `seit ${new Date(iso).toLocaleDateString("de-DE")} verbunden`;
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
          : "titlebar-no-drag flex items-center gap-1.5 rounded-md border border-line bg-panel-2 px-2.5 py-1.5 text-[11px] text-muted transition-colors hover:bg-panel-3 hover:text-text"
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

function StepBadge({ n }: { n: number }) {
  return (
    <span className="mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-accent text-[9px] font-bold text-white">
      {n}
    </span>
  );
}

export function AgentConnectButton() {
  const [open, setOpen] = useState(false);
  const { info, loading, error, load } = useAgentConnect();
  const [tab, setTab] = useState<Tab>("opencode");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const agents = info?.agents ?? [];
  const editors = info?.editors ?? [];
  const connected = agents.length > 0;
  const agentNames = agents.map((a) => a.name).join(", ");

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
        title={
          connected
            ? `Agent Connected: ${agentNames} – Änderungen erscheinen live. Klicken für Details.`
            : "Mit deinem KI-Agenten verbinden: Prompt kopieren & einfügen"
        }
        className={`ml-1 flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-colors ${
          connected
            ? "bg-success/15 text-success hover:bg-success/25"
            : "bg-accent-soft text-accent hover:bg-accent hover:text-white"
        }`}
      >
        {connected ? <CheckCircle2 className="h-3.5 w-3.5" /> : <PlugZap className="h-3.5 w-3.5" />}
        <span className="hidden lg:inline">{connected ? "Agent Connected" : "Connect Agent"}</span>
        <span
          className={`h-1.5 w-1.5 rounded-full ${connected ? "animate-pulse bg-success" : "bg-faint"}`}
          title={connected ? "Agent verbunden" : "Kein Agent verbunden"}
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
              {/* Status-Banner */}
              {connected ? (
                <div className="mb-4 flex items-start gap-3 rounded-xl border border-success/40 bg-success/10 px-4 py-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-success">
                      Agent Connected{agentNames ? `: ${agentNames}` : ""}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                      {agents.length === 1 ? "Dein Agent" : `${agents.length} Agenten`} können jetzt live auf dieser
                      Leinwand bauen – Änderungen erscheinen sofort, ganz ohne Kopieren oder Neustart. Du kannst
                      direkt loslegen, z.&nbsp;B.: <em>„Baue eine Landingpage in OpenFrame“</em>.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="mb-4 flex items-start gap-3 rounded-xl border border-line bg-panel-2 px-4 py-3">
                  <PlugZap className="mt-0.5 h-5 w-5 shrink-0 text-faint" />
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-text">Noch kein Agent verbunden</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                      Kopiere den Prompt aus Schritt 1 und füge ihn in deinen Agenten ein (OpenCode, Claude, Codex,
                      …). Sobald er connected ist, erscheint er hier unten mit Namen – dann steht oben rechts auch{" "}
                      <span className="font-medium text-success">„Agent Connected“</span>.
                    </p>
                  </div>
                </div>
              )}

              {error && !info && (
                <p className="mb-4 rounded-lg border border-danger/30 bg-danger/10 p-3 text-[11px] text-danger">
                  Konnte die Verbindungsdaten nicht laden ({error}). Läuft der OpenFrame-Server unter
                  http://127.0.0.1:4321? In der Desktop-App startet er automatisch.
                </p>
              )}

              {/* Wer ist verbunden? */}
              <h3 className="mb-2 text-[12px] font-semibold text-text">Wer ist gerade verbunden?</h3>
              <div className="mb-5 space-y-1.5">
                {agents.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-line px-3 py-2.5 text-[11px] text-faint">
                    Aktuell ist kein Agent verbunden.
                  </p>
                ) : (
                  agents.map((agent) => (
                    <div
                      key={agent.id}
                      className="flex items-center gap-2.5 rounded-lg border border-success/30 bg-success/5 px-3 py-2"
                    >
                      <span className="relative flex h-2 w-2 shrink-0">
                        <span className="absolute h-full w-full animate-ping rounded-full bg-success opacity-60" />
                        <span className="h-2 w-2 rounded-full bg-success" />
                      </span>
                      <Bot className="h-4 w-4 shrink-0 text-accent" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] font-medium text-text">{agent.name}</p>
                        <p className="text-[10px] text-faint">{relativeTime(agent.connectedAt)}</p>
                      </div>
                      <span className="shrink-0 rounded-full border border-success/40 bg-success/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-success">
                        Connected
                      </span>
                    </div>
                  ))
                )}
                {editors.map((editor) => (
                  <div key={editor.id} className="flex items-center gap-2.5 rounded-lg border border-line bg-panel-2 px-3 py-2">
                    <Monitor className="h-4 w-4 shrink-0 text-faint" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12px] text-muted">{editor.name === "Editor" ? "Dieser Editor" : editor.name}</p>
                      <p className="text-[10px] text-faint">{relativeTime(editor.connectedAt)}</p>
                    </div>
                    <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-faint">
                      Fenster
                    </span>
                  </div>
                ))}
                {info && (
                  <p className="pt-0.5 text-[10px] text-faint">
                    Server: <span className="font-mono">{info.serverUrl}</span> · Modus:{" "}
                    {info.mode === "desktop" ? "Desktop-App" : "Dev / Source"} · aktualisiert sich automatisch
                  </p>
                )}
              </div>

              {/* Schritt 1: Prompt */}
              <h3 className="mb-1.5 text-[12px] font-semibold text-text">
                <StepBadge n={1} />
                Prompt kopieren
              </h3>
              <p className="mb-2 text-[11px] leading-relaxed text-muted">
                Füge diesen Prompt in deinen Agenten ein. Er richtet den OpenFrame-MCP-Server selbst ein (mit deinen
                echten Pfaden), trägt dabei seinen eigenen Namen ein und prüft die Verbindung mit{" "}
                <span className="font-mono text-text">list_projects</span>.
              </p>
              {info ? (
                <CopyButton text={info.prompt} label="Connect-Prompt kopieren" primary />
              ) : (
                <div className="rounded-lg border border-line bg-panel-2 px-4 py-2.5 text-center text-[11px] text-faint">
                  Lade Prompt…
                </div>
              )}

              {/* Schritt 2: Warten */}
              <h3 className="mb-1.5 mt-5 text-[12px] font-semibold text-text">
                <StepBadge n={2} />
                Einfügen &amp; kurz warten
              </h3>
              <p className="text-[11px] leading-relaxed text-muted">
                Der Agent meldet sich mit der Projektliste zurück. In diesem Panel taucht er dann unter „Wer ist
                gerade verbunden?“ auf – ganz automatisch, ohne dass du etwas neu laden musst. Falls dein
                Agent-Client einen Neustart braucht, um neue MCP-Server zu sehen, starte ihn einmal neu.
              </p>

              {/* Schritt 3: Snippets */}
              <h3 className="mb-1.5 mt-5 text-[12px] font-semibold text-text">
                <StepBadge n={3} />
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
