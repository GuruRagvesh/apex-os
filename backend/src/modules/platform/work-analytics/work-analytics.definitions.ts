/**
 * Analytics -> Work and Productivity and Team: the one dictionary.
 *
 * Every word these pages show is defined here once, as a constant or a small
 * pure function over one row. Endpoints read rows and add up what these
 * functions answer; they never decide a rule themselves. If an older page
 * disagrees with this file, this file wins and the difference is reported
 * (docs/work-productivity/01-step0-discovery.md).
 *
 * Rules adopted by the owner on 9 Dec 2026 (Step 0 report, questions Q1-Q15,
 * "go with recommendations"). Rules that reuse an older module say where from.
 *
 * Never used here: "untracked hours", "productive / unproductive",
 * "efficiency", "score".
 */
import { finishedAt as insightsFinishedAt, type TicketRow as InsightsTicketRow } from '../insights/tickets/tickets.definitions';
import { LONG_RUNNING_TIMER_HOURS } from '../insights/insights-shared.definitions';
import { nowStateOf, type SessionRow } from '../insights/workday/workday.definitions';
import { LEDGER_OWNER_TYPES, LEDGER_STAGES } from '../../operations/tickets/ticket-ledger.service';

/** Sent with every response, so a page and a CSV can say which rules made a number. */
export const DEFINITIONS_VERSION = 'wp-2026-12-14.1';

/** Company time zone. Weeks run Monday to Sunday; the financial year starts in the month TVAService gives. */
export const COMPANY_TIME_ZONE = 'Asia/Kolkata';

// ── Tickets ────────────────────────────────────────────────────────────────

/** The Ticket fields the ticket rules read. */
export interface WorkTicketRow extends InsightsTicketRow {
  /** The ticket records a meeting (it has a Meeting.ticketId link). */
  isMeeting: boolean;
}

/**
 * Which tickets the Tickets page counts (Q2): TASK, QUERY and HELP alike,
 * never meeting tickets (their time is a Workday meeting) and never tickets
 * still waiting for creation approval (a request, not work yet).
 */
export function isCountedTicket(row: Pick<WorkTicketRow, 'status' | 'isMeeting'>): boolean {
  return !row.isMeeting && row.status !== 'PENDING_APPROVAL';
}

/** The labels the pages show. Blocked is a marker on open rows, never a status. */
export type TicketBucket = 'TO_DO' | 'IN_PROGRESS' | 'WAITING_FOR_REVIEW' | 'FINISHED' | 'CANCELLED';

/**
 * Finished (Q3): a ticket that reached DONE at least once. CLOSED after DONE
 * is finished. Dated by its first DONE: the first status history row with
 * DONE when there is one, otherwise the ticket's own completion stamps
 * (insights rule, which is all that survives a ticket with no history row).
 * Returns null when the ticket is not finished.
 */
export function finishedOn(row: WorkTicketRow, firstDoneAt: Date | null | undefined): Date | null {
  const fromRow = insightsFinishedAt(row);
  if (!fromRow) return null;
  return firstDoneAt instanceof Date && !Number.isNaN(firstDoneAt.getTime()) && firstDoneAt.getTime() < fromRow.getTime() ? firstDoneAt : fromRow;
}

/** Cancelled: CLOSED without ever being finished. Its tracked hours still count as hours. */
export function isCancelled(row: WorkTicketRow): boolean {
  return row.status === 'CLOSED' && insightsFinishedAt(row) === null;
}

/** Open: not finished and not cancelled. Equals the Kanban board by rule (OPEN, IN_PROGRESS, REVIEW; no meeting tickets). */
export function isOpen(row: Pick<WorkTicketRow, 'status' | 'isMeeting'>): boolean {
  return isCountedTicket(row) && (row.status === 'OPEN' || row.status === 'IN_PROGRESS' || row.status === 'REVIEW');
}

/** The page label of a counted ticket, or null for a ticket the page does not count. */
export function ticketBucket(row: WorkTicketRow): TicketBucket | null {
  if (!isCountedTicket(row)) return null;
  switch (row.status) {
    case 'OPEN':
      return 'TO_DO';
    case 'IN_PROGRESS':
      return 'IN_PROGRESS';
    case 'REVIEW':
      return 'WAITING_FOR_REVIEW';
    case 'DONE':
      return 'FINISHED';
    case 'CLOSED':
      return isCancelled(row) ? 'CANCELLED' : 'FINISHED';
    default:
      return null;
  }
}

/**
 * Overdue: the single server rule, TicketTimingService.getTimingState(...).isOverdue
 * which follows the shared late rule (src/common/tickets/ticket-due.ts): open
 * or in progress, past the due date, blocked included, reviews not. It
 * can be judged only "now": there is no overdue history.
 */
export const OVERDUE_RULE = 'TicketTimingService.getTimingState(ticket).isOverdue, judged now';

// ── Reviews ────────────────────────────────────────────────────────────────

/** "Review over 2 days": more than 48 elapsed hours (not working days). */
export const REVIEW_OVERDUE_HOURS = 48;
const HOUR_MS = 3_600_000;

/** The ReviewCycleLog fields the review rules read. */
export interface ReviewRoundRow {
  reviewStartedAt: Date;
  reviewEndedAt: Date | null;
  decision: string | null;
  reviewerId: string | null;
  /** The assignee when the round began (kept on the round). */
  assigneeId: string | null;
}

/** Waiting for review: a ticket in REVIEW whose current round has no decision yet. */
export function isWaitingForReview(ticketStatus: string, round: Pick<ReviewRoundRow, 'decision'> | null | undefined): boolean {
  return ticketStatus === 'REVIEW' && !!round && round.decision === null;
}

/** Review age in elapsed hours since the current round began. */
export function reviewAgeHours(round: Pick<ReviewRoundRow, 'reviewStartedAt'>, now: Date): number {
  return Math.max(0, (now.getTime() - round.reviewStartedAt.getTime()) / HOUR_MS);
}

/** Strictly more than 48 elapsed hours. */
export function isReviewOverTwoDays(round: Pick<ReviewRoundRow, 'reviewStartedAt'>, now: Date): boolean {
  return now.getTime() - round.reviewStartedAt.getTime() > REVIEW_OVERDUE_HOURS * HOUR_MS;
}

/** An approval decision. Rework, withdrawn and cancelled rounds are not approvals. */
export function isApproval(round: Pick<ReviewRoundRow, 'decision'>): boolean {
  return round.decision === 'APPROVED';
}

/**
 * Self-approved: the reviewer who approved is the person whose work it was
 * (the assignee kept on the round). A round with no recorded reviewer or
 * assignee is not self-approved.
 */
export function isSelfApproved(round: Pick<ReviewRoundRow, 'decision' | 'reviewerId' | 'assigneeId'>): boolean {
  return isApproval(round) && !!round.reviewerId && round.reviewerId === round.assigneeId;
}

// ── Tracked ticket time ────────────────────────────────────────────────────

/**
 * Hours tracked: stored minutes of the worker's own timer rows, divided by 60.
 * The same rows the ticket export ("Elapsed Hours") and /analytics/productivity
 * add up: owner ASSIGNEE, stage WORK or REWORK, countsAsWork. Never derived
 * from a ticket's start and finish times. Reviewer time is separate.
 */
export const TRACKED_WORK_LOGS = {
  ownerType: LEDGER_OWNER_TYPES.ASSIGNEE,
  stage: { in: [LEDGER_STAGES.WORK, LEDGER_STAGES.REWORK] },
  countsAsWork: true,
} as const;

export interface TimerRow {
  startedAt: Date;
  endedAt: Date | null;
  durationSeconds: number | null;
}

/**
 * Seconds a timer row adds to "Hours tracked" for a past period (Q15): only
 * finished rows count; a running timer adds nothing until it stops (it shows
 * in the live "Timer over 10 hours" tile instead).
 */
export function trackedSeconds(row: TimerRow): number {
  if (row.endedAt === null) return 0;
  const stored = row.durationSeconds ?? Math.round((row.endedAt.getTime() - row.startedAt.getTime()) / 1000);
  return Math.max(0, stored);
}

/** Long timer: one timer entry over 10 hours (same threshold as Insights). */
export const LONG_TIMER_HOURS = LONG_RUNNING_TIMER_HOURS;

/** Finished entries by their stored length; a running entry by its length so far. Strictly over the threshold. */
export function isLongTimer(row: TimerRow, now: Date): boolean {
  const seconds = row.endedAt === null ? (now.getTime() - row.startedAt.getTime()) / 1000 : trackedSeconds(row);
  return seconds > LONG_TIMER_HOURS * 3600;
}

/** Marked "General": the seeded global work type named General (prisma/scripts/seed-task-types.ts). */
export const GENERAL_WORK_TYPE = { name: 'General', isGlobal: true } as const;

export function isGeneralWorkType(taskType: { name: string; isGlobal: boolean } | null | undefined): boolean {
  return !!taskType && taskType.isGlobal === true && taskType.name === GENERAL_WORK_TYPE.name;
}

// ── Workday ────────────────────────────────────────────────────────────────

/**
 * Workday hours: stored WorkSession work minutes, meetings included, added up
 * over every session of the person-day (a day can have several sessions).
 * Meeting and break minutes are each counted once: a meeting is a MEETING
 * break, never also a break, and a person has one open break at a time.
 */
export const MEETING_BREAK_TYPE = 'MEETING';

/** Sessions that have started and not ended. Not the same as "in today". */
export const ENDED_SESSION_STATUSES = ['LOGGED_OUT', 'AUTO_CLOSED'] as const;

export function isActiveSession(session: { status: string; startWorkAt: Date | null }): boolean {
  return session.startWorkAt !== null && !(ENDED_SESSION_STATUSES as readonly string[]).includes(session.status);
}

/** Auto-closed (Q7): ended by the system, not the person. Covers the midnight close and the inactivity logout. */
export const SYSTEM_CLOSE_REASONS = ['AUTO_LOGOUT_INACTIVE'] as const;

export function isAutoClosed(session: { autoClosed: boolean; closureReason: string | null }): boolean {
  return session.autoClosed === true || (!!session.closureReason && (SYSTEM_CLOSE_REASONS as readonly string[]).includes(session.closureReason));
}

/** Needs review: the existing workday rule (workday.service.ts getHistory): over 16 hours of work, or a past-day session still open. */
export const NEEDS_REVIEW_WORK_MINUTES = 960;

export function needsReview(day: { workMinutes: number; hasOpenPastSession: boolean }): boolean {
  return day.workMinutes > NEEDS_REVIEW_WORK_MINUTES || day.hasOpenPastSession;
}

/** Idle minutes are not stored (WorkSession.totalIdleMinutes is never written): Q5. */
export const IDLE_STATE = 'unavailable' as const;

/** The BreakLog fields the Workday rules read. */
export interface WorkdayBreakRow {
  breakType: string;
  source: string | null;
  startAt: Date;
  endAt: Date | null;
  durationMinutes: number | null;
}

/** The WorkSession fields the Workday rules read. */
export interface WorkdaySessionRow {
  status: string;
  startWorkAt: Date | null;
  logoutAt: Date | null;
  autoClosed: boolean;
  closureReason: string | null;
  totalWorkMinutes: number;
  breakLogs: WorkdayBreakRow[];
}

/** A meeting row whose meeting was cancelled: plain work time, never a meeting, never a break (workday.service.ts ~1238). */
export const CANCELLED_MEETING_SOURCE = 'MEETING_CANCELLED';

const MINUTE_MS = 60_000;
const wholeMinutes = (from: Date, to: Date) => Math.max(0, Math.floor((to.getTime() - from.getTime()) / MINUTE_MS));

/**
 * Open: the workday has started and no end is written yet. The same test as
 * workday.service.ts getHistory (no logoutAt, startWorkAt set); closing a
 * session always writes logoutAt.
 */
export function isOpenSession(s: Pick<WorkdaySessionRow, 'startWorkAt' | 'logoutAt'>): boolean {
  return s.startWorkAt !== null && s.logoutAt === null;
}

/** Minutes of one break row: a closed row its stored minutes, an open row whole minutes from its start to now. */
export function breakRowMinutes(b: WorkdayBreakRow, now: Date): number {
  if (b.endAt === null) return wholeMinutes(b.startAt, now);
  return Math.max(0, b.durationMinutes ?? wholeMinutes(b.startAt, b.endAt));
}

/** A row that counts as meeting time: a MEETING row whose meeting was not cancelled. */
export function isCountedMeeting(b: Pick<WorkdayBreakRow, 'breakType' | 'source'>): boolean {
  return b.breakType === MEETING_BREAK_TYPE && b.source !== CANCELLED_MEETING_SOURCE;
}

/** A row that counts as a break: every row that is not a MEETING row (CALL included). The close formula subtracts exactly these. */
export function isCountedBreak(b: Pick<WorkdayBreakRow, 'breakType'>): boolean {
  return b.breakType !== MEETING_BREAK_TYPE;
}

/** Meeting minutes of one session (inside its work minutes, never added again). */
export function sessionMeetingMinutes(s: Pick<WorkdaySessionRow, 'breakLogs'>, now: Date): number {
  return s.breakLogs.filter(isCountedMeeting).reduce((n, b) => n + breakRowMinutes(b, now), 0);
}

/** Break minutes of one session: non-meeting rows, closed by their stored minutes, an open one up to now. */
export function sessionBreakMinutes(s: Pick<WorkdaySessionRow, 'breakLogs'>, now: Date): number {
  return s.breakLogs.filter(isCountedBreak).reduce((n, b) => n + breakRowMinutes(b, now), 0);
}

/**
 * Work minutes of one session.
 *  - Ended: the stored totalWorkMinutes ((end - startWorkAt) - non-meeting
 *    break minutes, written at close: workday.service.ts ~571-590).
 *  - Open: the same formula up to now: whole minutes from startWorkAt to now,
 *    minus the non-meeting break minutes (closed rows and an open one). An open
 *    MEETING row is work and is NOT subtracted. (calculateWorkdayRuntime in
 *    workday/workday.calculation.ts subtracts any open break, a meeting too;
 *    it is not used here.)
 *  - Never started: 0.
 */
export function sessionWorkMinutes(s: WorkdaySessionRow, now: Date): number {
  if (s.startWorkAt === null) return 0;
  if (!isOpenSession(s)) return Math.max(0, s.totalWorkMinutes);
  return Math.max(0, wholeMinutes(s.startWorkAt, now) - sessionBreakMinutes(s, now));
}

/** End before start: the session ended before it started. The app cannot save one, so the count should be 0; it is checked anyway. */
export function hasImpossibleTimes(s: Pick<WorkdaySessionRow, 'startWorkAt' | 'logoutAt'>): boolean {
  return s.startWorkAt !== null && s.logoutAt !== null && s.logoutAt.getTime() < s.startWorkAt.getTime();
}

/** Over 16 hours of work in one person-day: the existing NEEDS_REVIEW duration rule (workday.service.ts getHistory). */
export function isOverlongDay(workMinutes: number): boolean {
  return workMinutes > NEEDS_REVIEW_WORK_MINUTES;
}

/** A CALL row: a break (never a meeting); shown as "On a call" in the live state. */
export const CALL_BREAK_TYPE = 'CALL';

/** The live state the Workday page shows. */
export type WorkdayLiveState = 'WORKING' | 'IN_MEETING' | 'ON_CALL' | 'ON_BREAK' | 'IDLE' | 'LOGGED_OUT';

/**
 * Live state from a person's sessions: nowStateOf (insights/workday/
 * workday.definitions.ts) decides, then two words are renamed for this page
 * (AWAY = Idle, DONE = Logged out) and an open CALL row on the deciding
 * session is "On a call" rather than "On a break". Null: no workday started.
 */
export function workdayLiveState(sessions: SessionRow[]): WorkdayLiveState | null {
  const state = nowStateOf(sessions);
  if (state === null) return null;
  if (state === 'AWAY') return 'IDLE';
  if (state === 'DONE') return 'LOGGED_OUT';
  if (state === 'ON_BREAK') {
    const latest = [...sessions].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    return latest.breakLogs.find((b) => b.endAt == null)?.breakType === CALL_BREAK_TYPE ? 'ON_CALL' : 'ON_BREAK';
  }
  return state;
}

/**
 * How an auto-closed session was ended, from its stored closureReason
 * (scheduler.service.ts, workday.service.ts): AUTO_CLOSE = the day's cut-off
 * ("midnight close", default 23:59); AUTO_LOGOUT_INACTIVE = the inactivity
 * logout; POLICY_AUTO_STOP = the company stop time; anything else = other.
 */
export type AutoCloseHow = 'midnightClose' | 'inactivityLogout' | 'companyStopTime' | 'other';

export function autoCloseHow(closureReason: string | null): AutoCloseHow {
  if (closureReason === 'AUTO_CLOSE') return 'midnightClose';
  if (closureReason === 'AUTO_LOGOUT_INACTIVE') return 'inactivityLogout';
  if (closureReason === 'POLICY_AUTO_STOP') return 'companyStopTime';
  return 'other';
}

/**
 * When workdays start: the first startWorkAt of the person-day, company time,
 * in half-hour buckets named by their last minute ("8:30" = 8:30 or earlier,
 * "9:00" = 8:31-9:00, ... "11:00" = 10:31-11:00, then "Later"). Whole minutes
 * of the company clock (seconds dropped).
 */
export const WORKDAY_START_BUCKETS = [
  { label: '8:30', upTo: 8 * 60 + 30 },
  { label: '9:00', upTo: 9 * 60 },
  { label: '9:30', upTo: 9 * 60 + 30 },
  { label: '10:00', upTo: 10 * 60 },
  { label: '10:30', upTo: 10 * 60 + 30 },
  { label: '11:00', upTo: 11 * 60 },
] as const;
export const WORKDAY_START_LATER = 'Later';

export function workdayStartBucket(minuteOfDay: number): string {
  return WORKDAY_START_BUCKETS.find((b) => minuteOfDay <= b.upTo)?.label ?? WORKDAY_START_LATER;
}

/** Not stored anywhere today: shown as "not recorded yet", never as 0. */
export const WORKDAY_NOT_RECORDED = [
  { key: 'idleMinutes', label: 'Idle time', reason: 'Only the live Idle state exists; idle minutes are not stored (WorkSession.totalIdleMinutes is never written).' },
  { key: 'workFromHome', label: 'Work from home', reason: 'Not recorded anywhere in Apex.' },
  { key: 'autoCloseConfirmation', label: 'Confirming an auto-closed workday', reason: 'There is no confirm step, so auto-closed hours stay apart.' },
] as const;

// ── Productivity ───────────────────────────────────────────────────────────

/**
 * Comparable day: a person-day with a workday record that is neither
 * auto-closed nor marked NEEDS_REVIEW (open from an earlier day, or over 16
 * hours). Those days are left out of coverage and counted as "Days left out"
 * (Q7; owner, 14 Dec 2026: same rule as Workday). Productivity decides it per
 * workday through WorkdayNumbers (productivity/productivity-analytics.build.ts).
 */
export function isComparableDay(day: { hasSession: boolean; hasAutoClosed: boolean; needsReview: boolean }): boolean {
  return day.hasSession && !day.hasAutoClosed && !day.needsReview;
}

// ── Numbers ────────────────────────────────────────────────────────────────

export type KpiState = 'available' | 'provisional' | 'unavailable' | 'suppressed';

export interface Rate {
  /** Percent, or null when there is no denominator: shown as "—", never 0% or 100%. */
  value: number | null;
  numerator: number;
  denominator: number;
}

/**
 * A rate from counts or minutes added up first (never an average of people's
 * percentages). Rounded only for display, by the page.
 */
export function rateOf(numerator: number, denominator: number): Rate {
  return { value: denominator > 0 ? (numerator / denominator) * 100 : null, numerator, denominator };
}

/** Work coverage: matched ticket minutes over comparable work minutes. */
export function workCoverage(matchedMinutes: number, comparableMinutes: number): Rate {
  return rateOf(matchedMinutes, comparableMinutes);
}

/** Unmatched hours: comparable work minutes minus matched ticket minutes. Never "lost", "idle" or "unproductive". */
export function unmatchedMinutes(matchedMinutes: number, comparableMinutes: number): number {
  return Math.max(0, comparableMinutes - matchedMinutes);
}

/** Comparison charts hide groups under this many people (and totals that would reveal them). */
export const MIN_GROUP_SIZE = 5;
