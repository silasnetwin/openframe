import type { Effect } from "@openframe/shared";
import { Eye, EyeOff, Trash2 } from "lucide-react";
import { ColorInput, NumberInput } from "./Controls";

export const EFFECT_LABELS: Record<Effect["type"], string> = {
  "drop-shadow": "Schlagschatten",
  "inner-shadow": "Innerer Schatten",
  "layer-blur": "Ebenen-Blur",
  "background-blur": "Hintergrund-Blur",
};

export function EffectCard({
  effect,
  onChange,
  onRemove,
}: {
  effect: Effect;
  onChange: (effect: Effect) => void;
  onRemove: () => void;
}) {
  const visible = effect.visible;

  return (
    <div className="rounded-lg border border-line bg-panel-2/60 p-2">
      <div className="flex items-center gap-1.5">
        <button
          onClick={() => onChange({ ...effect, visible: !visible })}
          className="text-muted transition-colors hover:text-text"
          title={visible ? "Ausblenden" : "Einblenden"}
        >
          {visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
        </button>
        <span className="text-[11px] text-text">{EFFECT_LABELS[effect.type]}</span>
        <button onClick={onRemove} className="ml-auto text-faint transition-colors hover:text-danger" title="Entfernen">
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-1.5">
        {(effect.type === "drop-shadow" || effect.type === "inner-shadow") && (
          <>
            <NumberInput label="X" value={effect.x} onChange={(x) => onChange({ ...effect, x })} />
            <NumberInput label="Y" value={effect.y} onChange={(y) => onChange({ ...effect, y })} />
            <NumberInput label="B" value={effect.blur} onChange={(blur) => onChange({ ...effect, blur })} min={0} />
            <ColorInput value={effect.color} onChange={(color) => onChange({ ...effect, color })} />
          </>
        )}
        {(effect.type === "layer-blur" || effect.type === "background-blur") && (
          <div className="col-span-2">
            <NumberInput label="B" value={effect.blur} onChange={(blur) => onChange({ ...effect, blur })} min={0} suffix="px" />
          </div>
        )}
      </div>
    </div>
  );
}
