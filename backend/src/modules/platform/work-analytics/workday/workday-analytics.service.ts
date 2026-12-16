import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { formatInTimeZone } from 'date-fns-tz';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { businessDateOf, dateOnly } from '../../insights/insights-period';
import type { WorkScope } from '../work-access.service';
import { WorkAccessService } from '../work-access.service';
import { WorkdayNumbers, type BuildSession } from './workday-analytics.build';
import { NEEDS_REVIEW_WORK_MINUTES } from '../work-analytics.definitions';
import type { MonthKey, WorkdayFilters, WorkdayOptions, WorkdayQuery, WorkdayViewData } from './workday-analytics.types';

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
/** Longest range the date picker may ask for. */
export const MAX_MONTHS = 36;
const TEAM_LEAD_ROLE = 'TEAM_LEAD';

export function addMonths(month: MonthKey, n: number): MonthKey {
  const [y, m] = month.split('-').map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}

export function monthsBetween(from: MonthKey, to: MonthKey): MonthKey[] {
  const out: MonthKey[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}

const SESSION_SELECT = {
  id: true,
  userId: true,
  date: true,
  status: true,
  startWorkAt: true,
  logoutAt: true,
  autoClosed: true,
  closureReason: true,
  totalWorkMinutes: true,
  totalBreakMinutes: true,
  createdAt: true,
  breakLogs: { select: { breakType: true, source: true, startAt: true, endAt: true, durationMinutes: true, estimatedMinutes: true } },
} as const;

/**
 * Work and Productivity -> Workday. Reads only: work_sessions, break_logs,
 * users, departments. Attendance is not read (Team compares the two).
 *
 * Whose numbers: the people of the viewer's scope (WorkAccessService), never
 * the Testing department or system accounts, then the Department and Search
 * filters. A workday belongs to the person on the session and to its company
 * date (WorkSession.date).
 */
@Injectable()
export class WorkdayAnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly access: WorkAccessService,
  ) {}

  monthOf = (instant: Date): MonthKey => this.tva.companyBusinessDate(instant).slice(0, 7);

  minuteOfDay = (instant: Date): number => {
    const [h, m] = formatInTimeZone(instant, this.tva.companyTimezone(), 'HH:mm').split(':').map(Number);
    return h * 60 + m;
  };

  private financialYearStart(current: MonthKey): MonthKey {
    const start = this.tva.financialYearStartMonth();
    const [y, m] = current.split('-').map(Number);
    return `${m >= start ? y : y - 1}-${String(start).padStart(2, '0')}`;
  }

  /** Validates the query. Never widens the scope: a department outside it is refused. */
  filters(query: WorkdayQuery, options: WorkdayOptions): WorkdayFilters {
    const pick = (v: string | undefined, label: string, fallback: MonthKey) => {
      if (v === undefined || v === '') return fallback;
      if (!MONTH.test(v)) throw new BadRequestException(`${label} must be YYYY-MM`);
      return v;
    };
    const to = pick(query.to, 'to', options.currentMonth);
    const from = pick(query.from, 'from', options.financialYearStart);
    if (from > to) throw new BadRequestException('from must not be after to');
    if (to > options.currentMonth) throw new BadRequestException('to cannot be in the future');
    if (monthsBetween(from, to).length > MAX_MONTHS) throw new BadRequestException(`at most ${MAX_MONTHS} months`);
    const departmentId = query.departmentId?.trim() || null;
    if (departmentId && !options.departments.some((d) => d.id === departmentId)) throw new BadRequestException('department is not in your scope');
    const q = query.q?.trim() ? query.q.trim().slice(0, 80) : null;
    return { from, to, departmentId, q };
  }

  /** The auto-closed page asked for: a whole number from 1 (default 1). */
  page(v: string | number | undefined): number {
    if (v === undefined || v === '') return 1;
    const n = typeof v === 'number' ? v : /^\d{1,4}$/.test(v) ? Number(v) : NaN;
    if (!Number.isInteger(n) || n < 1) throw new BadRequestException('page must be a whole number from 1');
    return n;
  }

  async options(scope: WorkScope): Promise<WorkdayOptions> {
    const people = await this.prisma.user.findMany({
      where: this.access.userWhere(scope),
      select: { id: true, department: { select: { id: true, name: true } } },
    });
    const departments = new Map<string, string>();
    for (const p of people) if (p.department) departments.set(p.department.id, p.department.name);
    const first = people.length
      ? await this.prisma.workSession.findFirst({
          where: { userId: { in: people.map((p) => p.id) }, startWorkAt: { not: null } },
          orderBy: { date: 'asc' },
          select: { date: true },
        })
      : null;
    const currentMonth = this.monthOf(this.tva.now());
    return {
      departments: [...departments.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
      firstMonth: first ? businessDateOf(first.date).slice(0, 7) : null,
      currentMonth,
      financialYearStart: this.financialYearStart(currentMonth),
    };
  }

  async view(scope: WorkScope, view: string, query: WorkdayQuery): Promise<{ filters: WorkdayFilters; options: WorkdayOptions; data: WorkdayViewData }> {
    const options = await this.options(scope);
    const f = this.filters(query, options);
    const page = this.page(query.page);
    const now = this.tva.now();
    const today = this.tva.companyBusinessDate(now);
    const months = monthsBetween(f.from, f.to);
    const lastSix = monthsBetween(addMonths(f.to, -5), f.to);
    const windowFrom = dateOnly(`${months[0] < lastSix[0] ? months[0] : lastSix[0]}-01`);
    const windowTo = dateOnly(`${addMonths(f.to, 1)}-01`);

    const peopleWhere: Prisma.UserWhereInput = {
      AND: [this.access.userWhere(scope), ...(f.departmentId ? [{ departmentId: f.departmentId }] : [])],
    };
    const scopePeople = await this.prisma.user.findMany({
      where: peopleWhere,
      select: { id: true, name: true, isActive: true, department: { select: { name: true } }, role: { select: { name: true } } },
    });
    const needle = f.q?.toLowerCase() ?? null;
    const named = needle ? scopePeople.filter((p) => p.name.toLowerCase().includes(needle)) : scopePeople;
    const people = named.map((p) => ({
      id: p.id,
      name: p.name,
      department: p.department?.name ?? null,
      isTeamLead: p.role?.name === TEAM_LEAD_ROLE,
      isActive: p.isActive,
    }));
    const ids = people.map((p) => p.id);

    // Person-days to review whatever the dates: an open session, more than 16 stored hours, or an end before the start.
    const reviewDays = ids.length ? await this.reviewDays(ids) : [];
    // Every session of: the dates (and the six months of the sparkline), today, and each day to review.
    const sessionRows = ids.length
      ? await this.prisma.workSession.findMany({
          where: {
            userId: { in: ids },
            OR: [
              { date: { gte: windowFrom, lt: windowTo } },
              { date: dateOnly(today) },
              ...reviewDays.map((d) => ({ userId: d.userId, date: d.date })),
            ],
          },
          select: SESSION_SELECT,
        })
      : [];
    const sessions: BuildSession[] = sessionRows.map((s) => ({ ...s, date: businessDateOf(s.date) }));

    const numbers = new WorkdayNumbers({
      now,
      today,
      months,
      lastSix,
      currentMonth: options.currentMonth,
      minuteOfDay: this.minuteOfDay,
      people,
      sessions,
    });
    const kpis = numbers.kpis();
    let data: WorkdayViewData;
    if (view === 'overview') data = { view, kpis, charts: numbers.charts() };
    else if (view === 'attention') data = { view, kpis, needsReview: numbers.needsReview(), autoClosed: numbers.autoClosedPage(page) };
    else {
      const rows = numbers.people();
      data = { view: 'people', kpis, rows, totals: numbers.peopleTotals(rows) };
    }
    return { filters: f, options, data };
  }

  /** (person, date) of every workday that may need review: an open session, more than 16 stored hours, or a session that ends before it starts. */
  private async reviewDays(ids: string[]): Promise<Array<{ userId: string; date: Date }>> {
    const started = { userId: { in: ids }, startWorkAt: { not: null } };
    const [open, long, backwards] = await Promise.all([
      this.prisma.workSession.findMany({ where: { ...started, logoutAt: null }, select: { userId: true, date: true } }),
      this.prisma.workSession.groupBy({
        by: ['userId', 'date'],
        where: started,
        _sum: { totalWorkMinutes: true },
        having: { totalWorkMinutes: { _sum: { gt: NEEDS_REVIEW_WORK_MINUTES } } },
      }),
      this.prisma.workSession.findMany({
        where: { ...started, logoutAt: { lt: this.prisma.workSession.fields.startWorkAt } },
        select: { userId: true, date: true },
      }),
    ]);
    const days = new Map<string, { userId: string; date: Date }>();
    for (const d of [...open, ...long, ...backwards]) days.set(`${d.userId}|${businessDateOf(d.date)}`, { userId: d.userId, date: d.date });
    return [...days.values()];
  }
}
