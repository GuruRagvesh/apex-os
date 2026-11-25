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
    const [days, fixRequests, forgotPunchOut, options] = await Promise.all([
      this.loadDays(where, period.load.from, period.load.to),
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
      this.noResultDays(where, period.load.from, period.until, days),
      this.workedOffDays(where, period.kind === 'today' ? period.until : period.from, period.until),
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
   * Stored expected days only. Holiday and weekly-off rows are never "expected"
   * and nothing on the dashboard counts them, so they are not read (a year of
   * them would otherwise be loaded for nothing).
   */
  /**
   * Coverage of stored day records for a scope and span: expected person-days,
   * and how many have a record (the rest are "not evaluated", as on the
   * attendance console). Used by Leave's day-record parts. Reads only. Null
   * when the company calendar could not be read.
   */
  async coverage(scope: InsightsScope, noDepartment: boolean, from: string, to: string): Promise<Coverage | null> {
    if (to < from) return { recorded: 0, expected: 0 };
    const where = dashboardWhere(this.scopes, scope, noDepartment);
    const days = await this.loadDays(where, from, to);
    const missing = await this.noResultDays(where, from, to, days);
    if (missing == null) return null;
    const recorded = days.filter((d) => d.facts.expected).length;
    return { recorded, expected: recorded + missing.length };
  }

  private async loadDays(where: DashboardWhere, from: string, to: string): Promise<Day[]> {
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
    return rows.map((row) => ({ ...row, businessDate: businessDateOf(row.date), facts: classifyDay(row) }));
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
   * "Days with no result": company working days in [from, until], today included, on
   * which a person in scope was employed and their attendance profile
   * required attendance, yet no day record is stored. Today is included (an
   * expected person with no record yet is "not evaluated", as on the console).
   * Null when any month's company calendar cannot be read.
   *
   * `days` holds the stored expected days already read; a stored holiday or
   * weekly-off row on a company working day is looked up here, for the people
   * concerned only, so that it is not mistaken for a missing record.
   */
  private async noResultDays(
    where: DashboardWhere,
    from: string,
    until: string,
    days: Day[],
  ): Promise<Array<{ userId: string; businessDate: string }> | null> {
    // Today is included: an expected person with no record yet is "not evaluated"
    // today, as on the attendance console (owner decision, 24 Nov 2026).
    const today = this.tva.companyToday();
    const last = until < today ? until : today;
    if (last < from) return [];
    const months = [...new Set(daysBetween(from, last).map((d) => d.slice(0, 7)))];
    const calendars = await Promise.all(months.map((m) => this.workingDays(m)));
    if (calendars.some((c) => c == null)) return null;
    const dates = (calendars as string[][]).flat().filter((d) => d >= from && d <= last).sort();
    if (!dates.length) return [];
    const people = await this.requiredPeople(where, dates[0], dates[dates.length - 1]);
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
        .filter((date) => this.applies(person, date) && !seen.has(`${person.id}|${date}`))
        .map((businessDate) => ({ userId: person.id, businessDate })),
    );
  }

  /**
   * Days off worked in [from, until]: the monthly report's "holiday worked"
   * days, which it counts in Present Days (owner decision, 25 Nov 2026: the
   * tab counts them too). Same rule as the report: the person punched in or
   * started a work session, on a day stored as HOLIDAY or WEEKLY_OFF (reviewed
   * or not), or with no record of any kind on a company non-working day;
   * inside their employment; today only once its stored off record is settled.
   * Null when any month's company calendar cannot be read. Reads only.
   */
  private async workedOffDays(
    where: DashboardWhere,
    from: string,
    until: string,
  ): Promise<Array<{ userId: string; businessDate: string }> | null> {
    const today = this.tva.companyToday();
    const last = until < today ? until : today;
    if (last < from) return [];
    const span = daysBetween(from, last);
    const months = [...new Set(span.map((d) => d.slice(0, 7)))];
    const calendars = await Promise.all(months.map((m) => this.workingDays(m)));
    if (calendars.some((c) => c == null)) return null;
    const working = new Set((calendars as string[][]).flat());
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
    const [anyRecord, users] = await Promise.all([
      // A working-day record on a calendar day off makes it a working day (its stored record counts instead).
      calendarOff.size
        ? this.prisma.dailyAttendance.findMany({
            where: { userId: { in: userIds }, date: { in: [...calendarOff].map(dateOnly) } },
            select: { userId: true, date: true },
          })
        : Promise.resolve([] as Array<{ userId: string; date: Date }>),
      this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, joiningDate: true, lastWorkingDate: true } }),
    ]);
    const recorded = new Set(anyRecord.map((r) => `${r.userId}|${businessDateOf(r.date)}`));
    const employment = new Map(
      (users as Array<{ id: string; joiningDate: Date | null; lastWorkingDate: Date | null }>).map((u) => [u.id, u]),
    );
    return [...worked.entries()]
      .filter(([key, w]) => {
        const stored = offRecord.get(key);
        const isOff = stored != null ? stored : calendarOff.has(w.businessDate) && !recorded.has(key);
        if (!isOff) return false;
        const e = employment.get(w.userId);
        if (e?.joiningDate && this.tva.companyBusinessDate(e.joiningDate) > w.businessDate) return false;
        if (e?.lastWorkingDate && this.tva.companyBusinessDate(e.lastWorkingDate) < w.businessDate) return false;
        return true;
      })
      .map(([, w]) => w)
      .sort((a, b) => a.businessDate.localeCompare(b.businessDate) || a.userId.localeCompare(b.userId));
  }

  private async requiredPeople(where: DashboardWhere, from: string, to: string) {
    const start = this.tva.companyInstantAt(from, '00:00') as Date;
    const end = this.tva.companyInstantAt(addDays(to, 1), '00:00') as Date;
    const users = await this.prisma.user.findMany({
      where: {
        ...where.users,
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

  private weekDays(monday: string): string[] {
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  }

  /** 'HH:mm' in company time. */
  private clock(at: Date): string {
    return formatInTimeZone(at, this.tva.companyTimezone(), 'HH:mm');
  }
}
