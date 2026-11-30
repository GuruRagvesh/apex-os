"use client";

import type { DashboardFilterOptions, DashboardSectionFilters } from "@apex/sales-crm-shared";
import DateRangePicker from "./DateRangePicker";
import styles from "../styles/sales-analytics.module.css";

/**
 * The main filter bar (Team Lead and above). Every choice comes from the server's scoped options: "All people" means everyone in the
 * person's own effective scope, never the company. The one Date range control replaces Period, Month and From / To; it can send a
 * normalized union of separate month/week/date ranges. Reset clears only these filters.
 *
 * With `self` (the main Dashboard section) there is no "All people" choice: the Person selector shows the signed-in user by default and
 * lists the other people the server allows. Choosing yourself clears the Person filter, so the request (and the six KPI cards) stay exactly
 * as they were; choosing someone else sends their id, which the server checks again.
 */
export default function FilterBar({ filters, options, loading, onChange, onReset, resetDisabled, self }: {
  filters: DashboardSectionFilters;
  options: DashboardFilterOptions | null;
  loading: boolean;
  onChange: (next: DashboardSectionFilters) => void;
  onReset: () => void;
  resetDisabled: boolean;
  /** The signed-in user, when the Person selector defaults to them instead of offering "All people". */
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
      <label>Department
        <select value={filters.departmentId ?? ""} onChange={(e) => setDepartment(e.target.value)} disabled={!options}>
          <option value="">All departments in your view</option>
          {options?.departments?.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
        </select>
      </label>
      <label>Person
        {self ? (
          <select value={personValue} onChange={(e) => set("personId", !filters.departmentId && e.target.value === self.id ? "" : e.target.value)} disabled={!options}>
            {filters.departmentId
              ? <option value="">All people in this department</option>
              : <option value={self.id}>{self.name ? `You (${self.name})` : "You"}</option>}
            {people.filter((person) => filters.departmentId || person.id !== self.id).map((person) => <option key={person.id} value={person.id}>{person.id === self.id ? `You (${self.name || person.name})` : person.name}</option>)}
          </select>
        ) : (
          <select value={filters.personId ?? ""} onChange={(e) => set("personId", e.target.value)} disabled={!options}>
            <option value="">{filters.departmentId ? "All people in this department" : "All people in your view"}</option>
            {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select>
        )}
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
      <DateRangePicker filters={filters} onChange={onChange} />
      <button type="button" className={`${styles.heroButton} ${styles.filterReset}`} onClick={onReset} disabled={resetDisabled}>Reset</button>
    </section>
  );
}
