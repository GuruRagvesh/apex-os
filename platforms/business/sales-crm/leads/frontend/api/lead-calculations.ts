// Ported from the standalone CRM (frontend/src/lib/lead-calculations.ts): KPI filters, the
// qualified stage set (now including Level 3(A) and Level 4(B)), the overdue flag and the
// stable sort. Search and filters run over the loaded, already redacted set.
import { Lead } from "@apex/sales-crm-shared";
import { matchesSourceFilter } from "../../shared/types/lead-sources";
import type { SalesCrmLeadSummaryFilters } from "@apex/sales-crm-shared/api";
import { getLocalDateString } from "../../shared/types/date-utils";

/** `noTask` (2026-12-11): the Personal Dashboard's Leads with No Task card. The server applies the full rule; the browser only knows the stage. */
export type LeadKpiFilter = "active" | "pendingFollowups" | "qualified" | "noTask";

const INACTIVE_STAGES = new Set(["Closed", "Invalid", "Hold"]);
const QUALIFIED_STAGES = new Set(["Level 3", "Level 3(A)", "Level 4", "Level 4(A)", "Level 4(B)", "Level 5", "Level 6"]);

// The list response carries `nextFollowUpAt` (the earliest Pending follow-up) but not the follow-ups themselves;
// the detail response carries both. Either one means the lead has a pending follow-up.
export const hasPendingFollowup = (lead: Lead): boolean =>
  lead.followups.some((followup) => followup.status === "Pending" || followup.status === "Overdue") || Boolean(lead.nextFollowUpAt);

export const isActiveLead = (lead: Lead): boolean => !INACTIVE_STAGES.has(lead.leadStage);

export const isQualifiedLead = (lead: Lead): boolean => QUALIFIED_STAGES.has(lead.leadStage);

export const matchesLeadKpiFilter = (lead: Lead, kpi?: LeadKpiFilter): boolean => {
  if (!kpi) return true;
  if (kpi === "active") return isActiveLead(lead);
  if (kpi === "pendingFollowups") return hasPendingFollowup(lead);
  if (kpi === "qualified") return isQualifiedLead(lead);
  if (kpi === "noTask") return lead.leadStage === "Created";
  return true;
};
export interface LeadsStatsData {
  totalLeads: number;
  activeLeads: number;
  pendingFollowups: number;
  qualifiedLeads: number;
}

export const getLeadsStats = (leads: Lead[]): LeadsStatsData => {
  const totalLeads = leads.length;

  const activeLeads = leads.filter(isActiveLead).length;

  const pendingFollowups = leads.reduce((count, lead) => {
    const pendingCount = lead.followups.filter(f => f.status === "Pending" || f.status === "Overdue").length;
    return count + (pendingCount || (lead.nextFollowUpAt ? 1 : 0));
  }, 0);

  const qualifiedLeads = leads.filter(isQualifiedLead).length;

  return {
    totalLeads,
    activeLeads,
    pendingFollowups,
    qualifiedLeads,
  };
};

/**
 * The Leads page Owner and Source filters are multi-selects (2026-12-09). Their choices travel in the existing string fields: owners
 * comma separated (ids never hold a comma), sources separated by "|" (a stored source may itself hold commas, like "Website, Referral").
 */
export const SOURCE_SEPARATOR = "|";
export const ownerList = (owner: string | undefined): string[] => (owner ?? "").split(",").map((id) => id.trim()).filter(Boolean);
export const sourceList = (source: string | undefined): string[] => (source ?? "").split(SOURCE_SEPARATOR).map((value) => value.trim()).filter(Boolean);

export interface LeadFilterState {
  owner?: string;
  stage?: string;
  /** Funnel rows may represent several exact backend stages. */
  stages?: string[];
  source?: string;
  alert?: string;
  /** Days with any activity on the lead: "from..to" or one day, several separated by ";" (decided by the server, 17 Dec 2026). */
  activityDates?: string;
  /** Leads the chosen owners handed over, or were given; no owner chosen: the viewer, or everyone for administrators (decided by the server, 17 Dec 2026). */
  transfer?: "transferred" | "received";
  overdueOnly?: boolean;
  kpi?: LeadKpiFilter;
  /** Team Dashboard drill-through (2026-12-07): only leads in the viewer's own scope (decided by the server). */
  inScope?: boolean;
  /** Team Dashboard New Leads: inclusive Asia/Kolkata created days. */
  createdFrom?: string;
  createdTo?: string;
  /** Team Dashboard Overdue Follow-ups: leads with an overdue incomplete follow-up (decided by the server). */
  overdueFollowups?: boolean;
}

export interface LeadSortState {
  field: "createdDate" | "leadScore" | "lastActivityDate";
  direction: "asc" | "desc";
}

export const DEFAULT_LEAD_SORT: LeadSortState = {
  field: "lastActivityDate",
  direction: "desc",
};

export const filterLeadsByDropdowns = (
  leads: Lead[],
  searchQuery: string,
  filters: LeadFilterState
): Lead[] => {
  return leads.filter((lead) => {
    // 1. Text Search
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const searchableText = [
        lead.company,
        lead.poc,
        lead.designation,
        lead.email,
        lead.phone,
        lead.location,
        lead.leadOwner,
        lead.leadStage,
        lead.leadSource,
        lead.serviceInterest || "",
        ...(lead.technologies || []),
        ...(lead.tags || []),
        ...(lead.customFields ? Object.values(lead.customFields) : [])
      ].join(" ").toLowerCase();

      if (!searchableText.includes(q)) return false;
    }

    // 2. Dropdown Filters
    // Transferred leads: the chosen owner is who had the lead before, which only the server knows.
    if (filters.owner && filters.transfer !== "transferred" && !ownerList(filters.owner).includes(String(lead.leadOwner))) return false;
    if (filters.stage && lead.leadStage !== filters.stage) return false;
    if (filters.stages?.length && !filters.stages.includes(lead.leadStage)) return false;
    if (filters.source && !matchesSourceFilter(sourceList(filters.source), lead.leadSource, lead.entryType)) return false;
    if (!matchesLeadKpiFilter(lead, filters.kpi)) return false;

    // 3. Alert / Needs Attention Filter
    if (filters.alert && lead.id !== filters.alert) return false;

    // 4. Created Date Filter
    if (filters.createdFrom && filters.createdTo) {
      const localDateString = lead.createdDate ? getLocalDateString(lead.createdDate) : "";
      if (!localDateString || localDateString < filters.createdFrom || localDateString > filters.createdTo) return false;
    }

    return true;
  });
};

export const filterAndSearchLeads = (
  leads: Lead[],
  searchQuery: string,
  filters: LeadFilterState,
  sortState?: LeadSortState
): Lead[] => {
  const filtered = filterLeadsByDropdowns(leads, searchQuery, filters).filter(
    (lead) => matchesLeadKpiFilter(lead, filters.kpi)
  );

  // 7. Sorting
  if (sortState && sortState.field) {
    filtered.sort((a, b) => {
      let valA: number | string = a[sortState.field as keyof Lead] as unknown as string | number;
      let valB: number | string = b[sortState.field as keyof Lead] as unknown as string | number;

      const isDate = sortState.field === "createdDate" || sortState.field === "lastActivityDate";
      let isMissingA = valA === undefined || valA === null || valA === "";
      let isMissingB = valB === undefined || valB === null || valB === "";

      if (isDate) {
        valA = !isMissingA ? new Date(valA).getTime() : NaN;
        valB = !isMissingB ? new Date(valB).getTime() : NaN;
        isMissingA = isNaN(valA as number);
        isMissingB = isNaN(valB as number);
      }

      if (isMissingA && !isMissingB) return 1;
      if (!isMissingA && isMissingB) return -1;

      if (!isMissingA && !isMissingB) {
        if (valA < valB) return sortState.direction === "asc" ? -1 : 1;
        if (valA > valB) return sortState.direction === "asc" ? 1 : -1;
      }

      const actA = a.lastActivityDate ? new Date(a.lastActivityDate).getTime() : NaN;
      const actB = b.lastActivityDate ? new Date(b.lastActivityDate).getTime() : NaN;
      const actMissingA = isNaN(actA);
      const actMissingB = isNaN(actB);

      if (sortState.field !== "lastActivityDate") {
        if (actMissingA && !actMissingB) return 1;
        if (!actMissingA && actMissingB) return -1;
        if (!actMissingA && !actMissingB && actA !== actB) return actB - actA;
      }

      const creA = a.createdDate ? new Date(a.createdDate).getTime() : NaN;
      const creB = b.createdDate ? new Date(b.createdDate).getTime() : NaN;
      const creMissingA = isNaN(creA);
      const creMissingB = isNaN(creB);

      if (sortState.field !== "createdDate") {
        if (creMissingA && !creMissingB) return 1;
        if (!creMissingA && creMissingB) return -1;
        if (!creMissingA && !creMissingB && creA !== creB) return creB - creA;
      }

      if (a.id < b.id) return 1;
      if (a.id > b.id) return -1;
      return 0;
    });
  } else {
    // Default sort by lastActivityDate desc, then createdDate desc, then id
    filtered.sort((a, b) => {
      const actA = a.lastActivityDate ? new Date(a.lastActivityDate).getTime() : NaN;
      const actB = b.lastActivityDate ? new Date(b.lastActivityDate).getTime() : NaN;
      const actMissingA = isNaN(actA);
      const actMissingB = isNaN(actB);

      if (actMissingA && !actMissingB) return 1;
      if (!actMissingA && actMissingB) return -1;
      if (!actMissingA && !actMissingB && actA !== actB) return actB - actA;

      const creA = a.createdDate ? new Date(a.createdDate).getTime() : NaN;
      const creB = b.createdDate ? new Date(b.createdDate).getTime() : NaN;
      const creMissingA = isNaN(creA);
      const creMissingB = isNaN(creB);

      if (creMissingA && !creMissingB) return 1;
      if (!creMissingA && creMissingB) return -1;
      if (!creMissingA && !creMissingB && creA !== creB) return creB - creA;

      if (a.id < b.id) return 1;
      if (a.id > b.id) return -1;
      return 0;
    });
  }

  return filtered;
};

/**
 * The table filters, in the server's names, for the KPI summary (GET /sales-crm/leads/summary). The KPI card selection is
 * deliberately left out: the cards break down the filtered set, and a card click narrows only the table.
 */
export const leadSummaryFilters = (filters: LeadFilterState, overdueOnly: boolean, search = ""): SalesCrmLeadSummaryFilters => {
  const next: SalesCrmLeadSummaryFilters = {};
  if (search.trim()) next.search = search.trim();
  const owners = ownerList(filters.owner);
  if (owners.length === 1) next.ownerId = owners[0];
  else if (owners.length > 1) next.ownerIds = owners;
  if (filters.stages?.length) next.leadStages = [...filters.stages];
  else if (filters.stage) next.leadStage = filters.stage;
  const sources = sourceList(filters.source);
  // Always the list form (2026-12-11): the server matches the fixed Lead Source choices and "Not specified" there, not exactly.
  if (sources.length) next.leadSources = sources;
  if (filters.alert) next.leadId = filters.alert;
  if (filters.activityDates) next.activityDates = filters.activityDates;
  if (filters.transfer) next.transfer = filters.transfer;
  if (overdueOnly) next.overdueOnly = true;
  if (filters.inScope) next.inScope = true;
  if (filters.createdFrom && filters.createdTo) { next.createdFrom = filters.createdFrom; next.createdTo = filters.createdTo; }
  if (filters.overdueFollowups) next.overdueFollowups = true;
  return next;
};

/** The paged table uses the same server filters as the cards, plus the selected KPI card. */
export const leadListFilters = (filters: LeadFilterState, overdueOnly: boolean, search = ""): SalesCrmLeadSummaryFilters => ({
  ...leadSummaryFilters(filters, overdueOnly, search),
  ...(filters.kpi ? { kpi: filters.kpi } : {}),
});
