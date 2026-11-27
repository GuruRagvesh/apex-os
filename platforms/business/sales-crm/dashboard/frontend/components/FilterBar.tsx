"use client";

import { useState } from "react";
import type { DashboardFilterOptions, DashboardPeriod, DashboardSectionFilters } from "@apex/sales-crm-shared";
import { PERIOD_LABELS, withRangeChoice } from "../lib/dashboard-url";
import styles from "../styles/sales-analytics.module.css";

/**
 * The main filter bar (Team Lead and above). Every choice comes from the server's scoped options: "All people" means everyone in the
 * person's own effective scope, never the company. Period, Month and From / To are one choice: picking one clears the others, and
 * From / To apply together once both are valid. Reset clears only these filters.
 *
 * With `self` (the main Dashboard section) there is no "All people" choice: the Person selector shows the signed-in user by default and
 * lists the other people the server allows. Choosing yourself clears the Person filter, so the request (and the six KPI cards) stay exactly
 * as they were; choosing someone else sends their id, which the server checks again.
 */
export default function FilterBar({ filters, options, loading, onChange, onReset, self }: {
  filters: DashboardSectionFilters;
  options: DashboardFilterOptions | null;
  loading: boolean;
  onChange: (next: DashboardSectionFilters) => void;
  onReset: () => void;
  /** The signed-in user, when the Person selector defaults to them instead of offering "All people". */
  self?: { id: string; name: string };
}) {
  const [dates, setDates] = useState({ from: filters.from ?? "", to: filters.to ?? "", key: `${filters.from}|${filters.to}` });
  // A new address (back / forward, Reset) replaces the draft dates.
  const draft = dates.key === `${filters.from}|${filters.to}` ? dates : { from: filters.from ?? "", to: filters.to ?? "", key: `${filters.from}|${filters.to}` };
  const dateError = draft.from && draft.to && draft.from > draft.to ? "From must not be later than To." : "";
  const set = (key: keyof DashboardSectionFilters, value: string) => onChange({ ...filters, [key]: value || undefined });
  const setDate = (key: "from" | "to", value: string) => {
    const next = { ...draft, [key]: value };
    setDates(next);
    if (next.from && next.to && next.from <= next.to) onChange(withRangeChoice(filters, { from: next.from, to: next.to }));
  };
  const period = filters.from ? "" : filters.month ? "" : filters.period ?? "month";

  return (
    <section className={styles.filters} aria-label="Report filters" aria-busy={loading || undefined}>
      <label>Person
        {self ? (
          <select value={filters.personId ?? self.id} onChange={(e) => set("personId", e.target.value === self.id ? "" : e.target.value)} disabled={!options}>
            <option value={self.id}>{self.name ? `You (${self.name})` : "You"}</option>
            {options?.people.filter((person) => person.id !== self.id).map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select>
        ) : (
          <select value={filters.personId ?? ""} onChange={(e) => set("personId", e.target.value)} disabled={!options}>
            <option value="">All people in your view</option>
            {options?.people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select>
        )}
      </label>
      <label>Business Unit
        <select value={filters.businessUnitId ?? ""} onChange={(e) => set("businessUnitId", e.target.value)} disabled={!options}>
          <option value="">All units in your view</option>
          {options?.businessUnits.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
        </select>
      </label>
      <label>Company / Lead
        <select value={filters.companyKey ?? ""} onChange={(e) => set("companyKey", e.target.value)} disabled={!options}>
          <option value="">All companies</option>
          {options?.companies.map((company) => <option key={company.key} value={company.key}>{company.name}</option>)}
        </select>
      </label>
      <label>Stage
        <select value={filters.stage ?? ""} onChange={(e) => set("stage", e.target.value)} disabled={!options}>
          <option value="">All stages</option>
          {options?.stages.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
        </select>
      </label>
      <label>Source
        <select value={filters.source ?? ""} onChange={(e) => set("source", e.target.value)} disabled={!options}>
          <option value="">All sources</option>
          {options?.sources.map((source) => <option key={source} value={source}>{source}</option>)}
        </select>
      </label>
      <label>Period
        <select value={period} onChange={(e) => onChange(withRangeChoice(filters, { period: (e.target.value || "month") as DashboardPeriod }))}>
          {period === "" && <option value="">Custom</option>}
          {(Object.keys(PERIOD_LABELS) as DashboardPeriod[]).map((value) => <option key={value} value={value}>{PERIOD_LABELS[value]}</option>)}
        </select>
      </label>
      <label>Month
        <input type="month" value={filters.month ?? ""} onChange={(e) => onChange(withRangeChoice(filters, e.target.value ? { month: e.target.value } : { period: "month" }))} />
      </label>
      <label>From
        <input type="date" value={draft.from} max={draft.to || undefined} onChange={(e) => setDate("from", e.target.value)} aria-invalid={dateError ? true : undefined} />
      </label>
      <label>To
        <input type="date" value={draft.to} min={draft.from || undefined} onChange={(e) => setDate("to", e.target.value)} aria-invalid={dateError ? true : undefined} />
      </label>
      <button type="button" className={`${styles.heroButton} ${styles.filterReset}`} onClick={onReset}>Reset</button>
      {dateError ? <p className={styles.filterError} role="alert">{dateError}</p> : null}
    </section>
  );
}
