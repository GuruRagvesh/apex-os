"use client";

import { useEffect, useId, useState } from "react";
import { Select } from "@apex/shared-ui";
import type { ResolvedRange, TeamFilterOptions, TeamFilterParams } from "@apex/sales-crm-shared/api";
import { DATE_PRESET_OPTIONS, DEFAULT_PRESET, isCalendarDay, withPreset, type DatePresetKey } from "../lib/team-filters";
import { activityTypeOptions } from "../lib/lead-reports";
import MultiSelect from "@apex/sales-crm-shared/components/MultiSelect";
import styles from "../styles/sales-analytics.module.css";

/** Each drop-down sits in a div with a text-only <label htmlFor>, so picking an option in the open list cannot re-click the trigger.
 *  The trigger looks like the old `.filters select` (`.filters .teamSelect` in the module CSS). */
const fieldStyle = { display: "grid", gap: 4 } as const;

/**
 * The shared filter bar (team Dashboard and Analytics reports): Date, Person, Stage, Activity Type (the Dashboard), Source, then Reset once a filter is applied.
 * Person lists only the people the server computed from the viewer's evaluated scope (an Employee would see only themself, a Team
 * Lead their authorised team, an approved scope override is followed). The resolved dates are always shown next to the Date choice.
 */
/** The choices of a multi-select filter, from its comma-separated value. */
const listOf = (value: string | undefined): string[] => (value ?? "").split(",").map((item) => item.trim()).filter(Boolean);

export default function TeamFilterBar({ filters, options, range, onChange, onReset, showReset, hideDate, showRangeSummary = true, showActivity = false, defaultPreset = DEFAULT_PRESET }: {
  filters: TeamFilterParams;
  options: TeamFilterOptions | null;
  range: ResolvedRange | null;
  onChange: (next: TeamFilterParams) => void;
  onReset: () => void;
  showReset: boolean;
  /** Snapshot reports: the Date filter does not apply, so it is not offered. */
  hideDate?: boolean;
  showRangeSummary?: boolean;
  /** The Dashboard's Activity Type filter, after Stage (owner 2026-12-19). */
  showActivity?: boolean;
  /** The Date choice when none is set: Today on the Dashboard, All time on a report page. */
  defaultPreset?: DatePresetKey;
}) {
  // "A particular date" and "Custom range" need their dates before they mean anything: until then the choice is held here only.
  const [picked, setPicked] = useState<DatePresetKey | null>(null);
  useEffect(() => { setPicked(null); }, [filters.datePreset, filters.date, filters.from, filters.to]);
  const preset = (picked ?? filters.datePreset ?? defaultPreset) as DatePresetKey;
  const [from, setFrom] = useState(filters.from ?? "");
  const [to, setTo] = useState(filters.to ?? "");
  useEffect(() => { setFrom(filters.from ?? ""); setTo(filters.to ?? ""); }, [filters.from, filters.to]);
  const set = (key: keyof TeamFilterParams, value: string) => onChange({ ...filters, [key]: value || undefined });
  const applyCustom = (nextFrom: string, nextTo: string) => {
    setFrom(nextFrom); setTo(nextTo);
    if (isCalendarDay(nextFrom) && isCalendarDay(nextTo) && nextFrom <= nextTo) onChange(withPreset(filters, "custom", { from: nextFrom, to: nextTo }, defaultPreset));
  };
  const customInvalid = preset === "custom" && from && to && from > to;
  const uid = useId().replace(/:/g, "");
  const ids = { date: `team-filter-date-${uid}`, person: `team-filter-person-${uid}`, stage: `team-filter-stage-${uid}`, source: `team-filter-source-${uid}` };

  return (
    <section className={`${styles.filters} ${styles.filtersOneLine}`} aria-label="Filters">
      {!hideDate && (
        <>
          <div className={styles.filterField} style={fieldStyle}>
            <label htmlFor={ids.date}>Date</label>
            <Select id={ids.date} className="min-w-0" triggerClassName={styles.teamSelect} value={preset} onChange={(e) => {
              const next = e.target.value as DatePresetKey;
              if (next === "custom" || next === "date") setPicked(next);
              else { setPicked(null); onChange(withPreset(filters, next, {}, defaultPreset)); }
            }}>
              {DATE_PRESET_OPTIONS.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
            </Select>
          </div>
          {preset === "date" && (
            <label className={styles.filterField}>On
              <input type="date" value={filters.date ?? ""} onChange={(e) => { if (isCalendarDay(e.target.value)) onChange(withPreset(filters, "date", { date: e.target.value }, defaultPreset)); }} />
            </label>
          )}
          {preset === "custom" && (
            <>
              <label className={styles.filterField}>From
                <input type="date" value={from} max={to || undefined} onChange={(e) => applyCustom(e.target.value, to)} aria-invalid={customInvalid || undefined} />
              </label>
              <label className={styles.filterField}>To
                <input type="date" value={to} min={from || undefined} onChange={(e) => applyCustom(from, e.target.value)} aria-invalid={customInvalid || undefined} />
              </label>
            </>
          )}
        </>
      )}
      {/* 2026-12-09: Person, Stage and Source are multi-selects; the choices travel comma separated and the server checks each one. */}
      <MultiSelect
        label="Person" allLabel="Everyone in your view"
        classes={{ root: styles.filterField, label: styles.filterLabel, trigger: styles.teamSelect }}
        options={[
          // A person chosen earlier who is not offered stays visible; the server refuses them if they are outside the scope.
          ...listOf(filters.personId).filter((id) => options && !options.people.some((p) => p.id === id)).map((id) => ({ value: id, label: "Selected person" })),
          ...(options?.people ?? []).map((person) => ({ value: person.id, label: person.name })),
        ]}
        selected={listOf(filters.personId).length ? listOf(filters.personId) : undefined}
        onChange={(next) => set("personId", next?.join(",") ?? "")}
        disabled={!options}
      />
      <MultiSelect
        label="Stage" allLabel="All stages"
        classes={{ root: styles.filterField, label: styles.filterLabel, trigger: styles.teamSelect }}
        options={(options?.stages ?? []).map((stage) => ({ value: stage, label: stage }))}
        selected={listOf(filters.stage).length ? listOf(filters.stage) : undefined}
        onChange={(next) => set("stage", next?.join(",") ?? "")}
        disabled={!options}
      />
      {showActivity && <MultiSelect
        label="Activity Type" allLabel="All activities"
        classes={{ root: styles.filterField, label: styles.filterLabel, trigger: styles.teamSelect }}
        options={activityTypeOptions("activity", options?.activityTypes ?? [], [])}
        selected={listOf(filters.activityType).length ? listOf(filters.activityType) : undefined}
        onChange={(next) => set("activityType", next?.join(",") ?? "")}
        disabled={!options}
      />}
      <MultiSelect
        label="Source" allLabel="All sources"
        classes={{ root: styles.filterField, label: styles.filterLabel, trigger: styles.teamSelect }}
        options={[...new Set([...listOf(filters.source), ...(options?.sources ?? [])])].map((source) => ({ value: source, label: source }))}
        selected={listOf(filters.source).length ? listOf(filters.source) : undefined}
        onChange={(next) => set("source", next?.join(",") ?? "")}
        disabled={!options}
      />
      {showReset && <button type="button" className={`${styles.heroButton} ${styles.filterReset}`} onClick={onReset}>Reset</button>}
      {!hideDate && (customInvalid || showRangeSummary) && (
        <p className={styles.asOf} role="status" aria-live="polite" data-testid="resolved-range">
          {customInvalid ? "From must not be later than To" : range ? (range.status === "ok" ? `${range.label} (${range.timezone})` : `${range.label}: definition pending owner confirmation`) : ""}
        </p>
      )}
    </section>
  );
}
