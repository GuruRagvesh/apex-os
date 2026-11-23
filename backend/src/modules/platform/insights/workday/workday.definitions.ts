/**
 * Dashboard 03 (Workday): every word, number and rule in one place, plus the
 * small pure functions that apply them to one person's sessions.
 *
 * The workday service reads rows and adds up what these functions answer, so
 * changing a rule here changes the count, and the rule text sent to the page
 * is the same text this file holds.
 *
 * Stored facts this relies on (workday.service.ts):
 *  - WorkSession.totalWorkMinutes and totalBreakMinutes are written only when
 *    a session is closed (finalizeWorkSessionInTransaction, :520-600; endBreak
 *    keeps totalBreakMinutes running, :895). Work = time from start of work
 *    to the end minus breaks that are not meetings, so it INCLUDES meetings
 *    and idle time. Break minutes never include meetings.
 *  - totalLoggedMinutes and totalIdleMinutes are never written: not read here.
 *  - A meeting is a BreakLog with breakType 'MEETING'; a cancelled meeting's
 *    rows get source 'MEETING_CANCELLED' and are plain work time (:1220).
 *  - A session the system closed has status 'AUTO_CLOSED' (and autoClosed
 *    true). closureReason: 'AUTO_CLOSE' (day boundary), 'POLICY_AUTO_STOP'
 *    (company stop time), 'USER_ARCHIVED' (the person was archived).
 *
 * Status: PROPOSED. Nothing here is an approved figure.
 */

export const MEETING = 'MEETING';
export const MEETING_CANCELLED = 'MEETING_CANCELLED';
export const CLOSED_STATUSES = ['LOGGED_OUT', 'AUTO_CLOSED'] as const;
/** Archive closes a session for the person; that is not forgetting. */
export const NOT_FORGOT_REASONS = ['USER_ARCHIVED'] as const;
/** How far back "the last working day" is looked for. */
export const LAST_DAY_LOOKBACK = 7;

/** Break kinds offered on the break screen (components/workday/BreakModal.tsx). Anything else is "Other". */
export const BREAK_LABELS: Record<string, string> = {
  LUNCH: 'Lunch',
  TEA: 'Tea',
  RESTROOM: 'Restroom',
  PERSONAL: 'Personal',
  POWER_CUT: 'Connection issue',
  OTHER: 'Other',
};

export function breakLabel(type: string | null | undefined): string {
  return BREAK_LABELS[type ?? ''] ?? 'Other';
}

export function breakKey(type: string | null | undefined): string {
  return type && BREAK_LABELS[type] ? type : 'OTHER';
}

export interface BreakRow {
  breakType: string;
  source: string | null;
  startAt: Date;
  endAt: Date | null;
  durationMinutes: number | null;
  estimatedMinutes: number | null;
}

export interface SessionRow {
  status: string;
  startWorkAt: Date | null;
  logoutAt: Date | null;
  autoClosed: boolean;
  closureReason: string | null;
  totalWorkMinutes: number;
  totalBreakMinutes: number;
  createdAt: Date;
  breakLogs: BreakRow[];
}

export function isClosed(s: Pick<SessionRow, 'status' | 'logoutAt'>): boolean {
  return !!s.logoutAt || (CLOSED_STATUSES as readonly string[]).includes(s.status);
}

export function isSystemClosed(s: Pick<SessionRow, 'status' | 'autoClosed'>): boolean {
  return s.status === 'AUTO_CLOSED' || s.autoClosed === true;
}

/** A finished meeting that counts as meeting time (not cancelled). */
export function isCountedMeeting(b: BreakRow): boolean {
  return b.breakType === MEETING && b.source !== MEETING_CANCELLED && b.endAt != null && b.durationMinutes != null;
}

/** A finished break that is not a meeting. */
export function isFinishedBreak(b: BreakRow): boolean {
  return b.breakType !== MEETING && b.endAt != null && b.durationMinutes != null;
}

export interface DaySummary {
  /** First start of work that day. */
  started: Date;
  /** Last end, only when every session of the day is closed. */
  stopped: Date | null;
  /** A session of the day is still open. */
  open: boolean;
  /** A session of the day was closed by the system (any reason). */
  closedBySystem: boolean;
  /** The day ended because the system closed it, not the person (archive excluded). */
  forgot: boolean;
  /** How the system closed the day's last session, when it did. */
  forgotReason: string | null;
  /** When the last session was closed by the system. */
  forgotAt: Date | null;
  /** True when the stored totals can be trusted: every session closed by the person. */
  measured: boolean;
  workedMinutes: number | null;
  breakMinutes: number | null;
  meetingMinutes: number | null;
  /** Finished meetings in sessions the system did not close (whatever the day's state). */
  finishedMeetingMinutes: number;
}

/**
 * One person's day from their sessions of that date. Null when they never
 * started work that day (a session that only logged in, or a leave row).
 *
 * Worked, breaks and meetings are given only for a measured day: every
 * session closed, none by the system. An open day's totals are not written
 * yet, and a day the system closed is counted to the system's cut-off time,
 * not to when the person really stopped: both are left out (null), never
 * guessed.
 */
export function summarizeDay(sessions: SessionRow[]): DaySummary | null {
  const worked = sessions.filter((s) => s.startWorkAt != null).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  if (!worked.length) return null;
  const open = worked.some((s) => !isClosed(s));
  const closedBySystem = worked.some((s) => isSystemClosed(s));
  const last = worked[worked.length - 1];
  const forgot = isClosed(last) && isSystemClosed(last) && !(NOT_FORGOT_REASONS as readonly string[]).includes(last.closureReason ?? '');
  const measured = !open && !closedBySystem;
  const started = new Date(Math.min(...worked.map((s) => (s.startWorkAt as Date).getTime())));
  const ends = worked.map((s) => s.logoutAt).filter((d): d is Date => d != null);
  const stopped = !open && ends.length ? new Date(Math.max(...ends.map((d) => d.getTime()))) : null;
  const meetingOf = (list: SessionRow[]) =>
    list.reduce((sum, s) => sum + s.breakLogs.filter(isCountedMeeting).reduce((n, b) => n + (b.durationMinutes as number), 0), 0);
  return {
    started,
    stopped,
    open,
    closedBySystem,
    forgot,
    forgotReason: forgot ? last.closureReason ?? null : null,
    forgotAt: forgot ? last.logoutAt ?? null : null,
    measured,
    workedMinutes: measured ? worked.reduce((n, s) => n + s.totalWorkMinutes, 0) : null,
    breakMinutes: measured ? worked.reduce((n, s) => n + s.totalBreakMinutes, 0) : null,
    meetingMinutes: measured ? meetingOf(worked) : null,
    finishedMeetingMinutes: meetingOf(worked.filter((s) => !isSystemClosed(s))),
  };
}

export type NowState = 'WORKING' | 'IN_MEETING' | 'ON_BREAK' | 'AWAY' | 'DONE';

/**
 * What a person is doing right now, from their sessions dated today. Null
 * when they have not started work today.
 *
 * The latest session (by creation) decides: open with an open meeting row =
 * in a meeting; open with another open break = on a break; open and IDLE =
 * away; open and WORKING (or ON_BREAK with no open break row) = working.
 * Otherwise, if any session today started work, they are done for the day.
 */
export function nowStateOf(sessions: SessionRow[]): NowState | null {
  if (!sessions.length) return null;
  const latest = [...sessions].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  if (!isClosed(latest) && latest.startWorkAt != null) {
    const openBreak = latest.breakLogs.find((b) => b.endAt == null);
    if (openBreak) return openBreak.breakType === MEETING ? 'IN_MEETING' : 'ON_BREAK';
    if (latest.status === 'IDLE') return 'AWAY';
    if (latest.status === 'WORKING' || latest.status === 'ON_BREAK') return 'WORKING';
  }
  return sessions.some((s) => s.startWorkAt != null && isClosed(s)) ? 'DONE' : null;
}

export interface NumberDefinition {
  id: 'workingNow' | 'onBreakNow' | 'workedAverage' | 'breakAverage' | 'forgotThisWeek' | 'meetingsThisWeek';
  /** One to three words under the number on screen. */
  label: string;
  /** One line (under 90 characters) shown by the "i" next to the number. */
  info: string;
  /** How it is counted, in plain words. Not shown on screen. */
  rule: string;
}

export const WORKDAY_NUMBERS: NumberDefinition[] = [
  { id: 'workingNow', label: 'Working now', info: 'Workday running, not on a break, in a meeting or away.', rule: 'People whose workday is running and who are not on a break, in a meeting or away.' },
  { id: 'onBreakNow', label: 'On break', info: 'On a break right now. Meetings are not breaks.', rule: 'People on a break right now. Meetings are not breaks.' },
  { id: 'workedAverage', label: 'Avg. hours', info: 'Average work time per person yesterday, meetings included.', rule: 'Work time per person whose day ended normally. Includes meetings and idle time, not breaks.' },
  { id: 'breakAverage', label: 'Avg. break', info: 'Average break time per person yesterday.', rule: 'Break time per person whose day ended normally. Meetings are not counted as breaks.' },
  { id: 'forgotThisWeek', label: 'Auto-closed days', info: 'Days this week the system ended because nobody ended them.', rule: 'Days, Monday to today, that ended because the system closed the workday. A person archived is not counted.' },
  { id: 'meetingsThisWeek', label: 'Meeting hours', info: 'Time in finished meetings this week, everyone together.', rule: 'Finished meetings, Monday to today. Cancelled meetings and days the system closed are not counted.' },
];

export const NOW_LABELS: Record<NowState, string> = {
  WORKING: 'Working',
  IN_MEETING: 'In a meeting',
  ON_BREAK: 'On a break',
  AWAY: 'Away',
  DONE: 'Done for the day',
};

export const WORKDAY_DEFINITIONS = { numbers: WORKDAY_NUMBERS, now: NOW_LABELS, breaks: BREAK_LABELS, status: 'PROPOSED' as const };

// ── Night Blue dashboard (one layout, six KPIs, six charts) ──────────────────
//
// Present, breaks, meetings and "sessions not closed" keep the rules above
// (summarizeDay, nowStateOf). "Tracked" is new for this dashboard: ticket
// hours, the same "Elapsed Hours" the ticket export prints (SPEC C1).
//
// Status: PROPOSED, awaiting owner approval. Every label, rule and threshold
// below is a first proposal.

/** KPI keys of the Night Blue workday dashboard, in hero order. */
export const WORKDAY_KPI_KEYS = ['workingNow', 'onBreak', 'avgHoursPresent', 'avgHoursTracked', 'untrackedHours', 'sessionsNotClosed'] as const;
export type WorkdayKpiKey = (typeof WORKDAY_KPI_KEYS)[number];

/** Chart keys of the Night Blue workday dashboard, in slot order 1-6. */
export const WORKDAY_CHART_KEYS = ['hoursByDay', 'whereTheDayGoes', 'hoursByDepartment', 'hoursByPerson', 'untrackedTrend', 'notClosedByDepartment'] as const;
export type WorkdayChartKey = (typeof WORKDAY_CHART_KEYS)[number];

/**
 * Tracked time ("Hours Tracked", ticket hours). Same rows and arithmetic as
 * TicketLedgerService.getEmployeeWorkSecondsMany (ticket-ledger.service.ts:478-493):
 * ticket_time_logs rows with ownerType ASSIGNEE and countsAsWork = true; a
 * closed row counts its durationSeconds, a running row (endedAt null) counts
 * to now. Never derived from ticket start or submit times.
 *
 * NEW for this dashboard (awaiting approval): a row belongs to the person
 * (ticket_time_logs.userId) and to the company day its timer STARTED on, the
 * same start-time rule the ledger uses for its windows (ticket-ledger.service.ts:237-242).
 */
export const TRACKED_OWNER_TYPE = 'ASSIGNEE';

export interface TrackedLog {
  startedAt: Date;
  endedAt: Date | null;
  durationSeconds: number | null;
  countsAsWork: boolean;
}

/** Seconds a ticket time log adds to tracked time at `now`. */
export function trackedSecondsOf(log: TrackedLog, now: Date): number {
  if (log.countsAsWork !== true) return 0;
  if (log.endedAt) return log.durationSeconds ?? 0;
  return Math.max(0, Math.floor((now.getTime() - log.startedAt.getTime()) / 1000));
}

/**
 * Counted days. A person's day whose stored totals can be trusted
 * (summarizeDay(...).measured: every session closed by the person). Present,
 * tracked and untracked are all worked out on the same counted days, so they
 * compare like for like. Days still open or closed by the system are left
 * out (never guessed), exactly as "Avg. hours" always did.
 *
 * Untracked = present minus tracked, never below zero. For "Where the Day
 * Goes" the untracked part is split into meetings first, then the rest, so
 * the slices add up to present time plus breaks.
 */
export interface CountedDaySplit {
  presentSeconds: number;
  trackedSeconds: number;
  untrackedSeconds: number;
  /** Tracked, capped at present time (a timer left running can pass it). */
  trackedInDaySeconds: number;
  meetingUntrackedSeconds: number;
  otherUntrackedSeconds: number;
  breakSeconds: number;
}

export function splitCountedDay(day: { workedMinutes: number; breakMinutes: number; meetingMinutes: number }, trackedSeconds: number): CountedDaySplit {
  const present = day.workedMinutes * 60;
  const trackedInDay = Math.min(Math.max(0, trackedSeconds), present);
  const untracked = present - trackedInDay;
  const meeting = Math.min(day.meetingMinutes * 60, untracked);
  return {
    presentSeconds: present,
    trackedSeconds,
    untrackedSeconds: untracked,
    trackedInDaySeconds: trackedInDay,
    meetingUntrackedSeconds: meeting,
    otherUntrackedSeconds: untracked - meeting,
    breakSeconds: day.breakMinutes * 60,
  };
}

/** The Department filter's choice for people with no department (owner rule: empty groups are never dropped). */
export const NO_DEPARTMENT_FILTER = '__none__';

/** The words on the Night Blue dashboard (labels exactly as SPEC). */
export const DASHBOARD_NUMBERS: Array<{ id: WorkdayKpiKey; label: string; info: string; rule: string }> = [
  { id: 'workingNow', label: 'Working Now', info: 'Workday running, not on a break, in a meeting or away.', rule: 'Right now: people whose workday is running and who are not on a break, in a meeting or away (nowStateOf). Shown only while the period includes today.' },
  { id: 'onBreak', label: 'On Break', info: 'On a break right now. Meetings are not breaks.', rule: 'Right now: people on a break (nowStateOf). Shown only while the period includes today.' },
  { id: 'avgHoursPresent', label: 'Avg Hours Present', info: 'Average work time per counted day, meetings included.', rule: 'Today: the last full day. Longer periods: every counted day. Work time includes meetings and idle time, not breaks.' },
  { id: 'avgHoursTracked', label: 'Avg Hours Tracked', info: 'Average ticket timer time per counted day.', rule: 'Ticket hours (ASSIGNEE time logs that count as work, a running timer to now) started on counted days, averaged per counted day.' },
  { id: 'untrackedHours', label: 'Untracked Hours', info: 'Work time with no ticket timer, all counted days added up.', rule: 'Per counted day: work time minus ticket hours, never below zero; added up over the period.' },
  { id: 'sessionsNotClosed', label: 'Sessions Not Closed', info: 'Days the system ended because nobody ended them.', rule: 'Days that ended because the system closed the workday (the "Auto-closed days" rule). Today: Monday to today. A person archived is not counted.' },
];

export const DASHBOARD_CHARTS: Record<WorkdayChartKey, { title: string; info: string }> = {
  hoursByDay: { title: 'Present vs Tracked Hours by Day', info: 'Average present and tracked hours per counted day.' },
  whereTheDayGoes: { title: 'Where the Day Goes', info: 'Counted days split into tracked, meetings, other untracked time and breaks.' },
  hoursByDepartment: { title: 'Present vs Tracked Hours by Department', info: 'Average present and tracked hours per counted day, by department.' },
  hoursByPerson: { title: 'Hours Present vs Tracked by Person', info: 'One dot per person: average present and tracked hours per counted day.' },
  untrackedTrend: { title: 'Untracked Hours Trend', info: 'Average untracked hours per counted day.' },
  notClosedByDepartment: { title: 'Sessions Not Closed by Department', info: 'Days the system closed, by department and how.' },
};

/**
 * "Needs attention" rules. The server decides every flag from these; the
 * page only draws what it is sent. Avg Hours Tracked (this dashboard's
 * "Total Hours" for ticket hours) follows the shared long-running timer rule
 * (insights-shared.definitions.ts, LONG_RUNNING_TIMER_HOURS).
 *
 * Status: PROPOSED, awaiting owner approval.
 */
export const WORKDAY_FLAG_RULES = {
  /** Untracked Hours is flagged when it is over this share of present hours on the same counted days. */
  untrackedAboveShare: 0.4,
  /** Sessions Not Closed is flagged when it is over this share of the days people started work in the same span. */
  notClosedAboveShare: 0.1,
  /** "Present vs Tracked Hours by Department" is flagged when a department tracks under this share of its present hours. */
  departmentTrackedBelowShare: 0.5,
  /** "Sessions Not Closed by Department" is flagged when a department has more than this many. */
  departmentNotClosedAbove: 3,
} as const;

export const WORKDAY_FLAG_TEXT: Partial<Record<WorkdayKpiKey | WorkdayChartKey, string>> = {
  avgHoursTracked: 'A ticket timer in scope has been running for more than 10 hours.',
  untrackedHours: 'Untracked hours are over 40% of present hours.',
  sessionsNotClosed: 'More than 10% of started days were closed by the system.',
  hoursByDepartment: 'A department tracks under 50% of its present hours.',
  notClosedByDepartment: 'A department has more than 3 sessions not closed.',
};

export interface WorkdayFlagInput {
  /** Long-running timers in scope (isLongRunningTimer, insights-shared.definitions.ts). */
  longRunningTimers: number;
  presentMinutes: number;
  untrackedMinutes: number | null;
  sessionsNotClosed: number;
  daysStarted: number;
  departments: Array<{ presentMinutes: number | null; trackedMinutes: number | null }>;
  notClosedByDepartment: Array<{ dayEnd: number; stopTime: number; other: number }>;
}

/** Applies WORKDAY_FLAG_RULES and the long-running timer rule. A number that is not known is never flagged. */
export function workdayFlags(input: WorkdayFlagInput): Record<WorkdayKpiKey | WorkdayChartKey, boolean> {
  const r = WORKDAY_FLAG_RULES;
  return {
    workingNow: false,
    onBreak: false,
    avgHoursPresent: false,
    avgHoursTracked: input.longRunningTimers > 0,
    untrackedHours: input.untrackedMinutes != null && input.presentMinutes > 0 && input.untrackedMinutes > input.presentMinutes * r.untrackedAboveShare,
    sessionsNotClosed: input.daysStarted > 0 && input.sessionsNotClosed > input.daysStarted * r.notClosedAboveShare,
    hoursByDay: false,
    whereTheDayGoes: false,
    hoursByDepartment: input.departments.some(
      (d) => d.presentMinutes != null && d.trackedMinutes != null && d.presentMinutes > 0 && d.trackedMinutes < d.presentMinutes * r.departmentTrackedBelowShare,
    ),
    hoursByPerson: false,
    untrackedTrend: false,
    notClosedByDepartment: input.notClosedByDepartment.some((d) => d.dayEnd + d.stopTime + d.other > r.departmentNotClosedAbove),
  };
}
