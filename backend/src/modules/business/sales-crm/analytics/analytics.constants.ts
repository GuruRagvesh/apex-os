import { FOLLOWUP_OVERDUE_GRACE_MS } from '../followups/followup-logic';

/** The 17 lead stages, in the standalone CRM's order (the stage chart, the lifecycle matrix and the stage filter use it). */
export const ANALYTICS_STAGES = [
  'Created',
  'Cold',
  'Level 0',
  'Level 0(A)',
  'Level 1',
  'Level 1(A)',
  'Level 2',
  'Level 3',
  'Level 3(A)',
  'Level 4',
  'Level 4(A)',
  'Level 4(B)',
  'Level 5',
  'Level 6',
  'Closed',
  'Invalid',
  'Hold',
] as const;

export const ANALYTICS_ACTIVE_STAGES = ANALYTICS_STAGES.filter((stage) => !['Closed', 'Invalid', 'Hold'].includes(stage));

export const ANALYTICS_MEANINGFUL_ACTIVITY_TYPES = ['Call', 'Email', 'Meeting'] as const;

export const FOLLOWUP_GRACE_MS = FOLLOWUP_OVERDUE_GRACE_MS;
export const FOLLOWUP_OVERDUE_MS = FOLLOWUP_OVERDUE_GRACE_MS;
export const FOLLOWUP_MISSED_MS = 24 * 60 * 60 * 1000;

/** Both vocabularies record a lead's creation: the standalone CRM's "Lead Created" and Apex's "Created" (WP-09 `leads.service`). */
export const LEAD_CREATED_ACTIVITY_TYPES: ReadonlySet<string> = new Set(['Lead Created', 'Created']);

/**
 * Activities the system writes itself; they never count as engagement. The standalone CRM's twelve names plus the Apex
 * names confirmed in the code that writes `LeadActivity` rows: `Created` (lead creation) and `Stage Change` (the legacy
 * stage path of `lead-activity.service`). `Call`, `Email`, `Meeting` and the person's own free-text types are engagement.
 */
export const ANALYTICS_SYSTEM_ACTIVITY_TYPES: ReadonlySet<string> = new Set([
  'Lead Created',
  'Lead Updated',
  'Status Changed',
  'Owner Changed',
  'Ownership Transfer Requested',
  'Follow-up Added',
  'Follow-up Updated',
  'Follow-up Done',
  'Requirement Added',
  'Requirement Updated',
  'Deal Added',
  'Deal Updated',
  'Note',
  'Created',
  'Stage Change',
  // Written by the Duplicate Leads merge (2026-12-08).
  'Lead Merged',
  'Merged Into Lead',
]);

/**
 * High-score engagements (A10, ported from the standalone CRM): leads scored at least this much that had an engagement activity in
 * the period. The value is the one the manager analysis has always used; it is named here so the count and its record list share it.
 */
export const HIGH_SCORE_THRESHOLD = 80;
