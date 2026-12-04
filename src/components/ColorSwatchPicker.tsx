import { Check } from 'lucide-react';

export interface SwatchOption {
  value: string;
  label: string;
  color: string;
}

export interface ColorSwatchPickerProps {
  options: readonly SwatchOption[];
  value: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
}

export function ColorSwatchPicker({
  options,
  value,
  onChange,
  ariaLabel = 'Choose color',
}: ColorSwatchPickerProps) {
  return (
    <div className="br-swatch-grid" role="radiogroup" aria-label={ariaLabel}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={opt.label}
            title={opt.label}
            className="br-swatch-btn"
            data-active={active}
            style={{ background: opt.color }}
            onClick={() => onChange(opt.value)}
          >
            {active && <Check size={13} strokeWidth={2.5} color="#FFFFFF" />}
          </button>
        );
      })}
    </div>
  );
}
