/**
 * Authoritative stage-to-follow-up mapping (ported from the standalone CRM's
 * backend/src/leads/stage-followup-mapping.ts and extended to every stage form
 * that schedules an action).
 *
 * The backend mapping is authoritative: the client never chooses the type of a
 * stage-generated follow-up. A different `followupType` is rejected, and a
 * scheduled date on a stage that schedules nothing is rejected too, so no stage
 * can gain a follow-up by accident.
 *
 * The type values are the canonical FollowUp types the Dashboard's Today's
 * Action Board classifies (`followupCategory` in dashboard/dashboard-overview.ts):
 *   Call / First Call / Retry / Callback -> Calls Due
 *   Meeting                              -> Meetings
 *   Follow-up                            -> Follow-ups Due
 */

export interface StageFollowupMapping {
  /** The follow-up type to persist. */
  followupType: string;
  /** Default next action when the client does not supply one. */
  defaultAction: string;
  /**
   * Whether the stage form must schedule the action. False for Closed, where the re-contact date is asked only when
   * "Can Re-contact?" is Yes (`conditionalOn`).
   */
  required: boolean;
  /** For an optional schedule: the stage-detail field and value that make it required (and allowed). */
  conditionalOn?: { field: string; equals: string };
}

export const STAGE_FOLLOWUP_MAP: Readonly<Record<string, StageFollowupMapping>> = {
  Created: { followupType: 'Call', defaultAction: 'Make the first contact', required: true },
  Cold: { followupType: 'First Call', defaultAction: 'Make the first call', required: true },
  'Level 0': { followupType: 'Retry', defaultAction: 'Retry contacting the lead', required: true },
  'Level 0(A)': { followupType: 'Retry', defaultAction: 'Retry contacting the cold lead', required: true },
  'Level 1': { followupType: 'Callback', defaultAction: 'Call back the lead', required: true },
  'Level 1(A)': { followupType: 'Callback', defaultAction: 'Call back the cold lead', required: true },
  'Level 2': { followupType: 'Follow-up', defaultAction: 'Continue product/service follow-up', required: true },
  'Level 3': { followupType: 'Meeting', defaultAction: 'Attend the scheduled meeting', required: true },
  Closed: { followupType: 'Follow-up', defaultAction: 'Re-contact the lead', required: false, conditionalOn: { field: 'canRecontact', equals: 'Yes' } },
  Hold: { followupType: 'Follow-up', defaultAction: 'Revisit the parked lead', required: true },
};

/** True when the stage form schedules an action (always or conditionally). */
export function hasScheduledAction(stage: string): boolean {
  return stage in STAGE_FOLLOWUP_MAP;
}

/**
 * True when this stage change must carry a scheduled date: the stage always requires one, or its condition holds in the
 * submitted stage details (Closed with "Can Re-contact?" = Yes).
 */
export function requiresScheduledAction(stage: string, stageDetails?: Record<string, unknown> | null): boolean {
  const mapping = STAGE_FOLLOWUP_MAP[stage];
  if (!mapping) return false;
  if (mapping.required) return true;
  return Boolean(mapping.conditionalOn && stageDetails?.[mapping.conditionalOn.field] === mapping.conditionalOn.equals);
}

/** True when this stage change may carry a scheduled date (a conditional schedule only while its condition holds). */
export function allowsScheduledAction(stage: string, stageDetails?: Record<string, unknown> | null): boolean {
  const mapping = STAGE_FOLLOWUP_MAP[stage];
  if (!mapping) return false;
  return mapping.required || requiresScheduledAction(stage, stageDetails);
}

/** Kept for existing callers: true when the stage always requires a follow-up record. */
export function hasAutoFollowup(stage: string): boolean {
  return Boolean(STAGE_FOLLOWUP_MAP[stage]?.required);
}

/** The authoritative follow-up type for a stage, or undefined. */
export function resolveFollowupType(stage: string): string | undefined {
  return STAGE_FOLLOWUP_MAP[stage]?.followupType;
}

/** The client-supplied action when non-empty, else the mapping default. */
export function resolveFollowupAction(stage: string, clientAction?: string): string {
  const mapping = STAGE_FOLLOWUP_MAP[stage];
  const trimmed = clientAction?.trim();
  return trimmed || mapping?.defaultAction || `Follow up after ${stage}`;
}
