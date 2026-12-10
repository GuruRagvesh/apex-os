"use client";

import { useCallback, useState } from "react";
import { istParts, occurredAtError, occurredAtForRequest, type OccurredAtParts } from "../lib/occurred-at";
import ui from "../styles/primitives.module.css";
import styles from "../styles/occurred-at.module.css";

export interface OccurredAtState {
  value: OccurredAtParts;
  setValue: (next: OccurredAtParts) => void;
  error: string;
  /**
   * Checks the choice before a save. Returns `{ ok: false }` (and shows the reason under the picker) for a missing or
   * past time; otherwise `{ ok: true, occurredAt }`, where occurredAt is undefined when the picker was left on the time
   * it opened with (the server then uses its own clock).
   */
  resolve: () => { ok: true; occurredAt: string | undefined } | { ok: false };
  /** Back to "now" (for a dialog that stays mounted between openings). */
  reset: () => void;
}

/** State for one OccurredAtPicker: opens on the current IST date and time. */
export function useOccurredAt(): OccurredAtState {
  const [opened, setOpened] = useState(() => istParts());
  const [value, setRaw] = useState<OccurredAtParts>(opened);
  const [error, setError] = useState("");
  const setValue = useCallback((next: OccurredAtParts) => { setRaw(next); setError(""); }, []);
  const reset = useCallback(() => { const now = istParts(); setOpened(now); setRaw(now); setError(""); }, []);
  const resolve = useCallback((): { ok: true; occurredAt: string | undefined } | { ok: false } => {
    const occurredAt = occurredAtForRequest(value, opened);
    // Left on the time it opened with: "now" (the server stamps its clock), even if the dialog stayed open a while.
    if (occurredAt === undefined) return { ok: true, occurredAt };
    const problem = occurredAtError(value);
    if (problem) { setError(problem); return { ok: false }; }
    return { ok: true, occurredAt };
  }, [opened, value]);
  return { value, setValue, error, resolve, reset };
}

interface OccurredAtPickerProps {
  /** Prefix for the two inputs' ids (`<id>-date`, `<id>-time`); unique on the page. */
  id: string;
  state: OccurredAtState;
  label?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * The one "Date & time" control for activities, stage changes, call logs and completed follow-ups. It opens on now and
 * accepts now or any later date and time: days before today are greyed out and, on today, the times before the current
 * minute (IST). The server applies the same rule.
 */
export default function OccurredAtPicker({ id, state, label = "Date & time", disabled, className }: OccurredAtPickerProps) {
  // Re-read "now" on every render so the earliest allowed date and time keep up with a dialog left open.
  const now = istParts();
  const { value, setValue, error } = state;
  const errorId = `${id}-error`;
  const invalid = Boolean(error);
  return (
    <div className={`${ui["ui-form-group"]} ${className ?? ""}`} role="group" aria-labelledby={`${id}-label`}>
      <span id={`${id}-label`} className={ui["ui-label"]}>{label}</span>
      <div className={styles["occurred-at-row"]}>
        <input
          id={`${id}-date`}
          type="date"
          aria-label={`${label}: date`}
          className={ui["ui-input"]}
          min={now.date}
          value={value.date}
          required
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          onChange={(e) => setValue({ ...value, date: e.target.value })}
        />
        <input
          id={`${id}-time`}
          type="time"
          aria-label={`${label}: time`}
          className={ui["ui-input"]}
          min={value.date === now.date ? now.time : undefined}
          value={value.time}
          required
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          onChange={(e) => setValue({ ...value, time: e.target.value })}
        />
      </div>
      {error && <div id={errorId} role="alert" className={styles["occurred-at-error"]}>{error}</div>}
    </div>
  );
}
