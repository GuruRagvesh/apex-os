import { BadRequestException, ForbiddenException, Injectable, Optional } from '@nestjs/common';
import { formatInTimeZone } from 'date-fns-tz';
import * as ExcelJS from 'exceljs';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../../../common/services/operational-hierarchy-scope.service';
import { OPEN_FIX_REQUEST_STATUSES } from '../../insights/attendance/attendance.definitions';
import { addDays, assertBusinessDate, businessDateOf, dateOnly } from '../../insights/insights-period';
import { MonthlyAttendanceReportService } from '../../attendance/console/export/monthly-attendance-report.service';
import { dayPunchPhotos } from '../../attendance/punch/day-punch-photos';
import { PunchPhotoStorage } from '../../attendance/punch/punch-photo.storage';
import { AttendanceConsoleService } from '../../attendance/console/attendance-console.service';
import { AttendanceProcessingService } from '../../attendance/processing/attendance-processing.service';
import { HrAccessService } from '../hr-access.service';
import { HrScopeService, type HrScope } from '../hr-scope.service';
import { addMonths, monthEnd, monthsFromTo } from '../people/hr-people.compute';
import { ANALYTICS_MAX_MONTHS, MAX_MONTHS, REPORT_MONTHS_AT_ONCE } from './hr-attendance.constants';
import {
  computeAttendanceTab,
  computeDailyRegister,
  computeMonthlyRegister,
  monthlyPopulation,
  shiftLabel,
  computeRequests,
  DAILY_EXPORT_HEADER,
  dailyExportRows,
  listedOnDay,
  safeCell,
  type AttDay,
  type AttExit,
  type AttPerson,
  type AttShift,
  type CorrectionInput,
  type Filters,
  type LeaveInput,
} from './hr-attendance.compute';
import type { AttendanceFilterDto, AttendanceQueryDto, DailyQueryDto, MonthlyExportQueryDto, MonthlyQueryDto, RequestsQueryDto } from './hr-attendance.dto';
import { EMPLOYMENT_BUCKETS } from '../people/hr-people.dto';
import type { EmploymentBucket } from '../people/hr-people.types';
import type { AttendanceTabData, DailyRegisterData, MonthlyRegisterData, RequestsData } from './hr-attendance.types';
import { employedFrom } from '../../../../common/utils/employed-from';

type Scope = Exclude<HrScope, { kind: 'NONE' }>;

const PERSON_SELECT = {
  id: true,
  name: true,
  employeeId: true,
  isActive: true,
  employmentType: true,
  gender: true,
  dateOfBirth: true,
  joiningDate: true,
  internshipStartedOn: true,
  lastWorkingDate: true,
  employmentState: true,
  scheduledActivationOn: true,
  role: { select: { name: true } },
  department: { select: { id: true, name: true } },
  employmentPeriods: { select: { startDate: true, endDate: true, probationStatus: true } },
} as const;

/** Stored-row fields read from daily_attendance. Nothing else. */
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
  shiftPolicyId: true,
} as const;

const CORRECTION_SELECT = {
  id: true,
  userId: true,
  date: true,
  requestType: true,
  status: true,
  reason: true,
  createdAt: true,
  decidedAt: true,
  hrDecisionAt: true,
  managerDecisionAt: true,
  decidedById: true,
  originalPunchIn: true,
  originalPunchOut: true,
  requestedPunchIn: true,
  requestedPunchOut: true,
  policyCorrectionType: true,
} as const;

const LEAVE_SELECT = {
  id: true,
  userId: true,
  type: true,
  status: true,
  reason: true,
  startDate: true,
  endDate: true,
  isHalfDay: true,
  paidDays: true,
  unpaidDays: true,
  createdAt: true,
  approvedAt: true,
  approvedBy: true,
  rejectedAt: true,
  rejectedBy: true,
  // Who the waiting request is with now (owner, 14 Dec 2026: Team Lead → Manager → HR).
  approvalStage: true,
  routingSnapshot: { select: { resolvedApproverId: true, tier: true } },
} as const;

/** Who a waiting leave request is with: 'HR', or the step and the person ("Team Lead · Asha"). Null for older requests without a route. */
export function waitingFor(l: { approvalStage?: string | null; routingSnapshot?: { resolvedApproverId: string | null; tier: string } | null }, names: Map<string, string>): string | null {
  if (l.approvalStage === 'HR_REVIEW') return 'HR';
  const snap = l.routingSnapshot;
  if (!snap) return null;
  const step = snap.tier === 'EMPLOYEE_TL' || snap.tier === 'DEPT_TL' ? 'Team Lead' : snap.tier === 'HR' ? 'HR' : snap.tier === 'ADMIN' ? 'Admin' : 'Manager';
  const who = snap.resolvedApproverId ? names.get(snap.resolvedApproverId) : null;
  return who ? `${step} · ${who}` : step;
}

/** Requests older than this many days are only listed while still waiting. */
const REQUEST_HISTORY_DAYS = 365;

/**
 * HR Management -> Attendance. Reads only, through the HR scope (PR 1): the
 * switch must be on (404 otherwise), employees and interns get 403, managers
 * and team leads see their team, HR and admins the company. Every filter and
 * every number is worked out here. Approve and reject are NOT here: the page
 * calls the existing decision endpoints, unchanged.
 */
@Injectable()
export class HrAttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly access: HrAccessService,
    private readonly scopes: HrScopeService,
    private readonly hierarchy: OperationalHierarchyScopeService,
    private readonly monthlyReport: MonthlyAttendanceReportService,
    // Optional so tests can leave it out; "Setup incomplete" then reads "not worked out yet".
    @Optional() private readonly processing?: AttendanceProcessingService,
    // Paid leave left per person (the same balance the employee's Leave page shows). Optional for tests.
    @Optional() private readonly consoleService?: AttendanceConsoleService,
    @Optional() private readonly punchPhotoStorage?: PunchPhotoStorage,
  ) {}

  async analytics(viewer: any, query: AttendanceQueryDto = {}): Promise<AttendanceTabData> {
    const scope = await this.access.assertTab(viewer, 'attendance');
    const today = this.tva.companyToday();
    const thisMonth = today.slice(0, 7);
    // Default: this financial year, never longer than ANALYTICS_MAX_MONTHS.
    const fyStart = this.tva.financialYearBounds().start.toISOString().slice(0, 7);
    const fromMonth = query.from ?? (fyStart < addMonths(query.to ?? thisMonth, -(ANALYTICS_MAX_MONTHS - 1)) ? addMonths(query.to ?? thisMonth, -(ANALYTICS_MAX_MONTHS - 1)) : fyStart);
    const toMonth = query.to ?? thisMonth;
    if (toMonth > thisMonth) throw new BadRequestException('to cannot be after this month');
    if (fromMonth > toMonth) throw new BadRequestException('from must be on or before to');
    if (fromMonth < addMonths(toMonth, -(ANALYTICS_MAX_MONTHS - 1))) throw new BadRequestException(`the range can be at most ${ANALYTICS_MAX_MONTHS} months`);
    const from = `${fromMonth}-01`;
    const until = monthEnd(toMonth) < today ? monthEnd(toMonth) : today;
    // Days final this month always reads this month, whatever the range.
    const loadFrom = from < `${thisMonth}-01` ? from : `${thisMonth}-01`;
    const loadTo = until > today ? until : today;

    const where = this.scopes.userWhere(scope);
    const [people, exits, { days }, rangeCorrections, corrections, leaves, closes] = await Promise.all([
      this.people(where),
      this.exits(where),
      this.days(where, loadFrom, loadTo),
      this.prisma.attendanceRegularization.findMany({
        where: { user: where, date: { gte: dateOnly(from), lte: dateOnly(until) } },
        select: { userId: true, date: true, requestType: true },
      }),
      this.prisma.attendanceRegularization.findMany({
        where: {
          user: where,
          OR: [
            { status: { in: [...OPEN_FIX_REQUEST_STATUSES] as any } },
            { decidedAt: { gte: dateOnly(addDays(from, -1)) } },
            { hrDecisionAt: { gte: dateOnly(addDays(from, -1)) } },
          ],
        },
        select: CORRECTION_SELECT,
      }),
      this.prisma.leaveRequest.findMany({
        where: {
          user: where,
          OR: [{ status: 'PENDING' }, { approvedAt: { gte: dateOnly(addDays(from, -1)) } }, { rejectedAt: { gte: dateOnly(addDays(from, -1)) } }],
        },
        select: LEAVE_SELECT,
      }),
      this.prisma.attendanceMonthClose.findMany({
        where: { month: { in: monthsFromTo(fromMonth, toMonth) } },
        select: { month: true, status: true },
      }),
    ]);
    const names = await this.names([...corrections.map((c: any) => c.decidedById), ...leaves.map((l: any) => l.approvedBy ?? l.rejectedBy)]);
    const reportDays = await this.reportDays(
      monthsFromTo(loadFrom.slice(0, 7), loadTo.slice(0, 7)),
      people.map((p: any) => p.id),
      scope.kind,
    );

    return computeAttendanceTab({
      scope: scope.kind,
      today,
      fyStartMonth: this.tva.financialYearStartMonth(),
      fromMonth,
      toMonth,
      filters: this.filters(query),
      people,
      exits,
      days,
      reportDays,
      rangeCorrections: rangeCorrections.map((c: any) => ({ userId: c.userId, date: businessDateOf(c.date), requestType: c.requestType })),
      corrections: corrections.map((c: any) => this.correction(c, names)),
      leaves: leaves.map((l: any) => this.leave(l, names)),
      monthClose: new Map(closes.map((c: any) => [c.month, c.status])),
      dateOf: (at) => this.dateOf(at),
      generatedAt: this.tva.now().toISOString(),
    });
  }

  /**
   * The monthly attendance report's daily rows for the people in scope, one
   * report per month (owner decision of 7 Dec 2026: the tiles and trend use
   * the report's day rules). A few months at a time to keep the load bounded.
   */
  private async reportDays(months: string[], userIds: string[], scope: 'COMPANY' | 'TEAM') {
    const rows: Array<{ userId: string; businessDate: string; values: Record<string, string | number | null> }> = [];
    if (userIds.length === 0) return rows;
    for (let i = 0; i < months.length; i += REPORT_MONTHS_AT_ONCE) {
      const reports = await Promise.all(
        months.slice(i, i + REPORT_MONTHS_AT_ONCE).map((m) => this.monthlyReport.buildForPopulation(m, userIds, scope)),
      );
      for (const r of reports) for (const d of r.dailyRows) rows.push({ userId: d.userId, businessDate: d.businessDate, values: d.values });
    }
    return rows;
  }

  async daily(viewer: any, query: DailyQueryDto = {}): Promise<DailyRegisterData> {
    const scope = await this.access.assertTab(viewer, 'attendance');
    return this.dailyFor(scope, query, query.left === 'true' ? 'left' : 'active');
  }

  /**
   * One person's day, opened from the daily register: the Attendance Console's day
   * detail with the punch-in and punch-out photos. Exactly the people this viewer's
   * register covers, so whoever sees the row can open the evidence and nobody else.
   */
  async personDay(viewer: any, userId: string, businessDate: string) {
    const scope = await this.access.assertTab(viewer, 'attendance');
    const date = assertBusinessDate(businessDate);
    const person = await this.prisma.user.findFirst({ where: { AND: [this.scopes.userWhere(scope), { id: userId }] }, select: { id: true } });
    if (!person) throw new ForbiddenException('You do not have permission to view this employee.');
    if (!this.consoleService) throw new Error('AttendanceConsoleService is not available');
    const [day, photos] = await Promise.all([
      this.consoleService.dayDetailOf(person.id, date, scope.kind === 'COMPANY'),
      dayPunchPhotos(this.prisma, this.punchPhotoStorage, person.id, dateOnly(date)),
    ]);
    return { ...day, photos };
  }

  /** The day's register as Excel. HR and admins only, like the People CSV. */
  async dailyXlsx(viewer: any, query: DailyQueryDto = {}): Promise<{ filename: string; buffer: Buffer }> {
    const scope = await this.access.assertTab(viewer, 'attendance');
    if (scope.kind !== 'COMPANY') throw new ForbiddenException('The daily register download is for HR and admins.');
    const data = await this.dailyFor(scope, query);
    const book = new ExcelJS.Workbook();
    book.creator = 'Apex OS';
    const sheet = book.addWorksheet('Daily register');
    sheet.addRow([safeCell(`Daily register · ${data.date}${data.live ? ' · live at download time' : ''}`)]);
    sheet.addRow([]);
    sheet.addRow(DAILY_EXPORT_HEADER).font = { bold: true };
    for (const row of dailyExportRows(data)) sheet.addRow(row);
    sheet.addRow([]);
    sheet.addRow([safeCell(`${data.rows.length} people with a record · ${data.notRecorded} with no record for this day`)]);
    sheet.columns.forEach((c, i) => (c.width = [24, 14, 22, 14, 18, 10, 10, 10, 34, 10, 36][i] ?? 14));
    const buffer = Buffer.from(await book.xlsx.writeBuffer());
    return { filename: `daily-register-${data.date}.xlsx`, buffer };
  }

  private monthOf(query: MonthlyQueryDto, today: string): string {
    const month = query.month ?? today.slice(0, 7);
    if (month > today.slice(0, 7)) throw new BadRequestException('month cannot be after this month');
    if (month < addMonths(today.slice(0, 7), -(MAX_MONTHS - 1))) throw new BadRequestException('month is too far back');
    return month;
  }

  /**
   * The monthly report file for exactly the people the monthly register lists
   * (HR scope and filters), owner decision of 7 Dec 2026. Same workbook / CSV
   * package as the Attendance Console download; the Console endpoint is unchanged.
   */
  async monthlyExport(viewer: any, query: MonthlyExportQueryDto = {}) {
    const scope = await this.access.assertTab(viewer, 'attendance');
    const today = this.tva.companyToday();
    const month = this.monthOf(query, today);
    const where = this.scopes.userWhere(scope);
    const [people, exits, { days }] = await Promise.all([this.people(where), this.exits(where), this.days(where, `${month}-01`, monthEnd(month))]);
    const population = monthlyPopulation({ month, today, people, exits, days, filters: this.filters(query) });
    return this.monthlyReport.exportForPopulation(viewer, month, population, scope.kind, query.format ?? 'xlsx');
  }

  /** Everyone the viewer may export, for the Person filter: with department and today's employment type. */
  async exportPeople(viewer: any) {
    const scope = await this.access.assertTab(viewer, 'attendance');
    const today = this.tva.companyToday();
    const where = this.scopes.userWhere(scope);
    const [people, exits] = await Promise.all([this.people(where), this.exits(where)]);
    const typeOf = new Map<string, EmploymentBucket>();
    for (const type of EMPLOYMENT_BUCKETS) {
      for (const id of monthlyPopulation({ month: today.slice(0, 7), today, people, exits, filters: { departmentId: null, type, search: null } })) typeOf.set(id, type);
    }
    return {
      scope: scope.kind,
      people: people
        .map((p) => ({ id: p.id, name: p.name, employeeId: p.employeeCode, departmentId: p.department?.id ?? 'none', type: typeOf.get(p.id) ?? null, left: !p.isActive }))
        .sort((a, b) => Number(a.left) - Number(b.left) || a.name.localeCompare(b.name)),
    };
  }

  /**
   * The monthly report's day rows for the months given and exactly the people in scope who pass the filters,
   * each with its shift and every session, as the daily register shows them.
   */
  async exportDays(viewer: any, months: string[], query: { departmentId?: string; type?: EmploymentBucket; people?: string[] }) {
    const scope = await this.access.assertTab(viewer, 'attendance');
    const today = this.tva.companyToday();
    const where = this.scopes.userWhere(scope);
    const [from, to] = [`${months[0]}-01`, monthEnd(months[months.length - 1])];
    const [people, exits, { days, shifts, shiftOn }] = await Promise.all([this.people(where), this.exits(where), this.days(where, from, to)]);
    const only = query.people ? new Set(query.people) : null;
    const rows: Awaited<ReturnType<typeof this.reportDays>> = [];
    for (const month of months) {
      this.monthOf({ month }, today);
      const ids = monthlyPopulation({ month, today, people, exits, days, filters: this.filters(query) }).filter((id) => !only || only.has(id));
      rows.push(...(await this.reportDays([month], ids, scope.kind)));
    }
    const ids = [...new Set(rows.map((r) => r.userId))];
    if (!ids.length) return [];
    const sessions = await this.prisma.workSession.findMany({
      where: { userId: { in: ids }, date: { gte: dateOnly(from), lte: dateOnly(to) } },
      select: { userId: true, date: true, loginAt: true, startWorkAt: true, logoutAt: true },
    });
    const shiftById = new Map(shifts.map((s) => [s.id, s]));
    const byDay = new Map<string, Array<{ start: Date; end: Date | null }>>();
    for (const s of sessions as any[]) {
      const start = s.startWorkAt ?? s.loginAt;
      if (!start) continue;
      const key = `${s.userId}|${businessDateOf(s.date)}`;
      byDay.set(key, [...(byDay.get(key) ?? []), { start, end: s.logoutAt }]);
    }
    return rows.map((r) => ({
      ...r,
      shift: shiftLabel(shiftById.get(shiftOn(r.userId, r.businessDate) ?? '')),
      sessions: (byDay.get(`${r.userId}|${r.businessDate}`) ?? [])
        .sort((a, b) => a.start.getTime() - b.start.getTime())
        .map((s) => ({ start: this.clock(s.start), end: s.end ? this.clock(s.end) : null })),
    }));
  }

  async monthly(viewer: any, query: MonthlyQueryDto = {}): Promise<MonthlyRegisterData> {
    const scope = await this.access.assertTab(viewer, 'attendance');
    const today = this.tva.companyToday();
    const month = this.monthOf(query, today);
    const where = this.scopes.userWhere(scope);
    const [people, exits, { days, shifts }, close] = await Promise.all([
      this.people(where),
      this.exits(where),
      this.days(where, `${month}-01`, monthEnd(month)),
      this.prisma.attendanceMonthClose.findUnique({ where: { month }, select: { status: true } }),
    ]);
    const filters = this.filters(query);
    // The figures are the monthly attendance report's, for exactly the people this viewer's
    // HR scope and filters list (owner decision of 7 Dec 2026: HR matches the report).
    const everyone = monthlyPopulation({ month, today, people, exits, days, filters });
    const former = new Set(people.filter((p) => !p.isActive).map((p) => p.id));
    const population = everyone.filter((id) => former.has(id) === (query.left === 'true'));
    const report = await this.monthlyReport.buildForPopulation(month, population, scope.kind);
    const register = computeMonthlyRegister({
      scope: scope.kind,
      month,
      today,
      filters,
      people: people.filter((p) => !p.isActive === (query.left === 'true')),
      exits,
      days,
      report,
      shifts,
      closeStatus: (close as any)?.status ?? null,
      // The download is GET /hr-analytics/attendance/monthly/export: the same file as the
      // Console's, for exactly these people.
      canDownloadReport: true,
      generatedAt: this.tva.now().toISOString(),
    });
    if (this.consoleService && register.rows.length) {
      const left = await this.consoleService.leaveBalances(register.rows.map((r) => r.personId), `${month}-01`).catch(() => null);
      if (left) for (const row of register.rows) row.leaveLeft = left.byUser.get(row.personId) ?? null;
    }
    register.leftCount = everyone.filter((id) => former.has(id)).length;
    return register;
  }

  async requests(viewer: any, query: RequestsQueryDto = {}): Promise<RequestsData> {
    const scope = await this.access.assertTab(viewer, 'attendance');
    const today = this.tva.companyToday();
    const since = dateOnly(addDays(today, -REQUEST_HISTORY_DAYS));
    const where = this.scopes.userWhere(scope);
    const [people, exits, corrections, leaves, teamIds] = await Promise.all([
      this.people(where),
      this.exits(where),
      this.prisma.attendanceRegularization.findMany({
        where: { user: where, OR: [{ status: { in: [...OPEN_FIX_REQUEST_STATUSES] as any } }, { createdAt: { gte: since } }] },
        select: CORRECTION_SELECT,
      }),
      this.prisma.leaveRequest.findMany({
        where: { user: where, status: { not: 'CANCELLED' }, OR: [{ status: 'PENDING' }, { createdAt: { gte: since } }] },
        select: LEAVE_SELECT,
      }),
      query.people === 'team' ? this.teamOf(viewer, scope) : Promise.resolve(null),
    ]);
    const names = await this.names([...corrections.map((c: any) => c.decidedById), ...leaves.map((l: any) => l.approvedBy ?? l.rejectedBy), ...leaves.map((l: any) => l.routingSnapshot?.resolvedApproverId)]);
    return computeRequests({
      scope: scope.kind,
      today,
      filters: this.filters(query),
      state: query.state ?? 'p',
      kind: query.kind ?? 'all',
      withinDays: !query.within || query.within === 'all' ? null : Number(query.within),
      teamIds,
      people,
      exits,
      corrections: corrections.map((c: any) => this.correction(c, names)),
      leaves: leaves.map((l: any) => this.leave(l, names)),
      dateOf: (at) => this.dateOf(at),
      generatedAt: this.tva.now().toISOString(),
      viewerId: viewer?.id ?? viewer?.sub ?? null,
    });
  }

  // ── reads ──────────────────────────────────────────────────────────────────

  private async dailyFor(scope: Scope, query: DailyQueryDto, show?: 'active' | 'left'): Promise<DailyRegisterData> {
    const today = this.tva.companyToday();
    const date = query.date ? assertBusinessDate(query.date) : today;
    if (date > today) throw new BadRequestException('date cannot be after today');
    const where = this.scopes.userWhere(scope);
    const previous = addDays(date, -1);
    const [people, exits, { days, shifts }, pendingCorrections, blocked] = await Promise.all([
      this.people(where),
      this.exits(where),
      this.days(where, previous, date),
      // "Corrections waiting" and "Setup incomplete": the Console card's own sources, in HR scope.
      this.prisma.attendanceRegularization.count({ where: { user: where, status: { in: [...OPEN_FIX_REQUEST_STATUSES] as any } } }),
      scope.kind === 'COMPANY' && this.processing ? this.processing.blockedFromLastRun(date) : Promise.resolve(null),
    ]);
    const ids = [...new Set(days.filter((d) => d.date === date).map((d) => d.userId))];
    const sessions = ids.length
      ? await this.prisma.workSession.findMany({
          where: { userId: { in: ids }, date: dateOnly(date) },
          select: { userId: true, loginAt: true, startWorkAt: true, logoutAt: true },
        })
      : [];
    const dayOf = new Map(days.filter((d) => d.date === date).map((d) => [d.userId, d]));
    const withSession = new Set(sessions.map((s: any) => s.userId as string));
    return computeDailyRegister({
      scope: scope.kind,
      date,
      today,
      filters: this.filters(query),
      show,
      // People employed on the day, those deactivated since included on days they worked.
      people: people.filter((p) => listedOnDay(p, date, dayOf.get(p.id), withSession.has(p.id))),
      exits,
      days: days.filter((d) => d.date === date),
      previous: days.filter((d) => d.date === previous),
      sessions: sessions.map((s: any) => ({ userId: s.userId, start: s.startWorkAt ?? s.loginAt, end: s.logoutAt })),
      shifts,
      clock: (at) => this.clock(at),
      canExport: scope.kind === 'COMPANY',
      generatedAt: this.tva.now().toISOString(),
      pendingCorrections,
      blockedIds: blocked === null ? null : blocked.map((b: any) => b.userId),
    });
  }

  private async people(where: any): Promise<AttPerson[]> {
    const rows = await this.prisma.user.findMany({ where, select: PERSON_SELECT });
    return rows.map((r: any) => ({ ...r, employeeCode: r.employeeId ?? null, role: r.role?.name ?? '', employmentState: r.employmentState ?? null }));
  }

  private async exits(where: any): Promise<AttExit[]> {
    const rows = await this.prisma.exitCase.findMany({
      where: { withdrawnAt: null, state: { not: 'WITHDRAWN' }, user: where },
      select: { userId: true, resignedOn: true, lastWorkingDay: true },
    });
    return rows.map((e: any) => ({ userId: e.userId, resignedOn: businessDateOf(e.resignedOn), lastWorkingDay: businessDateOf(e.lastWorkingDay) }));
  }

  /**
   * Daily records with their shift. The shift comes from the attendance profile
   * in force on each day, through the profile's own assignedShift relation, the
   * way the monthly attendance report reads it. The returned shifts are the ones
   * those profiles assign; each day's shiftPolicyId is set to its profile's shift.
   */
  private async days(where: any, from: string, to: string): Promise<{ days: AttDay[]; shifts: AttShift[]; shiftOn: (userId: string, date: string) => string | null }> {
    const [rows, profiles] = await Promise.all([
      this.prisma.dailyAttendance.findMany({
        where: { user: where, date: { gte: dateOnly(from), lte: dateOnly(to) } },
        select: DAY_SELECT,
      }),
      this.prisma.employeeAttendanceProfile.findMany({
        where: {
          user: where,
          effectiveFrom: { lte: this.tva.companyDayEnd(new Date(`${to}T12:00:00.000Z`)) },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: this.tva.companyDayStart(new Date(`${from}T12:00:00.000Z`)) } }],
        },
        select: { userId: true, effectiveFrom: true, effectiveTo: true, assignedShift: { select: { id: true, startTime: true, endTime: true, minimumWorkingMinutes: true } } },
      }),
    ]);
    const periods = new Map<string, Array<{ from: string; to: string | null; shiftId: string | null }>>();
    const shifts = new Map<string, AttShift>();
    for (const p of profiles as any[]) {
      if (p.assignedShift) shifts.set(p.assignedShift.id, p.assignedShift);
      const list = periods.get(p.userId) ?? [];
      list.push({ from: this.tva.companyBusinessDate(p.effectiveFrom), to: p.effectiveTo ? this.tva.companyBusinessDate(p.effectiveTo) : null, shiftId: p.assignedShift?.id ?? null });
      periods.set(p.userId, list);
    }
    // The latest profile that has started by the day and not ended before it.
    const shiftOn = (userId: string, date: string) =>
      (periods.get(userId) ?? [])
        .filter((x) => x.from <= date && (x.to === null || x.to >= date))
        .sort((a, b) => b.from.localeCompare(a.from))[0]?.shiftId ?? null;
    const days = rows.map((r: any) => {
      const date = businessDateOf(r.date);
      return { ...r, date, shiftPolicyId: shiftOn(r.userId, date), exceptionFlags: r.exceptionFlags ?? [] };
    });
    return { days, shifts: [...shifts.values()], shiftOn };
  }

  private async names(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    if (!list.length) return new Map();
    const rows = await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true } });
    return new Map(rows.map((r: any) => [r.id, r.name]));
  }

  /**
   * "My team" on the Requests view: the people the viewer leads through the
   * typed hierarchy. Team leaders: their scope. HR and admins: resolved as a
   * leader would be (explicit hierarchy only), so it is their own reports,
   * not the company.
   */
  private async teamOf(viewer: any, scope: Scope): Promise<Set<string>> {
    if (scope.kind === 'TEAM') return new Set(scope.userIds);
    const { userIds } = await this.hierarchy.visibleUserIds({ ...viewer, role: 'MANAGER', isHR: false });
    return new Set(userIds);
  }

  private filters(query: AttendanceFilterDto): Filters {
    return { departmentId: query.departmentId || null, type: query.type ?? null, search: query.search || null };
  }

  private correction(c: any, names: Map<string, string>): CorrectionInput {
    const decidedAt: Date | null = c.decidedAt ?? c.hrDecisionAt ?? c.managerDecisionAt ?? null;
    return {
      id: c.id,
      userId: c.userId,
      date: businessDateOf(c.date),
      requestType: c.requestType,
      status: c.status,
      reason: c.reason ?? '',
      raisedOn: this.dateOf(c.createdAt),
      raisedAt: c.createdAt,
      decidedAt,
      decidedBy: c.decidedById ? names.get(c.decidedById) ?? null : null,
      recordedIn: c.originalPunchIn ? this.clock(c.originalPunchIn) : null,
      recordedOut: c.originalPunchOut ? this.clock(c.originalPunchOut) : null,
      requestedIn: c.requestedPunchIn ? this.clock(c.requestedPunchIn) : null,
      requestedOut: c.requestedPunchOut ? this.clock(c.requestedPunchOut) : null,
      grantsStatus: c.policyCorrectionType === 'INCORRECT_ATTENDANCE_STATUS',
    };
  }

  private leave(l: any, names: Map<string, string>): LeaveInput {
    const by = l.approvedBy ?? l.rejectedBy ?? null;
    return {
      id: l.id,
      userId: l.userId,
      type: l.type,
      status: l.status,
      reason: l.reason ?? '',
      startDate: this.dateOf(l.startDate),
      endDate: this.dateOf(l.endDate),
      isHalfDay: Boolean(l.isHalfDay),
      paidDays: l.paidDays ?? null,
      unpaidDays: l.unpaidDays ?? null,
      raisedOn: this.dateOf(l.createdAt),
      raisedAt: l.createdAt,
      decidedAt: l.status === 'APPROVED' ? l.approvedAt ?? null : l.status === 'REJECTED' ? l.rejectedAt ?? null : null,
      decidedBy: by ? names.get(by) ?? null : null,
      waitingFor: l.status === 'PENDING' ? waitingFor(l, names) : null,
    };
  }

  private dateOf(at: Date): string {
    return formatInTimeZone(at, this.tva.companyTimezone(), 'yyyy-MM-dd');
  }

  private clock(at: Date): string {
    return formatInTimeZone(at, this.tva.companyTimezone(), 'HH:mm');
  }
}
