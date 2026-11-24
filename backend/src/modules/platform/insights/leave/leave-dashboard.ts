import { EMPTY_GROUP_LABEL, percentOf } from '../insights-shared.definitions';
import type { DepartmentRef } from '../attendance/attendance-insights.types';
import { LEAVE_KIND_LABELS, leaveFlags, type LeaveKind, type WaitingFor } from './leave.definitions';
import type { DepartmentGroup, LeaveDashboardData, LeavePeriodKind } from './leave-insights.types';

/**
 * Dashboard 02 in the Night Blue layout: six KPIs and six charts. Pure: the
 * service reads the rows (already narrowed to the reader's scope and filters)
 * and applies the per-request rules of leave.definitions.ts; this file only
 * groups and adds them up.
 *
 * Empty groups (owner decision, 21 Nov 2026): a person with no department is
 * never dropped. They form the "No department" group in every chart, and
 * every department chart adds up to its KPI.
 */

export interface LeaveDashboardDay {
  userId: string;
  businessDate: string;
  paidLeave: number;
  unpaidLeave: number;
}

export interface LeaveDashboardInput {
  period: { kind: LeavePeriodKind; key: string; from: string; to: string; until: string };
  today: string;
  nextWeek: { from: string; to: string };
  fy: { label: string; from: string; to: string; months: string[] };
  /** Expected-day records (classifyDay) that carry leave, up to yesterday at the latest; null when day records are not official. */
  days: LeaveDashboardDay[] | null;
  /** Company dates with at least one expected-day record in scope (leave or not), over the same days. */
  recordedDays: string[];
  /** Active people in scope now: the headcount. */
  people: Array<{ id: string; department: DepartmentRef }>;
  /** Department of anyone in the rows below, including people who have left. */
  departmentOf: (userId: string) => DepartmentRef;
  /** Per person on leave today: how much of today (0.5 or 1). */
  onLeaveToday: Array<{ userId: string; cover: number }>;
  /** People with approved leave on any day of next week. */
  offNextWeek: string[];
  pending: Array<{ userId: string; waitingFor: WaitingFor; waitDays: number }>;
  /** Approved requests with an approval time, by the company day of approval. */
  approvals: Array<{ userId: string; approvedOn: string; hours: number }>;
  /** Approved requests starting in the period: kind and measured days (null = cannot be measured yet). */
  requests: Array<{ kind: LeaveKind; days: number | null }>;
}

const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);
const round1 = (n: number) => Math.round(n * 10) / 10;
const maxOrNull = (values: number[]) => (values.length ? Math.max(...values) : null);

/** The department group of a reference: its id and name, or "No department". */
export function departmentGroup(ref: DepartmentRef): DepartmentGroup {
  return ref.id ? { id: ref.id, label: ref.name ?? ref.id } : { id: null, label: EMPTY_GROUP_LABEL.department };
}

/** A to Z by name, with "No department" last. */
export function byGroupLabel(a: DepartmentGroup, b: DepartmentGroup): number {
  if ((a.id == null) !== (b.id == null)) return a.id == null ? 1 : -1;
  return a.label.localeCompare(b.label, 'en', { sensitivity: 'base' });
}

/** Groups items by department; the empty department is its own group, never dropped. */
export function groupByDepartment<T>(items: T[], departmentOf: (item: T) => DepartmentRef): Array<{ group: DepartmentGroup; items: T[] }> {
  const groups = new Map<string, { group: DepartmentGroup; items: T[] }>();
  for (const item of items) {
    const group = departmentGroup(departmentOf(item));
    const key = group.id ?? '';
    const entry = groups.get(key) ?? { group, items: [] };
    entry.items.push(item);
    groups.set(key, entry);
  }
  return [...groups.values()].sort((a, b) => byGroupLabel(a.group, b.group));
}

function average(values: number[]): number | null {
  return values.length ? round1(sum(values) / values.length) : null;
}

export function buildLeaveDashboard(input: LeaveDashboardInput): Omit<LeaveDashboardData, 'filters' | 'dayRecordsOfficial' | 'dayRecordCoverage'> {
  const { period } = input;
  const headcount = input.people.length;
  const userDepartment = <T extends { userId: string }>(row: T) => input.departmentOf(row.userId);

  // ── KPIs ──────────────────────────────────────────────────────────────
  const inRange = (date: string) => date >= period.from && date <= period.until;
  const inPeriod = input.days?.filter((d) => inRange(d.businessDate)) ?? null;
  const hasDays = !!inPeriod && input.recordedDays.some(inRange);
  const leaveDays = hasDays ? sum(inPeriod!.map((d) => d.paidLeave)) : null;
  const unpaidDays = hasDays ? sum(inPeriod!.map((d) => d.unpaidLeave)) : null;
  const onLeaveToday = sum(input.onLeaveToday.map((p) => p.cover));
  const waiting = (line: WaitingFor) => input.pending.filter((p) => p.waitingFor === line).length;
  const oldestWait = maxOrNull(input.pending.map((p) => p.waitDays));
  const periodApprovals = input.approvals.filter((a) => a.approvedOn >= period.from && a.approvedOn <= period.to);
  const avgApprovalHours = average(periodApprovals.map((a) => a.hours));

  // ── Chart 1: leave days by month of the year ─────────────────────────
  const byMonth = input.days
    ? input.fy.months.map((month) => {
        if (!input.recordedDays.some((date) => date.startsWith(month))) return { month, paid: null, unpaid: null };
        const rows = input.days!.filter((d) => d.businessDate.startsWith(month));
        return { month, paid: sum(rows.map((d) => d.paidLeave)), unpaid: sum(rows.map((d) => d.unpaidLeave)) };
      })
    : null;

  // ── Chart 2: leave days by kind ──────────────────────────────────────
  const kinds = Object.keys(LEAVE_KIND_LABELS) as LeaveKind[];
  const measured = input.requests.filter((r) => r.days != null);
  const byType = {
    slices: kinds.map((kind) => ({
      kind,
      label: LEAVE_KIND_LABELS[kind],
      days: sum(measured.filter((r) => r.kind === kind).map((r) => r.days as number)),
    })),
    unmeasured: input.requests.length - measured.length,
  };

  // ── Chart 3: paid vs unpaid by department (the KPI days) ─────────────
  const paidVsUnpaidByDepartment = inPeriod
    ? groupByDepartment(inPeriod.filter((d) => d.paidLeave + d.unpaidLeave > 0), userDepartment).map(({ group, items }) => ({
        ...group,
        paid: sum(items.map((d) => d.paidLeave)),
        unpaid: sum(items.map((d) => d.unpaidLeave)),
      }))
    : null;

  // ── Chart 4: leave days vs headcount by department ───────────────────
  const departments = new Map<string, DepartmentGroup & { leaveDays: number | null; headcount: number }>();
  const slot = (ref: DepartmentRef) => {
    const group = departmentGroup(ref);
    const key = group.id ?? '';
    const row = departments.get(key) ?? { ...group, leaveDays: inPeriod ? 0 : null, headcount: 0 };
    departments.set(key, row);
    return row;
  };
  for (const person of input.people) slot(person.department).headcount += 1;
  for (const d of inPeriod ?? []) {
    const days = d.paidLeave + d.unpaidLeave;
    if (days > 0) {
      const row = slot(input.departmentOf(d.userId));
      row.leaveDays = (row.leaveDays ?? 0) + days;
    }
  }
  const leaveVsHeadcount = [...departments.values()].sort(byGroupLabel);

  // ── Chart 5: approval time by month of the year ───────────────────────
  const approvalTimeTrend = input.fy.months.map((month) => {
    const rows = input.approvals.filter((a) => a.approvedOn.startsWith(month));
    return { month, avgHours: average(rows.map((a) => a.hours)), approvals: rows.length };
  });

  // ── Chart 6: pending now by department ───────────────────────────────
  const pendingByDepartment = groupByDepartment(input.pending, userDepartment).map(({ group, items }) => ({
    ...group,
    manager: items.filter((p) => p.waitingFor === 'MANAGER').length,
    hr: items.filter((p) => p.waitingFor === 'HR').length,
    proof: items.filter((p) => p.waitingFor === 'PROOF').length,
    oldestWaitDays: maxOrNull(items.map((p) => p.waitDays)),
  }));

  return {
    period,
    today: input.today,
    nextWeek: input.nextWeek,
    fy: { label: input.fy.label, from: input.fy.from, to: input.fy.to },
    kpis: {
      onLeaveToday: { value: onLeaveToday, headcount },
      pendingRequests: { value: input.pending.length, oldestWaitDays: oldestWait, manager: waiting('MANAGER'), hr: waiting('HR'), proof: waiting('PROOF') },
      leaveDays,
      unpaidDays,
      offNextWeek: { value: input.offNextWeek.length, headcount },
      avgApprovalTime: { hours: avgApprovalHours, approvals: periodApprovals.length },
    },
    percents: {
      onLeaveToday: percentOf(onLeaveToday, headcount),
      unpaidOfLeaveDays: leaveDays != null && unpaidDays != null ? percentOf(unpaidDays, leaveDays + unpaidDays) : null,
    },
    charts: { byMonth, byType, paidVsUnpaidByDepartment, leaveVsHeadcount, approvalTimeTrend, pendingByDepartment },
    flags: leaveFlags({
      onLeaveToday,
      offNextWeek: input.offNextWeek.length,
      headcount,
      pendingOldestWaitDays: oldestWait,
      leaveDays,
      unpaidDays,
      avgApprovalHours,
      departments: paidVsUnpaidByDepartment,
      trendHours: approvalTimeTrend.map((m) => m.avgHours),
      pendingByDepartment,
    }),
  };
}
