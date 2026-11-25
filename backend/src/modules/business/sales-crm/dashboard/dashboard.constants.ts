/**
 * Dashboard constants (WP-16), ported unchanged from the standalone CRM's `dashboard.service.ts`.
 */

/** D02: a lead is active unless it is in one of these stages. */
export const INACTIVE_LEAD_STAGES = ['Closed', 'Invalid', 'Hold'] as const;

/** D05-D07: a deal is active unless its stage is one of these (the dashboard looks at the stage only, not the status). */
export const TERMINAL_DEAL_STAGES = ['Won', 'Lost', 'Closed', 'Cancelled'] as const;

/** D10: the seven funnel groups, their meaning and colour, exactly as the source lists them. */
export const FUNNEL_GROUPS = [
  ['Created / Cold', ['Created', 'Cold'], 'New or unengaged', '#93C5FD'],
  ['Level 0 / Level 1', ['Level 0', 'Level 0(A)', 'Level 1', 'Level 1(A)'], 'Initial contact and qualifying', '#14B8A6'],
  ['Level 2', ['Level 2'], 'Qualified, discovering needs', '#3B82F6'],
  ['Level 3', ['Level 3', 'Level 3(A)'], 'Meetings and pitches', '#8B5CF6'],
  ['Level 4 / Level 4(A)', ['Level 4', 'Level 4(A)', 'Level 4(B)'], 'Requirements gathered / confirmed', '#F59E0B'],
  ['Level 5 / Level 6', ['Level 5', 'Level 6'], 'Proposal and negotiation', '#10B981'],
  ['Closed', ['Closed', 'Invalid', 'Hold'], 'Ended', '#64748B'],
] as const;

/** D13: the most alerts returned. */
export const NEEDS_ATTENTION_LIMIT = 20;

/**
 * D12: the source audit action (migrated rows live only in SalesCrmLegacyAuditLog) and the action Apex records for the same event
 * (new events live only in ActivityLog). They are separate stores of separate events; the Dashboard counts each valid row once.
 */
export const LEGACY_DUPLICATE_ATTEMPT_ACTION = 'lead.create.duplicate_attempt';
export const CURRENT_DUPLICATE_ATTEMPT_ACTION = 'crm.lead.creation_rejected_duplicate';

export const DASHBOARD_MODES = ['personal', 'team'] as const;
export const DASHBOARD_RANGES = ['today', 'week', 'month', 'all'] as const;
export type DashboardMode = (typeof DASHBOARD_MODES)[number];
export type DashboardRange = (typeof DASHBOARD_RANGES)[number];
