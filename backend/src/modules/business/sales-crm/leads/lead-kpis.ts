/**
 * The four Leads-page KPI cards, computed on the server from the same `where` the lead table uses
 * (`SalesAccessService.buildLeadReadWhereForUser`: authorization scope plus every table filter). The stage sets are the
 * browser's (platforms/business/sales-crm/leads/frontend/api/lead-calculations.ts) so a card click and its count agree.
 */
import { LEAD_CREATED_ACTIVITY_TYPES } from '../analytics/analytics.constants';

export const LEAD_INACTIVE_STAGES = ['Closed', 'Invalid', 'Hold'] as const;
export const LEAD_QUALIFIED_STAGES = ['Level 3', 'Level 3(A)', 'Level 4', 'Level 4(A)', 'Level 4(B)', 'Level 5', 'Level 6'] as const;

export interface LeadKpiCounts {
  totalLeads: number;
  activeLeads: number;
  /** Leads with at least one pending follow-up (the card's click filter is per lead, so the count is too). */
  pendingFollowups: number;
  qualifiedLeads: number;
}

/** The extra condition of each card, ANDed with the table's `where`. */
export const LEAD_KPI_CONDITIONS = {
  activeLeads: { leadStage: { notIn: [...LEAD_INACTIVE_STAGES] } },
  pendingFollowups: { OR: [{ nextFollowUpAt: { not: null } }, { followups: { some: { status: 'Pending' } } }] },
  qualifiedLeads: { leadStage: { in: [...LEAD_QUALIFIED_STAGES] } },
} as const;

/**
 * The Leads page `kpi` filter (the address value) to its condition. 2026-12-11: `active` and `qualified` used to index the card
 * names (`activeLeads`, `qualifiedLeads`), so they matched nothing and the filter was silently dropped. `noTask` is the Leads with No
 * Task rule (analytics `leadsWithNoTask`): still at Created, no follow-up, no requirement, no activity other than the creation entry.
 */
export const LEAD_KPI_FILTERS = {
  active: LEAD_KPI_CONDITIONS.activeLeads,
  pendingFollowups: LEAD_KPI_CONDITIONS.pendingFollowups,
  qualified: LEAD_KPI_CONDITIONS.qualifiedLeads,
  noTask: {
    AND: [
      { leadStage: { equals: 'Created', mode: 'insensitive' } },
      { followups: { none: {} } },
      { requirements: { none: {} } },
      { activities: { none: { activityType: { notIn: [...LEAD_CREATED_ACTIVITY_TYPES] } } } },
    ],
  },
} as const;
export type LeadKpiFilterKey = keyof typeof LEAD_KPI_FILTERS;

/** The team Dashboard's Overdue Follow-ups rule; it lives beside the lead read-where builder that the Leads page filter uses. */
export { overdueFollowupLeadCondition, CLOSED_FOLLOWUP_STATUSES } from '../../../../common/services/sales-access.service';
