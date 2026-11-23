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

// ── Night Blue: 09 Business Overview (GET /insights/company/dashboard) ─────
//
// The redesigned page counts its own numbers from stored rows (it no longer
// reads the other dashboards' answers). Every word below is PROPOSED and
// awaits owner approval. Businesses and Accounts do not exist in the schema,
// and neither do deliverables or output quantities, so every number and chart
// that needs them is "Not available yet" (docs/insights/NOT_AVAILABLE.md).

export const COMPANY_KPI_KEYS = ['businesses', 'activeAccounts', 'activeProjects', 'totalHours', 'outputsDelivered', 'pendingApproval'] as const;
export const COMPANY_CHART_KEYS = [
  'hoursByMonthAndBusiness',
  'hoursByBusiness',
  'hoursByDepartmentAndBusiness',
  'hoursVsOutputsByDepartment',
  'outputsTrendByBusiness',
  'pendingByDepartment',
] as const;
export type CompanyKpiKey = (typeof COMPANY_KPI_KEYS)[number];
export type CompanyChartKey = (typeof COMPANY_CHART_KEYS)[number];

/**
 * Department filter value for "No department" (people, or tickets, whose
 * department is empty). The shared scope helper narrows by department id;
 * the service turns this value into "department is empty" before querying.
 */
export const NO_DEPARTMENT_ID = 'none';

export const DASHBOARD_NUMBERS: NumberDefinition[] = [
  { id: 'businesses', label: 'Businesses', info: 'Not available yet: Apex does not store businesses.', rule: 'Not available yet. The schema has no Business model.' },
  { id: 'activeAccounts', label: 'Active Accounts', info: 'Not available yet: Apex does not store client accounts.', rule: 'Not available yet. The schema has no Account model.' },
  {
    id: 'activeProjects',
    label: 'Active Projects',
    info: 'Projects with status Active that have started.',
    rule: "Running projects (dashboard 05's rule isRunning: status ACTIVE, start day today or earlier, or no start day). Whole company with no filter: all of them. Otherwise: projects with a member among the people in view, plus, for a company reader with a department chosen and no person, that department's projects.",
  },
  {
    id: 'totalHours',
    label: 'Total Hours',
    info: 'Tracked work time on tickets in the period; running timers count to now.',
    rule: 'Elapsed Hours (TicketLedgerService.getEmployeeWorkSecondsMany): ASSIGNEE ticket_time_logs rows with countsAsWork = true, of people in view, whose timer started in the period. A closed row counts its durationSeconds; a running row counts to now. Tickets with no project are counted (group "No project").',
  },
  { id: 'outputsDelivered', label: 'Outputs Delivered', info: 'Not available yet: Apex does not store outputs.', rule: 'Not available yet. The schema has no Deliverable model and no output quantity.' },
  {
    id: 'pendingApproval',
    label: 'Pending Approval',
    info: 'Tickets in review with no finished review yet.',
    rule: "Tickets with status REVIEW whose latest review cycle has no decision (or that have no review cycle yet), owned by people in view; for a company reader with no person chosen, also tickets nobody owns. Waiting since = the latest cycle's review start, else the ticket's review start, else its submit time.",
  },
];

export const DASHBOARD_CHARTS: Array<{ id: CompanyChartKey; title: string; info: string }> = [
  { id: 'hoursByMonthAndBusiness', title: 'Hours by Month and Business', info: 'Not available yet: needs a Business on each ticket or project.' },
  { id: 'hoursByBusiness', title: 'Hours by Business', info: 'Not available yet: needs a Business on each ticket or project.' },
  { id: 'hoursByDepartmentAndBusiness', title: 'Hours by Department and Business', info: 'Not available yet: needs a Business on each ticket or project.' },
  { id: 'hoursVsOutputsByDepartment', title: 'Hours vs Outputs by Department', info: 'Not available yet: needs a Deliverable or an output quantity.' },
  { id: 'outputsTrendByBusiness', title: 'Outputs Trend by Business', info: 'Not available yet: needs a Deliverable and a Business.' },
  {
    id: 'pendingByDepartment',
    title: 'Pending Approval by Department',
    info: "Pending approvals by the owner's department (a ticket nobody owns: the ticket's own department), split by how long they have waited. Empty department: \"No department\".",
  },
];

/** Parts of the page the stored data cannot give, with the exact missing field or model. */
export const NOT_AVAILABLE: Partial<Record<CompanyKpiKey | CompanyChartKey, string>> = {
  businesses: 'needs a Business model',
  activeAccounts: 'needs an Account (client account) model',
  outputsDelivered: 'needs a Deliverable model or an output quantity on Ticket',
  hoursByMonthAndBusiness: 'needs a Business model and a business link on Ticket or Project',
  hoursByBusiness: 'needs a Business model and a business link on Ticket or Project',
  hoursByDepartmentAndBusiness: 'needs a Business model and a business link on Ticket or Project',
  hoursVsOutputsByDepartment: 'needs a Deliverable model or an output quantity on Ticket',
  outputsTrendByBusiness: 'needs a Deliverable model or an output quantity, and a Business model',
};

/** The review-cycle fields these rules read (ReviewCycleLog). */
export interface ReviewCycleRow {
  cycleNo: number;
  decision: string | null;
  reviewStartedAt: Date | null;
}

/**
 * Pending Approval (task definition): status REVIEW with no finished review.
 * A review is finished when its cycle has a decision (ticket-ledger.service.ts
 * endReviewCycle writes decision and reviewEndedAt together). Only the latest
 * cycle counts: earlier cycles of a ticket sent back for rework are finished.
 */
export function isPendingApproval(status: string, latest: ReviewCycleRow | null): boolean {
  return status === 'REVIEW' && (latest == null || latest.decision == null);
}

/** The latest cycle (highest cycleNo) of each ticket. */
export function latestCycles<T extends ReviewCycleRow & { ticketId: string }>(cycles: T[]): Map<string, T> {
  const out = new Map<string, T>();
  for (const c of cycles) {
    const seen = out.get(c.ticketId);
    if (!seen || c.cycleNo > seen.cycleNo) out.set(c.ticketId, c);
  }
  return out;
}

/** When a pending ticket started waiting, or null when no time is stored. */
export function waitingSince(latest: ReviewCycleRow | null, ticket: { reviewStartedAt: Date | null; submittedAt: Date | null }): Date | null {
  return latest?.reviewStartedAt ?? ticket.reviewStartedAt ?? ticket.submittedAt ?? null;
}

/**
 * "Needs attention" rules. The server decides every flag from these; the page
 * only draws what it is sent.
 *
 * Status: PROPOSED, awaiting owner approval.
 *  - Total Hours: at least one long-running timer in view
 *    (insights-shared.definitions.ts LONG_RUNNING_TIMER_HOURS, owner request).
 *  - Pending Approval: at least one has waited MORE than reviewWaitDays.
 *  - Pending Approval by Department: a department has one waiting more than reviewWaitDays.
 */
export const COMPANY_FLAG_RULES = {
  /** Days a pending approval may wait before it needs attention (exactly 2 days is not flagged). */
  reviewWaitDays: 2,
} as const;

export const COMPANY_FLAG_TEXT: Partial<Record<CompanyKpiKey | CompanyChartKey, string>> = {
  totalHours: 'Includes at least one timer running for more than 10 hours.',
  pendingApproval: 'At least one approval has waited more than 2 days.',
  pendingByDepartment: 'A department has an approval waiting more than 2 days.',
};

/** True when a ticket waiting since `since` has waited more than reviewWaitDays at `now`. */
export function isOverWait(since: Date | null, now: Date): boolean {
  return since != null && now.getTime() - since.getTime() > COMPANY_FLAG_RULES.reviewWaitDays * 86_400_000;
}

export interface CompanyFlagInput {
  longRunningTimers: number;
  pendingOverWait: number;
  pendingByDepartment: Array<{ overWait: number }>;
}

/** Applies the flag rules. Parts that are not available are never flagged. */
export function companyFlags(input: CompanyFlagInput): Record<CompanyKpiKey | CompanyChartKey, boolean> {
  return {
    businesses: false,
    activeAccounts: false,
    activeProjects: false,
    totalHours: input.longRunningTimers > 0,
    outputsDelivered: false,
    pendingApproval: input.pendingOverWait > 0,
    hoursByMonthAndBusiness: false,
    hoursByBusiness: false,
    hoursByDepartmentAndBusiness: false,
    hoursVsOutputsByDepartment: false,
    outputsTrendByBusiness: false,
    pendingByDepartment: input.pendingByDepartment.some((d) => d.overWait > 0),
  };
}

export const COMPANY_DASHBOARD_DEFINITIONS = {
  numbers: DASHBOARD_NUMBERS,
  charts: DASHBOARD_CHARTS,
  notAvailable: NOT_AVAILABLE,
  flagRules: COMPANY_FLAG_RULES,
  status: 'PROPOSED' as const,
};
