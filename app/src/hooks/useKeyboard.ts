import { useEffect } from "react";
import type { Tool } from "@openframe/shared";
import { findNode, getActivePage } from "@openframe/shared";
import { useEditor } from "../store/editor";

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

const TOOLS: Record<string, Tool> = {
  v: "select",
  f: "frame",
  r: "rectangle",
  o: "ellipse",
  t: "text",
  h: "hand",
};

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
}

export function useKeyboardShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isTypingTarget(event.target)) return;
      const state = useEditor.getState();
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

      // Jede andere Taste schließt ein offenes Kontextmenü; Escape schließt nur.
      if (state.contextMenu) {
        state.closeContextMenu();
        if (key === "escape") {
          event.preventDefault();
          return;
        }
      }

      if (mod) {
        if (event.altKey && key === "g") {
          event.preventDefault();
          state.convertSelectionToFrame();
          return;
        }
        if (key === "g") {
          event.preventDefault();
          if (event.shiftKey) state.ungroupSelected();
          else state.groupSelected();
          return;
        }
        if (key === "z") {
          event.preventDefault();
          if (event.shiftKey) state.redo();
          else state.undo();
          return;
        }
        if (key === "y") {
          event.preventDefault();
          state.redo();
          return;
        }
        if (key === "s") {
          event.preventDefault();
          void state.saveNow();
          return;
        }
        if (key === "d") {
          event.preventDefault();
          state.duplicateSelected();
          return;
        }
        if (key === "a") {
          event.preventDefault();
          const doc = state.doc;
          if (doc) state.setSelection(getActivePage(doc).children.map((node) => node.id));
          return;
        }
        if (key === "c") {
          event.preventDefault();
          state.copySelected();
          return;
        }
        if (key === "v") {
          if (state.clipboard.length) {
            event.preventDefault();
            state.pasteClipboard();
          }
          return;
        }
        if (event.code === "BracketRight" || key === "]") {
          event.preventDefault();
          state.bringToFront();
          return;
        }
        if (event.code === "BracketLeft" || key === "[") {
          event.preventDefault();
          state.sendToBack();
          return;
        }
        // Standard-Zoom-Kürzel (#84): Str/Cmd + Plus/Minus/0 – verhindert auch das Browser-Zoomen.
        if (key === "=" || key === "+" || event.code === "NumpadAdd") {
          event.preventDefault();
          window.dispatchEvent(new CustomEvent("openframe:zoom-in"));
          return;
        }
        if (key === "-" || key === "_" || event.code === "NumpadSubtract") {
          event.preventDefault();
          window.dispatchEvent(new CustomEvent("openframe:zoom-out"));
          return;
        }
        if (key === "0" || event.code === "Numpad0") {
          event.preventDefault();
          window.dispatchEvent(new CustomEvent("openframe:zoom-reset"));
          return;
        }
        return;
      }

      if (key === "delete" || key === "backspace") {
        event.preventDefault();
        state.deleteSelected();
        return;
      }
      if (key === "escape") {
        state.setSelection([]);
        state.setEditingText(null);
        state.setTool("select");
        return;
      }
      if (key === "enter") {
        const doc = state.doc;
        const id = state.selection[0];
        const node = doc && id ? findNode(getActivePage(doc).children, id) : null;
        if (node?.type === "text") {
          event.preventDefault();
          state.pushHistory();
          state.setEditingText(node.id);
        }
        return;
      }

      if (event.shiftKey && (event.code === "Digit0" || key === ")")) {
        event.preventDefault();
        window.dispatchEvent(new CustomEvent("openframe:zoom-reset"));
        return;
      }
      if (event.shiftKey && (event.code === "Digit1" || event.key === "!")) {
        event.preventDefault();
        window.dispatchEvent(new CustomEvent("openframe:fit"));
        return;
      }
      if (event.shiftKey && event.code === "Digit2") {
        event.preventDefault();
        window.dispatchEvent(new CustomEvent("openframe:zoom-selection"));
        return;
      }

      if (event.code === "BracketRight" || key === "]") {
        event.preventDefault();
        state.bringForward();
        return;
      }
      if (event.code === "BracketLeft" || key === "[") {
        event.preventDefault();
        state.sendBackward();
        return;
      }

      if (key === "i") {
        window.dispatchEvent(new CustomEvent("openframe:insert-image"));
        return;
      }

      const arrow = ARROWS[event.key];
      if (arrow) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        state.nudgeSelection(arrow[0] * step, arrow[1] * step);
        return;
      }

      const tool = TOOLS[key];
      if (tool) state.setTool(tool);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
