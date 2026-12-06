"use client";

import { useId } from "react";
import { formatDateTimeLocalLabel } from "@/lib/time";

type DateTimeLocalFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  requiredLabel?: string;
  displayValue?: string;
  error?: string;
};

/**
 * The single rendering boundary for native datetime-local controls.
 *
 * iOS Safari and Android Chrome render this input differently, so every
 * record editor must share the same frame and visible-value treatment.
 */
export function DateTimeLocalField({ label, value, onChange, requiredLabel, error, displayValue }: DateTimeLocalFieldProps) {
  const errorId = useId();
  return (
    <label className="occurred-at-field">
      <span>{label}{requiredLabel && ` · ${requiredLabel}`}</span>
      <span className="datetime-input-frame">
        <span className="datetime-input-value" aria-hidden="true">{displayValue ?? formatDateTimeLocalLabel(value)}</span>
        <input
          type="datetime-local"
          value={value}
          aria-label={label}
          required={Boolean(requiredLabel)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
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
      {error && <span id={errorId} className="form-error datetime-input-error" role="alert">{error}</span>}
    </label>
  );
}
