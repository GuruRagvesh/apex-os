/**
 * Dashboard 06 (People): every word, number and rule in one place, plus the
 * small pure functions that apply them to one person or one exit case.
 *
 * The people service reads rows and adds up what these functions answer, so
 * changing a rule here changes the count, and the rule text sent to the page
 * is the same text this file holds.
 *
 * Sources (confirmed in prisma/schema.prisma and the lifecycle code under
 * modules/core/users):
 *  - EmploymentPeriod (startDate, endDate @db.Date; probationStatus
 *    PROBATION | CONFIRMED | null). Created on hire (users.service.ts:564) and
 *    rehire (users.service.ts:849); closed on resignation separation with the
 *    last working day (employment-continuity.ts:88). Deactivation keeps it open
 *    on purpose (employment-continuity.ts:28: "Reactivate continues the same
 *    employment"), and archive does not close it.
 *  - User.joiningDate / lastWorkingDate: used only for people with no period.
 *  - ExitCase.state: NOTICE_RUNNING, CLEARANCE_IN_PROGRESS, CLEARED are open
 *    (exit.service.ts:21); WITHDRAWN and COMPLETED are closed.
 *  - ExitClearanceItem.status: DONE, WAIVED, NOT_APPLICABLE are settled
 *    (clearance-defaults.ts SETTLED_CLEARANCE); CANCELLED appears only on a
 *    withdrawn case.
 *  - FnfSettlement.state: NOT_STARTED, ON_HOLD_REVIEW_REQUIRED,
 *    READY_FOR_RELEASE, RELEASED, CANCELLED (fnf-rules.ts).
 *  - DepartmentTransfer.status SCHEDULED with effectiveOn: a planned move.
 *
 * There is no probation end date anywhere (User.probationPeriod is free text
 * such as "6 months"), so "Whose probation ends soon?" cannot be worked out.
 *
 * Status: PROPOSED. Nothing here is an approved KPI.
 */
import { addDays, businessDateOf } from '../insights-period';

/** One unbroken stretch of employment, 'yyyy-MM-dd', end inclusive (the last working day). Null end = still employed. */
export interface Span {
  start: string;
  end: string | null;
}

export interface PeriodRow {
  startDate: Date;
  endDate: Date | null;
}

export interface PersonDates {
  joiningDate: Date | null;
  lastWorkingDate: Date | null;
  employmentPeriods: PeriodRow[];
}

/**
 * The employment spans of one person, or null when there are no dates to go by.
 *
 *  - With employment periods: each period from its start to its end. An open
 *    period of someone whose profile carries a last working day on or after
 *    the period start ends on that day (the profile field was set without a
 *    resignation case; the separation job sets both together anyway).
 *  - With no period: joining date to last working date (open when there is
 *    no last working date, or when it is before the joining date).
 *  - Neither: null. The person is left out and counted as "no dates".
 *
 * Spans that overlap or touch (the next one starts the day after) are joined,
 * so a rehire that closed an old open period the day before is not a leave
 * and a join.
 */
export function spansOf(person: PersonDates): Span[] | null {
  const lwd = person.lastWorkingDate ? businessDateOf(person.lastWorkingDate) : null;
  let raw: Span[];
  if (person.employmentPeriods.length > 0) {
    raw = person.employmentPeriods.map((p) => {
      const start = businessDateOf(p.startDate);
      if (p.endDate) return { start, end: businessDateOf(p.endDate) };
      return { start, end: lwd && lwd >= start ? lwd : null };
    });
  } else if (person.joiningDate) {
    const start = businessDateOf(person.joiningDate);
    raw = [{ start, end: lwd && lwd >= start ? lwd : null }];
  } else {
    return null;
  }
  raw.sort((a, b) => a.start.localeCompare(b.start));
  const out: Span[] = [];
  for (const span of raw) {
    const last = out[out.length - 1];
    if (last && (last.end === null || addDays(last.end, 1) >= span.start)) {
      if (last.end !== null) last.end = span.end === null ? null : span.end > last.end ? span.end : last.end;
      continue;
    }
    out.push({ ...span });
  }
  return out;
}

/** Works here on a date: a span covers it. */
export function worksOn(spans: Span[], date: string): boolean {
  return spans.some((s) => s.start <= date && (s.end === null || s.end >= date));
}

/**
 * Sign-in off with no end date: the person is not active and the span that
 * covers the date has no end. Deactivation and archive both switch sign-in
 * off but leave the employment period open, so whether such a person still
 * works here cannot be told. They are left out of "works here" on that date
 * (and counted aside), never guessed. Someone not active whose span has a
 * real end (period end or profile last working day) still counts up to it.
 */
export function isSignInOffNoEnd(isActive: boolean, spans: Span[], date: string): boolean {
  if (isActive) return false;
  const span = spanOn(spans, date);
  return span !== null && span.end === null;
}

/** Works here on a date and is not a sign-in-off-with-no-end-date case. */
export function countsOn(isActive: boolean, spans: Span[], date: string): boolean {
  return worksOn(spans, date) && !isSignInOffNoEnd(isActive, spans, date);
}

/** Days a span started on, inside [from, to]. */
export function joinedBetween(spans: Span[], from: string, to: string): number {
  return spans.filter((s) => s.start >= from && s.start <= to).length;
}

/** Last working days inside [from, to]. */
export function leftBetween(spans: Span[], from: string, to: string): number {
  return spans.filter((s) => s.end !== null && s.end >= from && s.end <= to).length;
}

/** The span covering a date, or null. */
export function spanOn(spans: Span[], date: string): Span | null {
  return spans.find((s) => s.start <= date && (s.end === null || s.end >= date)) ?? null;
}

/** ExitCase states that are still open (exit.service.ts:21). */
export const OPEN_EXIT_STATES = ['NOTICE_RUNNING', 'CLEARANCE_IN_PROGRESS', 'CLEARED'] as const;
/** Clearance statuses that count as settled (clearance-defaults.ts SETTLED_CLEARANCE). */
export const SETTLED_CLEARANCE = ['DONE', 'WAIVED', 'NOT_APPLICABLE'] as const;
/** Present only on a withdrawn case; ignored. */
export const IGNORED_CLEARANCE = ['CANCELLED'] as const;

/** The handover step: work handover and knowledge transfer. */
export const HANDOVER_CATEGORIES = ['HANDOVER', 'KNOWLEDGE_TRANSFER'] as const;
/** The assets step. */
export const ASSET_CATEGORIES = ['ASSETS'] as const;

/** The planned-move transfer status. */
export const SCHEDULED_TRANSFER = 'SCHEDULED';

export const PROBATION = 'PROBATION';

/** Joining and leaving list: today and the next 30 days. */
export const AHEAD_DAYS = 30;

export type StepState = 'DONE' | 'OPEN' | 'NONE';
export type FinalPayState = 'NOT_STARTED' | 'ON_HOLD' | 'READY' | 'RELEASED' | 'CANCELLED' | 'NONE';

export interface ClearanceRow {
  category: string;
  status: string;
}

export interface ExitRow {
  state: string;
  lastWorkingDay: Date;
  clearanceItems: ClearanceRow[];
  settlement: { state: string } | null;
}

const settled = (status: string) => (SETTLED_CLEARANCE as readonly string[]).includes(status);
const ignored = (status: string) => (IGNORED_CLEARANCE as readonly string[]).includes(status);

export function isOpenExit(row: Pick<ExitRow, 'state'>): boolean {
  return (OPEN_EXIT_STATES as readonly string[]).includes(row.state);
}

/** Serving notice: an open exit case whose last working day is today or later. */
export function isServingNotice(row: Pick<ExitRow, 'state' | 'lastWorkingDay'>, today: string): boolean {
  return isOpenExit(row) && businessDateOf(row.lastWorkingDay) >= today;
}

/** One step over a set of clearance categories: DONE when every item is settled, OPEN when one is not, NONE when the case has no such item. */
export function stepState(items: ClearanceRow[], categories: readonly string[]): StepState {
  const mine = items.filter((i) => categories.includes(i.category) && !ignored(i.status));
  if (mine.length === 0) return 'NONE';
  return mine.every((i) => settled(i.status)) ? 'DONE' : 'OPEN';
}

/** The other clearance checks (documents, department, access, financial, final documents, archive readiness): settled of all. */
export function otherChecks(items: ClearanceRow[]): { done: number; of: number } {
  const mine = items.filter((i) => ![...HANDOVER_CATEGORIES, ...ASSET_CATEGORIES].includes(i.category as never) && !ignored(i.status));
  return { done: mine.filter((i) => settled(i.status)).length, of: mine.length };
}

export function finalPayState(settlement: { state: string } | null): FinalPayState {
  switch (settlement?.state) {
    case 'NOT_STARTED': return 'NOT_STARTED';
    case 'ON_HOLD_REVIEW_REQUIRED': return 'ON_HOLD';
    case 'READY_FOR_RELEASE': return 'READY';
    case 'RELEASED': return 'RELEASED';
    case 'CANCELLED': return 'CANCELLED';
    default: return 'NONE';
  }
}

/**
 * Exit not finished: an open exit case whose last working day has passed and
 * whose clearance or final pay is still open. Clearance is open when any item
 * is not settled (or the case has no item at all); final pay is open unless
 * it was released. In practice every open case past its last day qualifies:
 * release moves the case to COMPLETED (fnf.service.ts:159).
 */
export function isExitNotFinished(row: ExitRow, today: string): boolean {
  if (!isOpenExit(row) || businessDateOf(row.lastWorkingDay) >= today) return false;
  const items = row.clearanceItems.filter((i) => !ignored(i.status));
  const clearanceOpen = items.length === 0 || items.some((i) => !settled(i.status));
  const payOpen = finalPayState(row.settlement) !== 'RELEASED';
  return clearanceOpen || payOpen;
}

export interface NumberDefinition {
  id: string;
  label: string;
  sentence: string;
  rule: string;
}

export const PEOPLE_NUMBERS: NumberDefinition[] = [
  { id: 'worksHere', label: 'people work here today', sentence: 'Employed today', rule: 'People whose employment record covers today. People with no record are counted from their joining and last working dates; people with neither are left out. People whose sign-in is switched off and who have no end date are left out too. System accounts are never counted.' },
  { id: 'joinedThisMonth', label: 'joined this month', sentence: 'Started work', rule: 'People whose employment started between the 1st of this month and today. Someone who came back the day after leaving is not counted again.' },
  { id: 'leftThisMonth', label: 'left this month', sentence: 'Last working day passed', rule: 'People whose last working day was this month, before today.' },
  { id: 'servingNotice', label: 'are serving notice', sentence: 'Resigned, still working', rule: 'Open resignations whose last working day is today or later.' },
  { id: 'onProbation', label: 'are on probation', sentence: 'Not yet confirmed', rule: 'People working today whose employment record says they are on probation. People with no probation status recorded are not counted.' },
  { id: 'exitsNotFinished', label: 'exits not finished', sentence: 'Clearance or final pay still open', rule: 'Open resignations whose last working day has passed and whose clearance or final pay is still open.' },
];

export const STEP_WORDS: Record<StepState, string> = { DONE: 'Done', OPEN: 'Open', NONE: 'Not set up' };
export const FINAL_PAY_WORDS: Record<FinalPayState, string> = {
  NOT_STARTED: 'Not started',
  ON_HOLD: 'On hold',
  READY: 'Ready to release',
  RELEASED: 'Released',
  CANCELLED: 'Cancelled',
  NONE: 'Not set up',
};

export const NO_PROBATION_END_NOTE = 'No probation end date is stored for anyone, so when probation ends cannot be worked out.';
export const NOW_ONLY_NOTE = 'This shows things as they are right now, so it is shown for today only.';

export const PEOPLE_DEFINITIONS = { numbers: PEOPLE_NUMBERS, steps: STEP_WORDS, finalPay: FINAL_PAY_WORDS, status: 'PROPOSED' as const };
