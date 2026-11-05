// Ported from the standalone CRM (frontend/src/lib/lead-calculations.ts): KPI filters, the
// qualified stage set (now including Level 3(A) and Level 4(B)), the overdue flag and the
// stable sort. Search and filters run over the loaded, already redacted set.
import { Lead } from "@apex/sales-crm-shared";
import { getLocalDateString } from "../../shared/types/date-utils";

export type LeadKpiFilter = "active" | "pendingFollowups" | "qualified";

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

export interface LeadFilterState {
  owner?: string;
  stage?: string;
  source?: string;
  alert?: string;
  dateFrom?: string;
  overdueOnly?: boolean;
  kpi?: LeadKpiFilter;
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
    if (filters.owner && lead.leadOwner !== filters.owner) return false;
    if (filters.stage && lead.leadStage !== filters.stage) return false;
    if (filters.source && lead.leadSource !== filters.source) return false;
    if (!matchesLeadKpiFilter(lead, filters.kpi)) return false;

    // 3. Alert / Needs Attention Filter
    if (filters.alert && lead.id !== filters.alert) return false;

    // 4. Created Date Filter
    if (filters.dateFrom) {
      if (!lead.createdDate) return false;
      const localDateString = getLocalDateString(lead.createdDate);
      if (!localDateString) return false;
      if (localDateString !== filters.dateFrom) return false;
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


/** Owner choices for the list filter: distinct owners present in the leads the person is already allowed to see (D10-4). */
export const ownerOptionsFromLeads = (leads: Lead[]): { id: string; name: string }[] => {
  const seen = new Map<string, string>();
  for (const lead of leads) {
    if (lead.leadOwner && !seen.has(lead.leadOwner)) seen.set(lead.leadOwner, lead.leadOwnerName || lead.leadOwner);
  }
  return [...seen.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || (a.id < b.id ? -1 : 1));
};
