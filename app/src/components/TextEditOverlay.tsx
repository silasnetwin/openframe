import { useEffect, useRef } from "react";
import type { SceneNode } from "@openframe/shared";
import { useEditor } from "../store/editor";

export function TextEditOverlay({
  node,
  rect,
  zoom,
}: {
  node: SceneNode;
  rect: { x: number; y: number; width: number; height: number };
  zoom: number;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const updateNode = useEditor((s) => s.updateNode);
  const setEditingText = useEditor((s) => s.setEditingText);
  const text = node.text;

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  if (!text) return null;

  return (
    <textarea
      ref={ref}
      defaultValue={text.content}
      spellCheck={false}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onChange={(event) => updateNode(node.id, { text: { content: event.target.value } }, { history: false })}
      onBlur={() => setEditingText(null)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
      style={{
        left: rect.x - 4,
        top: rect.y - 4,
        width: Math.max(140, rect.width + 8),
        minHeight: Math.max(28, rect.height + 8),
        fontSize: Math.max(8, text.fontSize * zoom),
        fontFamily: text.fontFamily,
        fontWeight: text.fontWeight,
        lineHeight: text.lineHeight,
        letterSpacing: text.letterSpacing * zoom,
        textAlign: text.align,
      }}
      className="absolute z-30 resize rounded-md border border-accent bg-[#12131a]/95 p-1 text-white shadow-2xl outline-none"
    />
  );
}
