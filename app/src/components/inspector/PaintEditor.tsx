import type { GradientStop, Paint, PaintType } from "@openframe/shared";
import { Eye, EyeOff, Plus, Trash2 } from "lucide-react";
import { ColorInput, NumberInput } from "./Controls";

function changeType(paint: Paint, type: PaintType): Paint {
  if (type === paint.type) return paint;
  const stops: GradientStop[] =
    paint.type === "solid"
      ? [
          { color: paint.color, position: 0 },
          { color: "rgba(255,255,255,0.15)", position: 1 },
        ]
      : paint.stops;
  if (type === "solid") {
    const color = paint.type === "solid" ? paint.color : (paint.stops[0]?.color ?? "#ffffff");
    return { type: "solid", color, opacity: paint.opacity };
  }
  if (type === "linear-gradient") {
    return { type, stops, angle: 90, opacity: paint.opacity };
  }
  return { type: "radial-gradient", stops, cx: 0.5, cy: 0.5, radius: 0.6, opacity: paint.opacity };
}

export function PaintEditor({
  paint,
  onChange,
  onRemove,
}: {
  paint: Paint;
  onChange: (paint: Paint) => void;
  onRemove: () => void;
}) {
  const visible = paint.visible !== false;

  const updateStop = (index: number, patch: Partial<GradientStop>) => {
    if (paint.type === "solid") return;
    const stops = paint.stops.map((stop, i) => (i === index ? { ...stop, ...patch } : stop));
    onChange({ ...paint, stops });
  };

  const addStop = () => {
    if (paint.type === "solid") return;
    const last = paint.stops[paint.stops.length - 1];
    const prev = paint.stops[paint.stops.length - 2];
    const position = last && prev ? Math.min(1, (last.position + prev.position) / 2 + 0.1) : 0.5;
    onChange({ ...paint, stops: [...paint.stops, { color: "#ffffff", position }] });
  };

  const removeStop = (index: number) => {
    if (paint.type === "solid" || paint.stops.length <= 2) return;
    onChange({ ...paint, stops: paint.stops.filter((_, i) => i !== index) });
  };

  return (
    <div className="rounded-lg border border-line bg-panel-2/60 p-2">
      <div className="flex items-center gap-1.5">
        <button
          onClick={() => onChange({ ...paint, visible: !visible })}
          className="text-muted transition-colors hover:text-text"
          title={visible ? "Ausblenden" : "Einblenden"}
        >
          {visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
        </button>
        <select
          value={paint.type}
          onChange={(event) => onChange(changeType(paint, event.target.value as PaintType))}
          className="h-5 bg-transparent text-[11px] text-text outline-none"
        >
          <option value="solid" className="bg-panel-2">Farbe</option>
          <option value="linear-gradient" className="bg-panel-2">Linear</option>
          <option value="radial-gradient" className="bg-panel-2">Radial</option>
        </select>
        <div className="ml-auto flex items-center gap-1">
          <NumberInput
            value={Math.round((paint.opacity ?? 1) * 100)}
            onChange={(value) => onChange({ ...paint, opacity: value / 100 })}
            min={0}
            max={100}
            suffix="%"
            className="h-6 w-[68px]"
          />
          <button onClick={onRemove} className="text-faint transition-colors hover:text-danger" title="Entfernen">
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {paint.type === "solid" ? (
        <div className="mt-2 flex items-center gap-1.5">
          <ColorInput value={paint.color} onChange={(color) => onChange({ ...paint, color })} />
        </div>
      ) : (
        <div className="mt-2 space-y-2">
          <div className="flex items-center gap-1.5">
            {paint.type === "linear-gradient" ? (
              <NumberInput
                label="∠"
                value={paint.angle}
                onChange={(angle) => onChange({ ...paint, angle })}
                suffix="°"
              />
            ) : (
              <>
                <NumberInput label="X" value={paint.cx} onChange={(cx) => onChange({ ...paint, cx })} min={0} max={1} />
                <NumberInput label="Y" value={paint.cy} onChange={(cy) => onChange({ ...paint, cy })} min={0} max={1} />
                <NumberInput label="R" value={paint.radius} onChange={(radius) => onChange({ ...paint, radius })} min={0} max={2} />
              </>
            )}
          </div>

          <div className="space-y-1">
            {paint.stops.map((stop, index) => (
              <div key={index} className="flex items-center gap-1.5">
                <ColorInput value={stop.color} onChange={(color) => updateStop(index, { color })} />
                <NumberInput
                  value={Math.round(stop.position * 100)}
                  onChange={(value) => updateStop(index, { position: value / 100 })}
                  min={0}
                  max={100}
                  suffix="%"
                  className="w-[78px]"
                />
                <button
                  onClick={() => removeStop(index)}
                  disabled={paint.stops.length <= 2}
                  className="text-faint transition-colors hover:text-danger disabled:opacity-30"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
            <button
              onClick={addStop}
              className="flex w-full items-center justify-center gap-1 rounded border border-dashed border-line py-1 text-[10px] text-muted transition-colors hover:border-accent/50 hover:text-accent"
            >
              <Plus className="h-3 w-3" /> Stop
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
