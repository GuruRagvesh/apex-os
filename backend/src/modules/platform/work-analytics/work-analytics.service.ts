import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { COMPANY_TIME_ZONE, DEFINITIONS_VERSION } from './work-analytics.definitions';
import { WorkAccessService, type WorkScope } from './work-access.service';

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
  /** not_built until the view's PR lands. */
  state: 'not_built';
  kpis: unknown[];
  charts: unknown[];
  rows: unknown[];
}

@Injectable()
export class WorkAnalyticsService {
  constructor(
    private readonly access: WorkAccessService,
    private readonly prisma: PrismaService,
  ) {}

  async wpView(viewer: any, tab: string, view: string): Promise<WorkViewResponse> {
    const scope = await this.access.assertTab(viewer, tab, view);
    return this.frame(`workProductivity.${tab}`, view, scope);
  }

  async teamView(viewer: any, view: string): Promise<WorkViewResponse> {
    const scope = await this.access.assertTeam(viewer, view);
    return this.frame('team', view, scope);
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
