import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { formatInTimeZone } from 'date-fns-tz';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { BusinessCalendarService } from '../../attendance/calendar/business-calendar.service';
import { CompOffService } from '../../../operations/leave/comp-off.service';
import { PolicyVersionService } from '../../attendance/policy/policy-version.service';
import { LeaveInsightsService } from '../leave/leave-insights.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import {
  addDays,
  assertBusinessDate,
  businessDateOf,
  dateOnly,
  financialYearPeriod,
  monthPeriod,
  reportingWeek,
  weeksOfMonth,
} from '../insights-period';
import { classifyDay, type DayFacts } from './attendance-day';
import { buildAttendanceDashboard, todayHoursSpan } from './attendance-dashboard';
import {
  APPROVED_FIX_REQUEST_STATUSES,
  CLOSED_MONTH_STATUSES,
  FORGOT_PUNCH_OUT_FLAG,
  NEEDS_REVIEW_STATE,
  OPEN_FIX_REQUEST_STATUSES,
  REJECTED_FIX_REQUEST_STATUSES,
} from './attendance.definitions';
import type {
  AttendanceDashboardData,
  Audience,
  DashboardPeriodKind,
  DashboardSpan,
  DepartmentRef,
  InsightsEnvelope,
  MonthData,
  MonthState,
  MyData,
  MyDayState,
  TodayData,
  SeriesBucket,
  YearData,
} from './attendance-insights.types';

/** Query of GET /insights/attendance/dashboard. Every field only narrows or picks a period. */
export interface DashboardQuery {
  period?: DashboardPeriodKind;
  date?: string;
  month?: string;
  fy?: string;
  departmentId?: string;
  personId?: string;
  /** 'me': the reader's own numbers only (My attendance), whatever their role. */
  view?: 'me';
}

interface DashboardPeriod {
  kind: DashboardPeriodKind;
  key: string;
  from: string;
  to: string;
  until: string;
  series: { bucket: SeriesBucket; keys: string[] };
  hoursSpan: DashboardSpan;
  scatterSpan: DashboardSpan;
  /** Days of stored records to read. */
  load: DashboardSpan;
}

/** Stored-row fields this service reads. Never anything else from daily_attendance. */
const DAY_SELECT = {
  userId: true,
  date: true,
  status: true,
  evaluationState: true,
  punchInAt: true,
  punchOutAt: true,
  workedMinutes: true,
  lateMinutes: true,
  leaveDeducted: true,
  lwpDeducted: true,
  calculationReason: true,
  exceptionFlags: true,
  evaluatedAt: true,
  shiftPolicyId: true,
} as const;

interface DayRow {
  userId: string;
  date: Date;
  status: string;
  evaluationState: string;
  punchInAt: Date | null;
  punchOutAt: Date | null;
  workedMinutes: number;
  lateMinutes: number;
  leaveDeducted: number;
  lwpDeducted: number;
  calculationReason: string | null;
  exceptionFlags: string[];
  evaluatedAt: Date | null;
  shiftPolicyId: string | null;
}

interface Day extends DayRow {
  businessDate: string;
  facts: DayFacts;
}

interface Person {
  id: string;
  name: string;
  department: DepartmentRef;
  joiningDate: Date | null;
  lastWorkingDate: Date | null;
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
const byDepartmentName = (a: DepartmentRef, b: DepartmentRef) =>
  (a.name ?? '￿').localeCompare(b.name ?? '￿', 'en', { sensitivity: 'base' });
const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);
const count = <T>(items: T[], test: (item: T) => boolean) => items.reduce((n, item) => (test(item) ? n + 1 : n), 0);

/**
 * Dashboard 01 (Attendance). Read-only: every method here only reads.
 *
 * All numbers come from stored DailyAttendance rows as the attendance
 * processing last wrote them. The evaluator is never run. Calendar, leave
 * balance and comp-off answers come from their existing services, unchanged.
 */
@Injectable()
export class AttendanceInsightsService {
  private readonly logger = new Logger(AttendanceInsightsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly scopes: InsightsScopeService,
    private readonly availability: InsightsAvailabilityService,
    private readonly calendar: BusinessCalendarService,
    private readonly compOff: CompOffService,
    private readonly policies: PolicyVersionService,
    private readonly leaveInsights: LeaveInsightsService,
  ) {}

  // ── Public pages ────────────────────────────────────────────────────────

  async today(viewer: any, date?: string): Promise<InsightsEnvelope<TodayData>> {
    const scope = this.scopes.assertTeamOrCompany(await this.scopes.resolve(viewer));
    const today = this.tva.companyToday();
    const day = date ? assertBusinessDate(date) : today;
    if (day > today) throw new BadRequestException('date cannot be in the future');
    return this.envelope(scope, () => this.buildToday(scope, day));
  }

  async month(viewer: any, month?: string): Promise<InsightsEnvelope<MonthData>> {
    const scope = this.scopes.assertTeamOrCompany(await this.scopes.resolve(viewer));
    const period = monthPeriod(this.tva, month);
    if (period.isFuture) throw new BadRequestException('month cannot be in the future');
    return this.envelope(scope, () => this.buildMonth(scope, period.month));
  }

  async year(viewer: any, fy?: string): Promise<InsightsEnvelope<YearData>> {
    const scope = this.scopes.assertTeamOrCompany(await this.scopes.resolve(viewer));
    const period = financialYearPeriod(this.tva, fy);
    if (period.from > period.today) throw new BadRequestException('fy cannot be in the future');
    return this.envelope(scope, () => this.buildYear(scope, fy));
  }

  /** Any signed-in person, about themself only. */
  async me(viewer: any, month?: string): Promise<InsightsEnvelope<MyData>> {
    if (!viewer?.id) throw new BadRequestException();
    const scope: InsightsScope = { audience: 'SELF', viewerId: viewer.id, userIds: [viewer.id] };
    const period = monthPeriod(this.tva, month);
    if (period.isFuture) throw new BadRequestException('month cannot be in the future');
    return this.envelope(scope, () => this.buildMe(viewer.id, period.month));
  }

  /**
   * The Night Blue dashboard: six KPIs and six charts for one period.
   * Everyone with the switch on may open it; employees see only themselves.
   * The Department and Person filters narrow the reader's scope, never widen it.
   */
  async dashboard(viewer: any, query: DashboardQuery = {}): Promise<InsightsEnvelope<AttendanceDashboardData>> {
    if (!viewer?.id) throw new BadRequestException();
    const base: InsightsScope =
      query.view === 'me' ? { audience: 'SELF', viewerId: viewer.id, userIds: [viewer.id] } : await this.scopes.resolve(viewer);
    const scope = this.scopes.narrow(base, { departmentId: query.departmentId, personId: query.personId });
    const period = this.dashboardPeriod(query);
    return this.envelope(scope, () => this.buildDashboard(base, scope, period));
  }

  // ── Envelope and processing guard ───────────────────────────────────────

  private async envelope<T>(scope: InsightsScope, build: () => Promise<T>): Promise<InsightsEnvelope<T>> {
    const processing = await this.availability.processing();
    const audience: Audience = {
      kind: scope.audience,
      departmentId: scope.audience === 'COMPANY' ? scope.departmentId : null,
      currentReportsOnly: scope.audience === 'TEAM',
    };
    return {
      processing,
      audience,
      generatedAt: this.tva.now().toISOString(),
      // Stored attendance is only the official record in OFFICIAL mode. In any
      // other mode no number is shown at all, rather than blanks or zeros.
      data: processing.official ? await build() : null,
    };
  }

  // ── Today ───────────────────────────────────────────────────────────────

  private async buildToday(scope: InsightsScope, date: string): Promise<TodayData> {
    const week = reportingWeek(this.tva, date);
    const yesterday = addDays(date, -1);
    const from = yesterday < week.from ? yesterday : week.from;
    const monthStart = `${date.slice(0, 7)}-01`;

    const [days, fixRequests, forgotPunchOut, noShift] = await Promise.all([
      this.loadDays(scope, from, date),
      this.openFixRequests(scope),
      this.prisma.dailyAttendance.count({
        where: {
          ...this.scopes.rowUserFilter(scope),
          date: { gte: dateOnly(monthStart), lte: dateOnly(date) },
          evaluationState: NEEDS_REVIEW_STATE as any,
          exceptionFlags: { has: 'MISSING_PUNCH_OUT' },
        },
      }),
      this.peopleWithNoShift(scope),
    ]);

    const todayDays = days.filter((d) => d.businessDate === date && d.facts.expected);
    const yesterdayIn = days.filter((d) => d.businessDate === yesterday && d.facts.in && d.facts.workedMinutes != null);
    const people = await this.people(todayDays.map((d) => d.userId));
    const hasRows = todayDays.length > 0;

    const shiftStarts = await this.shiftStarts(todayDays.filter((d) => d.facts.in).map((d) => d.shiftPolicyId));
    const evaluatedAt = todayDays.map((d) => d.evaluatedAt?.getTime() ?? 0).filter(Boolean);

    const departments = new Map<string, DepartmentRef & { in: number; expected: number }>();
    for (const d of todayDays) {
      const ref = people.get(d.userId)?.department ?? { id: null, name: null };
      const key = ref.id ?? '';
      const row = departments.get(key) ?? { ...ref, in: 0, expected: 0 };
      row.expected += 1;
      if (d.facts.in) row.in += 1;
      departments.set(key, row);
    }

    const workedYesterday = yesterdayIn.map((d) => d.facts.workedMinutes as number);

    return {
      date,
      asOf: evaluatedAt.length ? this.clock(new Date(Math.max(...evaluatedAt))) : null,
      numbers: {
        in: hasRows ? { value: count(todayDays, (d) => d.facts.in), of: todayDays.length } : { value: null, of: null },
        late: hasRows ? count(todayDays, (d) => d.facts.late) : null,
        leave: hasRows ? sum(todayDays.map((d) => d.facts.leaveDays)) : null,
        notIn: hasRows ? count(todayDays, (d) => d.facts.noWord) : null,
        needOk: fixRequests + forgotPunchOut,
        workedYesterday: {
          minutes: workedYesterday.length ? Math.round(sum(workedYesterday) / workedYesterday.length) : null,
          people: workedYesterday.length,
        },
      },
      whereNow: hasRows
        ? {
            in: count(todayDays, (d) => d.facts.state === 'IN'),
            inLate: count(todayDays, (d) => d.facts.state === 'IN_LATE'),
            leave: count(todayDays, (d) => d.facts.state === 'LEAVE'),
            notIn: count(todayDays, (d) => d.facts.state === 'NOT_IN'),
            toCheck: count(todayDays, (d) => d.facts.state === 'TO_CHECK'),
            expected: todayDays.length,
          }
        : null,
      arrivals: {
        buckets: this.arrivalBuckets(todayDays.filter((d) => d.facts.in).map((d) => d.punchInAt as Date)),
        startTime: shiftStarts.size === 1 ? [...shiftStarts][0] : null,
      },
      departments: [...departments.values()].sort((a, b) => (b.expected - b.in) - (a.expected - a.in) || byDepartmentName(a, b)),
      week: this.weekDays(week.from).map((d) => {
        const rows = days.filter((x) => x.businessDate === d && x.facts.expected);
        if (d > date || rows.length === 0) return { date: d, in: null, leave: null, notIn: null };
        return {
          date: d,
          in: count(rows, (x) => x.facts.in),
          leave: sum(rows.map((x) => x.facts.leaveDays)),
          notIn: count(rows, (x) => x.facts.noWord),
        };
      }),
      people: todayDays
        .map((d) => {
          const person = people.get(d.userId);
          return {
            userId: d.userId,
            name: person?.name ?? '',
            department: person?.department ?? { id: null, name: null },
            state: d.facts.state as TodayData['people'][number]['state'],
            forgotPunchOut: d.facts.forgotPunchOut,
            cameIn: d.facts.in && d.punchInAt ? this.clock(d.punchInAt) : null,
            left: d.facts.in && d.punchOutAt ? this.clock(d.punchOutAt) : null,
            workedMinutes: d.facts.workedMinutes,
          };
        })
        .sort(byName),
      waiting: {
        fixRequests,
        forgotPunchOut,
        outsideOffice: count(todayDays, (d) => d.facts.outsideOffice),
        noShift,
      },
    };
  }

  // ── Month ───────────────────────────────────────────────────────────────

  private async buildMonth(scope: InsightsScope, month: string): Promise<MonthData> {
    const period = monthPeriod(this.tva, month);
    const lastMonth = monthPeriod(this.tva, addDays(period.from, -1).slice(0, 7));
    const until = period.isCurrent ? period.today : period.to;

    const [days, lastMonthDays, calendar, fixRequestsUnanswered, peopleWithNoJoiningDate, close] = await Promise.all([
      this.loadDays(scope, period.from, until),
      this.loadDays(scope, lastMonth.from, lastMonth.to),
      this.workingDays(month),
      this.prisma.attendanceRegularization.count({
        where: {
          ...this.scopes.rowUserFilter(scope),
          ...this.notViewer(scope),
          status: { in: [...OPEN_FIX_REQUEST_STATUSES] as any },
          date: { gte: dateOnly(period.from), lte: dateOnly(period.to) },
        },
      }),
      this.prisma.user.count({ where: { ...this.scopes.userFilter(scope), isActive: true, joiningDate: null } }),
      this.prisma.attendanceMonthClose.findUnique({ where: { month }, select: { status: true } }),
    ]);

    const expected = days.filter((d) => d.facts.expected);
    const noResult = calendar ? await this.noResultDays(scope, calendar, period.from, until, days) : null;
    const people = await this.people([...new Set([...expected.map((d) => d.userId), ...(noResult?.keys() ?? [])])]);
    const pastDates = [...new Set(expected.filter((d) => d.businessDate < period.today).map((d) => d.businessDate))];
    const noResultTotal = noResult ? sum([...noResult.values()]) : null;

    const lastMonthWeeks = weeksOfMonth(lastMonth.month);
    const lateIn = (rows: Day[], from: string, to: string) =>
      count(rows, (d) => d.facts.late && d.businessDate >= from && d.businessDate <= to);

    return {
      month,
      numbers: {
        workingDaysDone: calendar
          ? { value: count(calendar, (d) => d <= until), of: calendar.length }
          : { value: null, of: null },
        usualDay: this.usualDay(expected, pastDates),
        late: expected.length ? count(expected, (d) => d.facts.late) : null,
        leave: expected.length ? sum(expected.map((d) => d.facts.leaveDays)) : null,
        missed: expected.length ? count(expected, (d) => d.facts.missed) : null,
        toCheck: noResultTotal == null ? null : count(expected, (d) => d.facts.toCheck) + noResultTotal,
      },
      byDay: period.days.map((date) => {
        const rows = expected.filter((d) => d.businessDate === date);
        if (date > until || rows.length === 0) return { date, in: null, leave: null, notIn: null };
        return { date, in: count(rows, (d) => d.facts.in), leave: sum(rows.map((d) => d.facts.leaveDays)), notIn: count(rows, (d) => d.facts.noWord) };
      }),
      lateByWeek: weeksOfMonth(month).map((w, i) => ({
        week: w.index,
        thisMonth: w.from > until ? null : lateIn(expected, w.from, w.to),
        lastMonth: lastMonthWeeks[i] ? lateIn(lastMonthDays, lastMonthWeeks[i].from, lastMonthWeeks[i].to) : null,
      })),
      leaveKinds: expected.length
        ? {
            paid: sum(expected.map((d) => d.facts.paidLeave)),
            unpaid: sum(expected.map((d) => d.facts.unpaidLeave)),
            unsettled: sum(expected.map((d) => d.facts.unsettledLeave)),
            halfDays: count(expected, (d) => d.facts.halfDayLeave),
            total: sum(expected.map((d) => d.facts.leaveDays)),
          }
        : null,
      departments: this.departmentTotals(expected, people).map(({ unpaid, ...row }) => row),
      people: [...people.values()]
        .map((person) => {
          const rows = expected.filter((d) => d.userId === person.id);
          return {
            userId: person.id,
            name: person.name,
            department: person.department,
            daysIn: count(rows, (d) => d.facts.in),
            expectedDays: rows.length + (noResult?.get(person.id) ?? 0),
            late: count(rows, (d) => d.facts.late),
            leave: sum(rows.map((d) => d.facts.leaveDays)),
            missed: count(rows, (d) => d.facts.missed),
          };
        })
        .sort(byName),
      close: {
        daysNobodyChecked: noResultTotal,
        daysNeedDecision: count(expected, (d) => d.evaluationState === NEEDS_REVIEW_STATE),
        fixRequestsUnanswered,
        peopleWithNoJoiningDate,
        monthState: (close?.status as MonthData['close']['monthState']) ?? 'OPEN',
      },
      calendar: { resolved: calendar != null, workingDays: calendar?.length ?? null },
    };
  }

  // ── Year ────────────────────────────────────────────────────────────────

  private async buildYear(scope: InsightsScope, fy?: string): Promise<YearData> {
    const period = financialYearPeriod(this.tva, fy);
    const [days, lastYear, closes] = await Promise.all([
      this.loadDays(scope, period.from, period.soFar),
      this.loadDays(scope, period.previous.from, period.previous.to),
      this.prisma.attendanceMonthClose.findMany({ where: { month: { in: period.months } }, select: { month: true, status: true } }),
    ]);
    const expected = days.filter((d) => d.facts.expected);
    const lastExpected = lastYear.filter((d) => d.facts.expected);
    const people = await this.people([...new Set(expected.map((d) => d.userId))]);
    const pastDates = [...new Set(expected.filter((d) => d.businessDate < period.today).map((d) => d.businessDate))];
    const closeByMonth = new Map(closes.map((c) => [c.month, c.status as string]));
    const reached = (month: string) => `${month}-01` <= period.soFar;
    const inMonth = (rows: Day[], month: string) => rows.filter((d) => d.businessDate.startsWith(month));

    const late = count(expected, (d) => d.facts.late);
    const lastSpan = lastExpected.filter((d) => d.businessDate <= period.previous.sameSpanTo);
    const lastSpanLate = lastSpan.length ? count(lastSpan, (d) => d.facts.late) : null;
    const departments = this.departmentTotals(expected, people);

    return {
      fy: period.label,
      from: period.from,
      to: period.to,
      numbers: {
        monthsClosed: {
          value: count(period.months, (m) => (CLOSED_MONTH_STATUSES as readonly string[]).includes(closeByMonth.get(m) ?? '')),
          of: period.months.length,
        },
        usualDay: this.usualDay(expected, pastDates),
        late: {
          value: expected.length ? late : null,
          lastYearSameSpan: lastSpanLate,
          change: expected.length && lastSpanLate != null ? late - lastSpanLate : null,
        },
        paidLeave: expected.length ? sum(expected.map((d) => d.facts.paidLeave)) : null,
        unpaidLeave: expected.length ? sum(expected.map((d) => d.facts.unpaidLeave)) : null,
        unsettledLeave: expected.length ? sum(expected.map((d) => d.facts.unsettledLeave)) : null,
        missed: expected.length ? count(expected, (d) => d.facts.missed) : null,
      },
      byMonth: period.months.map((month) => {
        const rows = inMonth(expected, month);
        if (!reached(month) || rows.length === 0) return { month, in: null, leave: null, missed: null };
        return { month, in: count(rows, (d) => d.facts.in), leave: sum(rows.map((d) => d.facts.leaveDays)), missed: count(rows, (d) => d.facts.missed) };
      }),
      lateByMonth: period.months.map((month, i) => {
        const rows = inMonth(expected, month);
        const prev = inMonth(lastExpected, period.previous.months[i]);
        return {
          month,
          thisYear: reached(month) && rows.length ? count(rows, (d) => d.facts.late) : null,
          lastYear: prev.length ? count(prev, (d) => d.facts.late) : null,
        };
      }),
      leaveByMonth: period.months.map((month) => {
        const rows = inMonth(expected, month);
        if (!reached(month) || rows.length === 0) return { month, paid: null, unpaid: null };
        return { month, paid: sum(rows.map((d) => d.facts.paidLeave)), unpaid: sum(rows.map((d) => d.facts.unpaidLeave)) };
      }),
      missedHeatmap: departments.map((dep) => ({
        id: dep.id,
        name: dep.name,
        months: period.months.map((month) => {
          const rows = inMonth(expected, month).filter((d) => (people.get(d.userId)?.department.id ?? null) === dep.id);
          return reached(month) && rows.length ? count(rows, (d) => d.facts.missed) : null;
        }),
      })),
      departments,
      months: period.months.map((month) => ({
        month,
        state: (reached(month) ? closeByMonth.get(month) ?? 'OPEN' : 'NOT_REACHED') as MonthState,
      })),
    };
  }

  // ── Night Blue dashboard ────────────────────────────────────────────────

  private dashboardPeriod(query: DashboardQuery): DashboardPeriod {
    const today = this.tva.companyToday();
    const kind = query.period ?? 'today';
    const pickDate = () => {
      const date = query.date ? assertBusinessDate(query.date) : today;
      if (date > today) throw new BadRequestException('date cannot be in the future');
      return date;
    };
    if (kind === 'today') {
      const date = pickDate();
      const week = reportingWeek(this.tva, date);
      const hoursSpan = todayHoursSpan(date);
      return {
        kind, key: date, from: date, to: date, until: date,
        series: { bucket: 'day', keys: this.weekDays(week.from) },
        hoursSpan,
        scatterSpan: { from: week.from, to: date },
        load: { from: hoursSpan.from < week.from ? hoursSpan.from : week.from, to: date },
      };
    }
    if (kind === 'week') {
      const week = reportingWeek(this.tva, pickDate());
      const until = week.to < today ? week.to : today;
      const span = { from: week.from, to: until };
      return { kind, key: week.from, from: week.from, to: week.to, until, series: { bucket: 'day', keys: this.weekDays(week.from) }, hoursSpan: span, scatterSpan: span, load: span };
    }
    if (kind === 'month') {
      const period = monthPeriod(this.tva, query.month);
      if (period.isFuture) throw new BadRequestException('month cannot be in the future');
      const until = period.isCurrent ? period.today : period.to;
      const span = { from: period.from, to: until };
      return { kind, key: period.month, from: period.from, to: period.to, until, series: { bucket: 'day', keys: period.days }, hoursSpan: span, scatterSpan: span, load: span };
    }
    const period = financialYearPeriod(this.tva, query.fy);
    if (period.from > period.today) throw new BadRequestException('fy cannot be in the future');
    const span = { from: period.from, to: period.soFar };
    return { kind: 'year', key: period.label, from: period.from, to: period.to, until: period.soFar, series: { bucket: 'month', keys: period.months }, hoursSpan: span, scatterSpan: span, load: span };
  }

  private async buildDashboard(base: InsightsScope, scope: InsightsScope, period: DashboardPeriod): Promise<AttendanceDashboardData> {
    const monthStart = `${period.until.slice(0, 7)}-01`;
    const [days, fixRequests, forgotPunchOut, options] = await Promise.all([
      this.loadDays(scope, period.load.from, period.load.to),
      this.prisma.attendanceRegularization.findMany({
        where: { ...this.scopes.rowUserFilter(scope), ...this.notViewer(scope), status: { in: [...OPEN_FIX_REQUEST_STATUSES] as any } },
        select: { userId: true },
      }),
      // Same rule as Today's "Pending approvals": this month's missing punch-outs still to check.
      this.prisma.dailyAttendance.findMany({
        where: {
          ...this.scopes.rowUserFilter(scope),
          date: { gte: dateOnly(monthStart), lte: dateOnly(period.until) },
          evaluationState: NEEDS_REVIEW_STATE as any,
          exceptionFlags: { has: FORGOT_PUNCH_OUT_FLAG },
        },
        select: { userId: true },
      }),
      this.filterOptions(base),
    ]);
    const people = await this.people([...new Set([...days, ...fixRequests, ...forgotPunchOut].map((row) => row.userId))]);
    const built = buildAttendanceDashboard({
      ...period,
      days,
      departmentOf: (userId) => people.get(userId)?.department ?? { id: null, name: null },
      fixRequests,
      forgotPunchOut,
      clock: (at) => this.clock(at),
    });
    return {
      ...built,
      filters: { departmentId: scope.filter?.departmentId ?? null, personId: scope.filter?.personId ?? null, ...options },
    };
  }

  /** Filter choices: active people in the reader's whole (unfiltered) scope, and their departments. */
  private async filterOptions(base: InsightsScope): Promise<Pick<AttendanceDashboardData['filters'], 'departments' | 'people'>> {
    const users = (await this.prisma.user.findMany({
      where: { ...this.scopes.userFilter(base), isActive: true },
      select: { id: true, name: true, department: { select: { id: true, name: true } } },
    })) as Array<{ id: string; name: string; department: { id: string; name: string } | null }>;
    const departments = new Map<string, DepartmentRef>();
    for (const u of users) if (u.department) departments.set(u.department.id, { id: u.department.id, name: u.department.name });
    return {
      departments: [...departments.values()].sort(byDepartmentName),
      people: users.map((u) => ({ id: u.id, name: u.name, departmentId: u.department?.id ?? null })).sort(byName),
    };
  }

  // ── Me ──────────────────────────────────────────────────────────────────

  private async buildMe(userId: string, month: string): Promise<MyData> {
    const scope: InsightsScope = { audience: 'SELF', viewerId: userId, userIds: [userId] };
    const period = monthPeriod(this.tva, month);
    const today = period.today;
    const until = period.isCurrent ? today : period.to;
    const week = reportingWeek(this.tva, today);
    const from = week.from < period.from ? week.from : period.from;
    // Rows never exist after today, so reading up to today covers this week too.
    const to = today > until ? today : until;
    const fy = this.tva.financialYear();
    const monthStart = this.tva.companyInstantAt(period.from, '00:00') as Date;
    const monthEnd = this.tva.companyInstantAt(addDays(period.to, 1), '00:00') as Date;

    const [days, calendar, balance, compOff, regularizations, leaves] = await Promise.all([
      // `scope` is SELF: only this person's own rows are read.
      this.loadDays(scope, from, to),
      this.workingDays(month),
      this.leaveLeft(userId),
      this.compOff.listAvailable(userId).catch(() => null),
      this.prisma.attendanceRegularization.findMany({
        where: { userId },
        select: { status: true, decidedAt: true, hrDecisionAt: true, managerDecisionAt: true, updatedAt: true },
      }),
      this.prisma.leaveRequest.findMany({
        where: { userId },
        select: { status: true, approvedAt: true, hrApprovedAt: true, rejectedAt: true, updatedAt: true },
      }),
    ]);

    const monthDays = days.filter((d) => d.businessDate >= period.from && d.businessDate <= until);
    const expected = monthDays.filter((d) => d.facts.expected);
    const todayRow = days.find((d) => d.businessDate === today) ?? null;
    const missingDates = calendar ? await this.noResultDates(userId, calendar, period.from, until, monthDays) : new Set<string>();
    const myNoResult = missingDates.size;
    // Shift facts come only from the shift version stored on today's record.
    // Before today's record exists they are unknown ("—"), never guessed.
    const shift = todayRow?.shiftPolicyId ? (await this.shiftsById([todayRow.shiftPolicyId])).get(todayRow.shiftPolicyId) ?? null : null;
    const workingDays = calendar ? new Set(calendar) : null;

    const decidedIn = (at: Date | null) => at != null && at >= monthStart && at < monthEnd;
    const regDecided = (r: (typeof regularizations)[number]) => r.decidedAt ?? r.hrDecisionAt ?? r.managerDecisionAt ?? r.updatedAt;

    const todayIn = todayRow?.facts.in ? todayRow : null;
    const todayWorked = todayIn ? todayIn.workedMinutes : null;

    return {
      month,
      today,
      asOf: todayRow?.evaluatedAt ? this.clock(todayRow.evaluatedAt) : null,
      numbers: {
        cameIn: todayIn?.punchInAt ? this.clock(todayIn.punchInAt) : null,
        workedToday: { minutes: todayWorked, shiftMinutes: shift?.minimumWorkingMinutes ?? null },
        daysIn: expected.length || myNoResult
          ? { value: count(expected, (d) => d.facts.in), of: expected.length + myNoResult }
          : { value: null, of: null },
        late: expected.length ? count(expected, (d) => d.facts.late) : null,
        leaveLeft: balance?.balance ?? null,
        toFix: expected.length ? count(expected, (d) => d.facts.toCheck) : null,
      },
      todayProgress: {
        cameIn: todayIn?.punchInAt ? this.clock(todayIn.punchInAt) : null,
        shiftStart: shift?.startTime ?? null,
        shiftEnd: shift?.endTime ?? null,
        workedMinutes: todayWorked,
        shiftMinutes: shift?.minimumWorkingMinutes ?? null,
      },
      calendar: period.days.map((date) => {
        if (date > until) return { date, state: 'FUTURE' as MyDayState, lateMinutes: null };
        const row = monthDays.find((d) => d.businessDate === date);
        if (row) return { date, state: row.facts.state as MyDayState, lateMinutes: row.facts.late ? row.lateMinutes : null };
        if (missingDates.has(date)) return { date, state: 'NO_RESULT' as MyDayState, lateMinutes: null };
        if (workingDays && !workingDays.has(date)) return { date, state: 'OFF' as MyDayState, lateMinutes: null };
        return { date, state: 'NO_RESULT' as MyDayState, lateMinutes: null };
      }),
      leave: {
        annual: { balance: balance?.balance ?? null, allocation: balance?.allocation ?? null },
        compOff: { available: compOff ? compOff.length : null },
      },
      asked: {
        waiting:
          count(regularizations, (r) => (OPEN_FIX_REQUEST_STATUSES as readonly string[]).includes(r.status)) +
          count(leaves, (l) => l.status === 'PENDING'),
        approvedThisMonth:
          count(regularizations, (r) => (APPROVED_FIX_REQUEST_STATUSES as readonly string[]).includes(r.status) && decidedIn(regDecided(r))) +
          count(leaves, (l) => l.status === 'APPROVED' && decidedIn(l.hrApprovedAt ?? l.approvedAt ?? l.updatedAt)),
        notApprovedThisMonth:
          count(regularizations, (r) => (REJECTED_FIX_REQUEST_STATUSES as readonly string[]).includes(r.status) && decidedIn(regDecided(r))) +
          count(leaves, (l) => l.status === 'REJECTED' && decidedIn(l.rejectedAt ?? l.updatedAt)),
      },
      week: this.weekDays(week.from).map((date) => {
        const row = days.find((d) => d.businessDate === date);
        const minutes = row?.facts.in ? (row.facts.workedMinutes ?? (date === today ? row.workedMinutes : null)) : null;
        return { date, workedMinutes: date > today ? null : minutes, shiftMinutes: shift?.minimumWorkingMinutes ?? null };
      }),
    };
  }

  // ── Shared reads ────────────────────────────────────────────────────────

  /**
   * Paid leave left this year, from dashboard 02's read-only calculation.
   * LeaveBalanceService.getLeaveBalance() is never called: it can record a
   * policy-health issue (a write) through PolicyVersionService.resolveWithHealth.
   */
  private async leaveLeft(userId: string): Promise<{ balance: number | null; allocation: number | null } | null> {
    try {
      return await this.leaveInsights.leaveLeftFor(userId);
    } catch (error: any) {
      this.logger.warn(`leave left unavailable: ${error?.message ?? error}`);
      return null;
    }
  }

  private async loadDays(scope: InsightsScope, from: string, to: string): Promise<Day[]> {
    const rows = (await this.prisma.dailyAttendance.findMany({
      where: { ...this.scopes.rowUserFilter(scope), date: { gte: dateOnly(from), lte: dateOnly(to) } },
      select: DAY_SELECT,
    })) as DayRow[];
    const today = this.tva.companyToday();
    return rows.map((row) => {
      const businessDate = businessDateOf(row.date);
      const facts = classifyDay(row);
      // "Days missed" are past days only. Today's absence is "Not in, no word"
      // on the Today page, and can still change before the day ends.
      if (businessDate >= today) facts.missed = false;
      return { ...row, businessDate, facts };
    });
  }

  private async people(ids: string[]): Promise<Map<string, Person>> {
    if (!ids.length) return new Map();
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, joiningDate: true, lastWorkingDate: true, department: { select: { id: true, name: true } } },
    });
    return new Map(users.map((u: any) => [u.id, {
      id: u.id,
      name: u.name,
      department: { id: u.department?.id ?? null, name: u.department?.name ?? null },
      joiningDate: u.joiningDate,
      lastWorkingDate: u.lastWorkingDate,
    }]));
  }

  private notViewer(scope: InsightsScope) {
    // A company view's own fix requests are not "waiting for me".
    return scope.audience === 'COMPANY' ? { NOT: { userId: scope.viewerId } } : {};
  }

  private openFixRequests(scope: InsightsScope) {
    return this.prisma.attendanceRegularization.count({
      where: { ...this.scopes.rowUserFilter(scope), ...this.notViewer(scope), status: { in: [...OPEN_FIX_REQUEST_STATUSES] as any } },
    });
  }

  /** Active people in scope whose current attendance profile requires attendance but names no shift. */
  private peopleWithNoShift(scope: InsightsScope) {
    const now = this.tva.now();
    return this.prisma.user.count({
      where: {
        ...this.scopes.userFilter(scope),
        isActive: true,
        attendanceProfiles: {
          some: {
            attendanceRequired: true,
            assignedShiftId: null,
            effectiveFrom: { lte: now },
            OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
          },
        },
      },
    });
  }

  /**
   * The exact shift versions stored on day records, by id, read through the
   * policy-version service (a plain read; it resolves nothing and records
   * nothing). Which version governed the day was already decided when the
   * record was written.
   */
  private async shiftsById(ids: Array<string | null>): Promise<Map<string, { startTime: string; endTime: string; minimumWorkingMinutes: number }>> {
    const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    if (!unique.length) return new Map();
    const shifts = await this.policies.listVersions('SHIFT_POLICY', { id: { in: unique } });
    return new Map(shifts.map((s: any) => [s.id, { startTime: s.startTime, endTime: s.endTime, minimumWorkingMinutes: s.minimumWorkingMinutes }]));
  }

  private async shiftStarts(ids: Array<string | null>): Promise<Set<string>> {
    return new Set([...(await this.shiftsById(ids)).values()].map((s) => s.startTime));
  }

  /**
   * Company working days of a month, from the existing calendar service.
   * Null when the company calendar cannot be resolved: then nothing that
   * depends on working days is shown, rather than a wrong count.
   */
  private async workingDays(month: string): Promise<string[] | null> {
    try {
      const [year, m] = month.split('-').map(Number);
      const result = await this.calendar.classifyMonth(year, m);
      const ok = (s: string) => s === 'ASSIGNED' || s === 'COMPANY_DEFAULT';
      if (!ok(result.sources.holidayCalendar) || !ok(result.sources.weeklyOffPolicy)) return null;
      return result.days.filter((d) => d.isWorkingDay).map((d) => d.businessDate);
    } catch (error: any) {
      this.logger.warn(`calendar unavailable for ${month}: ${error?.message ?? error}`);
      return null;
    }
  }

  /**
   * "Days with no result": past company working days on which a person was
   * employed and their attendance profile required attendance, yet no stored
   * row exists. Counted per person. Today is not included (it is still open).
   */
  private async noResultDays(scope: InsightsScope, workingDays: string[], from: string, until: string, days: Day[]): Promise<Map<string, number>> {
    const dates = workingDays.filter((d) => d >= from && d <= until && d < this.tva.companyToday());
    const result = new Map<string, number>();
    if (!dates.length) return result;
    const candidates = await this.requiredPeople(scope, dates[0], dates[dates.length - 1]);
    const seen = new Set(days.map((d) => `${d.userId}|${d.businessDate}`));
    for (const person of candidates) {
      const missing = dates.filter((date) => this.applies(person, date) && !seen.has(`${person.id}|${date}`)).length;
      if (missing) result.set(person.id, missing);
    }
    return result;
  }

  private async noResultDates(userId: string, workingDays: string[], from: string, until: string, days: Day[]): Promise<Set<string>> {
    const scope: InsightsScope = { audience: 'SELF', viewerId: userId, userIds: [userId] };
    const dates = workingDays.filter((d) => d >= from && d <= until && d < this.tva.companyToday());
    if (!dates.length) return new Set();
    const [person] = await this.requiredPeople(scope, dates[0], dates[dates.length - 1]);
    if (!person) return new Set();
    const seen = new Set(days.map((d) => d.businessDate));
    return new Set(dates.filter((date) => this.applies(person, date) && !seen.has(date)));
  }

  private async requiredPeople(scope: InsightsScope, from: string, to: string) {
    const start = this.tva.companyInstantAt(from, '00:00') as Date;
    const end = this.tva.companyInstantAt(addDays(to, 1), '00:00') as Date;
    const users = await this.prisma.user.findMany({
      where: {
        ...this.scopes.userFilter(scope),
        attendanceProfiles: { some: { attendanceRequired: true, effectiveFrom: { lt: end }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: start } }] } },
      },
      select: {
        id: true,
        joiningDate: true,
        lastWorkingDate: true,
        attendanceProfiles: {
          where: { effectiveFrom: { lt: end }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: start } }] },
          select: { attendanceRequired: true, effectiveFrom: true, effectiveTo: true },
        },
      },
    });
    return users as Array<{
      id: string;
      joiningDate: Date | null;
      lastWorkingDate: Date | null;
      attendanceProfiles: Array<{ attendanceRequired: boolean; effectiveFrom: Date; effectiveTo: Date | null }>;
    }>;
  }

  private applies(person: Awaited<ReturnType<AttendanceInsightsService['requiredPeople']>>[number], date: string): boolean {
    if (person.joiningDate && this.tva.companyBusinessDate(person.joiningDate) > date) return false;
    if (person.lastWorkingDate && this.tva.companyBusinessDate(person.lastWorkingDate) < date) return false;
    const noon = this.tva.companyInstantAt(date, '12:00') as Date;
    const profile = person.attendanceProfiles
      .filter((p) => p.effectiveFrom <= noon && (p.effectiveTo == null || p.effectiveTo > noon))
      .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())[0];
    return profile?.attendanceRequired === true;
  }

  private usualDay(expected: Day[], pastDates: string[]) {
    if (!pastDates.length) return { value: null, of: null };
    const onPast = expected.filter((d) => pastDates.includes(d.businessDate));
    return {
      value: Math.round(count(onPast, (d) => d.facts.in) / pastDates.length),
      of: Math.round(onPast.length / pastDates.length),
    };
  }

  private departmentTotals(expected: Day[], people: Map<string, Person>) {
    const rows = new Map<string, DepartmentRef & { members: Set<string>; daysIn: number; late: number; leave: number; unpaid: number; missed: number }>();
    for (const d of expected) {
      const ref = people.get(d.userId)?.department ?? { id: null, name: null };
      const key = ref.id ?? '';
      const row = rows.get(key) ?? { ...ref, members: new Set<string>(), daysIn: 0, late: 0, leave: 0, unpaid: 0, missed: 0 };
      row.members.add(d.userId);
      if (d.facts.in) row.daysIn += 1;
      if (d.facts.late) row.late += 1;
      row.leave += d.facts.leaveDays;
      row.unpaid += d.facts.unpaidLeave;
      if (d.facts.missed) row.missed += 1;
      rows.set(key, row);
    }
    return [...rows.values()]
      .map(({ members, ...row }) => ({ ...row, people: members.size }))
      .sort(byDepartmentName);
  }

  private arrivalBuckets(punches: Date[]): Array<{ from: string; count: number }> {
    if (!punches.length) return [];
    const slot = (d: Date) => {
      const [h, m] = this.clock(d).split(':').map(Number);
      return h * 60 + (m < 30 ? 0 : 30);
    };
    const slots = punches.map(slot);
    const first = Math.min(...slots);
    const last = Math.max(...slots);
    const out: Array<{ from: string; count: number }> = [];
    for (let s = first; s <= last; s += 30) {
      out.push({ from: `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`, count: count(slots, (x) => x === s) });
    }
    return out;
  }

  private weekDays(monday: string): string[] {
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  }

  /** 'HH:mm' in company time. */
  private clock(at: Date): string {
    return formatInTimeZone(at, this.tva.companyTimezone(), 'HH:mm');
  }
}
