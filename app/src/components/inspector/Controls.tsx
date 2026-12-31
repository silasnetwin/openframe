import { useEffect, useId, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

/* ------------------------------------------------------------------ */
/* Section                                                             */
/* ------------------------------------------------------------------ */

export function Section({
  title,
  actions,
  children,
  defaultOpen = true,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  return (
    <section className="border-b border-line-soft">
      <header className="flex h-8 items-center gap-1 px-3">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={panelId}
          className="flex flex-1 items-center gap-1 text-[11px] font-semibold text-text/90 transition-colors hover:text-text"
        >
          <ChevronRight className={`h-2.5 w-2.5 text-faint transition-transform ${open ? "rotate-90" : ""}`} />
          {title}
        </button>
        {actions}
      </header>
      {open && (
        <div id={panelId} className="px-3 pb-3">
          {children}
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* NumberInput                                                         */
/* ------------------------------------------------------------------ */

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return String(Math.round(value * 100) / 100);
}

export function NumberInput({
  label,
  value,
  onChange,
  min,
  max,
  step,
  suffix,
  className,
}: {
  label?: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  className?: string;
}) {
  const [draft, setDraft] = useState(formatNumber(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(formatNumber(value));
  }, [value, focused]);

  const commit = (raw: string) => {
    const parsed = parseFloat(raw.replace(",", "."));
    if (!Number.isFinite(parsed)) return;
    let next = parsed;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    onChange(next);
    // Angezeigten Draft an den tatsächlichen (ggf. geklemmten) Wert angleichen,
    // damit Anzeige und Wert nie divergieren (z. B. "0" bei min=1).
    if (next !== parsed) setDraft(formatNumber(next));
  };

  return (
    <label
      className={`flex h-7 items-center gap-1 rounded-md border border-line bg-panel-2 px-1.5 transition-colors focus-within:border-accent/60 ${className ?? ""}`}
    >
      {label && <span className="w-3 shrink-0 text-[9px] font-semibold uppercase text-faint">{label}</span>}
      <input
        value={draft}
        aria-label={label ? `${label} Wert` : "Zahlenwert"}
        inputMode="decimal"
        step={step}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          commit(draft);
          setFocused(false);
          setDraft(formatNumber(value));
        }}
        onChange={(event) => {
          setDraft(event.target.value);
          commit(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") (event.target as HTMLInputElement).blur();
        }}
        className="min-w-0 flex-1 bg-transparent text-right text-[11px] tabular-nums text-text outline-none"
      />
      {suffix && <span className="shrink-0 text-[9px] text-faint">{suffix}</span>}
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* ColorInput                                                          */
/* ------------------------------------------------------------------ */

function toHex6(color: string): string {
  const hex6 = /#([0-9a-f]{6})/i.exec(color)?.[1];
  if (hex6) return `#${hex6}`;
  const hex3 = /#([0-9a-f]{3})\b/i.exec(color)?.[1];
  if (hex3) return `#${hex3.split("").map((c) => c + c).join("")}`;
  const rgb = /rgba?\(([^)]+)\)/i.exec(color);
  if (rgb) {
    const parts = rgb[1]!.split(",").map((v) => Math.max(0, Math.min(255, Math.round(parseFloat(v) || 0))));
    return `#${parts.slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  }
  return "#8b7cf6";
}

export function ColorInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="flex h-7 flex-1 items-center gap-1.5 rounded-md border border-line bg-panel-2 px-1 focus-within:border-accent/60">
      <label
        className="relative h-4 w-4 shrink-0 cursor-pointer overflow-hidden rounded border border-white/15"
        style={{ background: value }}
        title="Farbe wählen"
      >
        <input
          type="color"
          value={toHex6(value)}
          onChange={(event) => onChange(event.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>
      <input
        value={value}
        aria-label="Farbwert (HEX)"
        title="Farbwert (HEX)"
        onChange={(event) => onChange(event.target.value)}
        className="min-w-0 flex-1 bg-transparent font-mono text-[10px] uppercase text-text outline-none"
        spellCheck={false}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Select / Segmented / Switch / IconButton                             */
/* ------------------------------------------------------------------ */

export function SelectInput<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: string }>;
  className?: string;
}) {
  return (
    <div className={`flex h-7 items-center gap-1 rounded-md border border-line bg-panel-2 px-1.5 ${className ?? ""}`}>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
        className="min-w-0 flex-1 appearance-none bg-transparent text-[11px] text-text outline-none"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} className="bg-panel-2 text-text">
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown className="h-3 w-3 shrink-0 text-faint" />
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label?: string; icon?: ReactNode; title?: string }>;
  className?: string;
}) {
  return (
    <div role="group" aria-label="Auswahl" className={`flex rounded-md border border-line bg-panel-2 p-0.5 ${className ?? ""}`}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          title={option.title ?? option.label}
          aria-label={option.title ?? option.label}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`flex h-6 flex-1 items-center justify-center gap-1 rounded px-1 text-[10px] transition-colors ${
            value === option.value ? "bg-panel-3 text-text shadow-sm" : "text-muted hover:text-text"
          }`}
        >
          {option.icon ?? option.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  /** Optionaler zugänglicher Name (#51). */
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      onClick={() => onChange(!checked)}
      className={`relative h-4 w-7 shrink-0 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${checked ? "bg-accent-strong" : "bg-panel-3"}`}
    >
      <span
        className={`absolute top-0.5 h-3 w-3 rounded-full bg-white shadow transition-all ${checked ? "left-3.5" : "left-0.5"}`}
      />
    </button>
  );
}

export function IconButton({
  children,
  onClick,
  title,
  active,
  disabled,
  className,
}: {
  children: ReactNode;
  onClick?: () => void;
  title?: string;
  active?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
      className={`flex h-6 w-6 items-center justify-center rounded transition-colors disabled:opacity-30 ${
        active ? "bg-accent-soft text-accent" : "text-muted hover:bg-panel-3 hover:text-text"
      } ${className ?? ""}`}
    >
      {children}
    </button>
  );
}
