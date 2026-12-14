import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDownWideNarrow, ArrowUpNarrowWide, GripVertical, Settings } from "lucide-react";
import { moveByKey } from "../api/reorder";
import MultiSelect from "@apex/sales-crm-shared/components/MultiSelect";
import { LeadFilterState, SOURCE_SEPARATOR, ownerList, sourceList } from "../api/lead-calculations";
import { STAGE_FORMS } from "../../shared/types/stage-forms";
import { LEAD_SOURCE_FILTER_CHOICES } from "../../shared/types/lead-sources";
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
  /**
   * Owner and Stage pick one value at a time (2026-12-11: Employees). Source stays a multi-select for everyone.
   */
  singleOwnerStage?: boolean;
  /** List order by last activity (the server sorts). Shown after the date when a handler is given. */
  sortDirection?: "asc" | "desc";
  onSortDirectionChange?: (next: "asc" | "desc") => void;
  /** Opens Leads Settings (columns). Shown after "Overdue follow-ups only" when given. */
  onOpenSettings?: () => void;
}

type FilterKey = "owner" | "stage" | "source" | "date" | "sort" | "overdue" | "settings";
const DEFAULT_FILTER_ORDER: FilterKey[] = ["owner", "stage", "source", "date", "sort", "overdue", "settings"];
const FILTER_LABELS: Record<FilterKey, string> = { owner: "Owner filter", stage: "Stage filter", source: "Source filter", date: "Created date filter", sort: "Sort order", overdue: "Overdue follow-ups filter", settings: "Leads Settings" };
const FILTER_ORDER_STORAGE_KEY = "sales-crm.leads.filterOrder";

function readFilterOrder(): FilterKey[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(FILTER_ORDER_STORAGE_KEY) ?? "null");
    if (Array.isArray(saved) && saved.length === DEFAULT_FILTER_ORDER.length && DEFAULT_FILTER_ORDER.every((key) => saved.includes(key))) return saved as FilterKey[];
  } catch { /* unreadable: use the default */ }
  return DEFAULT_FILTER_ORDER;
}

const STAGE_CHOICES = Object.keys(STAGE_FORMS).filter((key) => key !== "Custom");

export default function LeadFilters({ filters, setFilters, onClear, assignableUsers, overdueOnly = false, onToggleOverdue, singleOwnerStage = false, sortDirection = "desc", onSortDirectionChange, onOpenSettings }: LeadFiltersProps) {
  // The filter boxes can be dragged by their grip into another order; this browser remembers it.
  const [order, setOrderState] = useState<FilterKey[]>(DEFAULT_FILTER_ORDER);
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) setOrderState(readFilterOrder()); });
    return () => { cancelled = true; };
  }, []);
  const dragged = useRef<FilterKey | null>(null);
  const [dropTarget, setDropTarget] = useState<FilterKey | null>(null);
  const endDrag = () => { dragged.current = null; setDropTarget(null); };
  const move = (from: FilterKey, to: FilterKey) => {
    const next = moveByKey(order, (key) => key, from, to);
    if (next === order) return;
    setOrderState(next);
    try { window.localStorage.setItem(FILTER_ORDER_STORAGE_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
  };

  const hasActiveFilters = filters.owner || filters.stage || filters.stages?.length || filters.source || filters.alert || filters.dateFrom || filters.kpi || overdueOnly
    || filters.inScope || filters.createdFrom || filters.overdueFollowups;
  // Filters that arrive from a team Dashboard card: shown as chips so they are visible, and each can be cleared on its own.
  type Chip = { key: string; label: string; clear: Partial<LeadFilterState> };
  const chips = ([
    filters.inScope ? { key: "inScope", label: "Leads in your scope", clear: { inScope: undefined } } : null,
    filters.createdFrom && filters.createdTo ? { key: "created", label: filters.createdFrom === filters.createdTo ? `Created on ${filters.createdFrom}` : `Created ${filters.createdFrom} to ${filters.createdTo}`, clear: { createdFrom: undefined, createdTo: undefined } } : null,
    filters.overdueFollowups ? { key: "overdueFollowups", label: "With an overdue follow-up", clear: { overdueFollowups: undefined } } : null,
    filters.kpi === "noTask" ? { key: "noTask", label: "No Task", clear: { kpi: undefined } } : null,
  ] as Array<Chip | null>).filter((chip): chip is Chip => chip !== null);
  const ownerOptions = assignableUsers ?? [];
  // 2026-12-11: only the fixed Lead Source list plus "Not specified" (every other stored source). A value chosen earlier (an older link)
  // stays visible and active; it is never silently reset.
  const sourceChoices = [...LEAD_SOURCE_FILTER_CHOICES];

  const controls: Record<FilterKey, ReactNode> = {
    // 2026-12-09: Owner, Stage and Source are multi-selects (searchable checkbox lists with Select All), like the report filters.
    owner: (
      <MultiSelect
        label="Owner" hideLabel allLabel="All Owners" single={singleOwnerStage}
        classes={{ root: styles["lead-filter-multi"] }}
        options={[
          // A selection made earlier (an address, or someone who is no longer offered) stays visible and active; it is never silently reset.
          ...ownerList(filters.owner).filter((id) => !ownerOptions.some((u) => u.id === id)).map((id) => ({ value: id, label: "Selected owner" })),
          ...ownerOptions.map((u) => ({ value: u.id, label: u.name })),
        ]}
        selected={filters.owner ? ownerList(filters.owner) : undefined}
        onChange={(next) => setFilters({ ...filters, owner: next?.length ? next.join(",") : "" })}
      />
    ),
    stage: (
      <MultiSelect
        label="Stage" hideLabel allLabel="All Stages" single={singleOwnerStage}
        classes={{ root: styles["lead-filter-multi"] }}
        options={[...new Set([...STAGE_CHOICES, ...(filters.stages ?? []), ...(filters.stage ? [filters.stage] : [])])].map((stage) => ({ value: stage, label: stage }))}
        selected={filters.stages?.length ? filters.stages : filters.stage ? [filters.stage] : undefined}
        onChange={(next) => setFilters({ ...filters, stage: next?.length === 1 ? next[0] : "", stages: next && next.length > 1 ? next : undefined })}
      />
    ),
    source: (
      <MultiSelect
        label="Source" hideLabel allLabel="All Sources" untickedWhenAll
        classes={{ root: styles["lead-filter-multi"] }}
        options={[...new Set([...sourceChoices, ...sourceList(filters.source)])].map((source) => ({ value: source, label: source }))}
        selected={filters.source ? sourceList(filters.source) : undefined}
        onChange={(next) => setFilters({ ...filters, source: next?.length ? next.join(SOURCE_SEPARATOR) : "" })}
      />
    ),
    date: (
      <input
        type="date"
        className={ui["ui-input"]}
        aria-label="Created date"
        value={filters.dateFrom || ""}
        onChange={(e) => setFilters({ ...filters, dateFrom: e.target.value })}
      />
    ),
    sort: onSortDirectionChange ? (
      <button
          type="button"
          className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["lead-filter-sort-button"]}`}
          aria-label={sortDirection === "asc" ? "Sort order: ascending, oldest activity first. Switch to descending" : "Sort order: descending, newest activity first. Switch to ascending"}
          title={sortDirection === "asc" ? "Oldest activity first" : "Newest activity first"}
          onClick={() => onSortDirectionChange(sortDirection === "asc" ? "desc" : "asc")}
        >
          {sortDirection === "asc" ? <ArrowUpNarrowWide size={16} aria-hidden="true" /> : <ArrowDownWideNarrow size={16} aria-hidden="true" />}
          <span>{sortDirection === "asc" ? "Ascending" : "Descending"}</span>
        </button>
    ) : null,
    overdue: onToggleOverdue ? (
      <label className={styles["lead-checkbox-row"]}>
          <input type="checkbox" checked={overdueOnly} onChange={(e) => onToggleOverdue(e.target.checked)} />
          <span>Overdue follow-ups only</span>
        </label>
    ) : null,
    settings: onOpenSettings ? (
      <button
          type="button"
          className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["lead-filter-settings-button"]}`}
          onClick={onOpenSettings}
          title="Leads Settings: columns"
        >
          <Settings size={16} aria-hidden="true" />
          <span>Leads Settings</span>
        </button>
    ) : null,
  };
  const shown = order.filter((key) => controls[key] !== null);

  return (
    <div className={styles["lead-filters-card"]}>
      {shown.map((key) => (
        <div
          key={key}
          className={`${styles["lead-filter-item"]} ${dropTarget === key ? styles["lead-filter-drop-target"] : ""}`}
          data-filter-key={key}
          onDragOver={(event) => {
            if (!dragged.current) return;
            event.preventDefault();
            if (dropTarget !== key) setDropTarget(key);
          }}
          onDragLeave={() => { if (dropTarget === key) setDropTarget(null); }}
          onDrop={(event) => {
            event.preventDefault();
            const from = dragged.current;
            endDrag();
            if (from) move(from, key);
          }}
        >
          {/* The grip is the drag handle, so the selects and the date field keep working normally. */}
          <span
            role="button"
            tabIndex={0}
            draggable
            data-filter-grip
            className={styles["lead-filter-grip"]}
            aria-label={`Move ${FILTER_LABELS[key]} (Alt+Left or Alt+Right)`}
            title="Drag to move (or Alt+Left/Right)"
            onDragStart={(event) => {
              dragged.current = key;
              try {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", key);
                const item = (event.currentTarget as HTMLElement).parentElement;
                if (item) event.dataTransfer.setDragImage(item, 12, 12);
              } catch { /* some browsers refuse these here */ }
            }}
            onDragEnd={endDrag}
            onKeyDown={(event) => {
              if (!event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
              event.preventDefault();
              const index = shown.indexOf(key);
              const neighbour = shown[event.key === "ArrowLeft" ? index - 1 : index + 1];
              if (neighbour) move(key, neighbour);
            }}
          >
            <GripVertical size={14} aria-hidden="true" />
          </span>
          {controls[key]}
        </div>
      ))}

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
