import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlignHorizontalDistributeCenter,
  AlignHorizontalJustifyCenter,
  AlignVerticalDistributeCenter,
  AlignVerticalJustifyCenter,
  ArrowDown,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUp,
  ArrowUpToLine,
  ArrowDownToLine,
  ChevronsDown,
  ChevronsUp,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Download,
  FileCode,
  Eye,
  EyeOff,
  Focus,
  Frame,
  Group,
  Lock,
  Maximize2,
  SquareDashed,
  Trash2,
  Ungroup,
  Unlock,
  ZoomIn,
} from "lucide-react";
import { findNode, getActivePage } from "@openframe/shared";
import { useEditor } from "../store/editor";
import { copyTargetAsPng, copyTargetAsSvg, exportTargetKey, resolveExportTarget } from "../lib/export";
import { insertImageFiles } from "../lib/imageInsert";

interface MenuItem {
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  disabled?: boolean;
  separatorBefore?: boolean;
  onSelect: () => void;
}

async function pasteFromClipboard(world?: { x: number; y: number }): Promise<void> {
  const state = useEditor.getState();
  if (state.clipboard.length) {
    state.pasteClipboard();
    return;
  }
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const type = item.types.find((entry) => entry.startsWith("image/"));
      if (!type) continue;
      const blob = await item.getType(type);
      const file = new File([blob], "clipboard.png", { type });
      await insertImageFiles([file], world);
      return;
    }
  } catch {
    /* System-Zwischenablage nicht verfügbar oder leer */
  }
}

function icon(children: ReactNode): ReactNode {
  return <span className="flex h-3.5 w-3.5 items-center justify-center">{children}</span>;
}

export function ContextMenu() {
  const menu = useEditor((s) => s.contextMenu);
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      useEditor.getState().closeContextMenu();
    };
    const close = () => useEditor.getState().closeContextMenu();
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    window.addEventListener("wheel", close, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
      window.removeEventListener("wheel", close);
    };
  }, [menu]);

  useLayoutEffect(() => {
    if (!menu) return;
    const el = menuRef.current;
    const width = el?.offsetWidth ?? 250;
    const height = el?.offsetHeight ?? 320;
    const margin = 8;
    const left = Math.max(margin, Math.min(menu.x, window.innerWidth - width - margin));
    const top = Math.max(margin, Math.min(menu.y, window.innerHeight - height - margin));
    setPos({ left, top });
  }, [menu, doc, selection.length]);

  const items = useMemo<MenuItem[]>(() => {
    if (!menu || !doc) return [];
    const state = useEditor.getState();
    const page = getActivePage(doc);

    if (menu.kind === "canvas") {
      const world = menu.world ?? { x: 0, y: 0 };
      return [
        {
          label: "Hier einfügen",
          icon: icon(<ClipboardPaste className="h-3 w-3" />),
          shortcut: "Strg+V",
          onSelect: () => void pasteFromClipboard(world),
        },
        {
          label: "Zoom auf 100%",
          icon: icon(<ZoomIn className="h-3 w-3" />),
          shortcut: "Shift+0",
          separatorBefore: true,
          onSelect: () => window.dispatchEvent(new CustomEvent("openframe:zoom-reset")),
        },
        {
          label: "Alles einpassen",
          icon: icon(<Maximize2 className="h-3 w-3" />),
          shortcut: "Shift+1",
          onSelect: () => window.dispatchEvent(new CustomEvent("openframe:fit")),
        },
        {
          label: "Auf Auswahl zoomen",
          icon: icon(<Focus className="h-3 w-3" />),
          shortcut: "Shift+2",
          disabled: selection.length === 0,
          onSelect: () => window.dispatchEvent(new CustomEvent("openframe:zoom-selection")),
        },
        {
          label: "Neues Frame erstellen",
          icon: icon(<SquareDashed className="h-3 w-3" />),
          shortcut: "F",
          separatorBefore: true,
          onSelect: () => state.createFrameAt(world.x, world.y),
        },
      ];
    }

    const node = menu.nodeId ? findNode(page.children, menu.nodeId) : null;
    if (!node) return [];

    const selected = selection
      .map((id) => findNode(page.children, id))
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
    const effectiveSelection = selected.length ? selection : [node.id];
    const hasGroup = selected.some((entry) => entry.type === "group");
    const selectedCount = selected.length || 1;
    const resolved = resolveExportTarget(doc, effectiveSelection);

    return [
      {
        label: "Kopieren",
        icon: icon(<Copy className="h-3 w-3" />),
        shortcut: "Strg+C",
        onSelect: () => state.copySelected(),
      },
      {
        label: "Einfügen",
        icon: icon(<ClipboardPaste className="h-3 w-3" />),
        shortcut: "Strg+V",
        onSelect: () => void pasteFromClipboard(),
      },
      {
        label: "Duplizieren",
        icon: icon(<CopyPlus className="h-3 w-3" />),
        shortcut: "Strg+D",
        onSelect: () => state.duplicateSelected(),
      },
      {
        label: "Löschen",
        icon: icon(<Trash2 className="h-3 w-3" />),
        shortcut: "Entf",
        onSelect: () => state.deleteSelected(),
      },
      {
        label: "Nach vorne bringen",
        icon: icon(<ArrowUp className="h-3 w-3" />),
        shortcut: "]",
        separatorBefore: true,
        onSelect: () => state.bringForward(),
      },
      {
        label: "Ganz nach vorne",
        icon: icon(<ChevronsUp className="h-3 w-3" />),
        shortcut: "Strg+]",
        onSelect: () => state.bringToFront(),
      },
      {
        label: "Nach hinten senden",
        icon: icon(<ArrowDown className="h-3 w-3" />),
        shortcut: "[",
        onSelect: () => state.sendBackward(),
      },
      {
        label: "Ganz nach hinten",
        icon: icon(<ChevronsDown className="h-3 w-3" />),
        shortcut: "Strg+[",
        onSelect: () => state.sendToBack(),
      },
      {
        label: "Gruppieren",
        icon: icon(<Group className="h-3 w-3" />),
        shortcut: "Strg+G",
        disabled: selectedCount < 2,
        separatorBefore: true,
        onSelect: () => state.groupSelected(),
      },
      {
        label: "Gruppierung aufheben",
        icon: icon(<Ungroup className="h-3 w-3" />),
        shortcut: "Strg+Shift+G",
        disabled: !hasGroup,
        onSelect: () => state.ungroupSelected(),
      },
      {
        label: "In Frame umwandeln",
        icon: icon(<Frame className="h-3 w-3" />),
        shortcut: "Strg+Alt+G",
        disabled: selectedCount === 1 && node.type === "frame",
        onSelect: () => state.convertSelectionToFrame(),
      },
      {
        label: "Links ausrichten",
        icon: icon(<ArrowLeftToLine className="h-3 w-3" />),
        disabled: selectedCount < 2,
        separatorBefore: true,
        onSelect: () => state.alignSelection("left"),
      },
      {
        label: "Horizontal zentrieren",
        icon: icon(<AlignHorizontalJustifyCenter className="h-3 w-3" />),
        disabled: selectedCount < 2,
        onSelect: () => state.alignSelection("hcenter"),
      },
      {
        label: "Rechts ausrichten",
        icon: icon(<ArrowRightToLine className="h-3 w-3" />),
        disabled: selectedCount < 2,
        onSelect: () => state.alignSelection("right"),
      },
      {
        label: "Oben ausrichten",
        icon: icon(<ArrowUpToLine className="h-3 w-3" />),
        disabled: selectedCount < 2,
        onSelect: () => state.alignSelection("top"),
      },
      {
        label: "Vertikal zentrieren",
        icon: icon(<AlignVerticalJustifyCenter className="h-3 w-3" />),
        disabled: selectedCount < 2,
        onSelect: () => state.alignSelection("vcenter"),
      },
      {
        label: "Unten ausrichten",
        icon: icon(<ArrowDownToLine className="h-3 w-3" />),
        disabled: selectedCount < 2,
        onSelect: () => state.alignSelection("bottom"),
      },
      {
        label: "Horizontal verteilen",
        icon: icon(<AlignHorizontalDistributeCenter className="h-3 w-3" />),
        disabled: selectedCount < 3,
        onSelect: () => state.distributeSelection("horizontal"),
      },
      {
        label: "Vertikal verteilen",
        icon: icon(<AlignVerticalDistributeCenter className="h-3 w-3" />),
        disabled: selectedCount < 3,
        onSelect: () => state.distributeSelection("vertical"),
      },
      {
        label: "Sichtbarkeit umschalten",
        icon: icon(node.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />),
        separatorBefore: true,
        onSelect: () => state.toggleSelectedVisibility(),
      },
      {
        label: node.locked ? "Entsperren" : "Sperren",
        icon: icon(node.locked ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />),
        onSelect: () => state.toggleSelectedLock(),
      },
      {
        label: "Als PNG kopieren",
        icon: icon(<Copy className="h-3 w-3" />),
        separatorBefore: true,
        onSelect: () => {
          void copyTargetAsPng(resolved.target, {
            scale: 2,
            includeEffects: state.exportIncludeEffects,
          }).catch((error) => console.error("[openframe] PNG in Zwischenablage kopieren fehlgeschlagen", error));
        },
      },
      {
        label: "Als SVG kopieren",
        icon: icon(<FileCode className="h-3 w-3" />),
        onSelect: () => {
          const liveDoc = useEditor.getState().doc;
          void copyTargetAsSvg(resolved.target, {
            includeEffects: state.exportIncludeEffects,
            metadata: liveDoc
              ? {
                  title: resolved.target.name,
                  description: liveDoc.name,
                  createdAt: liveDoc.createdAt,
                  updatedAt: liveDoc.updatedAt,
                  generator: "OpenFrame",
                }
              : undefined,
          }).catch((error) => console.error("[openframe] SVG in Zwischenablage kopieren fehlgeschlagen", error));
        },
      },
      {
        label: "Exportieren…",
        icon: icon(<Download className="h-3 w-3" />),
        onSelect: () => {
          const liveDoc = useEditor.getState().doc;
          if (!liveDoc) return;
          const key = exportTargetKey(liveDoc, effectiveSelection);
          const presets = useEditor.getState().exportPresets[key];
          if (!presets?.length) useEditor.getState().addExportPreset(key);
          useEditor.getState().focusExport();
        },
      },
    ];
  }, [menu, doc, selection]);

  if (!menu || !doc) return null;

  return (
    <div
      ref={menuRef}
      data-testid="context-menu"
      role="menu"
      className="fixed z-[1000] min-w-[244px] max-w-[300px] overflow-hidden rounded-md border border-[#383838] bg-[#2C2C2C] py-1 text-[11px] shadow-2xl shadow-black/60"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item, index) => (
        <div key={item.label}>
          {item.separatorBefore && index > 0 && <div className="my-1 h-px bg-[#3f3f3f]" />}
          <button
            type="button"
            role="menuitem"
            data-menu-item={item.label}
            disabled={item.disabled}
            onClick={() => {
              if (item.disabled) return;
              useEditor.getState().closeContextMenu();
              item.onSelect();
            }}
            className={`group flex h-7 w-full items-center gap-2 px-2.5 text-left leading-none transition-colors ${
              item.disabled
                ? "cursor-default text-[#6f6f6f]"
                : "cursor-default text-[#e8e8e8] hover:bg-[#0D99FF] hover:text-white"
            }`}
          >
            <span className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center ${item.disabled ? "opacity-50" : "opacity-85"}`}>
              {item.icon}
            </span>
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.shortcut && (
              <span
                className={`ml-4 shrink-0 text-[10px] tabular-nums ${
                  item.disabled ? "text-[#5f5f5f]" : "text-[#9a9a9a] group-hover:text-white/80"
                }`}
              >
                {item.shortcut}
              </span>
            )}
          </button>
        </div>
      ))}
    </div>
  );
}
