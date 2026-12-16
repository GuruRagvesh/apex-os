import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { formatInTimeZone } from 'date-fns-tz';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { businessDateOf, dateOnly } from '../../insights/insights-period';
import { TRACKED_WORK_LOGS } from '../work-analytics.definitions';
import type { WorkScope } from '../work-access.service';
import { WorkAccessService } from '../work-access.service';
import { TicketsAnalyticsService } from '../tickets/tickets-analytics.service';
import { addMonths, monthsBetween, MAX_MONTHS } from '../workday/workday-analytics.service';
import type { BuildSession } from '../workday/workday-analytics.build';
import { GAPS_PAGE_SIZE, ProductivityNumbers } from './productivity-analytics.build';
import {
  GAP_KINDS,
  type GapKind,
  type MonthKey,
  type ProductivityFilters,
  type ProductivityKpis,
  type ProductivityOptions,
  type ProductivityQuery,
  type ProductivityViewData,
} from './productivity-analytics.types';

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const TEAM_LEAD_ROLE = 'TEAM_LEAD';
const DAY_MS = 86_400_000;

/** TRACKED_WORK_LOGS as a Prisma filter, on counted tickets only (no meeting tickets, no creation requests). */
const COUNTED_TIMERS: Prisma.TicketTimeLogWhereInput = {
  ownerType: TRACKED_WORK_LOGS.ownerType,
  stage: { in: [...TRACKED_WORK_LOGS.stage.in] },
  countsAsWork: TRACKED_WORK_LOGS.countsAsWork,
  ticket: { status: { not: 'PENDING_APPROVAL' }, meeting: { is: null } },
};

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
 * Work and Productivity -> Productivity. Reads only: work_sessions,
 * break_logs, ticket_time_logs, tickets (to leave meeting tickets and creation
 * requests out), users, departments. "Approved by another person" comes from
 * TicketsAnalyticsService unchanged.
 *
 * Whose numbers: the people of the viewer's scope (WorkAccessService), never
 * the Testing department or system accounts, then the Department and Search filters.
 */
@Injectable()
export class ProductivityAnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly access: WorkAccessService,
    private readonly tickets: TicketsAnalyticsService,
  ) {}

  monthOf = (instant: Date): MonthKey => this.tva.companyBusinessDate(instant).slice(0, 7);
  dayOf = (instant: Date): string => this.tva.companyBusinessDate(instant);
  dayStart = (date: string): Date => this.tva.companyInstantAt(date, '00:00') as Date;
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
  filters(query: ProductivityQuery, options: ProductivityOptions): ProductivityFilters {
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

  private kind(v: string | undefined): GapKind | null {
    if (v === undefined || v === '' || v === 'all') return null;
    if (!(GAP_KINDS as string[]).includes(v)) throw new BadRequestException(`kind must be one of ${GAP_KINDS.join(', ')}`);
    return v as GapKind;
  }

  private page(v: string | number | undefined): number {
    if (v === undefined || v === '') return 1;
    const n = typeof v === 'number' ? v : /^\d{1,4}$/.test(v) ? Number(v) : NaN;
    if (!Number.isInteger(n) || n < 1) throw new BadRequestException('page must be a whole number from 1');
    return n;
  }

  async options(scope: WorkScope): Promise<ProductivityOptions> {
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

  async view(scope: WorkScope, view: string, query: ProductivityQuery): Promise<{ filters: ProductivityFilters; options: ProductivityOptions; data: ProductivityViewData }> {
    const options = await this.options(scope);
    const f = this.filters(query, options);
    const kind = view === 'gaps' ? this.kind(query.kind) : null;
    const page = view === 'gaps' ? this.page(query.page) : 1;
    const now = this.tva.now();
    const today = this.tva.companyBusinessDate(now);
    const months = monthsBetween(f.from, f.to);
    const lastSix = monthsBetween(addMonths(f.to, -5), f.to);
    const firstMonth = months[0] < lastSix[0] ? months[0] : lastSix[0];
    const windowStart = this.dayStart(`${firstMonth}-01`);
    const windowEnd = this.dayStart(`${addMonths(f.to, 1)}-01`);

    const peopleWhere: Prisma.UserWhereInput = {
      AND: [this.access.userWhere(scope), ...(f.departmentId ? [{ departmentId: f.departmentId }] : [])],
    };
    const scopePeople = await this.prisma.user.findMany({
      where: peopleWhere,
      select: { id: true, name: true, isActive: true, department: { select: { name: true } }, role: { select: { name: true } } },
    });
    const needle = f.q?.toLowerCase() ?? null;
    const named = needle ? scopePeople.filter((p) => p.name.toLowerCase().includes(needle)) : scopePeople;
    const people = named.map((p) => ({ id: p.id, name: p.name, department: p.department?.name ?? null, isTeamLead: p.role?.name === TEAM_LEAD_ROLE, isActive: p.isActive }));
    const ids = people.map((p) => p.id);

    // Workdays dated in the window, and the day before it (a workday that runs past midnight into the window).
    const [sessionRows, timerRows] = ids.length
      ? await Promise.all([
          this.prisma.workSession.findMany({
            where: { userId: { in: ids }, date: { gte: dateOnly(businessDateOf(new Date(windowStart.getTime() - DAY_MS))), lt: dateOnly(`${addMonths(f.to, 1)}-01`) } },
            select: SESSION_SELECT,
          }),
          this.prisma.ticketTimeLog.findMany({
            where: { AND: [COUNTED_TIMERS, { userId: { in: ids } }, { startedAt: { lt: windowEnd } }, { OR: [{ endedAt: null }, { endedAt: { gt: windowStart } }] }] },
            select: { userId: true, startedAt: true, endedAt: true },
          }),
        ])
      : [[], []];
    const sessions: BuildSession[] = sessionRows.map((s) => ({ ...s, date: businessDateOf(s.date) }));

    const numbers = new ProductivityNumbers({
      now,
      today,
      months,
      lastSix,
      currentMonth: options.currentMonth,
      minuteOfDay: this.minuteOfDay,
      dayOf: this.dayOf,
      dayStart: this.dayStart,
      people,
      sessions,
      timers: timerRows,
    });
    const kpis = numbers.kpis(await this.approvedByAnother(scope, f));

    let data: ProductivityViewData;
    if (view === 'coverage') data = { view, kpis, charts: { months: numbers.months(), departments: numbers.departments() } };
    else if (view === 'gaps') {
      const all = numbers.gaps().filter((g) => kind === null || g.kind === kind);
      data = {
        view,
        kpis,
        counts: numbers.gapCounts(),
        kind,
        page,
        pageSize: GAPS_PAGE_SIZE,
        total: all.length,
        rows: all.slice((page - 1) * GAPS_PAGE_SIZE, page * GAPS_PAGE_SIZE),
      };
    } else {
      const rows = numbers.people();
      data = {
        view: 'people',
        kpis,
        rows,
        totals: { everyone: ProductivityNumbers.totalsOf(rows), needsAttention: ProductivityNumbers.totalsOf(rows.filter((r) => r.reasons.length)) },
      };
    }
    return { filters: f, options, data };
  }

  /** The Tickets page's own approval count for the same scope and filters (TicketsAnalyticsService.approvalCounts), never counted again. */
  private async approvedByAnother(scope: WorkScope, f: ProductivityFilters): Promise<ProductivityKpis['approvedByAnother']> {
    const { approvals, selfApproved } = await this.tickets.approvalCounts(scope, { from: f.from, to: f.to, departmentId: f.departmentId ?? undefined, q: f.q ?? undefined });
    const byAnother = approvals - selfApproved;
    return {
      state: approvals > 0 ? 'available' : 'unavailable',
      rate: { value: approvals > 0 ? (byAnother / approvals) * 100 : null, numerator: byAnother, denominator: approvals },
    };
  }
}
