import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { AttendanceConsoleService } from '../console/attendance-console.service';
import { BusinessCalendarService } from '../calendar/business-calendar.service';
import {
  dataQuality,
  departmentBreakdown,
  employeeAnalytics,
  summarise,
  timeMetrics,
  trend,
  type AnalyticsDayRow,
  type AnalyticsEmployee,
  type EmployeeAnalytics,
  type TrendGranularity,
} from './company-attendance-analytics';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Matches the console's own cap, so the two surfaces refuse the same ranges. */
const MAX_RANGE_DAYS = 62;

export interface AnalyticsFilters {
  from?: string;
  to?: string;
  employeeId?: string;
  departmentId?: string;
  managerId?: string;
  employmentCategory?: string;
  shiftId?: string;
  status?: string;
  late?: boolean;
  shortfall?: boolean;
  missingPunch?: boolean;
  needsReview?: boolean;
  granularity?: TrendGranularity;
}

/**
 * Company (or team) Attendance Analytics.
 *
 * READS STORED OUTCOMES ONLY. Every classification reported here was decided
 * by the evaluator against the policy in force on that day and written to
 * DailyAttendance. This service never calls evaluate(), which is the whole
 * reason a finalized month is safe to report from it: re-running today's
 * evaluator over a sealed month would quietly restate history, which is
 * exactly the defect the employee-facing range endpoint still carries.
 *
 * SCOPE IS THE CONSOLE'S. resolveScope() decides who may ask and about whom --
 * HR and administrators unrestricted, managers and team leads narrowed to the
 * people who actually report to them, everybody else refused. Reusing it means
 * the register, the daily console and this screen cannot drift into three
 * different ideas of authority.
 *
 * FILTERS COME IN TWO KINDS AND THEY ARE NOT INTERCHANGEABLE. Employee filters
 * (department, manager, category, shift, one employee) narrow the POPULATION,
 * and every rate is honestly recomputed over it. Day filters (late, shortfall,
 * missing punch, needs review, a status) are a FOCUS: they pick out matching
 * days and the employees who have them, but they never enter a denominator. A
 * percentage whose numerator was filtered and whose denominator was not is not
 * a smaller measurement of the same thing -- it is a wrong one.
 */
@Injectable()
export class CompanyAttendanceAnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly console: AttendanceConsoleService,
    private readonly businessCalendar: BusinessCalendarService,
  ) {}

  private assertDate(value: string, label: string) {
    if (!DATE_RE.test(value ?? '')) {
      throw new BadRequestException(`${label} must be a yyyy-MM-dd date`);
    }
  }

  async company(actor: any, filters: AnalyticsFilters = {}) {
    const today = this.tva.companyToday();
    const from = filters.from ?? `${today.slice(0, 7)}-01`;
    const to = filters.to ?? today;
    this.assertDate(from, 'from');
    this.assertDate(to, 'to');
    if (from > to) throw new BadRequestException('from must not be after to');
    if (dayCount(from, to) > MAX_RANGE_DAYS) {
      throw new BadRequestException(`Range is limited to ${MAX_RANGE_DAYS} days`);
    }

    // Authority first, before a single attendance row is read. The RULE is the
    // console's -- one resolver, so the register, the daily console and this
    // screen cannot drift -- and a refusal is a refusal, not an empty result:
    // handing an employee a zeroed analytics page would look to them like a
    // working feature reporting that nobody came to work.
    const scope = await this.console.resolveScope(actor);
    if (!scope.eligible) {
      throw new ForbiddenException(
        'Attendance analytics are available to HR, administrators, and managers or team leads with reporting employees.',
      );
    }

    const userWhere: any = { isActive: true };
    // A REQUESTED EMPLOYEE INTERSECTS THE SCOPE, IT NEVER REPLACES IT.
    //
    // Assigning userWhere.id from the filter after assigning it from the scope
    // overwrites the restriction outright, and a manager asking for any id at
    // all would have been answered for the whole company. The two must
    // intersect, so a request outside the scope resolves to an empty
    // population rather than to an unrestricted one.
    if (scope.userIds !== null) {
      userWhere.id = {
        in: filters.employeeId
          ? scope.userIds.filter((id) => id === filters.employeeId)
          : scope.userIds,
      };
    } else if (filters.employeeId) {
      userWhere.id = filters.employeeId;
    }
    if (filters.departmentId) userWhere.departmentId = filters.departmentId;

    const employees = await this.prisma.user.findMany({
      where: userWhere,
      select: {
        id: true, name: true, employeeId: true,
        joiningDate: true, lastWorkingDate: true,
        reportingManager: true, teamLeadName: true,
        department: { select: { id: true, name: true } },
      },
      orderBy: { name: 'asc' },
    });

    // Profiles carry the employment category and the assigned shift, and are
    // resolved AT THE RANGE START -- one read, not one per employee-day. A
    // category change mid-range therefore reports the category the period
    // began under, which is stated rather than hidden.
    const profiles = await this.prisma.employeeAttendanceProfile.findMany({
      where: {
        userId: { in: employees.map((e) => e.id) },
        effectiveFrom: { lte: new Date(`${to}T23:59:59.999Z`) },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date(`${from}T00:00:00.000Z`) } }],
      },
      select: {
        userId: true, category: true, attendanceRequired: true,
        assignedShiftId: true, effectiveFrom: true,
      },
      orderBy: { effectiveFrom: 'desc' },
    });
    const profileByUser = new Map<string, (typeof profiles)[number]>();
    for (const p of profiles) if (!profileByUser.has(p.userId)) profileByUser.set(p.userId, p);

    let population: AnalyticsEmployee[] = employees.map((e) => {
      const profile = profileByUser.get(e.id);
      return {
        id: e.id,
        name: e.name,
        employeeId: e.employeeId,
        departmentId: e.department?.id ?? null,
        departmentName: e.department?.name ?? null,
        managerLabel: e.reportingManager ?? e.teamLeadName ?? null,
        category: profile?.category ?? null,
        shiftId: profile?.assignedShiftId ?? null,
        joiningDate: e.joiningDate ? e.joiningDate.toISOString().slice(0, 10) : null,
        lastWorkingDate: e.lastWorkingDate ? e.lastWorkingDate.toISOString().slice(0, 10) : null,
        // No profile at all is NOT "attendance applies". It is unresolved, and
        // the data-quality section says so rather than this line guessing.
        attendanceRequired: profile ? profile.attendanceRequired : true,
      };
    });

    if (filters.employmentCategory) {
      population = population.filter((e) => e.category === filters.employmentCategory);
    }
    if (filters.shiftId) population = population.filter((e) => e.shiftId === filters.shiftId);
    if (filters.managerId) {
      const manager = await this.prisma.user.findUnique({
        where: { id: filters.managerId },
        select: { employeeId: true },
      });
      const label = manager?.employeeId ?? null;
      population = population.filter((e) => label !== null && e.managerLabel === label);
    }

    const ids = population.map((e) => e.id);

    // ── The working calendar, and what has actually elapsed ────────────────
    const months = monthsBetween(from, to);
    const classified = await Promise.all(
      months.map((m) => {
        const [y, mo] = m.split('-').map(Number);
        return this.businessCalendar.classifyMonth(y, mo);
      }),
    );
    const elapsedThrough = to < today ? to : today;
    const elapsedWorkingDates = classified
      .flatMap((c) => c.days)
      .filter((d) => d.isWorkingDay && d.businessDate >= from && d.businessDate <= elapsedThrough)
      .map((d) => d.businessDate)
      .sort();
    const calendarResolved = classified.every(
      (c) => c.sources.weeklyOffPolicy !== 'NONE' && c.sources.weeklyOffPolicy !== 'AMBIGUOUS',
    );

    // ── The stored record, and nothing else ───────────────────────────────
    const [records, pendingRegularizations, manualRecoveries, importedCorrections, closes] =
      await Promise.all([
        ids.length === 0
          ? Promise.resolve([])
          : this.prisma.dailyAttendance.findMany({
              where: {
                userId: { in: ids },
                date: {
                  gte: this.tva.companyDateOnly(new Date(`${from}T00:00:00.000Z`)),
                  lte: this.tva.companyDateOnly(new Date(`${to}T00:00:00.000Z`)),
                },
              },
            }),
        this.countRegularizations(ids, from, to, { status: { in: ['PENDING', 'MANAGER_APPROVED'] } }),
        this.countRegularizations(ids, from, to, { entrySource: 'MANUAL_RECOVERY' }),
        this.countRegularizations(ids, from, to, {
          entrySource: { in: ['BULK_IMPORT', 'HISTORICAL_IMPORT'] },
        }),
        this.prisma.attendanceMonthClose.findMany({ where: { month: { in: months } } }),
      ]);

    const days: AnalyticsDayRow[] = (records as any[]).map((r) => ({
      userId: r.userId,
      businessDate: this.tva.companyBusinessDate(r.date),
      status: r.status,
      evaluationState: r.evaluationState,
      punchInAt: r.punchInAt?.toISOString() ?? null,
      punchOutAt: r.punchOutAt?.toISOString() ?? null,
      workedMinutes: r.workedMinutes,
      breakMinutes: r.breakMinutes,
      lateMinutes: r.lateMinutes,
      leaveDeducted: r.leaveDeducted,
      lwpDeducted: r.lwpDeducted,
      exceptionFlags: r.exceptionFlags ?? [],
      locked: r.locked,
      regularized: r.lastRegularizationId !== null,
    }));

    const daysByUser = new Map<string, AnalyticsDayRow[]>();
    for (const day of days) {
      daysByUser.set(day.userId, [...(daysByUser.get(day.userId) ?? []), day]);
    }

    const minutesOfDay = (iso: string) => this.companyMinutesOfDay(new Date(iso));
    const rows: EmployeeAnalytics[] = population.map((employee) =>
      employeeAnalytics(
        employee,
        daysByUser.get(employee.id) ?? [],
        elapsedWorkingDates,
        minutesOfDay,
      ),
    );

    const eligibleDatesByUser = new Map<string, Set<string>>();
    for (const employee of population) {
      const row = rows.find((r) => r.userId === employee.id);
      if (!row || row.notApplicable || row.employmentUnresolved) continue;
      const from2 = employee.joiningDate as string;
      const to2 = employee.lastWorkingDate;
      eligibleDatesByUser.set(
        employee.id,
        new Set(elapsedWorkingDates.filter((d) => d >= from2 && (to2 === null || d <= to2))),
      );
    }

    // Day filters are a focus, never a denominator -- see the class comment.
    const matcher = this.dayMatcher(filters);
    const matchedDays = matcher ? days.filter(matcher) : null;
    const matchedByUser = new Set(matchedDays?.map((d) => d.userId) ?? []);
    const employeeRows = matchedDays ? rows.filter((r) => matchedByUser.has(r.userId)) : rows;

    const periodState = this.periodState(months, closes as any[], days);

    return {
      range: { from, to, elapsedThrough, days: dayCount(from, to) },
      periodState,
      scope: { isHr: scope.isHr, restrictedToTeam: scope.userIds !== null },
      calendar: {
        workingDaysInRange: classified.reduce((n, c) => n + c.workingDays, 0),
        elapsedWorkingDays: elapsedWorkingDates.length,
        resolved: calendarResolved,
      },
      summary: summarise(rows),
      timeMetrics: timeMetrics(
        days.filter((d) => eligibleDatesByUser.get(d.userId)?.has(d.businessDate)),
        minutesOfDay,
      ),
      dataQuality: dataQuality(
        rows,
        days,
        eligibleDatesByUser,
        { pendingRegularizations, manualRecoveries, importedCorrections },
        calendarResolved,
      ),
      trend: trend(days, eligibleDatesByUser, filters.granularity ?? 'day'),
      departments: departmentBreakdown(rows),
      employees: employeeRows,
      dayFilter: matcher
        ? { applied: true, matchedDays: matchedDays?.length ?? 0 }
        : { applied: false, matchedDays: null },
      filterOptions: {
        departments: uniqueBy(
          population.map((e) => ({ id: e.departmentId, name: e.departmentName })),
        ),
        categories: [...new Set(population.map((e) => e.category).filter(Boolean))],
      },
    };
  }

  /**
   * Whether each month in range is still open or already sealed.
   *
   * Two independent signals, reported together rather than reconciled: the
   * month close row is HR's declaration, and the locked flag on the rows is
   * what actually happened to the data. A month marked FINALIZED whose rows are
   * not locked is a real condition worth seeing, not one to average away.
   */
  private periodState(months: string[], closes: any[], days: AnalyticsDayRow[]) {
    const byMonth = new Map(closes.map((c) => [c.month, c]));
    return months.map((month) => {
      const inMonth = days.filter((d) => d.businessDate.slice(0, 7) === month);
      const locked = inMonth.filter((d) => d.locked).length;
      return {
        month,
        status: byMonth.get(month)?.status ?? 'OPEN',
        finalizedAt: byMonth.get(month)?.finalizedAt?.toISOString() ?? null,
        recordedDays: inMonth.length,
        lockedDays: locked,
        // Sealed means the data itself cannot move, whatever the close row says.
        sealed: inMonth.length > 0 && locked === inMonth.length,
      };
    });
  }

  private dayMatcher(filters: AnalyticsFilters): ((d: AnalyticsDayRow) => boolean) | null {
    const tests: Array<(d: AnalyticsDayRow) => boolean> = [];
    if (filters.status) tests.push((d) => d.status === filters.status);
    if (filters.late) tests.push((d) => d.lateMinutes > 0);
    if (filters.shortfall) tests.push((d) => d.exceptionFlags.includes('INSUFFICIENT_PRESENCE_SPAN'));
    if (filters.missingPunch) tests.push((d) => d.punchInAt === null || d.punchOutAt === null);
    if (filters.needsReview) tests.push((d) => d.evaluationState === 'NEEDS_REVIEW');
    if (tests.length === 0) return null;
    return (d) => tests.every((t) => t(d));
  }

  private countRegularizations(ids: string[], from: string, to: string, extra: any) {
    if (ids.length === 0) return Promise.resolve(0);
    return this.prisma.attendanceRegularization.count({
      where: {
        userId: { in: ids },
        date: {
          gte: this.tva.companyDateOnly(new Date(`${from}T00:00:00.000Z`)),
          lte: this.tva.companyDateOnly(new Date(`${to}T00:00:00.000Z`)),
        },
        ...extra,
      },
    });
  }

  /** Company-time minutes since midnight, matching how shift times are expressed. */
  private companyMinutesOfDay(at: Date): number {
    return this.tva.elapsedMinutes(this.tva.companyDayStart(at), at);
  }
}

function dayCount(from: string, to: string): number {
  const a = new Date(`${from}T00:00:00.000Z`).getTime();
  const b = new Date(`${to}T00:00:00.000Z`).getTime();
  return Math.floor((b - a) / 86_400_000) + 1;
}

function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const cursor = new Date(`${from.slice(0, 7)}-01T00:00:00.000Z`);
  const stop = to.slice(0, 7);
  while (true) {
    const key = cursor.toISOString().slice(0, 7);
    out.push(key);
    if (key >= stop) break;
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return out;
}

function uniqueBy(items: Array<{ id: string | null; name: string | null }>) {
  const seen = new Map<string, { id: string | null; name: string }>();
  for (const item of items) {
    const key = item.id ?? '';
    if (!seen.has(key)) seen.set(key, { id: item.id, name: item.name ?? 'No department' });
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}
