import { SearchableSelect, Select } from "@apex/shared-ui";
import { LeadFilterState } from "../api/lead-calculations";
import { STAGE_FORMS } from "../../shared/types/stage-forms";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface LeadFiltersProps {
  filters: LeadFilterState;
  setFilters: (filters: LeadFilterState) => void;
  onClear: () => void;
  /** Eligible lead owners inside the caller's scope, from the server (not a user directory and not derived from the loaded leads). */
  assignableUsers?: { id: string; name: string }[];
  /** Shows only leads with an overdue follow-up (asks the server, like the source). */
  overdueOnly?: boolean;
  onToggleOverdue?: (next: boolean) => void;
  /** Sources seen in the loaded leads, added to the standard list. */
  extraSources?: string[];
}

const STAGE_CHOICES = Object.keys(STAGE_FORMS).filter((key) => key !== "Custom");

export default function LeadFilters({ filters, setFilters, onClear, assignableUsers, overdueOnly = false, onToggleOverdue, extraSources = [] }: LeadFiltersProps) {
  const hasActiveFilters = filters.owner || filters.stage || filters.stages?.length || filters.source || filters.alert || filters.dateFrom || filters.kpi || overdueOnly
    || filters.inScope || filters.createdFrom || filters.overdueFollowups;
  // Filters that arrive from a team Dashboard card: shown as chips so they are visible, and each can be cleared on its own.
  type Chip = { key: string; label: string; clear: Partial<LeadFilterState> };
  const chips = ([
    filters.inScope ? { key: "inScope", label: "Leads in your scope", clear: { inScope: undefined } } : null,
    filters.createdFrom && filters.createdTo ? { key: "created", label: filters.createdFrom === filters.createdTo ? `Created on ${filters.createdFrom}` : `Created ${filters.createdFrom} to ${filters.createdTo}`, clear: { createdFrom: undefined, createdTo: undefined } } : null,
    filters.overdueFollowups ? { key: "overdueFollowups", label: "With an overdue follow-up", clear: { overdueFollowups: undefined } } : null,
  ] as Array<Chip | null>).filter((chip): chip is Chip => chip !== null);
  const ownerOptions = assignableUsers ?? [];
  const baseSources = ["LinkedIn", "Referral", "Website", "Conference", "Email Campaign", "Direct", "Organic Search", "Trade Show"];
  const sourceChoices = Array.from(new Set([...baseSources, ...extraSources.filter(Boolean)]));

  return (
    <div className={styles["lead-filters-card"]}>
      <SearchableSelect
        className="w-full"
        triggerClassName={`${ui["ui-select"]} max-md:min-h-[44px]`}
        aria-label="Owner" value={filters.owner || ""}
        onChange={(e) => setFilters({ ...filters, owner: e.target.value })}
      >
        <option value="">All Owners</option>
        {/* A selection made earlier (an address, or someone who is no longer offered) stays visible and active; it is never silently reset. */}
        {filters.owner && !ownerOptions.some((u) => u.id === filters.owner) ? <option value={filters.owner}>Selected owner</option> : null}
        {ownerOptions.map((u) => (
          <option key={u.id} value={u.id}>{u.name}</option>
        ))}
      </SearchableSelect>

      <Select
        className="w-full"
        triggerClassName={`${ui["ui-select"]} max-md:min-h-[44px]`}
        aria-label="Stage" value={filters.stages?.length ? "__funnel_group__" : (filters.stage || "")}
        onChange={(e) => setFilters({ ...filters, stage: e.target.value, stages: undefined })}
      >
        <option value="">All Stages</option>
        {filters.stages?.length ? <option value="__funnel_group__">Funnel: {filters.stages.join(" + ")}</option> : null}
        {STAGE_CHOICES.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
      </Select>

      <SearchableSelect
        className="w-full"
        triggerClassName={`${ui["ui-select"]} max-md:min-h-[44px]`}
        searchPlaceholder="Type a source…"
        aria-label="Source" value={filters.source || ""}
        onChange={(e) => setFilters({ ...filters, source: e.target.value })}
      >
        <option value="">All Sources</option>
        {sourceChoices.map((source) => <option key={source} value={source}>{source}</option>)}
      </SearchableSelect>

      <input
        type="date"
        className={ui["ui-input"]}
        aria-label="Created date"
        value={filters.dateFrom || ""}
        onChange={(e) => setFilters({ ...filters, dateFrom: e.target.value })}
      />

      {onToggleOverdue && (
        <label className={styles["lead-checkbox-row"]}>
          <input type="checkbox" checked={overdueOnly} onChange={(e) => onToggleOverdue(e.target.checked)} />
          <span>Overdue follow-ups only</span>
        </label>
      )}

      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`}
          data-testid={`lead-filter-chip-${chip.key}`}
          aria-label={`Remove filter: ${chip.label}`}
          onClick={() => setFilters({ ...filters, ...chip.clear })}
        >
          {chip.label} ×
        </button>
      ))}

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
