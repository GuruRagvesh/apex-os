"use client";

import type { DashboardFilterOptions, DashboardSectionFilters } from "@apex/sales-crm-shared";
import { SearchableSelect, Select } from "@apex/shared-ui";
import DateRangePicker from "./DateRangePicker";
import styles from "../styles/sales-analytics.module.css";

/** Same look as `.filters select` in the module CSS (incl. the 44px touch height below 1024px). */
/** `.filters label` / `.filters input` would also restyle the search row inside the open list (grid, uppercase, a boxed input): undo that there. */
const ownerWrap = "min-w-0 [&_label]:!flex [&_label]:!gap-2 [&_label]:!text-[14px] [&_label]:!normal-case [&_label]:!tracking-normal [&_label]:!text-[var(--text-primary,#0A1B42)] [&_input]:!min-h-0 [&_input]:!border-0 [&_input]:!bg-transparent [&_input]:!p-0 [&_input]:!text-[14px]";
const ownerTrigger = "min-w-0 min-h-[34px] max-lg:min-h-[44px] rounded-[var(--nb-radius-control)] border border-[var(--nb-line)] bg-[var(--nb-card)] px-2 py-1.5 text-[13px] normal-case tracking-normal text-[var(--nb-text)] disabled:opacity-60";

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
        <SearchableSelect className={ownerWrap} triggerClassName={ownerTrigger} value={filters.companyKey ?? ""} onChange={(e) => set("companyKey", e.target.value)} disabled={!options}>
          <option value="">All companies</option>
          {options?.companies.map((company) => <option key={company.key} value={company.key}>{company.name}</option>)}
        </SearchableSelect>
      </label>
      <label className={styles.filterField}>Department
        <Select className={ownerWrap} triggerClassName={ownerTrigger} value={filters.departmentId ?? ""} onChange={(e) => setDepartment(e.target.value)} disabled={!options}>
          <option value="">All departments in your view</option>
          {options?.departments?.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
        </Select>
      </label>
      {/* Owner: the label only wraps its text, so picking a name in the open list does not re-click the trigger. */}
      <div className={styles.filterField} style={{ display: "grid", gap: 4 }}>
        <label htmlFor="sales-filter-owner">Owner</label>
        {self ? (
          <SearchableSelect id="sales-filter-owner" className={ownerWrap} triggerClassName={ownerTrigger} value={personValue} onChange={(e) => set("personId", !filters.departmentId && e.target.value === self.id ? "" : e.target.value)} disabled={!options}>
            {filters.departmentId
              ? <option value="">All owners in this department</option>
              : <option value={self.id}>{self.name ? `You (${self.name})` : "You"}</option>}
            {people.filter((person) => filters.departmentId || person.id !== self.id).map((person) => <option key={person.id} value={person.id}>{person.id === self.id ? `You (${self.name || person.name})` : person.name}</option>)}
          </SearchableSelect>
        ) : (
          <SearchableSelect id="sales-filter-owner" className={ownerWrap} triggerClassName={ownerTrigger} value={filters.personId ?? ""} onChange={(e) => set("personId", e.target.value)} disabled={!options}>
            <option value="">{filters.departmentId ? "All owners in this department" : "All owners in your view"}</option>
            {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
          </SearchableSelect>
        )}
      </div>
      <label className={styles.filterField}>Stage
        <Select className={ownerWrap} triggerClassName={ownerTrigger} value={filters.stage ?? ""} onChange={(e) => set("stage", e.target.value)} disabled={!options}>
          <option value="">All stages</option>
          {options?.stages.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
        </Select>
      </label>
      <label className={styles.filterField}>Source
        <Select className={ownerWrap} triggerClassName={ownerTrigger} value={filters.source ?? ""} onChange={(e) => set("source", e.target.value)} disabled={!options}>
          <option value="">All sources</option>
          {options?.sources.map((source) => <option key={source} value={source}>{source}</option>)}
        </Select>
      </label>
      {showReset && <button type="button" className={`${styles.heroButton} ${styles.filterReset}`} onClick={onReset}>Reset</button>}
    </section>
  );
}
