"use client";

import { useId } from "react";
import { Select } from "@apex/shared-ui";
import type { ReportDateValue } from "@apex/sales-crm-shared/api";
import { REPORT_DATE_OPTIONS } from "../../lib/lead-reports";
import DatePresetCalendar from "./RangeCalendar";
import styles from "../../styles/lead-reports.module.css";

/**
 * A labelled report date choice: a preset, or "Particular date" / "Custom range" with their date inputs. Choosing another preset
 * keeps only the dates it uses; an incomplete or invalid range shows its message here and nothing else is reset.
 */
/** `presets`: the choices offered (default: all). `calendar`: Custom range opens the two-month calendar pop-up instead of two date boxes. */
export default function DateField({ label, value, onChange, error, presets, calendar = false }: { label: string; value: ReportDateValue | undefined; onChange: (next: ReportDateValue) => void; error?: string; presets?: readonly string[]; calendar?: boolean }) {
  const id = useId();
  const preset = value?.preset ?? "all-time";
  const describedBy = error ? `${id}-error` : undefined;
  const offered = presets ? REPORT_DATE_OPTIONS.filter((option) => presets.includes(option.key)) : REPORT_DATE_OPTIONS;
  if (calendar) {
    // Owner 2026-12-09: Custom opens the two-month calendar straight away, in the same pop-up.
    return (
      <div className={styles.field}>
        <span className={styles.fieldLabel} id={`${id}-label`} aria-hidden="true">{label}</span>
        <DatePresetCalendar label={label} value={value} onChange={onChange} options={offered} error={error} describedBy={describedBy} />
        {error && <span id={`${id}-error`} className={styles.fieldError} role="alert">{error}</span>}
      </div>
    );
  }
  return (
    <div className={styles.field}>
      <label className={styles.fieldLabel} htmlFor={`${id}-preset`}>{label}</label>
      <div className={styles.dateRow}>
        <Select
          id={`${id}-preset`}
          className="min-w-0"
          triggerClassName={styles.control}
          value={preset}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(event) => {
            const next = event.target.value;
            if (next === "date") onChange({ preset: next, date: value?.date ?? value?.from });
            else if (next === "custom") onChange({ preset: next, from: value?.from ?? value?.date, to: value?.to ?? value?.date });
            else onChange({ preset: next });
          }}
        >
          {offered.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
        </Select>
        {preset === "date" && (
          <input type="date" className={styles.control} aria-label={`${label} date`} value={value?.date ?? ""} aria-invalid={error ? true : undefined} aria-describedby={describedBy}
            onChange={(event) => onChange({ preset: "date", date: event.target.value || undefined })} />
        )}
        {preset === "custom" && (
          <>
            <input type="date" className={styles.control} aria-label={`${label} from`} value={value?.from ?? ""} max={value?.to || undefined} aria-invalid={error ? true : undefined} aria-describedby={describedBy}
              onChange={(event) => onChange({ preset: "custom", from: event.target.value || undefined, to: value?.to })} />
            <input type="date" className={styles.control} aria-label={`${label} to`} value={value?.to ?? ""} min={value?.from || undefined} aria-invalid={error ? true : undefined} aria-describedby={describedBy}
              onChange={(event) => onChange({ preset: "custom", from: value?.from, to: event.target.value || undefined })} />
          </>
        )}
      </div>
      {error && <span id={`${id}-error`} className={styles.fieldError} role="alert">{error}</span>}
    </div>
  );
}
