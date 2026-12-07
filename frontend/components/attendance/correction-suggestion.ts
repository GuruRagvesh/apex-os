import type { AttendanceCorrectionConcern } from './regularization-api';

/** What the correction form needs to know about the day; a My Attendance V2 day fits. */
export interface CorrectionDayFacts {
  exceptions: string[];
  punchInAt: string | null;
  punchOutAt: string | null;
}

/**
 * The correction type that matches the day's problem, so the form opens on it.
 * The employee can still pick another; this only chooses the starting value.
 */
export function suggestedConcern(day: CorrectionDayFacts | null | undefined): AttendanceCorrectionConcern {
  if (!day) return 'MISSING_PUNCH_IN';
  if (day.exceptions.includes('MISSING_OUT')) return 'MISSING_PUNCH_OUT';
  if (day.exceptions.includes('MISSING_IN')) return 'MISSING_PUNCH_IN';
  if (day.punchInAt && !day.punchOutAt) return 'MISSING_PUNCH_OUT';
  if (!day.punchInAt) return 'MISSING_PUNCH_IN';
  return 'INCORRECT_ATTENDANCE_STATUS';
}

/** Missing and wrong punch types need the time; a status correction does not. */
export function concernNeedsTime(concern: AttendanceCorrectionConcern): 'in' | 'out' | null {
  if (concern === 'MISSING_PUNCH_IN' || concern === 'WRONG_PUNCH_IN') return 'in';
  if (concern === 'MISSING_PUNCH_OUT' || concern === 'WRONG_PUNCH_OUT') return 'out';
  return null;
}
