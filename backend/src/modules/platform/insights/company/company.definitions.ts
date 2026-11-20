/**
 * Dashboard 09 (Company today): every word, number and rule in one place,
 * plus the small pure functions that put the other dashboards' answers
 * together.
 *
 * Nothing on this page is counted here a second way. Every number is the
 * number another insights dashboard already works out, read through that
 * dashboard's own service:
 *  - 01 Attendance (today, and this month's "usual day")
 *  - 02 Leave       (on leave today, who is off by department)
 *  - 04 Tickets     (overdue, new and finished per day)
 *  - 05 Projects    (running, on track, behind)
 *  - 06 People      (joined and left this month)
 *  - 10 Data health (requests waiting, how long things wait, missing details,
 *                    attendance days to check)
 * The functions below only add those answers up by department or by week.
 *
 * Departments only: no person's name or id ever leaves this dashboard.
 *
 * Status: PROPOSED. Nothing here is an approved measure.
 */
import type { NumberDefinition } from '../attendance/attendance.definitions';
import type { DashboardKey } from '../insights-dashboards';
import { addDays } from '../insights-period';

export const COMPANY_NUMBERS: NumberDefinition[] = [
  { id: 'inToday', label: 'Present', info: 'Punched in today, out of those expected. Same as the Attendance page.', rule: 'People who came in today, out of people expected today. The same number as the Attendance overview.' },
  { id: 'onLeaveToday', label: 'On leave', info: 'Approved leave covering today. A half day counts as half. Same as Leave.', rule: 'People whose approved leave covers today; a half-day leave counts as half. The same number as the Leave overview.' },
  { id: 'ticketsOverdue', label: 'Overdue tickets', info: 'Open tickets past their due time. Blocked tickets are not counted.', rule: 'Open tickets past their due time right now; blocked tickets are paused and not counted. The same number as the Tickets overview.' },
  { id: 'projectsBehind', label: 'Delayed projects', info: 'Running projects with an overdue ticket, or past their planned end day.', rule: 'Running projects with at least one overdue ticket, or whose planned end day has passed. The same number as the Projects overview.' },
  { id: 'joinedLeft', label: 'Joined / left', info: 'Joined this month (+), and left this month before today (−).', rule: 'People whose work started between the 1st of this month and today, and people whose last working day was this month, before today. The same numbers as the People overview.' },
  { id: 'waitingForDecision', label: 'Pending approvals', info: 'Requests still waiting for a decision. Same as Data health.', rule: 'Requests still waiting for a decision. The same number as Data health.' },
];

/** Shown in place of the attendance numbers when processing is not official. */
export const NOT_OFFICIAL_NOTE = 'Attendance processing is not switched on, so there are no attendance numbers yet.';

/** Shown for any source that could not be read this time. */
export const SOURCE_FAILED_NOTE = 'This part could not be worked out just now.';

/** Shown for any source whose own dashboard switch is off. */
export const SWITCHED_OFF_NOTE = 'Not switched on yet';

export type SourceKey = 'attendance' | 'attendanceMonth' | 'leave' | 'tickets' | 'projects' | 'people' | 'dataHealth';
/** SWITCHED_OFF: the source dashboard's own switch is off, so it was not read at all. */
export type SourceState = 'OK' | 'PROCESSING_OFF' | 'FAILED' | 'SWITCHED_OFF';

/**
 * The dashboard switch each source sits behind. A source is read only when
 * its dashboard is switched on; otherwise its service is not called and its
 * numbers and visual parts are null with SWITCHED_OFF_NOTE.
 */
export const SOURCE_SWITCH: Record<SourceKey, DashboardKey> = {
  attendance: 'attendance',
  attendanceMonth: 'attendance',
  leave: 'leave',
  tickets: 'tickets',
  projects: 'projects',
  people: 'people',
  dataHealth: 'dataHealth',
};

/** Why a source has no numbers this time; null when it was read. */
export function sourceNote(state: SourceState): string | null {
  if (state === 'SWITCHED_OFF') return SWITCHED_OFF_NOTE;
  if (state === 'PROCESSING_OFF') return NOT_OFFICIAL_NOTE;
  if (state === 'FAILED') return SOURCE_FAILED_NOTE;
  return null;
}

// ── Weeks ─────────────────────────────────────────────────────────────────

/** Monday of the reporting week (Monday to Sunday) a calendar day falls in. */
export function mondayOf(date: string): string {
  const weekday = new Date(`${date}T12:00:00.000Z`).getUTCDay(); // 0 = Sunday
  return addDays(date, -((weekday + 6) % 7));
}

export interface WeekFlow {
  from: string;
  to: string;
  created: number;
  finished: number;
  /** True for the week that is still going: its days up to today only. */
  soFar: boolean;
}

/**
 * Dashboard 04's new and finished tickets per day, added up by reporting week.
 * A week is kept only when every one of its days is in the list (or, for the
 * week still going, every day up to today), so no week is shown short.
 */
export function ticketWeeks(flow: Array<{ date: string; created: number; finished: number }>, today: string): WeekFlow[] {
  const byDate = new Map(flow.map((d) => [d.date, d]));
  const mondays = [...new Set(flow.map((d) => mondayOf(d.date)))].sort();
  const weeks: WeekFlow[] = [];
  for (const from of mondays) {
    const to = addDays(from, 6);
    const soFar = to >= today;
    const days = Array.from({ length: 7 }, (_, i) => addDays(from, i)).filter((d) => d <= today);
    if (!days.every((d) => byDate.has(d))) continue;
    const rows = days.map((d) => byDate.get(d)!);
    weeks.push({
      from,
      to,
      created: rows.reduce((n, r) => n + r.created, 0),
      finished: rows.reduce((n, r) => n + r.finished, 0),
      soFar,
    });
  }
  return weeks;
}

// ── Departments ───────────────────────────────────────────────────────────

export interface DepartmentKey {
  id: string | null;
  name: string | null;
}

export interface DepartmentRow extends DepartmentKey {
  /** From Attendance today; null when attendance is not official or could not be read. */
  inToday: number | null;
  expectedToday: number | null;
  /** From Leave: people whose approved leave covers today, half days counting half. */
  onLeave: number | null;
  /** From Tickets: overdue tickets by the ticket's department. */
  overdueTickets: number | null;
  /** From Data health: active people with missing details. */
  missingDetails: number | null;
}

export interface DepartmentSources {
  attendance: Array<DepartmentKey & { in: number; expected: number }> | null;
  /** One entry per person on leave this week, with today's share (0, 0.5 or 1). No names. */
  leave: Array<{ department: DepartmentKey; today: number }> | null;
  /** One entry per overdue ticket. */
  overdue: Array<{ department: DepartmentKey }> | null;
  /** One entry per person with missing details. */
  missing: Array<{ department: DepartmentKey }> | null;
}

const keyOf = (d: DepartmentKey) => d.id ?? '';

/**
 * One row per department that appears in any source, A to Z (no department
 * last). A column is null when its source could not be read, and 0 when the
 * source was read and has nothing for that department.
 */
export function departmentRows(src: DepartmentSources): DepartmentRow[] {
  const rows = new Map<string, DepartmentRow>();
  const row = (d: DepartmentKey): DepartmentRow => {
    const key = keyOf(d);
    let r = rows.get(key);
    if (!r) {
      r = {
        id: d.id,
        name: d.name,
        inToday: src.attendance ? 0 : null,
        expectedToday: src.attendance ? 0 : null,
        onLeave: src.leave ? 0 : null,
        overdueTickets: src.overdue ? 0 : null,
        missingDetails: src.missing ? 0 : null,
      };
      rows.set(key, r);
    }
    if (r.name == null && d.name != null) r.name = d.name;
    return r;
  };
  for (const d of src.attendance ?? []) {
    const r = row(d);
    r.inToday = (r.inToday ?? 0) + d.in;
    r.expectedToday = (r.expectedToday ?? 0) + d.expected;
  }
  for (const p of src.leave ?? []) {
    if (p.today <= 0) continue;
    const r = row(p.department);
    r.onLeave = (r.onLeave ?? 0) + p.today;
  }
  for (const t of src.overdue ?? []) {
    const r = row(t.department);
    r.overdueTickets = (r.overdueTickets ?? 0) + 1;
  }
  for (const p of src.missing ?? []) {
    const r = row(p.department);
    r.missingDetails = (r.missingDetails ?? 0) + 1;
  }
  return [...rows.values()].sort((a, b) => {
    if (a.id == null && b.id != null) return 1;
    if (b.id == null && a.id != null) return -1;
    return (a.name ?? '').localeCompare(b.name ?? '', 'en', { sensitivity: 'base' });
  });
}

/** Today's share of a Leave "who is off" row: FULL = 1, HALF = 0.5, none = 0. */
export function leaveShare(cell: 'FULL' | 'HALF' | null | undefined): number {
  return cell === 'FULL' ? 1 : cell === 'HALF' ? 0.5 : 0;
}
