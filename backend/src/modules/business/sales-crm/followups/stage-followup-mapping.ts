/**
 * Authoritative stage-to-follow-up mapping for Cold through Level 2.
 * Ported unchanged from the standalone CRM (backend/src/leads/stage-followup-mapping.ts).
 *
 * The backend mapping is authoritative: even if the client sends a different
 * followupType, the backend derives the allowed type from the stage and
 * rejects mismatches.
 */

export interface StageFollowupMapping {
  /** The follow-up type to persist. */
  followupType: string;
  /** Default next action when the client does not supply one. */
  defaultAction: string;
}

export const STAGE_FOLLOWUP_MAP: Readonly<Record<string, StageFollowupMapping>> = {
  Cold: { followupType: 'First Call', defaultAction: 'Make the first call' },
  'Level 0': { followupType: 'Retry', defaultAction: 'Retry contacting the lead' },
  'Level 0(A)': { followupType: 'Retry', defaultAction: 'Retry contacting the cold lead' },
  'Level 1': { followupType: 'Callback', defaultAction: 'Call back the lead' },
  'Level 1(A)': { followupType: 'Callback', defaultAction: 'Call back the cold lead' },
  'Level 2': { followupType: 'Follow-up', defaultAction: 'Continue product/service follow-up' },
};

/** True when the stage automatically requires a follow-up record. */
export function hasAutoFollowup(stage: string): boolean {
  return stage in STAGE_FOLLOWUP_MAP;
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
