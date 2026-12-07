"use client";

import type { DashboardFilterOptions, DashboardSectionFilters } from "@apex/sales-crm-shared";
import DateRangePicker from "./DateRangePicker";
import styles from "../styles/sales-analytics.module.css";

/**
 * The main filter bar (Team Lead and above), in this order: Date range, Company / Lead, Department, Owner, Stage, Source, then Reset
 * (only once the person has applied a filter). Every choice comes from the server's scoped options: "All owners" means everyone in the
 * person's own effective scope, never the company. The one Date range control replaces Period, Month and From / To; it can send a
 * normalized union of separate month/week/date ranges. Reset clears only these filters. Owner is sent as `personId`, as before.
 *
 * With `self` (the Leads section) there is no "All owners" choice: the Owner selector shows the signed-in user by default and lists the
 * other people the server allows. Choosing yourself clears the Owner filter, so the request (and the KPI cards) stay exactly as they
 * were; choosing someone else sends their id, which the server checks again. Choosing a Department limits Owner to that department and
 * clears an Owner who is not in it.
 */
export default function FilterBar({ filters, options, loading, onChange, onReset, showReset, self }: {
  filters: DashboardSectionFilters;
  options: DashboardFilterOptions | null;
  loading: boolean;
  onChange: (next: DashboardSectionFilters) => void;
  onReset: () => void;
  /** Whether a filter has been applied; Reset is not rendered otherwise. */
  showReset: boolean;
  /** The signed-in user, when the Owner selector defaults to them instead of offering "All owners". */
  self?: { id: string; name: string };
}) {
  const set = (key: keyof DashboardSectionFilters, value: string) => onChange({ ...filters, [key]: value || undefined });
  const people = options?.people.filter((person) => !filters.departmentId || person.departmentId === filters.departmentId) ?? [];
  const setDepartment = (departmentId: string) => {
    const selectedPerson = options?.people.find((person) => person.id === filters.personId);
    onChange({
      ...filters,
      departmentId: departmentId || undefined,
      personId: selectedPerson && (!departmentId || selectedPerson.departmentId === departmentId) ? filters.personId : undefined,
    });
  };
  const personValue = self && !filters.departmentId ? filters.personId ?? self.id : filters.personId ?? "";

  return (
    <section className={styles.filters} aria-label="Report filters" aria-busy={loading || undefined}>
      <DateRangePicker filters={filters} onChange={onChange} />
      <label className={styles.filterField}>Company / Lead
        <select value={filters.companyKey ?? ""} onChange={(e) => set("companyKey", e.target.value)} disabled={!options}>
          <option value="">All companies</option>
          {options?.companies.map((company) => <option key={company.key} value={company.key}>{company.name}</option>)}
        </select>
      </label>
      <label className={styles.filterField}>Department
        <select value={filters.departmentId ?? ""} onChange={(e) => setDepartment(e.target.value)} disabled={!options}>
          <option value="">All departments in your view</option>
          {options?.departments?.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
        </select>
      </label>
      <label className={styles.filterField}>Owner
        {self ? (
          <select value={personValue} onChange={(e) => set("personId", !filters.departmentId && e.target.value === self.id ? "" : e.target.value)} disabled={!options}>
            {filters.departmentId
              ? <option value="">All owners in this department</option>
              : <option value={self.id}>{self.name ? `You (${self.name})` : "You"}</option>}
            {people.filter((person) => filters.departmentId || person.id !== self.id).map((person) => <option key={person.id} value={person.id}>{person.id === self.id ? `You (${self.name || person.name})` : person.name}</option>)}
          </select>
        ) : (
          <select value={filters.personId ?? ""} onChange={(e) => set("personId", e.target.value)} disabled={!options}>
            <option value="">{filters.departmentId ? "All owners in this department" : "All owners in your view"}</option>
            {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select>
        )}
      </label>
      <label className={styles.filterField}>Stage
        <select value={filters.stage ?? ""} onChange={(e) => set("stage", e.target.value)} disabled={!options}>
          <option value="">All stages</option>
          {options?.stages.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
        </select>
      </label>
      <label className={styles.filterField}>Source
        <select value={filters.source ?? ""} onChange={(e) => set("source", e.target.value)} disabled={!options}>
          <option value="">All sources</option>
          {options?.sources.map((source) => <option key={source} value={source}>{source}</option>)}
        </select>
      </label>
      {showReset && <button type="button" className={`${styles.heroButton} ${styles.filterReset}`} onClick={onReset}>Reset</button>}
    </section>
  );
}
