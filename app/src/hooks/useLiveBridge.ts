import { useEffect } from "react";
import type { AgentRequest } from "@openframe/shared";
import { findNode, renderNodeSvg } from "@openframe/shared";
import { useEditor } from "../store/editor";
import { rasterizeSvg } from "../lib/export";

interface BridgeRequestMessage {
  type: "request";
  id: string;
  request: AgentRequest;
}

async function handleRequest(request: AgentRequest): Promise<unknown> {
  const state = useEditor.getState();
  switch (request.kind) {
    case "apply_ops": {
      const document = state.applyRemoteOps(request.ops);
      await useEditor.getState().saveNow();
      return { document };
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
      const rendered = renderNodeSvg(frame, { scale: request.scale ?? 2 });
      if (request.format === "svg") {
        return { svg: rendered.svg, width: rendered.width, height: rendered.height, name: frame.name };
      }
      const png = await rasterizeSvg(rendered.svg);
      return { png: png.dataUrl, width: rendered.width, height: rendered.height, name: frame.name };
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

    const connect = () => {
      if (disposed) return;
      const base =
        (import.meta.env.VITE_WS_URL as string | undefined) ??
        `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`;
      const ws = new WebSocket(`${base.replace(/\/$/, "")}/ws?role=editor&projectId=${encodeURIComponent(projectId)}`);
      socket = ws;

      ws.onopen = () => useEditor.getState().setLiveConnected(true);
      ws.onclose = () => {
        useEditor.getState().setLiveConnected(false);
        if (!disposed) retry = setTimeout(connect, 2000);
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
