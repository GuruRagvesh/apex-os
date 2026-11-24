import { isLongRunningTimer, percentOf } from '../insights-shared.definitions';
import type { DepartmentRef, OfCount } from '../attendance/attendance-insights.types';
import {
  HEADCOUNT_GAP_KEYS,
  PERSON_ISSUE_KEYS,
  dataHealthFlags,
  isSelfApproval,
  isSlowReview,
  type MissingKey,
  type PersonIssueKey,
  type TicketFieldKey,
} from './data-health.definitions';
import type { DataHealthDashboardData, PersonIssueCounts } from './data-health-insights.types';

/**
 * Dashboard 10 in the Night Blue layout: six KPIs and six charts. Pure: the
 * service loads the rows (already narrowed to the reader's scope and
 * filters), this file only applies the rules in data-health.definitions.ts
 * and insights-shared.definitions.ts and counts.
 */

export interface DataHealthDashboardInput {
  fy: { label: string; from: string; to: string; until: string; months: string[] };
  now: Date;
  /** Company business date ('yyyy-MM-dd') of an instant. */
  dayOf: (at: Date) => string;
  /**
   * Where chart 5 measures each month: the end of an ended month (the next
   * month's first instant, company time), `current` for the month holding
   * today (measured now, by the KPI rules), null for a month not reached.
   */
  monthPoints: Array<{ month: string; at: Date | 'current' | null }>;
  /** Open tickets (not DONE or CLOSED) with the fields each is missing. personId = assignee, else creator. */
  openTickets: Array<{ personId: string; createdAt: Date; missing: TicketFieldKey[] }>;
  /** The latest review cycle of every ticket in scope that has one. `at` = review end, else start, else created. */
  latestCycles: Array<{ personId: string; ticketAssigneeId: string | null; assigneeId: string | null; reviewerId: string | null; at: Date }>;
  /** Pending Approval tickets: status REVIEW, latest cycle undecided. `since` = when the review started, if known. */
  pendingReviews: Array<{ personId: string; since: Date | null }>;
  /** Assignee work timers (countsAsWork) that are running, or that ran longer than the threshold. */
  timers: Array<{ userId: string; startedAt: Date; endedAt: Date | null }>;
  /** Review cycles of tickets in scope with a start date, for the month-end trend. */
  reviewCycles: Array<{ start: Date; end: Date | null }>;
  missingPeople: Array<{ userId: string; missing: readonly MissingKey[] }>;
  monthsNotClosed: OfCount;
  departmentOf: (userId: string) => DepartmentRef;
}

type Built = Omit<DataHealthDashboardData, 'filters'>;

/** The 'yyyy-MM' month after `month`, by calendar: December is followed by January of the next year. */
export function nextMonth(month: string): string {
  const [year, m] = month.split('-').map(Number);
  return m === 12 ? `${year + 1}-01` : `${year}-${String(m + 1).padStart(2, '0')}`;
}

/**
 * Where chart 5 measures each month (DataHealthDashboardInput.monthPoints):
 * null for a month after `until`, 'current' for the month holding `today`,
 * otherwise the first instant of the next month (`startOf` gives a business
 * date's 00:00 in company time). March is measured at 1 April 00:00.
 */
export function monthEndPoints(
  months: string[],
  until: string,
  today: string,
  startOf: (businessDate: string) => Date,
): DataHealthDashboardInput['monthPoints'] {
  const thisMonth = today.slice(0, 7);
  return months.map((month) => {
    if (`${month}-01` > until) return { month, at: null };
    if (month === thisMonth) return { month, at: 'current' as const };
    return { month, at: startOf(`${nextMonth(month)}-01`) };
  });
}

const NO_NAME = '￿';
const byDepartmentName = (a: DepartmentRef, b: DepartmentRef) =>
  (a.name ?? NO_NAME).localeCompare(b.name ?? NO_NAME, 'en', { sensitivity: 'base' });

const zeroIssues = (): PersonIssueCounts => ({ ticketsMissingFields: 0, selfApprovals: 0, longTimers: 0, slowReviews: 0, peopleMissing: 0 });

export function buildDataHealthDashboard(input: DataHealthDashboardInput): Built {
  const { fy, now } = input;
  const inYear = (at: Date) => {
    const day = input.dayOf(at);
    return day >= fy.from && day <= fy.until;
  };

  // ── The issues, one list per type, each item tied to a person ─────────
  const missingTickets = input.openTickets.filter((t) => t.missing.length > 0);
  const selfApprovals = input.latestCycles.filter((c) => isSelfApproval(c, c.ticketAssigneeId) && inYear(c.at));
  const longTimers = input.timers.filter((t) => t.endedAt == null && isLongRunningTimer(t.startedAt, now));
  const slowReviews = input.pendingReviews.filter((r) => r.since != null && isSlowReview(r.since, now));

  const issues: Record<PersonIssueKey, Array<{ personId: string; at: Date | null }>> = {
    ticketsMissingFields: missingTickets.map((t) => ({ personId: t.personId, at: t.createdAt })),
    selfApprovals: selfApprovals.map((c) => ({ personId: c.personId, at: c.at })),
    longTimers: longTimers.map((t) => ({ personId: t.userId, at: t.startedAt })),
    slowReviews: slowReviews.map((r) => ({ personId: r.personId, at: r.since })),
    peopleMissing: input.missingPeople.map((p) => ({ personId: p.userId, at: null })),
  };

  const kpis: Built['kpis'] = {
    ticketsMissingFields: { value: missingTickets.length, of: input.openTickets.length },
    selfApprovals: selfApprovals.length,
    longTimers: longTimers.length,
    slowReviews: slowReviews.length,
    peopleMissing: input.missingPeople.length,
    monthsNotClosed: input.monthsNotClosed,
  };

  // ── Chart 1: new issues by the month they began ──────────────────────
  const reached = (month: string) => `${month}-01` <= fy.until;
  const began = (key: PersonIssueKey, month: string) =>
    issues[key].filter((i) => i.at != null && input.dayOf(i.at).startsWith(month)).length;
  const issuesByMonth = fy.months.map((month) =>
    reached(month)
      ? {
          month,
          ticketsMissingFields: began('ticketsMissingFields', month),
          selfApprovals: began('selfApprovals', month),
          longTimers: began('longTimers', month),
          slowReviews: began('slowReviews', month),
        }
      : { month, ticketsMissingFields: null, selfApprovals: null, longTimers: null, slowReviews: null },
  );

  // ── Chart 2: the six counts ───────────────────────────────────────────
  const issuesByType: Built['charts']['issuesByType'] = {
    ticketsMissingFields: kpis.ticketsMissingFields.value,
    selfApprovals: kpis.selfApprovals,
    longTimers: kpis.longTimers,
    slowReviews: kpis.slowReviews,
    peopleMissing: kpis.peopleMissing,
    monthsNotClosed: kpis.monthsNotClosed.value,
  };

  // ── Charts 3, 4 and 6: by department, "No department" kept ───────────
  const groups = new Map<string, DepartmentRef & PersonIssueCounts & { openTickets: number }>();
  const groupOf = (userId: string) => {
    const ref = input.departmentOf(userId);
    const key = ref.id ?? '';
    let group = groups.get(key);
    if (!group) {
      group = { id: ref.id, name: ref.id == null ? null : ref.name, ...zeroIssues(), openTickets: 0 };
      groups.set(key, group);
    }
    return group;
  };
  for (const key of PERSON_ISSUE_KEYS) for (const issue of issues[key]) groupOf(issue.personId)[key] += 1;
  for (const t of input.openTickets) groupOf(t.personId).openTickets += 1;
  const departments = [...groups.values()].sort(byDepartmentName);
  const totalOf = (g: PersonIssueCounts) => PERSON_ISSUE_KEYS.reduce((n, key) => n + g[key], 0);

  const issuesByDepartment = departments
    .filter((g) => totalOf(g) > 0)
    .map(({ openTickets: _open, ...g }) => ({ ...g, total: totalOf(g) }));
  const ticketsVsIssues = departments.map((g) => ({ id: g.id, name: g.name, openTickets: g.openTickets, issues: totalOf(g) }));
  const selfApprovalsByDepartment = departments
    .filter((g) => g.selfApprovals > 0)
    .map((g) => ({ id: g.id, name: g.name, selfApprovals: g.selfApprovals }))
    .sort((a, b) => b.selfApprovals - a.selfApprovals || byDepartmentName(a, b));

  // ── Chart 5: long timers and slow reviews open at each month end ─────
  const openIssuesTrend = input.monthPoints.map(({ month, at }) => {
    if (at == null) return { month, longTimers: null, slowReviews: null };
    if (at === 'current') return { month, longTimers: kpis.longTimers, slowReviews: kpis.slowReviews };
    const running = (start: Date, end: Date | null) => start <= at && (end == null || end > at);
    return {
      month,
      longTimers: input.timers.filter((t) => running(t.startedAt, t.endedAt) && isLongRunningTimer(t.startedAt, at)).length,
      slowReviews: input.reviewCycles.filter((c) => running(c.start, c.end) && isSlowReview(c.start, at)).length,
    };
  });

  return {
    period: { fy: fy.label, from: fy.from, to: fy.to, until: fy.until },
    kpis,
    percents: { ticketsMissingFields: percentOf(kpis.ticketsMissingFields.value, kpis.ticketsMissingFields.of) },
    charts: { issuesByMonth, issuesByType, issuesByDepartment, ticketsVsIssues, openIssuesTrend, selfApprovalsByDepartment },
    flags: dataHealthFlags({
      ticketsMissingFields: kpis.ticketsMissingFields,
      selfApprovals: kpis.selfApprovals,
      longTimers: kpis.longTimers,
      slowReviews: kpis.slowReviews,
      peopleMissing: kpis.peopleMissing,
      headcountGaps: input.missingPeople.filter((p) => p.missing.some((k) => HEADCOUNT_GAP_KEYS.includes(k))).length,
      monthsNotClosed: kpis.monthsNotClosed.value,
      departmentIssues: issuesByDepartment.map((d) => d.total),
      trendTotals: openIssuesTrend.map((p) => (p.longTimers == null || p.slowReviews == null ? null : p.longTimers + p.slowReviews)),
      departmentSelfApprovals: selfApprovalsByDepartment.map((d) => d.selfApprovals),
    }),
  };
}
