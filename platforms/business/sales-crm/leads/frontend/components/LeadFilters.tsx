import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDownWideNarrow, ArrowUpNarrowWide, GripVertical, Settings } from "lucide-react";
import { CreatedRangeFilter, parseDateRanges, serializeDateRanges } from "@apex/shared-ui";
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
  /** From an address saved while the page had an "Overdue follow-ups only" box (until 17 Dec 2026): shown as a chip that clears it. */
  overdueOnly?: boolean;
  onClearOverdue?: () => void;
  /**
   * Owner and Stage pick one value at a time (2026-12-11: Employees). Source stays a multi-select for everyone.
   */
  singleOwnerStage?: boolean;
  /** List order by last activity (the server sorts). Shown after the date when a handler is given. */
  sortDirection?: "asc" | "desc";
  onSortDirectionChange?: (next: "asc" | "desc") => void;
  /** Opens Leads Settings (columns). Shown after Transferred / Received when given. */
  onOpenSettings?: () => void;
  /** The words the list is searched for (from the Apex search), shown as a chip that clears them. */
  search?: string;
  onClearSearch?: () => void;
}

type FilterKey = "owner" | "stage" | "source" | "date" | "sort" | "transfer" | "settings";
const DEFAULT_FILTER_ORDER: FilterKey[] = ["owner", "stage", "source", "date", "sort", "transfer", "settings"];
const FILTER_LABELS: Record<FilterKey, string> = { owner: "Owner filter", stage: "Stage filter", source: "Source filter", date: "Date filter", sort: "Sort order", transfer: "Transferred/Received filter", settings: "Leads Settings" };
const FILTER_ORDER_STORAGE_KEY = "sales-crm.leads.filterOrder";

function readFilterOrder(): FilterKey[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(FILTER_ORDER_STORAGE_KEY) ?? "null");
    // Orders saved earlier: Transferred / Received took the place of Overdue, and the Active / Archived switch is gone.
    if (Array.isArray(saved) && saved.includes("overdue")) saved[saved.indexOf("overdue")] = "transfer";
    if (Array.isArray(saved) && saved.includes("view")) saved.splice(saved.indexOf("view"), 1);
    if (Array.isArray(saved) && saved.length === DEFAULT_FILTER_ORDER.length && DEFAULT_FILTER_ORDER.every((key) => saved.includes(key))) return saved as FilterKey[];
  } catch { /* unreadable: use the default */ }
  return DEFAULT_FILTER_ORDER;
}

/** Quick choices in the date filter. Days are Asia/Kolkata days, like the server's. */
const DAY_PRESETS = [{ id: "today", label: "Today", from: 0, to: 0 }, { id: "yesterday", label: "Yesterday", from: 1, to: 1 }, { id: "last7", label: "Last 7 days", from: 6, to: 0 }, { id: "last30", label: "Last 30 days", from: 29, to: 0 }];
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** Transferred: the chosen owner (else the viewer; administrators: anyone) had it before, someone else owns it now. Received: the other way round. */
const TRANSFER_CHOICES = [{ value: "transferred", label: "Transferred Leads" }, { value: "received", label: "Received Leads" }];

const STAGE_CHOICES = Object.keys(STAGE_FORMS).filter((key) => key !== "Custom");

export default function LeadFilters({ filters, setFilters, onClear, assignableUsers, overdueOnly = false, onClearOverdue, singleOwnerStage = false, sortDirection = "desc", onSortDirectionChange, onOpenSettings, search = "", onClearSearch }: LeadFiltersProps) {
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

  const hasActiveFilters = filters.owner || filters.stage || filters.stages?.length || filters.source || filters.alert || filters.activityDates || filters.transfer || filters.kpi || overdueOnly || search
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
      // Owner, 17 Dec 2026: the days somebody worked on the lead (any activity), not the day it was created.
      <div className={styles["lead-filter-dates"]}>
        <CreatedRangeFilter
          label="Date"
          subject="leads by activity date"
          ranges={parseDateRanges(filters.activityDates ?? "")}
          onApply={(ranges) => setFilters({ ...filters, activityDates: serializeDateRanges(ranges) || undefined })}
          presets={DAY_PRESETS}
          onPreset={(id) => {
            const preset = DAY_PRESETS.find((item) => item.id === id);
            if (preset) setFilters({ ...filters, activityDates: serializeDateRanges([{ from: daysAgo(preset.from), to: daysAgo(preset.to) }]) });
          }}
        />
      </div>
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
    // Owner, 17 Dec 2026: leads that went from one owner to another, following the Owner filter (a dropdown like the others).
    transfer: (
      <MultiSelect
        label="Transferred/Received" hideLabel single hideSearch allLabel="All Leads" placeholder="Transferred/Received"
        classes={{ root: `${styles["lead-filter-multi"]} ${styles["lead-filter-transfer"]}` }}
        options={TRANSFER_CHOICES}
        selected={filters.transfer ? [filters.transfer] : undefined}
        onChange={(next) => setFilters({ ...filters, transfer: next?.[0] as LeadFilterState["transfer"] })}
      />
    ),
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

      {search && onClearSearch && (
        <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} data-testid="lead-filter-chip-search" aria-label={`Clear search: ${search}`} title={search} onClick={onClearSearch}>
          <span className={styles["lead-filter-search-text"]}>Search: {search}</span> ×
        </button>
      )}

      {overdueOnly && onClearOverdue && (
        <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} data-testid="lead-filter-chip-overdue" aria-label="Remove filter: My overdue follow-ups" onClick={onClearOverdue}>
          My overdue follow-ups ×
        </button>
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
