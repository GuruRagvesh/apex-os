import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { COMPANY_TIME_ZONE, DEFINITIONS_VERSION } from './work-analytics.definitions';
import { WorkAccessService, type WorkScope } from './work-access.service';
import { WorkdayAnalyticsService } from './workday/workday-analytics.service';
import type { WorkdayNow, WorkdayPeopleData, WorkdayQuery } from './workday/workday-analytics.types';
import { TicketsAnalyticsService } from './tickets/tickets-analytics.service';
import { TeamTodayService } from './team/team-today.service';
import { TeamApprovalsService } from './team/team-approvals.service';
import { ProductivityAnalyticsService } from './productivity/productivity-analytics.service';
import type { ProductivityPeopleData, ProductivityQuery } from './productivity/productivity-analytics.types';
import type { TicketsPeopleData, TicketsQuery } from './tickets/tickets-analytics.types';
import { toCsv } from '../../../common/analytics/safe-csv';

/** The live state as the page and the CSV write it. */
const WORKDAY_NOW_LABEL: Record<WorkdayNow, string> = {
  WORKING: 'Working',
  IN_MEETING: 'In a meeting',
  ON_CALL: 'On a call',
  ON_BREAK: 'On a break',
  IDLE: 'Idle',
  LOGGED_OUT: 'Logged out',
  NO_WORKDAY_TODAY: 'No workday today',
};

/** One query for every Work and Productivity view (WorkQueryDto); each page reads the fields it uses. */
export type WorkQuery = TicketsQuery & WorkdayQuery & ProductivityQuery;

/**
 * The response every Work and Productivity and Team view returns. PR 1 sends
 * the frame only (scope, time zone, rules version, empty sections) so access
 * and scope can be tested before any number is built. Later PRs fill kpis,
 * charts and rows on the server; the browser never adds anything up.
 */
export interface WorkViewResponse {
  page: string;
  view: string;
  scope: {
    kind: WorkScope['kind'];
    /** What the numbers cover, in words. */
    description: string;
    /** People the scope counts (no Testing department, no system accounts). */
    peopleInScope: number;
  };
  timeZone: string;
  /** When "now" values were read. */
  snapshotAt: string;
  definitionsVersion: string;
  /** not_built until the view's PR lands; ready once it sends data. */
  state: 'not_built' | 'ready';
  /** The filters the numbers were worked out for (ready views only). */
  filters?: unknown;
  /** What the filters may be set to (ready views only). */
  options?: unknown;
  /** The view's numbers (ready views only). Typed per page, e.g. tickets/tickets-analytics.types.ts or workday/workday-analytics.types.ts. */
  data?: unknown;
  kpis: unknown[];
  charts: unknown[];
  rows: unknown[];
}

@Injectable()
export class WorkAnalyticsService {
  constructor(
    private readonly access: WorkAccessService,
    private readonly prisma: PrismaService,
    private readonly tickets: TicketsAnalyticsService,
    private readonly workday: WorkdayAnalyticsService,
    private readonly team: TeamTodayService,
    private readonly productivity: ProductivityAnalyticsService,
    private readonly approvals: TeamApprovalsService,
  ) {}

  async wpView(viewer: any, tab: string, view: string, query: WorkQuery = {}): Promise<WorkViewResponse> {
    const scope = await this.access.assertTab(viewer, tab, view);
    const frame = await this.frame(`workProductivity.${tab}`, view, scope);
    if (tab === 'tickets') return { ...frame, state: 'ready', ...(await this.tickets.view(scope, view, query)) };
    if (tab === 'workday') return { ...frame, state: 'ready', ...(await this.workday.view(scope, view, query)) };
    if (tab === 'productivity') return { ...frame, state: 'ready', ...(await this.productivity.view(scope, view, query)) };
    return frame;
  }

  /** Work by person as CSV: the same rows, same scope and filters as the people view. */
  async ticketsPeopleCsv(viewer: any, query: TicketsQuery): Promise<{ filename: string; body: string }> {
    const scope = await this.access.assertTab(viewer, 'tickets', 'people');
    const { filters, data } = await this.tickets.view(scope, 'people', query);
    const rows = (data as TicketsPeopleData).rows;
    const dash = (v: number | null) => (v === null ? '—' : v);
    const body = toCsv(
      ['Person', 'Department', 'Team lead', 'Hours tracked', 'Finished', 'Open now', 'Waiting for review', 'Overdue', 'Timers over 10 hours', 'Self-approved', 'General %', 'Needs a look'],
      rows.map((r) => [r.name, r.department ?? '—', r.isTeamLead ? 'Yes' : '', dash(r.hours), r.finished, r.openNow, r.waitingForReview, r.overdue, r.longTimers, r.selfApproved, dash(r.generalShare), r.reasons.join('; ')]),
    );
    return { filename: `tickets-work-by-person-${filters.from}-to-${filters.to}.csv`, body };
  }

  /** Workday by person as CSV: the same rows, same scope and filters as the people view. Formula-safe (toCsv). */
  async workdayPeopleCsv(viewer: any, query: WorkdayQuery): Promise<{ filename: string; body: string }> {
    const scope = await this.access.assertTab(viewer, 'workday', 'people');
    const { filters, data } = await this.workday.view(scope, 'people', query);
    const rows = (data as WorkdayPeopleData).rows;
    const dash = (v: number | string | null) => (v === null ? '—' : v);
    const hm = (m: number | null) => (m === null ? '—' : `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m`);
    const body = toCsv(
      ['Person', 'Department', 'Team lead', 'Workdays', 'Workday hours', 'Average workday', 'Meeting hours', 'Break hours', 'Auto-closed', 'Now', 'Needs a look'],
      rows.map((r) => [
        r.name,
        r.department ?? '—',
        r.isTeamLead ? 'Yes' : '',
        dash(r.workdays),
        dash(r.hours),
        hm(r.averageWorkdayMinutes),
        dash(r.meetingHours),
        dash(r.breakHours),
        dash(r.autoClosed),
        r.now ? WORKDAY_NOW_LABEL[r.now] : '—',
        r.reasons.join('; '),
      ]),
    );
    return { filename: `workday-by-person-${filters.from}-to-${filters.to}.csv`, body };
  }

  /**
   * Productivity by person as CSV: the people view's rows (A to Z), scope and
   * filters, and its columns as the page writes them (hours rounded, coverage in
   * %). A person with no comparable days gets "—" in every figure, never 0.
   * Formula-safe (toCsv).
   */
  async productivityPeopleCsv(viewer: any, query: ProductivityQuery): Promise<{ filename: string; body: string }> {
    const scope = await this.access.assertTab(viewer, 'productivity', 'people');
    const { filters, data } = await this.productivity.view(scope, 'people', query);
    const rows = (data as ProductivityPeopleData).rows;
    const hours = (m: number) => Math.round(m / 60);
    const body = toCsv(
      ['Person', 'Department', 'Team lead', 'Comparable days', 'Comparable hours', 'Matched hours', 'Work coverage', 'Unmatched hours', 'Days no ticket work', 'Timer overlap (h)', 'Days left out', 'Needs a look'],
      rows.map((r) => {
        const figures =
          r.comparableMinutes > 0
            ? [r.daysCompared, hours(r.comparableMinutes), hours(r.matchedMinutes), r.coverage.value === null ? '—' : `${Math.round(r.coverage.value)}%`, hours(r.unmatchedMinutes), r.daysNoTicketWork, hours(r.overlapMinutes), r.daysLeftOut]
            : Array(8).fill('—');
        return [r.name, r.department ?? '—', r.isTeamLead ? 'Yes' : '', ...figures, r.reasons.length ? r.reasons.join('; ') : '—'];
      }),
    );
    return { filename: `productivity-by-person-${filters.from}-to-${filters.to}.csv`, body };
  }

  async teamView(viewer: any, view: string): Promise<WorkViewResponse> {
    const scope = await this.access.assertTeam(viewer, view);
    const frame = await this.frame('team', view, scope);
    // Weekly overview is not built yet.
    if (view === 'today') return { ...frame, state: 'ready', data: await this.team.today(scope, viewer) };
    if (view === 'approvals') return { ...frame, state: 'ready', data: await this.approvals.approvals(viewer) };
    return frame;
  }

  private async frame(page: string, view: string, scope: WorkScope): Promise<WorkViewResponse> {
    const peopleInScope = await this.prisma.user.count({ where: this.access.userWhere(scope) });
    return {
      page,
      view,
      scope: { kind: scope.kind, description: describe(scope), peopleInScope },
      timeZone: COMPANY_TIME_ZONE,
      snapshotAt: new Date().toISOString(),
      definitionsVersion: DEFINITIONS_VERSION,
      state: 'not_built',
      kpis: [],
      charts: [],
      rows: [],
    };
  }
}

function describe(scope: WorkScope): string {
  if (scope.kind === 'COMPANY') return scope.departmentId ? 'One department' : 'Whole company';
  return scope.userIds.length === 0 ? 'No team is assigned to you' : 'Your team';
}
