import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { formatInTimeZone } from 'date-fns-tz';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { BusinessCalendarService } from '../../attendance/calendar/business-calendar.service';
import { CompOffService } from '../../../operations/leave/comp-off.service';
import { PolicyVersionService } from '../../attendance/policy/policy-version.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAccessService } from '../insights-access.service';
import { NO_DEPARTMENT_FILTER } from '../insights-shared.definitions';
import {
  addDays,
  assertBusinessDate,
  businessDateOf,
  dateOnly,
  daysBetween,
  financialYearPeriod,
  monthPeriod,
  reportingWeek,
} from '../insights-period';
import { classifyDay, type DayFacts } from './attendance-day';
import { buildAttendanceDashboard, todayHoursSpan } from './attendance-dashboard';
import { FORGOT_PUNCH_OUT_FLAG, NEEDS_REVIEW_STATE, OFF_STATUSES, OPEN_FIX_REQUEST_STATUSES } from './attendance.definitions';
import type {
  AttendanceDashboardData,
  Audience,
  Coverage,
  DashboardPeriodKind,
  DashboardSpan,
  DepartmentRef,
  InsightsEnvelope,
  SeriesBucket,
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
}

/** What the monthly report knows about a person (monthly-attendance-report.service.ts, report-assembler.ts). */
interface PersonFacts {
  id: string;
  isActive: boolean;
  /** Business dates; null when not on record. */
  joining: string | null;
  lastWorking: string | null;
  /** Business-dated, both ends inclusive, as the report reads them. */
  profiles: Array<{ from: string; to: string | null; attendanceRequired: boolean; category: string }>;
  periods: Array<{ from: string; to: string | null }>;
  /** 'yyyy-MM' months holding any stored day record. */
  recordMonths: Set<string>;
}

/** Read once per request; everything needed to count days the report's way. */
interface CountingContext {
  today: string;
  /** Company working days of the months read; null when any month's calendar cannot be read. */
  working: Set<string> | null;
  months: Set<string>;
  /** The people the report lists in any month of the span (listedIn decides per month). */
  people: Map<string, PersonFacts>;
}

/** Listed by the report in that month: active and employed in it, or a record in it, or an employment period overlapping it. */
function listedIn(person: PersonFacts, month: string): boolean {
  const first = `${month}-01`;
  const last = `${month}-31`;
  return (
    (person.isActive && (person.joining == null || person.joining <= last) && (person.lastWorking == null || person.lastWorking >= first)) ||
    person.recordMonths.has(month) ||
    person.periods.some((p) => p.from <= last && (p.to == null || p.to >= first))
  );
}

/** Inside employment: the report counts nothing before joining or after the last working day. */
function employedOn(person: PersonFacts, date: string): boolean {
  return (person.joining == null || person.joining <= date) && (person.lastWorking == null || person.lastWorking >= date);
}

/**
 * A working day with no record is expected unless the profile in force says
 * attendance is not required or the person is management exempt. No profile at
 * all still counts (the report shows the day as unresolved).
 */
function expectedWithoutRecord(person: PersonFacts, date: string): boolean {
  let best: PersonFacts['profiles'][number] | null = null;
  for (const p of person.profiles) {
    if (p.from > date || (p.to != null && p.to < date)) continue;
    if (!best || p.from > best.from) best = p;
  }
  return !best || (best.attendanceRequired && best.category !== 'MANAGEMENT_EXEMPT');
}

/** A date the company calendar does not schedule (only when that month's calendar was read). */
function calendarDayOff(context: CountingContext, date: string): boolean {
  return context.working != null && context.months.has(date.slice(0, 7)) && !context.working.has(date);
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
const byDepartmentName = (a: DepartmentRef, b: DepartmentRef) =>
  (a.name ?? '￿').localeCompare(b.name ?? '￿', 'en', { sensitivity: 'base' });

/** Where-clauses for one dashboard request: day-like rows (with `userId`) and users. */
export interface DashboardWhere {
  rows: { AND: Array<Record<string, unknown>> };
  users: { AND: Array<Record<string, unknown>> };
}

/**
 * The reader's scope as where-clauses, plus "department is empty" when the
 * Department filter is "No department" (NO_DEPARTMENT_FILTER). The extra
 * condition is joined with AND, never spread into the scope's own clause, so
 * it can only remove people: the scope, the top-bar department and the Person
 * filter all still apply.
 */
export function dashboardWhere(scopes: InsightsScopeService, scope: InsightsScope, noDepartment: boolean): DashboardWhere {
  return {
    rows: { AND: [scopes.rowUserFilter(scope), ...(noDepartment ? [{ user: { departmentId: null } }] : [])] },
    users: { AND: [scopes.userFilter(scope), ...(noDepartment ? [{ departmentId: null }] : [])] },
  };
}

/**
 * Dashboard 01 (Attendance). Read-only: every method here only reads.
 *
 * All numbers come from stored DailyAttendance rows as the attendance
 * processing last wrote them. The evaluator is never run. Working days come
 * from the existing calendar service, unchanged.
 *
 * `compOff` and `policies` are no longer read here (they served the old
 * My attendance page, now removed). They stay in the constructor only so the
 * branches stacked on this one keep merging cleanly; drop them when the stack lands.
 */
@Injectable()
export class AttendanceInsightsService {
  private readonly logger = new Logger(AttendanceInsightsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly scopes: InsightsScopeService,
    private readonly access: InsightsAccessService,
    private readonly calendar: BusinessCalendarService,
    private readonly compOff: CompOffService,
    private readonly policies: PolicyVersionService,
  ) {}

  // ── Public page ─────────────────────────────────────────────────────────

  /**
   * The Night Blue dashboard: six KPIs and six charts for one period.
   * Everyone may open it (always on); employees see only themselves.
   * The Department and Person filters narrow the reader's scope, never widen it.
   */
  async dashboard(viewer: any, query: DashboardQuery = {}): Promise<InsightsEnvelope<AttendanceDashboardData>> {
    if (!viewer?.id) throw new BadRequestException();
    const base: InsightsScope =
      query.view === 'me' ? { audience: 'SELF', viewerId: viewer.id, userIds: [viewer.id] } : await this.scopes.resolve(viewer);
    const noDepartment = query.departmentId === NO_DEPARTMENT_FILTER;
    const scope = this.scopes.narrow(base, { departmentId: noDepartment ? null : query.departmentId, personId: query.personId });
    const period = this.dashboardPeriod(query);
    return this.envelope(scope, () => this.buildDashboard(base, scope, noDepartment, period));
  }

  // ── Envelope and processing guard ───────────────────────────────────────

  private async envelope<T>(scope: InsightsScope, build: () => Promise<T>): Promise<InsightsEnvelope<T>> {
    const processing = await this.access.processing();
    const audience: Audience = {
      kind: scope.audience,
      departmentId: scope.audience === 'COMPANY' ? scope.departmentId : null,
      currentReportsOnly: scope.audience === 'TEAM',
    };
    return {
      processing,
      audience,
      generatedAt: this.tva.now().toISOString(),
      // Built from the stored day records in every processing mode, the same
      // rows the attendance console counts (owner decision, 24 Nov 2026). Days
      // with no record are "not evaluated"; the page shows coverage next to
      // every rate. `processing` still says whether the records are official.
      data: await build(),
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

  private async buildDashboard(
    base: InsightsScope,
    scope: InsightsScope,
    noDepartment: boolean,
    period: DashboardPeriod,
  ): Promise<AttendanceDashboardData> {
    const where = dashboardWhere(this.scopes, scope, noDepartment);
    const monthStart = `${period.until.slice(0, 7)}-01`;
    const context = await this.countingContext(where, period.load.from, period.until);
    const [days, fixRequests, forgotPunchOut, options] = await Promise.all([
      this.loadDays(where, period.load.from, period.load.to, context),
      this.prisma.attendanceRegularization.findMany({
        where: { ...where.rows, ...this.notViewer(scope), status: { in: [...OPEN_FIX_REQUEST_STATUSES] as any } },
        select: { userId: true },
      }),
      // Same rule as Today's "Pending approvals": this month's missing punch-outs still to check.
      this.prisma.dailyAttendance.findMany({
        where: {
          ...where.rows,
          date: { gte: dateOnly(monthStart), lte: dateOnly(period.until) },
          evaluationState: NEEDS_REVIEW_STATE as any,
          exceptionFlags: { has: FORGOT_PUNCH_OUT_FLAG },
        },
        select: { userId: true },
      }),
      this.filterOptions(base),
    ]);
    // Over everything loaded (the Today period's week and day before too), so every part's coverage is exact.
    const [noResultDays, workedOffDays] = await Promise.all([
      this.noResultDays(where, period.load.from, period.until, days, context),
      this.workedOffDays(where, period.kind === 'today' ? period.until : period.from, period.until, context),
    ]);
    const people = await this.people([
      ...new Set([...days, ...fixRequests, ...forgotPunchOut, ...(noResultDays ?? [])].map((row) => row.userId)),
    ]);
    const built = buildAttendanceDashboard({
      ...period,
      days,
      departmentOf: (userId) => people.get(userId)?.department ?? { id: null, name: null },
      fixRequests,
      forgotPunchOut,
      noResultDays,
      workedOffDays,
      clock: (at) => this.clock(at),
    });
    return {
      ...built,
      filters: {
        departmentId: noDepartment ? NO_DEPARTMENT_FILTER : scope.filter?.departmentId ?? null,
        personId: scope.filter?.personId ?? null,
        ...options,
      },
    };
  }

  /**
   * Filter choices: active people in the reader's whole (unfiltered) scope,
   * their departments, and whether any of them has no department (then the
   * page offers "No department").
   */
  private async filterOptions(base: InsightsScope): Promise<Pick<AttendanceDashboardData['filters'], 'departments' | 'noDepartment' | 'people'>> {
    const users = (await this.prisma.user.findMany({
      where: { ...this.scopes.userFilter(base), isActive: true },
      select: { id: true, name: true, department: { select: { id: true, name: true } } },
    })) as Array<{ id: string; name: string; department: { id: string; name: string } | null }>;
    const departments = new Map<string, DepartmentRef>();
    for (const u of users) if (u.department) departments.set(u.department.id, { id: u.department.id, name: u.department.name });
    return {
      departments: [...departments.values()].sort(byDepartmentName),
      noDepartment: users.some((u) => !u.department),
      people: users.map((u) => ({ id: u.id, name: u.name, departmentId: u.department?.id ?? null })).sort(byName),
    };
  }

  // ── Reads ───────────────────────────────────────────────────────────────

  /**
   * Coverage of stored day records for a scope and span: expected person-days,
   * and how many have a record (the rest are "not evaluated", as on the
   * attendance console). Used by Leave's day-record parts. Reads only. Null
   * when the company calendar could not be read.
   */
  async coverage(scope: InsightsScope, noDepartment: boolean, from: string, to: string): Promise<Coverage | null> {
    if (to < from) return { recorded: 0, expected: 0 };
    const where = dashboardWhere(this.scopes, scope, noDepartment);
    const context = await this.countingContext(where, from, to);
    const days = await this.loadDays(where, from, to, context);
    const missing = await this.noResultDays(where, from, to, days, context);
    if (missing == null) return null;
    const recorded = days.filter((d) => d.facts.expected).length;
    return { recorded, expected: recorded + missing.length };
  }

  /**
   * Everything needed to count days the monthly report's way, read once per
   * request: the company calendar, and the people the report would list with
   * their employment dates, attendance profiles and employment periods.
   */
  private async countingContext(where: DashboardWhere, from: string, to: string): Promise<CountingContext> {
    const months = [...new Set(daysBetween(from, to).map((d) => d.slice(0, 7)))];
    const [calendars, people] = await Promise.all([Promise.all(months.map((m) => this.workingDays(m))), this.listedPeople(where, from, to)]);
    return {
      today: this.tva.companyToday(),
      working: calendars.some((c) => c == null) ? null : new Set((calendars as string[][]).flat()),
      months: new Set(months),
      people,
    };
  }

  /**
   * The people the monthly report lists for any month of [from, to]
   * (monthly-attendance-report.service.ts): not a system account, inside the
   * reader's scope, and either active and employed in the month, or holding a
   * stored day record in it, or an employment period overlapping it. Whether
   * they are listed in a given month is decided per month (listedIn).
   */
  private async listedPeople(where: DashboardWhere, from: string, to: string): Promise<Map<string, PersonFacts>> {
    const start = dateOnly(from);
    const end = dateOnly(to);
    const startInstant = this.tva.companyInstantAt(from, '00:00') as Date;
    const endInstant = this.tva.companyInstantAt(addDays(to, 1), '00:00') as Date;
    const periodOverlaps = { startDate: { lte: end }, OR: [{ endDate: null }, { endDate: { gte: start } }] };
    const users = (await this.prisma.user.findMany({
      where: {
        AND: [
          where.users,
          {
            OR: [
              {
                isActive: true,
                AND: [
                  { OR: [{ joiningDate: null }, { joiningDate: { lt: endInstant } }] },
                  { OR: [{ lastWorkingDate: null }, { lastWorkingDate: { gte: startInstant } }] },
                ],
              },
              { dailyAttendanceRecords: { some: { date: { gte: start, lte: end } } } },
              { employmentPeriods: { some: periodOverlaps } },
            ],
          },
        ],
      },
      select: {
        id: true,
        isActive: true,
        joiningDate: true,
        lastWorkingDate: true,
        attendanceProfiles: {
          where: { effectiveFrom: { lt: endInstant }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: startInstant } }] },
          select: { effectiveFrom: true, effectiveTo: true, attendanceRequired: true, category: true },
        },
        employmentPeriods: { where: periodOverlaps, select: { startDate: true, endDate: true } },
      },
    })) as Array<{
      id: string;
      isActive: boolean;
      joiningDate: Date | null;
      lastWorkingDate: Date | null;
      attendanceProfiles: Array<{ effectiveFrom: Date; effectiveTo: Date | null; attendanceRequired: boolean; category: string }>;
      employmentPeriods: Array<{ startDate: Date; endDate: Date | null }>;
    }>;
    if (!users.length) return new Map();
    const records = (await this.prisma.dailyAttendance.findMany({
      where: { userId: { in: users.map((u) => u.id) }, date: { gte: start, lte: end } },
      select: { userId: true, date: true },
    })) as Array<{ userId: string; date: Date }>;
    const recordMonths = new Map<string, Set<string>>();
    for (const r of records) {
      const set = recordMonths.get(r.userId) ?? new Set<string>();
      set.add(businessDateOf(r.date).slice(0, 7));
      recordMonths.set(r.userId, set);
    }
    const day = (d: Date | null) => (d ? this.tva.companyBusinessDate(d) : null);
    return new Map(
      users.map((u) => [
        u.id,
        {
          id: u.id,
          isActive: u.isActive,
          joining: day(u.joiningDate),
          lastWorking: day(u.lastWorkingDate),
          profiles: u.attendanceProfiles.map((p) => ({
            from: day(p.effectiveFrom) as string,
            to: day(p.effectiveTo),
            attendanceRequired: p.attendanceRequired,
            category: p.category,
          })),
          periods: u.employmentPeriods.map((p) => ({ from: businessDateOf(p.startDate), to: p.endDate ? businessDateOf(p.endDate) : null })),
          recordMonths: recordMonths.get(u.id) ?? new Set<string>(),
        },
      ]),
    );
  }

  /**
   * Stored days of people the report lists, inside their employment (the
   * report drops a record before joining or after the last working day).
   * Holiday and weekly-off rows are never "expected" and are not read here.
   */
  private async loadDays(where: DashboardWhere, from: string, to: string, context: CountingContext): Promise<Day[]> {
    const rows = (await this.prisma.dailyAttendance.findMany({
      where: {
        ...where.rows,
        date: { gte: dateOnly(from), lte: dateOnly(to) },
        status: { notIn: [...OFF_STATUSES] as any },
      },
      select: DAY_SELECT,
    })) as DayRow[];
    // A settled absence counts on the day it is stored, today included, as in
    // the console's monthly view and the monthly report (owner decision,
    // 24 Nov 2026). The Today period still shows "Not in, no word" (noWord).
    return rows.flatMap((row) => {
      const businessDate = businessDateOf(row.date);
      const person = context.people.get(row.userId);
      if (!person || !employedOn(person, businessDate)) return [];
      return [{ ...row, businessDate, facts: classifyDay(row, { calendarDayOff: calendarDayOff(context, businessDate) }) }];
    });
  }

  private async people(ids: string[]): Promise<Map<string, Person>> {
    if (!ids.length) return new Map();
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, department: { select: { id: true, name: true } } },
    });
    return new Map(users.map((u: any) => [u.id, {
      id: u.id,
      name: u.name,
      department: { id: u.department?.id ?? null, name: u.department?.name ?? null },
    }]));
  }

  private notViewer(scope: InsightsScope) {
    // A company view's own fix requests are not "waiting for me".
    return scope.audience === 'COMPANY' ? { NOT: { userId: scope.viewerId } } : {};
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
   * "Days with no result": company working days in [from, until], today
   * included, with no stored record of any kind, for a person the report lists
   * that month, inside their employment, whose attendance profile does not say
   * attendance is not required (no profile at all still counts, as in the
   * report: those days are "unresolved" there). Today is included (an expected
   * person with no record yet is "not evaluated", as on the console; owner
   * decision, 24 Nov 2026). Null when any month's company calendar cannot be read.
   *
   * `days` holds the stored expected days already read; stored holiday and
   * weekly-off rows are looked up here so they are not mistaken for missing records.
   */
  private async noResultDays(
    where: DashboardWhere,
    from: string,
    until: string,
    days: Day[],
    context: CountingContext,
  ): Promise<Array<{ userId: string; businessDate: string }> | null> {
    const last = until < context.today ? until : context.today;
    if (last < from) return [];
    if (context.working == null) return null;
    const working = context.working;
    const dates = daysBetween(from, last).filter((d) => working.has(d));
    if (!dates.length) return [];
    const people = [...context.people.values()];
    if (!people.length) return [];
    const offRows = await this.prisma.dailyAttendance.findMany({
      where: {
        userId: { in: people.map((p) => p.id) },
        date: { in: dates.map(dateOnly) },
        status: { in: [...OFF_STATUSES] as any },
      },
      select: { userId: true, date: true },
    });
    const seen = new Set([
      ...days.map((d) => `${d.userId}|${d.businessDate}`),
      ...offRows.map((r) => `${r.userId}|${businessDateOf(r.date)}`),
    ]);
    return people.flatMap((person) =>
      dates
        .filter(
          (date) =>
            listedIn(person, date.slice(0, 7)) && employedOn(person, date) && expectedWithoutRecord(person, date) && !seen.has(`${person.id}|${date}`),
        )
        .map((businessDate) => ({ userId: person.id, businessDate })),
    );
  }

  /**
   * Days off worked in [from, until]: the monthly report's "holiday worked"
   * days, which it counts in Present Days (owner decision, 25 Nov 2026: the
   * tab counts them too). Same rule as the report: the person punched in or
   * started a work session, on a day stored as HOLIDAY or WEEKLY_OFF (reviewed
   * or not), or with no record of any kind on a company non-working day;
   * listed by the report that month and inside their employment; today only
   * once its stored off record is settled. Null when any month's company
   * calendar cannot be read. Reads only.
   */
  private async workedOffDays(
    where: DashboardWhere,
    from: string,
    until: string,
    context: CountingContext,
  ): Promise<Array<{ userId: string; businessDate: string }> | null> {
    const today = context.today;
    const last = until < today ? until : today;
    if (last < from) return [];
    if (context.working == null) return null;
    const working = context.working;
    const span = daysBetween(from, last);
    // A day off with no record counts only before today (today with no record is not settled).
    const calendarOff = new Set(span.filter((d) => !working.has(d) && d < today));
    const storedOff = (await this.prisma.dailyAttendance.findMany({
      where: { ...where.rows, date: { gte: dateOnly(from), lte: dateOnly(last) }, status: { in: [...OFF_STATUSES] as any } },
      select: { userId: true, date: true, evaluationState: true, calculationReason: true },
    })) as Array<{ userId: string; date: Date; evaluationState: string | null; calculationReason: string | null }>;
    // Stored day off -> whether it counts: always before today; today only once settled.
    const offRecord = new Map<string, boolean>();
    for (const r of storedOff) {
      const date = businessDateOf(r.date);
      const settled = date < today || (r.evaluationState !== NEEDS_REVIEW_STATE && r.calculationReason !== 'WORKDAY_IN_PROGRESS');
      offRecord.set(`${r.userId}|${date}`, settled);
    }
    const dates = [...new Set([...calendarOff, ...storedOff.map((r) => businessDateOf(r.date))])].sort();
    if (!dates.length) return [];
    const onDates = dates.map(dateOnly);
    const [punches, sessions] = await Promise.all([
      this.prisma.attendancePunchEvidence.findMany({
        where: { ...where.rows, businessDate: { in: onDates }, type: 'PUNCH_IN' as any },
        select: { userId: true, businessDate: true },
      }),
      this.prisma.workSession.findMany({
        where: { ...where.rows, date: { in: onDates }, startWorkAt: { not: null } },
        select: { userId: true, date: true },
      }),
    ]);
    const worked = new Map<string, { userId: string; businessDate: string }>();
    for (const p of punches) worked.set(`${p.userId}|${businessDateOf(p.businessDate)}`, { userId: p.userId, businessDate: businessDateOf(p.businessDate) });
    for (const s of sessions) worked.set(`${s.userId}|${businessDateOf(s.date)}`, { userId: s.userId, businessDate: businessDateOf(s.date) });
    if (!worked.size) return [];
    const userIds = [...new Set([...worked.values()].map((w) => w.userId))];
    // A working-day record on a calendar day off makes it a working day (its stored record counts instead).
    const anyRecord = calendarOff.size
      ? await this.prisma.dailyAttendance.findMany({
          where: { userId: { in: userIds }, date: { in: [...calendarOff].map(dateOnly) } },
          select: { userId: true, date: true },
        })
      : [];
    const recorded = new Set(anyRecord.map((r) => `${r.userId}|${businessDateOf(r.date)}`));
    return [...worked.entries()]
      .filter(([key, w]) => {
        const stored = offRecord.get(key);
        const isOff = stored != null ? stored : calendarOff.has(w.businessDate) && !recorded.has(key);
        if (!isOff) return false;
        const person = context.people.get(w.userId);
        return !!person && listedIn(person, w.businessDate.slice(0, 7)) && employedOn(person, w.businessDate);
      })
      .map(([, w]) => w)
      .sort((a, b) => a.businessDate.localeCompare(b.businessDate) || a.userId.localeCompare(b.userId));
  }

  private weekDays(monday: string): string[] {
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  }

  /** 'HH:mm' in company time. */
  private clock(at: Date): string {
    return formatInTimeZone(at, this.tva.companyTimezone(), 'HH:mm');
  }
}
