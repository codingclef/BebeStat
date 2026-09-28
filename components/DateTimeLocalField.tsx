"use client";

import { formatDateTimeLocalLabel } from "@/lib/time";

type DateTimeLocalFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
};

/**
 * The single rendering boundary for native datetime-local controls.
 *
 * iOS Safari and Android Chrome render this input differently, so every
 * record editor must share the same frame and visible-value treatment.
 */
export function DateTimeLocalField({ label, value, onChange }: DateTimeLocalFieldProps) {
  return (
    <label className="occurred-at-field">
      <span>{label}</span>
      <span className="datetime-input-frame">
        <span className="datetime-input-value" aria-hidden="true">{formatDateTimeLocalLabel(value)}</span>
        <input
          type="datetime-local"
          value={value}
          aria-label={label}
          onClick={(event) => {
            try {
              event.currentTarget.showPicker?.();
            } catch {
              // Keep the browser's native click behavior as the fallback.
            }
          }}
          onChange={(event) => onChange(event.target.value)}
        />
      </span>
    </label>
  );
}
