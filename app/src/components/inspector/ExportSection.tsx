import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { ExportFormat, ExportPreset, SvgMetadata } from "@openframe/shared";
import { AlertCircle, Check, Download, Eye, EyeOff, Loader2, Plus, X } from "lucide-react";
import { useEditor } from "../../store/editor";
import {
  buildZip,
  blobToUint8Array,
  createExportArtifact,
  downloadBlob,
  exportPixelSize,
  persistExportCopy,
  resolveExportTarget,
  slugify,
  type ExportTarget,
} from "../../lib/export";
import { Section, Segmented, SelectInput, Switch } from "./Controls";

const SCALES = [0.5, 1, 1.5, 2, 3, 4] as const;
const FORMATS: ExportFormat[] = ["PNG", "SVG", "JPG", "WEBP", "ICO"];
const EMPTY_PRESETS: ExportPreset[] = [];

const CHECKER_STYLE: CSSProperties = {
  backgroundColor: "#ffffff",
  backgroundImage: "conic-gradient(#d4d4d4 25%, #ffffff 0 50%, #d4d4d4 0 75%, #ffffff 0)",
  backgroundSize: "16px 16px",
};

function PreviewThumb({
  target,
  preset,
  includeEffects,
  metadata,
  depKey,
}: {
  target: ExportTarget;
  preset: ExportPreset;
  includeEffects: boolean;
  metadata?: SvgMetadata;
  depKey: string;
}) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "ready"; dataUrl: string; width: number; height: number }
    | { status: "error"; message: string }
  >({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    createExportArtifact(target, preset, includeEffects, metadata)
      .then((artifact) => {
        if (!cancelled) {
          setState({ status: "ready", dataUrl: artifact.dataUrl, width: artifact.width, height: artifact.height });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setState({
            status: "error",
            message: error instanceof Error ? error.message : "Vorschau fehlgeschlagen",
          });
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depKey]);

  if (state.status === "loading") {
    return (
      <div className="mt-1.5 flex h-24 items-center justify-center rounded-md border border-line bg-panel-2 text-faint">
        <Loader2 className="h-4 w-4 animate-spin" />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className="mt-1.5 rounded-md border border-danger/30 bg-danger/5 px-2 py-2 text-[10px] text-danger">
        {state.message}
      </div>
    );
  }
  return (
    <div className="mt-1.5">
      <div
        className="flex max-h-48 min-h-[88px] items-center justify-center overflow-hidden rounded-md border border-line p-2"
        style={CHECKER_STYLE}
      >
        <img
          src={state.dataUrl}
          alt="Export-Vorschau"
          draggable={false}
          className="max-h-40 max-w-full object-contain shadow-sm"
        />
      </div>
      <div className="mt-1 flex items-center justify-between text-[9px] tabular-nums text-faint">
        <span>
          {state.width} × {state.height} px
        </span>
        <span>{preset.format}</span>
      </div>
    </div>
  );
}

export function ExportSection() {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const presetsMap = useEditor((s) => s.exportPresets);
  const includeEffects = useEditor((s) => s.exportIncludeEffects);
  const addExportPreset = useEditor((s) => s.addExportPreset);
  const updateExportPreset = useEditor((s) => s.updateExportPreset);
  const removeExportPreset = useEditor((s) => s.removeExportPreset);
  const setExportIncludeEffects = useEditor((s) => s.setExportIncludeEffects);
  const focusExportTick = useEditor((s) => s.focusExportTick);

  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [flash, setFlash] = useState(false);
  // SVG-Metadaten (#97) werden pro Export mitgegeben; Default an (wie im Issue).
  const [embedMetadata, setEmbedMetadata] = useState(true);
  const wrapRef = useRef<HTMLDivElement>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resolved = doc ? resolveExportTarget(doc, selection) : null;
  const key = resolved?.key ?? "";
  const target = resolved?.target ?? null;
  const presets = presetsMap[key] ?? EMPTY_PRESETS;

  /** Baut die SVG-Metadaten aus Dokument + Artefaktname (#97). */
  const metadataFor = (artifactName: string): SvgMetadata | undefined => {
    if (!embedMetadata || !doc) return undefined;
    return {
      title: artifactName,
      description: doc.name,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
      generator: "OpenFrame",
    };
  };

  useEffect(() => {
    if (!focusExportTick) return;
    wrapRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    setFlash(true);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(false), 1400);
    return () => {
      if (flashTimer.current) clearTimeout(flashTimer.current);
    };
  }, [focusExportTick]);

  useEffect(() => {
    setStatus(null);
  }, [key]);

  if (!doc || !resolved || !target) return null;

  const hasBackgroundBlur = (() => {
    const visit = (node: { effects?: Array<{ type: string; visible?: boolean }>; children?: unknown[] }): boolean =>
      (node.effects ?? []).some((e) => e.visible !== false && e.type === "background-blur") ||
      ((node.children as typeof node[] | undefined) ?? []).some(visit);
    if (target.kind === "node") return visit(target.node);
    if (target.kind === "multi") return target.nodes.some(visit);
    return target.page.children.some(visit);
  })();

  const effectivePresets = () =>
    presets.length ? presets : [{ id: "default", scale: 2, format: "PNG" as const, previewOpen: false }];

  const collectTargets = (scope: "selection" | "page" | "all-frames"): ExportTarget[] => {
    if (!doc) return [];
    const page = doc.pages.find((p) => p.id === doc.activePageId) ?? doc.pages[0];
    if (!page) return [];
    if (scope === "selection") return target ? [target] : [];
    if (scope === "page") return [{ kind: "page", page, name: page.name }];
    const frames = doc.pages.flatMap((p) => p.children.filter((n) => n.type === "frame"));
    return frames.map((frame) => ({ kind: "node" as const, node: frame, name: frame.name }));
  };

  const handleExportZip = async (scope: "selection" | "page" | "all-frames") => {
    if (busy || !doc) return;
    const targets = collectTargets(scope);
    if (!targets.length) {
      setStatus({ kind: "error", text: "Keine exportierbaren Ziele gefunden." });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const entries: { name: string; data: Uint8Array }[] = [];
      const used = new Map<string, number>();
      for (const t of targets) {
        for (const preset of effectivePresets()) {
          const artifact = await createExportArtifact(t, preset, includeEffects, metadataFor(t.name));
          void persistExportCopy(artifact.filename, artifact.dataUrl);
          const base = artifact.filename;
          const n = (used.get(base) ?? 0) + 1;
          used.set(base, n);
          const name = n === 1 ? base : base.replace(/(\.[^.]+)$/, `-${n}$1`);
          entries.push({ name, data: await blobToUint8Array(artifact.blob) });
        }
      }
      const label =
        scope === "all-frames" ? "frames" : scope === "page" ? slugify((doc.pages.find((p) => p.id === doc.activePageId) ?? doc.pages[0])?.name ?? "seite") : slugify(target?.name ?? "auswahl");
      const zipName = `${slugify(doc.name)}-${label}.zip`;
      downloadBlob(zipName, buildZip(entries));
      setStatus({ kind: "ok", text: `ZIP exportiert: ${entries.length} Datei(en)` });
    } catch (error) {
      console.error("[openframe] ZIP-Export fehlgeschlagen", error);
      setStatus({ kind: "error", text: error instanceof Error ? error.message : "ZIP-Export fehlgeschlagen" });
    } finally {
      setBusy(false);
    }
  };

  const handleExportAllFrames = async () => {
    if (busy || !doc) return;
    const frames = doc.pages.flatMap((p) => p.children.filter((n) => n.type === "frame"));
    if (!frames.length) return;
    setBusy(true);
    setStatus(null);
    let count = 0;
    try {
      for (const frame of frames) {
        for (const preset of effectivePresets()) {
          const artifact = await createExportArtifact(
            { kind: "node", node: frame, name: frame.name },
            preset,
            includeEffects,
            metadataFor(frame.name),
          );
          downloadBlob(artifact.filename, artifact.blob);
          void persistExportCopy(artifact.filename, artifact.dataUrl);
          count += 1;
        }
      }
      setStatus({ kind: "ok", text: `${count} Exporte für alle Frames gestartet` });
    } catch (error) {
      console.error("[openframe] Batch-Export fehlgeschlagen", error);
      setStatus({ kind: "error", text: error instanceof Error ? error.message : "Batch-Export fehlgeschlagen" });
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    if (busy || presets.length === 0) return;
    setBusy(true);
    setStatus(null);
    let count = 0;
    let lastName = "";
    try {
      for (const preset of presets) {
        const artifact = await createExportArtifact(target, preset, includeEffects, metadataFor(target.name));
        downloadBlob(artifact.filename, artifact.blob);
        void persistExportCopy(artifact.filename, artifact.dataUrl);
        lastName = artifact.filename;
        count += 1;
      }
      setStatus({
        kind: "ok",
        text: count === 1 ? `Export gestartet: ${lastName}` : `${count} Exporte gestartet`,
      });
    } catch (error) {
      console.error("[openframe] Export fehlgeschlagen", error);
      setStatus({ kind: "error", text: error instanceof Error ? error.message : "Export fehlgeschlagen" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      ref={wrapRef}
      id="inspector-export"
      data-testid="export-section"
      className={`transition-shadow duration-300 ${flash ? "rounded-lg ring-2 ring-[#0D99FF] ring-inset" : ""}`}
    >
      <Section
        title="Export"
        actions={
          <button
            type="button"
            onClick={() => addExportPreset(key)}
            title="Export-Vorgabe hinzufügen"
            data-testid="export-add"
            className="flex h-5 w-5 items-center justify-center rounded text-muted transition-colors hover:bg-panel-3 hover:text-accent"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        }
      >
        <div className="mb-2">
          <Segmented
            value={includeEffects ? "effects" : "frame"}
            onChange={(value) => setExportIncludeEffects(value === "effects")}
            options={[
              {
                value: "effects",
                label: "Mit Schatten",
                title: "Schatten mit exportieren / Padding inkl. Schatten & Glow",
              },
              {
                value: "frame",
                label: "Auf Frame-Größe",
                title: "Auf Frame-Größe zuschneiden (ohne Schatten-Padding)",
              },
            ]}
            className="w-full"
          />
          <p className="mt-1 text-[9px] leading-relaxed text-faint">
            {includeEffects
              ? "Bounding-Box inkl. Schatten, Glow & Rotation – weiche Ränder werden nicht abgeschnitten."
              : "Exakt auf Frame-/Layer-Größe zugeschnitten – Schatten außerhalb werden beschnitten."}
          </p>
        </div>

        <div className="mb-2 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setEmbedMetadata((value) => !value)}
            aria-pressed={embedMetadata}
            title="Betten Titel, Beschreibung, Erstell-/Änderungsdatum und Generator-Vermerk in exportierte SVGs ein (#97)"
            className="min-w-0 flex-1 text-left text-[10px] leading-snug text-muted transition-colors hover:text-text"
          >
            SVG-Metadaten einbetten
            <span className="block text-[9px] text-faint">Titel, Datum & Generator im SVG</span>
          </button>
          <Switch checked={embedMetadata} onChange={setEmbedMetadata} label="SVG-Metadaten einbetten" />
        </div>

        <div className="space-y-1.5">
          {presets.length === 0 && (
            <p className="rounded-md border border-dashed border-line px-2 py-3 text-center text-[10px] leading-relaxed text-faint">
              Noch keine Export-Vorgabe. Klicke auf <span className="font-semibold text-muted">+</span>, um Maßstab und
              Format hinzuzufügen.
            </p>
          )}
          {presets.map((preset) => {
            const dims = exportPixelSize(target, preset.scale, includeEffects);
            return (
              <div
                key={preset.id}
                data-testid="export-row"
                className="rounded-lg border border-line bg-panel-2/60 p-1.5"
              >
                <div className="flex items-center gap-1">
                  <SelectInput
                    value={String(preset.scale)}
                    onChange={(value) => updateExportPreset(key, preset.id, { scale: Number(value) })}
                    options={SCALES.map((scale) => ({ value: String(scale), label: `${scale}x` }))}
                    className="w-[78px] shrink-0"
                  />
                  <SelectInput
                    value={preset.format}
                    onChange={(format) => updateExportPreset(key, preset.id, { format })}
                    options={FORMATS.map((format) => ({ value: format, label: format }))}
                    className="min-w-0 flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => removeExportPreset(key, preset.id)}
                    title="Export-Vorgabe entfernen"
                    className="flex h-7 w-6 shrink-0 items-center justify-center rounded text-faint transition-colors hover:bg-panel-3 hover:text-danger"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-1 flex items-center justify-between px-0.5">
                  <span className="text-[10px] tabular-nums text-muted" data-testid="export-size">
                    {dims.width} × {dims.height} px
                  </span>
                  <button
                    type="button"
                    onClick={() => updateExportPreset(key, preset.id, { previewOpen: !preset.previewOpen })}
                    aria-pressed={!!preset.previewOpen}
                    className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] transition-colors ${
                      preset.previewOpen
                        ? "bg-accent-soft text-accent"
                        : "text-faint hover:bg-panel-3 hover:text-text"
                    }`}
                  >
                    {preset.previewOpen ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                    Preview
                  </button>
                </div>
                {(preset.format === "JPG" || preset.format === "WEBP") && (
                  <div className="mt-1 flex items-center gap-2 px-0.5" data-testid="export-quality">
                    <span className="shrink-0 text-[9px] font-semibold uppercase tracking-wide text-faint">
                      Qualität
                    </span>
                    <input
                      type="range"
                      min={0.3}
                      max={1}
                      step={0.01}
                      aria-label={`${preset.format}-Qualität`}
                      value={preset.quality ?? (preset.format === "JPG" ? 0.92 : 0.95)}
                      onChange={(event) =>
                        updateExportPreset(key, preset.id, { quality: Number(event.target.value) })
                      }
                      className="h-1 min-w-0 flex-1 cursor-pointer accent-[#0D99FF]"
                    />
                    <span className="w-8 shrink-0 text-right text-[9px] tabular-nums text-muted">
                      {Math.round((preset.quality ?? (preset.format === "JPG" ? 0.92 : 0.95)) * 100)}%
                    </span>
                  </div>
                )}
                {preset.previewOpen && (
                  <PreviewThumb
                    target={target}
                    preset={preset}
                    includeEffects={includeEffects}
                    metadata={metadataFor(target.name)}
                    depKey={`${key}|${preset.scale}|${preset.format}|${preset.quality ?? "default"}|${
                      includeEffects ? "fx" : "frame"
                    }|${embedMetadata ? "meta" : "nometa"}`}
                  />
                )}
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void handleExport()}
          disabled={busy || presets.length === 0}
          data-testid="export-button"
          title={presets.length ? `Exportieren ${target.name}` : "Zuerst Export-Vorgabe hinzufügen"}
          className="mt-2.5 flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-[#0D99FF] px-2 text-[11.5px] font-medium text-white shadow-sm transition-colors hover:bg-[#0b8ae6] active:bg-[#0a7dd1] disabled:cursor-default disabled:opacity-40"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : <Download className="h-3.5 w-3.5 shrink-0" />}
          <span className="min-w-0 truncate">{busy ? "Exportiere…" : `Exportieren ${target.name}`}</span>
        </button>
        {status && (
          <div
            className={`mt-1.5 flex items-start gap-1 text-[10px] leading-snug ${
              status.kind === "error" ? "text-danger" : "text-success"
            }`}
          >
            {status.kind === "error" ? (
              <AlertCircle className="mt-px h-3 w-3 shrink-0" />
            ) : (
              <Check className="mt-px h-3 w-3 shrink-0" />
            )}
            <span className="min-w-0 break-words">{status.text}</span>
          </div>
        )}
                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => void handleExportAllFrames()}
            disabled={busy}
            data-testid="export-all-frames-button"
            title="Alle Frames aller Seiten mit den ausgewählten Vorgaben (oder PNG 2x) exportieren"
            className="flex h-7 items-center justify-center gap-1.5 rounded-md border border-line bg-panel-2 px-2 text-[10.5px] text-muted transition-colors hover:border-accent/60 hover:text-text disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 truncate">Alle Frames</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportZip("all-frames")}
            disabled={busy}
            data-testid="export-zip-all-frames-button"
            title="Alle Frames als ZIP-Archiv exportieren (#122)"
            className="flex h-7 items-center justify-center gap-1.5 rounded-md border border-line bg-panel-2 px-2 text-[10.5px] text-muted transition-colors hover:border-accent/60 hover:text-text disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 truncate">ZIP (Frames)</span>
          </button>
        </div>
        <div className="mt-1.5 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => void handleExportZip("page")}
            disabled={busy}
            data-testid="export-zip-page-button"
            title="Aktuelle Seite als ZIP-Archiv exportieren (#122)"
            className="flex h-7 items-center justify-center gap-1.5 rounded-md border border-line bg-panel-2 px-2 text-[10.5px] text-muted transition-colors hover:border-accent/60 hover:text-text disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 truncate">ZIP (Seite)</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportZip("selection")}
            disabled={busy || !target}
            data-testid="export-zip-selection-button"
            title="Aktuelle Auswahl/Exportziel als ZIP-Archiv exportieren (#122)"
            className="flex h-7 items-center justify-center gap-1.5 rounded-md border border-line bg-panel-2 px-2 text-[10.5px] text-muted transition-colors hover:border-accent/60 hover:text-text disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 truncate">ZIP (Auswahl)</span>
          </button>
        </div>
        {hasBackgroundBlur && (
          <p className="mt-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[9.5px] leading-relaxed text-amber-300">
            Hinweis: Hintergrund-Blur („Acrylic“) wird im Editor angezeigt, aber in SVG-/PNG-Exporten weggelassen – SVG
            hat keinen Zugriff auf den Hintergrund hinter dem Frame.
          </p>
        )}
        <p className="mt-1.5 text-[9px] leading-relaxed text-faint">
          Browser-Download + Kopie in <span className="font-mono text-muted">./exports/</span>
        </p>
      </Section>
    </div>
  );
}
