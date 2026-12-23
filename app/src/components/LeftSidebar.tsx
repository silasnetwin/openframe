import { useState, type ReactNode } from "react";
import type { SceneNode } from "@openframe/shared";
import { applyOps, createPage, getActivePage } from "@openframe/shared";
import { ChevronRight, Circle, Eye, EyeOff, File, Frame, Image as ImageIcon, Layers, Lock, PenTool, Plus, Square, Trash2, Type, Unlock } from "lucide-react";
import { useEditor } from "../store/editor";

const TYPE_ICONS: Record<SceneNode["type"], ReactNode> = {
  frame: <Frame className="h-3 w-3" />,
  group: <Layers className="h-3 w-3" />,
  rectangle: <Square className="h-3 w-3" />,
  ellipse: <Circle className="h-3 w-3" />,
  text: <Type className="h-3 w-3" />,
  vector: <PenTool className="h-3 w-3" />,
  image: <ImageIcon className="h-3 w-3" />,
};

/* ------------------------------------------------------------------ */
/* Seiten                                                              */
/* ------------------------------------------------------------------ */

function PagesPanel() {
  const doc = useEditor((s) => s.doc);
  const setActivePage = useEditor((s) => s.setActivePage);
  const commit = useEditor((s) => s.commit);
  const setSelection = useEditor((s) => s.setSelection);
  const [renamingId, setRenamingId] = useState<string | null>(null);

  if (!doc) return null;

  const addPage = () => {
    const page = createPage(`Seite ${doc.pages.length + 1}`);
    commit((d) => applyOps(d, [{ op: "add_page", page, setActive: true }]));
    setSelection([]);
  };

  const removePage = (id: string) => {
    if (doc.pages.length <= 1) return;
    commit((d) => applyOps(d, [{ op: "delete_page", pageId: id }]));
    setSelection([]);
  };

  const renamePage = (id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed || doc.pages.some((page) => page.id === id && page.name === trimmed)) return;
    commit((d) => applyOps(d, [{ op: "update_page", pageId: id, patch: { name: trimmed } }]));
  };

  return (
    <div className="shrink-0">
      <header className="flex h-8 items-center justify-between px-3">
        <span className="text-[11px] font-semibold text-text/90">Seiten</span>
        <button onClick={addPage} title="Neue Seite" className="text-faint transition-colors hover:text-text">
          <Plus className="h-3.5 w-3.5" />
        </button>
      </header>
      <div className="max-h-40 overflow-y-auto px-1.5 pb-2">
        {doc.pages.map((page) => {
          const active = page.id === doc.activePageId;
          return (
            <div
              key={page.id}
              onClick={() => setActivePage(page.id)}
              onDoubleClick={() => setRenamingId(page.id)}
              className={`group flex h-7 cursor-default items-center gap-1.5 rounded px-1.5 text-[11px] transition-colors ${
                active ? "bg-accent-soft text-text" : "text-muted hover:bg-panel-2 hover:text-text"
              }`}
            >
              <File className={`h-3 w-3 shrink-0 ${active ? "text-accent" : "opacity-60"}`} />
              {renamingId === page.id ? (
                <input
                  autoFocus
                  defaultValue={page.name}
                  onClick={(event) => event.stopPropagation()}
                  onBlur={(event) => {
                    renamePage(page.id, event.target.value);
                    setRenamingId(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                    if (event.key === "Escape") {
                      event.currentTarget.value = page.name;
                      event.currentTarget.blur();
                    }
                  }}
                  className="min-w-0 flex-1 rounded border border-accent/60 bg-panel-2 px-1 py-0.5 text-[11px] text-text outline-none"
                />
              ) : (
                <span className="min-w-0 flex-1 truncate">{page.name}</span>
              )}
              {doc.pages.length > 1 && (
                <button
                  onClick={(event) => {
                    event.stopPropagation();
                    removePage(page.id);
                  }}
                  title="Seite löschen"
                  className="hidden text-faint transition-colors hover:text-danger group-hover:block"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Ebenen                                                              */
/* ------------------------------------------------------------------ */

function LayerRow({ node, depth }: { node: SceneNode; depth: number }) {
  const selected = useEditor((s) => s.selection.includes(node.id));
  const setSelection = useEditor((s) => s.setSelection);
  const toggleSelection = useEditor((s) => s.toggleSelection);
  const updateNode = useEditor((s) => s.updateNode);
  const [collapsed, setCollapsed] = useState(false);
  const [renaming, setRenaming] = useState(false);

  const hasChildren = (node.children?.length ?? 0) > 0;

  return (
    <>
      <div
        onClick={(event) => {
          if (event.shiftKey) toggleSelection(node.id);
          else setSelection([node.id]);
        }}
        onDoubleClick={() => setRenaming(true)}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          const state = useEditor.getState();
          if (!state.selection.includes(node.id)) state.setSelection([node.id]);
          state.openContextMenu({ x: event.clientX, y: event.clientY, kind: "node", nodeId: node.id });
        }}
        className={`group flex h-7 cursor-default items-center gap-1 pr-1.5 text-[11px] transition-colors ${
          selected ? "bg-accent-soft text-text" : "text-muted hover:bg-panel-2 hover:text-text"
        } ${node.visible ? "" : "opacity-55"}`}
        style={{ paddingLeft: 6 + depth * 12 }}
      >
        <button
          onClick={(event) => {
            event.stopPropagation();
            setCollapsed((c) => !c);
          }}
          className={`flex h-4 w-4 shrink-0 items-center justify-center ${hasChildren ? "text-faint hover:text-text" : "pointer-events-none opacity-0"}`}
        >
          <ChevronRight className={`h-3 w-3 transition-transform ${collapsed ? "" : "rotate-90"}`} />
        </button>
        <span className={`shrink-0 ${selected ? "text-accent" : "opacity-60"}`}>{TYPE_ICONS[node.type]}</span>
        {renaming ? (
          <input
            autoFocus
            defaultValue={node.name}
            onClick={(event) => event.stopPropagation()}
            onBlur={(event) => {
              const value = event.target.value.trim();
              if (value && value !== node.name) updateNode(node.id, { name: value });
              setRenaming(false);
            }}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") {
                event.currentTarget.value = node.name;
                event.currentTarget.blur();
              }
            }}
            className="min-w-0 flex-1 rounded border border-accent/60 bg-panel-2 px-1 py-0.5 text-[11px] text-text outline-none"
          />
        ) : (
          <span className="min-w-0 flex-1 truncate">{node.name}</span>
        )}
        <button
          onClick={(event) => {
            event.stopPropagation();
            updateNode(node.id, { locked: !node.locked });
          }}
          title={node.locked ? "Entsperren" : "Sperren"}
          className={`flex h-4 w-4 shrink-0 items-center justify-center transition-opacity ${
            node.locked ? "text-warning opacity-100" : "opacity-0 group-hover:opacity-100"
          }`}
        >
          {node.locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
        </button>
        <button
          onClick={(event) => {
            event.stopPropagation();
            updateNode(node.id, { visible: !node.visible });
          }}
          title={node.visible ? "Ausblenden" : "Einblenden"}
          className={`flex h-4 w-4 shrink-0 items-center justify-center transition-opacity ${
            node.visible ? "opacity-0 group-hover:opacity-100" : "text-warning opacity-100"
          }`}
        >
          {node.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
        </button>
      </div>
      {!collapsed &&
        hasChildren &&
        [...node.children!].reverse().map((child) => <LayerRow key={child.id} node={child} depth={depth + 1} />)}
    </>
  );
}

function LayersPanel() {
  const doc = useEditor((s) => s.doc);
  const page = doc ? getActivePage(doc) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-8 shrink-0 items-center justify-between px-3">
        <span className="text-[11px] font-semibold text-text/90">Ebenen</span>
        <span className="text-[10px] tabular-nums text-faint">{page?.children.length ?? 0}</span>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto pb-3">
        {page && [...page.children].reverse().map((node) => <LayerRow key={node.id} node={node} depth={0} />)}
        {page && page.children.length === 0 && <p className="px-3 py-2 text-[10px] text-faint">Noch keine Ebenen.</p>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function LeftSidebar() {
  return (
    <aside
      className="flex w-[248px] shrink-0 flex-col border-r border-line bg-panel"
      onContextMenu={(event) => event.preventDefault()}
    >
      <PagesPanel />
      <div className="h-px shrink-0 bg-line" />
      <LayersPanel />
    </aside>
  );
}
