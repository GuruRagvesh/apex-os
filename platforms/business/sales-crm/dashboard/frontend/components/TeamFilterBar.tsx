"use client";

import { useEffect, useId, useState } from "react";
import { SearchableSelect, Select } from "@apex/shared-ui";
import type { ResolvedRange, TeamFilterOptions, TeamFilterParams } from "@apex/sales-crm-shared/api";
import { DATE_PRESET_OPTIONS, DEFAULT_PRESET, isCalendarDay, withPreset, type DatePresetKey } from "../lib/team-filters";
import styles from "../styles/sales-analytics.module.css";

/** Each drop-down sits in a div with a text-only <label htmlFor>, so picking an option in the open list cannot re-click the trigger.
 *  The trigger looks like the old `.filters select` (`.filters .teamSelect` in the module CSS). */
const fieldStyle = { display: "grid", gap: 4 } as const;

/**
 * The shared filter bar (team Dashboard and Analytics reports): Date, Person, Stage, Source, then Reset once a filter is applied.
 * Person lists only the people the server computed from the viewer's evaluated scope (an Employee would see only themself, a Team
 * Lead their authorised team, an approved scope override is followed). The resolved dates are always shown next to the Date choice.
 */
export default function TeamFilterBar({ filters, options, range, onChange, onReset, showReset, hideDate, showRangeSummary = true }: {
  filters: TeamFilterParams;
  options: TeamFilterOptions | null;
  range: ResolvedRange | null;
  onChange: (next: TeamFilterParams) => void;
  onReset: () => void;
  showReset: boolean;
  /** Snapshot reports: the Date filter does not apply, so it is not offered. */
  hideDate?: boolean;
  showRangeSummary?: boolean;
}) {
  // "A particular date" and "Custom range" need their dates before they mean anything: until then the choice is held here only.
  const [picked, setPicked] = useState<DatePresetKey | null>(null);
  useEffect(() => { setPicked(null); }, [filters.datePreset, filters.date, filters.from, filters.to]);
  const preset = (picked ?? filters.datePreset ?? DEFAULT_PRESET) as DatePresetKey;
  const [from, setFrom] = useState(filters.from ?? "");
  const [to, setTo] = useState(filters.to ?? "");
  useEffect(() => { setFrom(filters.from ?? ""); setTo(filters.to ?? ""); }, [filters.from, filters.to]);
  const set = (key: keyof TeamFilterParams, value: string) => onChange({ ...filters, [key]: value || undefined });
  const applyCustom = (nextFrom: string, nextTo: string) => {
    setFrom(nextFrom); setTo(nextTo);
    if (isCalendarDay(nextFrom) && isCalendarDay(nextTo) && nextFrom <= nextTo) onChange(withPreset(filters, "custom", { from: nextFrom, to: nextTo }));
  };
  const customInvalid = preset === "custom" && from && to && from > to;
  const uid = useId().replace(/:/g, "");
  const ids = { date: `team-filter-date-${uid}`, person: `team-filter-person-${uid}`, stage: `team-filter-stage-${uid}`, source: `team-filter-source-${uid}` };

  return (
    <section className={styles.filters} aria-label="Filters">
      {!hideDate && (
        <>
          <div className={styles.filterField} style={fieldStyle}>
            <label htmlFor={ids.date}>Date</label>
            <Select id={ids.date} className="min-w-0" triggerClassName={styles.teamSelect} value={preset} onChange={(e) => {
              const next = e.target.value as DatePresetKey;
              if (next === "custom" || next === "date") setPicked(next);
              else { setPicked(null); onChange(withPreset(filters, next)); }
            }}>
              {DATE_PRESET_OPTIONS.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
            </Select>
          </div>
          {preset === "date" && (
            <label className={styles.filterField}>On
              <input type="date" value={filters.date ?? ""} onChange={(e) => { if (isCalendarDay(e.target.value)) onChange(withPreset(filters, "date", { date: e.target.value })); }} />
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
      <div className={styles.filterField} style={fieldStyle}>
        <label htmlFor={ids.person}>Person</label>
        <SearchableSelect id={ids.person} className="min-w-0" triggerClassName={styles.teamSelect} value={filters.personId ?? ""} onChange={(e) => set("personId", e.target.value)} disabled={!options}>
          <option value="">Everyone in your view</option>
          {/* A person chosen earlier who is not offered stays visible; the server refuses them if they are outside the scope. */}
          {filters.personId && options && !options.people.some((p) => p.id === filters.personId) ? <option value={filters.personId}>Selected person</option> : null}
          {options?.people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
        </SearchableSelect>
      </div>
      <div className={styles.filterField} style={fieldStyle}>
        <label htmlFor={ids.stage}>Stage</label>
        <Select id={ids.stage} className="min-w-0" triggerClassName={styles.teamSelect} value={filters.stage ?? ""} onChange={(e) => set("stage", e.target.value)} disabled={!options}>
          <option value="">All stages</option>
          {options?.stages.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
        </Select>
      </div>
      <div className={styles.filterField} style={fieldStyle}>
        <label htmlFor={ids.source}>Source</label>
        <Select id={ids.source} className="min-w-0" triggerClassName={styles.teamSelect} value={filters.source ?? ""} onChange={(e) => set("source", e.target.value)} disabled={!options}>
          <option value="">All sources</option>
          {filters.source && options && !options.sources.includes(filters.source) ? <option value={filters.source}>{filters.source}</option> : null}
          {options?.sources.map((source) => <option key={source} value={source}>{source}</option>)}
        </Select>
      </div>
      {showReset && <button type="button" className={`${styles.heroButton} ${styles.filterReset}`} onClick={onReset}>Reset</button>}
      {!hideDate && (customInvalid || showRangeSummary) && (
        <p className={styles.asOf} role="status" aria-live="polite" data-testid="resolved-range">
          {customInvalid ? "From must not be later than To" : range ? (range.status === "ok" ? `${range.label} (${range.timezone})` : `${range.label}: definition pending owner confirmation`) : ""}
        </p>
      )}
    </section>
  );
}
