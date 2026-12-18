// Ported unchanged from the standalone CRM (backend/src/leads/lead.constants.ts).
// The 17 stages equal the WP-05 sales_leads_stage_check constraint.
export const LEAD_STAGES = [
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

export const LEAD_PRIORITIES = ['High', 'Medium', 'Low'] as const;

export const LEAD_ENTRY_TYPES = ['STANDARD', 'LINKEDIN'] as const;
export type LeadEntryType = (typeof LEAD_ENTRY_TYPES)[number];

export const FOLLOWUP_STATUSES = ['Pending', 'Completed'] as const;

/** Stages whose change may create a requirement (WP-12). */
export const REQUIREMENT_CAPTURE_STAGES = ['Level 3(A)', 'Level 4(A)', 'Level 6'] as const;
/** How many requirements one stage change can create. */
export const STAGE_REQUIREMENTS_MAX = 20;

export const REDACTED = '******';
