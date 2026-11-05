import { LeadFilterState, LeadSortState } from "../api/lead-calculations";
import { STAGE_FORMS } from "../../shared/types/stage-forms";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface LeadFiltersProps {
  filters: LeadFilterState;
  setFilters: (filters: LeadFilterState) => void;
  sortState: LeadSortState;
  setSortState: (sort: LeadSortState) => void;
  onClear: () => void;
  /** Owners present in the leads the person can already see (not a user directory). */
  assignableUsers?: { id: string; name: string }[];
  /** Shows only leads with an overdue follow-up (asks the server, like the source). */
  overdueOnly?: boolean;
  onToggleOverdue?: (next: boolean) => void;
  /** Sources seen in the loaded leads, added to the standard list. */
  extraSources?: string[];
}

const STAGE_CHOICES = Object.keys(STAGE_FORMS).filter((key) => key !== "Custom");

export default function LeadFilters({ filters, setFilters, sortState, setSortState, onClear, assignableUsers, overdueOnly = false, onToggleOverdue, extraSources = [] }: LeadFiltersProps) {
  const hasActiveFilters = filters.owner || filters.stage || filters.source || filters.alert || filters.dateFrom || filters.kpi || overdueOnly;
  const ownerOptions = assignableUsers ?? [];
  const baseSources = ["LinkedIn", "Referral", "Website", "Conference", "Email Campaign", "Direct", "Organic Search", "Trade Show"];
  const sourceChoices = Array.from(new Set([...baseSources, ...extraSources.filter(Boolean)]));

  return (
    <div className={styles["lead-filters-card"]}>
      <select
        className={ui["ui-select"]}
        aria-label="Owner" value={filters.owner || ""}
        onChange={(e) => setFilters({ ...filters, owner: e.target.value })}
      >
        <option value="">All Owners</option>
        {ownerOptions.map((u) => (
          <option key={u.id} value={u.id}>{u.name}</option>
        ))}
      </select>

      <select
        className={ui["ui-select"]}
        aria-label="Stage" value={filters.stage || ""}
        onChange={(e) => setFilters({ ...filters, stage: e.target.value })}
      >
        <option value="">All Stages</option>
        {STAGE_CHOICES.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
      </select>

      <select
        className={ui["ui-select"]}
        aria-label="Source" value={filters.source || ""}
        onChange={(e) => setFilters({ ...filters, source: e.target.value })}
      >
        <option value="">All Sources</option>
        {sourceChoices.map((source) => <option key={source} value={source}>{source}</option>)}
      </select>

      <input
        type="date"
        className={ui["ui-input"]}
        aria-label="Created date"
        value={filters.dateFrom || ""}
        onChange={(e) => setFilters({ ...filters, dateFrom: e.target.value })}
      />

      <select
        className={ui["ui-select"]}
        aria-label="Sort by"
        value={sortState.field}
        onChange={(e) => setSortState({ ...sortState, field: e.target.value as LeadSortState['field'] })}
      >
        <option value="createdDate">Sort: Created Date</option>
        <option value="lastActivityDate">Sort: Last Activity</option>
        <option value="leadScore">Sort: Lead Score</option>
      </select>

      <select
        className={ui["ui-select"]}
        aria-label="Sort direction"
        value={sortState.direction}
        onChange={(e) => setSortState({ ...sortState, direction: e.target.value as LeadSortState['direction'] })}
      >
        <option value="desc">Descending</option>
        <option value="asc">Ascending</option>
      </select>

      {onToggleOverdue && (
        <label className={styles["lead-checkbox-row"]}>
          <input type="checkbox" checked={overdueOnly} onChange={(e) => onToggleOverdue(e.target.checked)} />
          <span>Overdue follow-ups only</span>
        </label>
      )}

      {hasActiveFilters && (
        <button
          className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`}
          onClick={onClear}
        >
          Clear Filters
        </button>
      )}
    </div>
  );
}
