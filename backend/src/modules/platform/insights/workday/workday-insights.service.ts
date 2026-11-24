import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { addDays, assertBusinessDate, businessDateOf, dateOnly, daysBetween, financialYearPeriod, monthPeriod, reportingWeek } from '../insights-period';
import type { Audience, DashboardPeriodKind, DashboardSpan, InsightsEnvelope, SeriesBucket } from '../attendance/attendance-insights.types';
import { EMPTY_GROUP_LABEL, NO_DEPARTMENT_FILTER } from '../insights-shared.definitions';
import { buildWorkdayDashboard, type WorkdayDashboardInput, type WorkdayPersonDay } from './workday-dashboard';
import { LAST_DAY_LOOKBACK, TRACKED_OWNER_TYPE, trackedSecondsOf, nowStateOf, summarizeDay, type SessionRow } from './workday.definitions';
import type { NowCounts, WorkdayDashboardData } from './workday-insights.types';

/** Query of GET /insights/workday/dashboard. Every field only narrows or picks a period. */
export interface WorkdayDashboardQuery {
  period?: DashboardPeriodKind;
  date?: string;
  month?: string;
  fy?: string;
  /** A department id, or NO_DEPARTMENT_FILTER for people with no department. */
  departmentId?: string;
  personId?: string;
}

interface WorkdayDashboardPeriod {
  kind: DashboardPeriodKind;
  key: string;
  from: string;
  to: string;
  until: string;
  series: { bucket: SeriesBucket; keys: string[] };
  /** Null on Today: the hours KPIs then use the last full day, which depends on the rows. */
  hoursSpan: DashboardSpan | null;
  closedSpan: DashboardSpan;
}

const SESSION_SELECT = {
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
  user: { select: { id: true, name: true, department: { select: { id: true, name: true } } } },
  breakLogs: {
    select: { breakType: true, source: true, startAt: true, endAt: true, durationMinutes: true, estimatedMinutes: true },
  },
} as const;

type Row = SessionRow & { userId: string; date: Date; user: { id: string; name: string; department: { id: string; name: string } | null } };

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });

/**
 * Dashboard 03 (Workday). Read-only: plain Prisma reads of WorkSession and
 * its BreakLog rows. No workday service method is called (several of them
 * close or reconcile sessions while reading).
 *
 * Whose days: the scope helper's people (rowUserFilter on the session's
 * person). Team leads and managers see the people below them today; HR and
 * admins see every non-system person (narrowed by the admin's top-bar
 * department).
 */
@Injectable()
export class WorkdayInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly scopes: InsightsScopeService,
    private readonly availability: InsightsAvailabilityService,
  ) {}

  /**
   * The Night Blue dashboard: six KPIs and six charts for one period. Team
   * leads and above only (employees are refused). The
   * Department and Person filters narrow the reader's scope, never widen it.
   */
  async dashboard(viewer: any, query: WorkdayDashboardQuery = {}): Promise<InsightsEnvelope<WorkdayDashboardData>> {
    const base = this.scopes.assertTeamOrCompany(await this.scopes.resolve(viewer));
    const noDepartment = query.departmentId === NO_DEPARTMENT_FILTER;
    const scope = this.scopes.narrow(base, { departmentId: noDepartment ? null : query.departmentId, personId: query.personId });
    // "No department" narrows further, to people whose department is empty (never wider).
    const extra: Record<string, unknown> = noDepartment ? { user: { departmentId: null } } : {};
    const period = this.dashboardPeriod(query);
    const processing = await this.availability.processing();
    const audience: Audience = {
      kind: base.audience,
      departmentId: base.audience === 'COMPANY' ? base.departmentId : null,
      currentReportsOnly: base.audience === 'TEAM',
    };
    const built = await this.buildDashboard(base, scope, extra, period);
    return {
      processing,
      audience,
      generatedAt: this.tva.now().toISOString(),
      // Workday sessions and ticket timers are raw records, not processed attendance: data is always sent.
      data: {
        ...built,
        filters: {
          ...built.filters,
          departmentId: noDepartment ? NO_DEPARTMENT_FILTER : scope.filter?.departmentId ?? null,
          personId: scope.filter?.personId ?? null,
        },
      },
    };
  }

  private dashboardPeriod(query: WorkdayDashboardQuery): WorkdayDashboardPeriod {
    const today = this.tva.companyToday();
    const kind = query.period ?? 'today';
    const pickDate = () => {
      const date = query.date ? assertBusinessDate(query.date) : today;
      if (date > today) throw new BadRequestException('date cannot be in the future');
      return date;
    };
    if (kind === 'today' || kind === 'week') {
      const date = pickDate();
      const week = reportingWeek(this.tva, date);
      const keys = daysBetween(week.from, week.to);
      if (kind === 'today') {
        return { kind, key: date, from: date, to: date, until: date, series: { bucket: 'day', keys }, hoursSpan: null, closedSpan: { from: week.from, to: date } };
      }
      const until = week.to < today ? week.to : today;
      const span = { from: week.from, to: until };
      return { kind, key: week.from, from: week.from, to: week.to, until, series: { bucket: 'day', keys }, hoursSpan: span, closedSpan: span };
    }
    if (kind === 'month') {
      const period = monthPeriod(this.tva, query.month);
      if (period.isFuture) throw new BadRequestException('month cannot be in the future');
      const until = period.isCurrent ? period.today : period.to;
      const span = { from: period.from, to: until };
      return { kind, key: period.month, from: period.from, to: period.to, until, series: { bucket: 'day', keys: period.days }, hoursSpan: span, closedSpan: span };
    }
    const period = financialYearPeriod(this.tva, query.fy);
    if (period.from > period.today) throw new BadRequestException('fy cannot be in the future');
    const span = { from: period.from, to: period.soFar };
    return { kind: 'year', key: period.label, from: period.from, to: period.to, until: period.soFar, series: { bucket: 'month', keys: period.months }, hoursSpan: span, closedSpan: span };
  }

  private async buildDashboard(
    base: InsightsScope,
    scope: InsightsScope,
    extra: Record<string, unknown>,
    period: WorkdayDashboardPeriod,
  ): Promise<Omit<WorkdayDashboardData, 'filters'> & { filters: Pick<WorkdayDashboardData['filters'], 'departments' | 'people'> }> {
    const today = this.tva.companyToday();
    const now = this.tva.now();
    const where = (more: Record<string, unknown>) => ({ AND: [this.scopes.rowUserFilter(scope), extra, more] });
    let hoursSpan = period.hoursSpan;
    if (!hoursSpan) {
      // Today: the hours KPIs use the last full day (today is still open).
      const lastDay = await this.lastFullDay(scope, period.until, today, extra);
      hoursSpan = { from: lastDay, to: lastDay };
    }
    const firstKey = period.series.keys[0];
    const loadFrom = [hoursSpan.from, period.closedSpan.from, firstKey.length === 7 ? `${firstKey}-01` : firstKey].sort()[0];
    const loadTo = period.until;
    const startInstant = this.tva.companyInstantAt(loadFrom, '00:00') as Date;
    const endInstant = this.tva.companyInstantAt(addDays(loadTo, 1), '00:00') as Date;

    const [rows, logs, options] = await Promise.all([
      this.prisma.workSession.findMany({
        where: where({ date: { gte: dateOnly(loadFrom), lte: dateOnly(loadTo) } }),
        select: SESSION_SELECT,
      }) as unknown as Promise<Row[]>,
      // Tracked: ASSIGNEE rows that count as work (ticket-ledger.service.ts:478-493), by the day the timer started.
      this.prisma.ticketTimeLog.findMany({
        where: where({ ownerType: TRACKED_OWNER_TYPE, countsAsWork: true, startedAt: { gte: startInstant, lt: endInstant } }),
        select: { userId: true, startedAt: true, endedAt: true, durationSeconds: true, countsAsWork: true },
      }),
      this.dashboardFilterOptions(base),
    ]);

    // person-day -> that person's sessions of the day
    const byPersonDay = new Map<string, { person: Row['user']; date: string; sessions: Row[] }>();
    for (const r of rows) {
      const date = businessDateOf(r.date);
      const k = `${r.userId}|${date}`;
      const entry = byPersonDay.get(k) ?? { person: r.user, date, sessions: [] };
      entry.sessions.push(r);
      byPersonDay.set(k, entry);
    }
    const nowCounts: NowCounts | null = period.until === today ? { working: 0, inMeeting: 0, onBreak: 0, away: 0, done: 0, started: 0 } : null;
    const nowKey = { WORKING: 'working', IN_MEETING: 'inMeeting', ON_BREAK: 'onBreak', AWAY: 'away', DONE: 'done' } as const;
    const days: WorkdayPersonDay[] = [];
    for (const e of byPersonDay.values()) {
      const summary = summarizeDay(e.sessions);
      if (summary) {
        days.push({
          userId: e.person.id,
          name: e.person.name,
          department: { id: e.person.department?.id ?? null, name: e.person.department?.name ?? null },
          businessDate: e.date,
          summary,
        });
      }
      const state = nowCounts && e.date === today ? nowStateOf(e.sessions) : null;
      if (nowCounts && state) {
        nowCounts[nowKey[state]] += 1;
        nowCounts.started += 1;
      }
    }

    const trackedSeconds = new Map<string, number>();
    const trackedRows: WorkdayDashboardInput['trackedRows'] = [];
    for (const l of logs) {
      const k = `${l.userId}|${this.tva.companyBusinessDate(l.startedAt)}`;
      trackedSeconds.set(k, (trackedSeconds.get(k) ?? 0) + trackedSecondsOf(l, now));
      trackedRows.push({ key: k, startedAt: l.startedAt, endedAt: l.endedAt });
    }

    const built = buildWorkdayDashboard({
      kind: period.kind,
      key: period.key,
      from: period.from,
      to: period.to,
      until: period.until,
      today,
      series: period.series,
      hoursSpan,
      closedSpan: period.closedSpan,
      days,
      trackedSeconds,
      now: nowCounts,
      trackedRows,
      at: now,
    });
    return { ...built, filters: options };
  }

  /**
   * Filter choices: active people in the reader's whole (unfiltered) scope,
   * and their departments. People with no department get the "No department"
   * choice (owner rule: empty groups are never dropped).
   */
  private async dashboardFilterOptions(base: InsightsScope): Promise<Pick<WorkdayDashboardData['filters'], 'departments' | 'people'>> {
    const users = (await this.prisma.user.findMany({
      where: { ...this.scopes.userFilter(base), isActive: true },
      select: { id: true, name: true, department: { select: { id: true, name: true } } },
    })) as Array<{ id: string; name: string; department: { id: string; name: string } | null }>;
    const departments = new Map<string, { id: string; name: string }>();
    for (const u of users) if (u.department) departments.set(u.department.id, { id: u.department.id, name: u.department.name });
    const list = [...departments.values()].sort(byName);
    if (users.some((u) => !u.department)) list.push({ id: NO_DEPARTMENT_FILTER, name: EMPTY_GROUP_LABEL.department });
    return {
      departments: list,
      people: users.map((u) => ({ id: u.id, name: u.name, departmentId: u.department?.id ?? null })).sort(byName),
    };
  }

  /**
   * The full day the "yesterday" parts use. For today: the latest earlier
   * day (up to a week back) on which anyone in view started work, so a
   * Monday shows Friday rather than an empty Sunday; yesterday when there is
   * none. For an earlier day: that day itself.
   */
  private async lastFullDay(scope: InsightsScope, date: string, today: string, extra: Record<string, unknown> = {}): Promise<string> {
    if (date !== today) return date;
    const row = await this.prisma.workSession.findFirst({
      where: {
        AND: [
          this.scopes.rowUserFilter(scope),
          extra,
          { startWorkAt: { not: null } },
          { date: { lt: dateOnly(today), gte: dateOnly(addDays(today, -LAST_DAY_LOOKBACK)) } },
        ],
      },
      orderBy: { date: 'desc' },
      select: { date: true },
    });
    return row ? businessDateOf(row.date) : addDays(today, -1);
  }
}
