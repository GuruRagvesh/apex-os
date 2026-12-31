import type { MyAttendanceDayV2 } from './my-attendance-v2-api';
import { showsRegularized } from './status-presentation';

/**
 * My Attendance calendar look (canvas page 21, board 1): the Home calendar's day colours,
 * with Approved leave, Unpaid leave and Absent kept apart. Presentation only: every fact
 * comes from the server's outcome, modifiers and exceptions; nothing here decides a status.
 */
export const DAY_FILTERS = [
  { label: 'Present', color: '#0D8A62' },
  { label: 'Late / Short hours', color: '#C45C0A' },
  { label: 'Half day', color: '#7C3AED' },
  { label: 'Approved leave', color: '#0284C7' },
  { label: 'Unpaid leave', color: '#C2577F' },
  { label: 'Absent', color: '#D94B68' },
  { label: 'Regularized', color: '#218B52' },
  { label: 'Holiday', color: '#D9A514' },
  { label: 'Weekly off', color: '#2767B0' },
  { label: 'Needs review', color: '#6F7F94' },
] as const;

export type DayFilter = typeof DAY_FILTERS[number]['label'];

const COLOR = Object.fromEntries(DAY_FILTERS.map(item => [item.label, item.color])) as Record<DayFilter, string>;
export const WORKING_COLOR = 'var(--nm-link, #18468B)';

const LATE_OR_SHORT = ['LATE', 'LATE_EXEMPTED', 'INSUFFICIENT_PRESENCE', 'INSUFFICIENT_EFFECTIVE_WORK'];

export interface DayLook {
  /** Words shown with the colour (never colour alone). */
  label: string;
  color: string;
  /** Needs review is drawn as a diamond so it differs by shape too. */
  review: boolean;
  /** "Weekly off" or the holiday's name, shown in the day box. */
  planned: string | null;
}

export function isReviewDay(day: MyAttendanceDayV2): boolean {
  return day.evaluationState === 'NEEDS_REVIEW' || day.outcome === 'UNRESOLVED';
}

function lateOrShort(day: MyAttendanceDayV2): boolean {
  return day.modifiers.some(value => LATE_OR_SHORT.includes(value));
}

/** The day's look, or null when the day has no result and no calendar plan. */
export function dayLook(day: MyAttendanceDayV2): DayLook | null {
  const review = isReviewDay(day);
  if (day.isInProgress) return { label: 'Working', color: WORKING_COLOR, review: false, planned: null };
  if (showsRegularized(day)) return { label: 'Regularized', color: COLOR.Regularized, review, planned: null };
  // Review and day type are separate facts (as on Home): a late / short day awaiting
  // review stays orange; grey is only for days whose type is still unknown.
  const outcome = day.outcome === 'UNRESOLVED' && lateOrShort(day)
    ? 'PRESENT'
    : day.outcome ?? (day.calendar && day.calendar.status !== 'WORKING' ? day.calendar.status : null);
  switch (outcome) {
    case 'PRESENT': {
      const shortHours = day.modifiers.includes('INSUFFICIENT_PRESENCE') || day.modifiers.includes('INSUFFICIENT_EFFECTIVE_WORK');
      const late = day.modifiers.includes('LATE_EXEMPTED') ? 'Late (exempted)' : day.modifiers.includes('LATE') ? 'Late' : null;
      const label = late && shortHours ? `${late} · short hours` : late ?? (shortHours ? 'Short hours' : null);
      return label
        ? { label, color: COLOR['Late / Short hours'], review, planned: null }
        : { label: 'Present', color: COLOR.Present, review, planned: null };
    }
    case 'HALF_DAY': return { label: 'Half day', color: COLOR['Half day'], review, planned: null };
    case 'LEAVE': return { label: 'Approved leave', color: COLOR['Approved leave'], review, planned: null };
    case 'LWP': return { label: 'Unpaid leave', color: COLOR['Unpaid leave'], review, planned: null };
    case 'ABSENT': return { label: 'Absent', color: COLOR.Absent, review, planned: null };
    case 'HOLIDAY': {
      const name = day.calendar?.holidayName ?? null;
      return { label: name ? `Holiday · ${name}` : 'Holiday', color: COLOR.Holiday, review, planned: name ?? 'Holiday' };
    }
    case 'WEEKLY_OFF': return { label: 'Weekly off', color: COLOR['Weekly off'], review, planned: 'Weekly off' };
    case 'EXEMPT': return { label: 'Not applicable', color: COLOR['Weekly off'], review, planned: null };
    case 'UNRESOLVED': return { label: 'Needs review', color: COLOR['Needs review'], review: true, planned: null };
    default: return review ? { label: 'Needs review', color: COLOR['Needs review'], review: true, planned: null } : null;
  }
}

/** The calendar's filter rules (unchanged from the old My Attendance chips). */
export function matchesDayFilter(day: MyAttendanceDayV2, filter: string): boolean {
  if (filter === 'Needs review') return isReviewDay(day);
  if (filter === 'Late / Short hours') return lateOrShort(day);
  if (filter === 'Regularized') return day.modifiers.includes('REGULARIZED');
  const outcomes: Record<string, string[]> = {
    Present: ['PRESENT'],
    'Half day': ['HALF_DAY'],
    'Approved leave': ['LEAVE'],
    'Unpaid leave': ['LWP'],
    Absent: ['ABSENT'],
    Holiday: ['HOLIDAY'],
    'Weekly off': ['WEEKLY_OFF', 'EXEMPT'],
  };
  return !day.isInProgress && !!outcomes[filter]?.includes(day.outcome ?? '');
}
