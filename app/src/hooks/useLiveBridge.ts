import { useEffect } from "react";
import type { AgentRequest } from "@openframe/shared";
import { findNode } from "@openframe/shared";
import { useEditor } from "../store/editor";
import { nodeSvg, rasterizeSvg } from "../lib/export";

interface BridgeRequestMessage {
  type: "request";
  id: string;
  request: AgentRequest;
}

function svgPixelSize(svg: string): { width: number; height: number } {
  const root = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? "";
  const width = /\bwidth="([\d.]+)"/i.exec(root)?.[1];
  const height = /\bheight="([\d.]+)"/i.exec(root)?.[1];
  return {
    width: Math.max(1, Math.round(width ? Number(width) : 1200)),
    height: Math.max(1, Math.round(height ? Number(height) : 800)),
  };
}

async function handleRequest(request: AgentRequest): Promise<unknown> {
  const state = useEditor.getState();
  switch (request.kind) {
    case "apply_ops": {
      const document = state.applyRemoteOps(request.ops);
      const save = await useEditor.getState().saveNow();
      if (save.status === "conflict") {
        // Dem Agenten einen lesbaren Fehler mit aktuellem Stand geben (#31):
        // Der Editor zeigt parallel den Übernehmen/Überschreiben-Dialog.
        throw new Error(
          `Speicherkonflikt: Der Server führt Revision ${save.revision}, die Änderungen konnten nicht auf der veralteten Basis gespeichert werden. ` +
            `Bitte mit get_document den aktuellen Stand laden, die Ops erneut anwenden und speichern. Der aktuelle Serverstand liegt im Editor-Konfliktdialog vor.`,
        );
      }
      return { document, revision: save.status === "saved" ? save.revision : undefined };
    }
    case "get_document": {
      if (!state.doc) throw new Error("Kein Dokument geöffnet");
      return { document: state.doc };
    }
    case "export_frame": {
      const doc = state.doc;
      if (!doc) throw new Error("Kein Dokument geöffnet");
      const frame = doc.pages.map((page) => findNode(page.children, request.frameId)).find((node) => node !== null);
      if (!frame) throw new Error(`Frame ${request.frameId} nicht gefunden`);
      const rendered = await nodeSvg(frame, request.scale ?? 2);
      if (request.format === "svg") {
        const size = svgPixelSize(rendered.svg);
        return { svg: rendered.svg, width: size.width, height: size.height, name: frame.name };
      }
      const png = await rasterizeSvg(rendered.svg);
      return { png: png.dataUrl, width: png.width, height: png.height, name: frame.name };
    }
    default:
      throw new Error(`Nicht unterstützter Request: ${(request as { kind: string }).kind}`);
  }
}

/**
 * Verbindet das Frontend mit dem lokalen OpenFrame-Server.
 * Eingehende Agent-Requests werden auf dem aktuellen Dokument ausgeführt.
 */
export function useLiveBridge(projectId: string | null): void {
  useEffect(() => {
    if (!projectId) return;
    let disposed = false;
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const connect = () => {
      if (disposed) return;
      const base =
        (import.meta.env.VITE_WS_URL as string | undefined) ??
        `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`;
      const ws = new WebSocket(`${base.replace(/\/$/, "")}/ws?role=editor&projectId=${encodeURIComponent(projectId)}`);
      socket = ws;

      ws.onopen = () => {
        attempt = 0;
        useEditor.getState().setLiveConnected(true);
      };
      ws.onclose = () => {
        if (disposed) return;
        // Exponentielles Backoff mit Jitter (#55): 2 s → 4 s → … → max. 30 s,
        // statt starrer 2-s-Schleife gegen einen dauerhaft toten Server.
        const delay = Math.min(30_000, 2000 * 2 ** attempt) + Math.floor(Math.random() * 500);
        attempt += 1;
        useEditor.getState().setLiveConnected(false, delay);
        retry = setTimeout(connect, delay);
      };
      ws.onerror = () => ws.close();
      ws.onmessage = async (event: MessageEvent<string>) => {
        let message: BridgeRequestMessage;
        try {
          message = JSON.parse(event.data) as BridgeRequestMessage;
        } catch {
          return;
        }
        if (message.type !== "request") return;
        try {
          const result = await handleRequest(message.request);
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "response", id: message.id, ok: true, result }));
          }
        } catch (error) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: "response",
                id: message.id,
                ok: false,
                error: error instanceof Error ? error.message : String(error),
              }),
            );
          }
        }
      };
    };

    connect();

    return () => {
      disposed = true;
      if (retry) clearTimeout(retry);
      socket?.close();
      useEditor.getState().setLiveConnected(false);
    };
  }, [projectId]);
}
