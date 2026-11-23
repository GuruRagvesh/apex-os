import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { assertBusinessDate, financialYearPeriod, monthPeriod, reportingWeek } from '../insights-period';
import { NO_DEPARTMENT_FILTER } from '../insights-shared.definitions';
import type { Audience, InsightsEnvelope } from '../attendance/attendance-insights.types';
import { OPEN_EXIT_STATES, spansOf, countsOn } from './people.definitions';
import { buildPeopleDashboard, departmentGroup, type DashboardPerson } from './people-dashboard';
import type { PeopleDashboardData, PeopleDashboardPeriodKind } from './people-insights.types';

/** Query of GET /insights/people/dashboard. Every field only narrows or picks a period. */
export interface PeopleDashboardQuery {
  period?: PeopleDashboardPeriodKind;
  date?: string;
  month?: string;
  fy?: string;
  departmentId?: string;
  personId?: string;
}

const PERSON_SELECT = {
  id: true,
  name: true,
  isActive: true,
  joiningDate: true,
  lastWorkingDate: true,
  employmentType: true,
  department: { select: { id: true, name: true } },
  employmentPeriods: { select: { startDate: true, endDate: true, probationStatus: true } },
} as const;

type PersonRow = {
  id: string;
  name: string;
  isActive: boolean;
  joiningDate: Date | null;
  lastWorkingDate: Date | null;
  employmentType: string | null;
  department: { id: string; name: string } | null;
  employmentPeriods: Array<{ startDate: Date; endDate: Date | null; probationStatus: string | null }>;
};

const byName = (a: { name: string | null }, b: { name: string | null }) =>
  (a.name ?? '￿').localeCompare(b.name ?? '￿', 'en', { sensitivity: 'base' });

/**
 * Dashboard 06 (People). Read-only: every method here only reads, straight
 * from the tables (no other service's method is called).
 *
 * Company view only (HR flag, admins): everyone who is not a system account,
 * every role, people who have left included. An admin's top-bar department
 * narrows it to that department's people today (the scope helper's
 * userFilter), so the month charts then follow today's department members
 * back through the year.
 */
@Injectable()
export class PeopleInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly scopes: InsightsScopeService,
    private readonly availability: InsightsAvailabilityService,
  ) {}

  /**
   * The Night Blue dashboard: six KPIs and six charts for one period.
   * Company view only (P13). The Department and Person filters narrow the
   * reader's scope through the scope helper, never widen it; Department
   * "No department" (NO_DEPARTMENT_FILTER) adds "department is empty" on top
   * of the scope with AND, so it keeps only people with no department inside
   * the reader's (top-bar) view.
   */
  async dashboard(viewer: any, query: PeopleDashboardQuery = {}): Promise<InsightsEnvelope<PeopleDashboardData>> {
    const base = await this.scopes.resolve(viewer);
    if (base.audience !== 'COMPANY') throw new ForbiddenException('The people dashboard is for HR and admins.');
    const noDepartment = query.departmentId === NO_DEPARTMENT_FILTER;
    const scope = this.scopes.narrow(base, { departmentId: noDepartment ? null : query.departmentId, personId: query.personId });
    const people = noDepartment ? { AND: [this.scopes.userFilter(scope), { departmentId: null }] } : this.scopes.userFilter(scope);
    const period = this.dashboardPeriod(query);
    const processing = await this.availability.processing();
    const audience: Audience = { kind: 'COMPANY', departmentId: base.departmentId, currentReportsOnly: false };
    const fyLabel = this.tva.financialYearBounds(this.tva.companyInstantAt(period.until, '12:00') as Date).financialYear.label;
    const year = financialYearPeriod(this.tva, fyLabel);
    const reachesToday = period.until === period.today;

    const [rows, exits, options] = await Promise.all([
      this.prisma.user.findMany({ where: people, select: PERSON_SELECT }) as Promise<PersonRow[]>,
      reachesToday
        ? (this.prisma.exitCase.findMany({
            where: { state: { in: [...OPEN_EXIT_STATES] }, user: people },
            select: { userId: true, state: true, lastWorkingDay: true },
          }) as Promise<Array<{ userId: string; state: string; lastWorkingDay: Date }>>)
        : Promise.resolve([]),
      this.filterOptions(base),
    ]);
    const known: DashboardPerson[] = [];
    let leftOutNoDates = 0;
    for (const person of rows) {
      const spans = spansOf(person);
      if (spans) known.push({ ...person, spans });
      else leftOutNoDates += 1;
    }
    const built = buildPeopleDashboard({
      ...period,
      year: { label: year.label, from: year.from, to: year.to, months: year.months.map((m) => monthPeriod(this.tva, m)) },
      people: known,
      leftOutNoDates,
      exits,
    });
    return {
      processing,
      audience,
      generatedAt: this.tva.now().toISOString(),
      // People counts do not depend on attendance processing: data is always sent.
      data: { ...built, filters: { departmentId: query.departmentId || null, personId: query.personId || null, ...options } },
    };
  }

  private dashboardPeriod(query: PeopleDashboardQuery): { kind: PeopleDashboardPeriodKind; key: string; from: string; to: string; until: string; today: string } {
    const today = this.tva.companyToday();
    const kind = query.period ?? 'today';
    const pickDate = () => {
      const date = query.date ? assertBusinessDate(query.date) : today;
      if (date > today) throw new BadRequestException('date cannot be in the future');
      return date;
    };
    if (kind === 'today') {
      const date = pickDate();
      return { kind, key: date, from: date, to: date, until: date, today };
    }
    if (kind === 'week') {
      const week = reportingWeek(this.tva, pickDate());
      return { kind, key: week.from, from: week.from, to: week.to, until: week.to < today ? week.to : today, today };
    }
    if (kind === 'month') {
      const month = monthPeriod(this.tva, query.month);
      if (month.isFuture) throw new BadRequestException('month cannot be in the future');
      return { kind, key: month.month, from: month.from, to: month.to, until: month.isCurrent ? today : month.to, today };
    }
    const fy = financialYearPeriod(this.tva, query.fy);
    if (fy.from > fy.today) throw new BadRequestException('fy cannot be in the future');
    return { kind: 'year', key: fy.label, from: fy.from, to: fy.to, until: fy.soFar, today };
  }

  /** Filter choices: people employed today in the reader's whole (unfiltered) scope, and their departments. */
  private async filterOptions(base: InsightsScope): Promise<Pick<PeopleDashboardData['filters'], 'departments' | 'people'>> {
    const today = this.tva.companyToday();
    const rows = (await this.prisma.user.findMany({ where: this.scopes.userFilter(base), select: PERSON_SELECT })) as PersonRow[];
    const working = rows.filter((p) => {
      const spans = spansOf(p);
      return spans !== null && countsOn(p.isActive, spans, today);
    });
    const departments = new Map<string, ReturnType<typeof departmentGroup>>();
    for (const p of working) {
      const ref = departmentGroup(p.department);
      departments.set(ref.id, ref);
    }
    // A to Z, "No department" last.
    const byLabel = (a: { id: string; label: string }, b: { id: string; label: string }) =>
      Number(a.id === NO_DEPARTMENT_FILTER) - Number(b.id === NO_DEPARTMENT_FILTER) || a.label.localeCompare(b.label, 'en', { sensitivity: 'base' });
    return {
      departments: [...departments.values()].sort(byLabel),
      people: working.map((p) => ({ id: p.id, name: p.name, departmentId: departmentGroup(p.department).id })).sort(byName),
    };
  }
}
