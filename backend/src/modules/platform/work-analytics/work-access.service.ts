import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { OperationalHierarchyScopeService } from '../../../common/services/operational-hierarchy-scope.service';
import { viewDepartmentOf } from '../../../common/services/view-scope';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import type { FeatureFlag, FeatureFlagMap } from '../feature-flags/feature-flags.definitions';
import { HrScopeService, type HrScope, type HrScopeKind } from '../hr-analytics/hr-scope.service';

/** Work and Productivity tabs (Projects is not built: owner, 9 Dec 2026, Q1). */
export const WP_TABS = ['tickets', 'workday', 'productivity'] as const;
export type WpTab = (typeof WP_TABS)[number];

/** The views of each tab and of Team: one read-only endpoint each. */
export const WP_VIEWS: Record<WpTab, readonly string[]> = {
  tickets: ['analytics', 'attention', 'people', 'reviews'],
  workday: ['overview', 'attention', 'people'],
  productivity: ['coverage', 'gaps', 'people'],
};
export const TEAM_VIEWS = ['today', 'weekly', 'approvals'] as const;
export type TeamView = (typeof TEAM_VIEWS)[number];

const TAB_FLAG: Record<WpTab, FeatureFlag> = {
  tickets: 'analytics.workProductivity.tickets',
  workday: 'analytics.workProductivity.workday',
  productivity: 'analytics.workProductivity.productivity',
};

export type Area = 'workProductivity' | 'team';
export type WorkScope = Exclude<HrScope, { kind: 'NONE' }>;

export interface WorkAccessView {
  workProductivity: { visible: boolean; scope: HrScopeKind; tabs: Record<WpTab, boolean> };
  team: { visible: boolean; scope: HrScopeKind };
}

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];
const LEADER_ROLES = ['MANAGER', 'TEAM_LEAD'];

function roleOf(user: any): string {
  const role = user?.role;
  return typeof role === 'string' ? role : role?.name ?? '';
}

/**
 * Who may open Work and Productivity and Team, and whom they count
 * (owner, 9 Dec 2026):
 *
 *  - Work and Productivity: Admin and Super Admin see the company; managers
 *    and team leads see their own team; everyone else, the HR flag included
 *    (Q11), gets 403.
 *  - Team: Admin, Super Admin and the HR flag see the company; managers and
 *    team leads see their own team; everyone else gets 403.
 *  - A team is exactly what OperationalHierarchyScopeService.visibleUserIds
 *    gives (the one scope helper). Empty means "No team is assigned to you",
 *    never a company fallback.
 *  - The company scope counts people who have left as well (Q4: past totals do
 *    not shrink); "now" figures filter to active people in their own query.
 *  - People in the Testing department and system accounts are never counted
 *    (HrScopeService.userWhere, the same filter HR Management uses).
 *  - Switch off: 404, as if the page did not exist. A tab needs
 *    analytics.workProductivity AND its own switch.
 *
 * Reads only.
 */
@Injectable()
export class WorkAccessService {
  constructor(
    private readonly flags: FeatureFlagsService,
    private readonly hierarchy: OperationalHierarchyScopeService,
    private readonly hrScope: HrScopeService,
  ) {}

  kindOf(viewer: any, area: Area): HrScopeKind {
    const role = roleOf(viewer);
    if (ADMIN_ROLES.includes(role)) return 'COMPANY';
    if (area === 'team' && viewer?.isHR === true) return 'COMPANY';
    if (LEADER_ROLES.includes(role)) return 'TEAM';
    return 'NONE';
  }

  async access(viewer: any): Promise<WorkAccessView> {
    const flags = await this.flags.getAll();
    const wpKind = this.kindOf(viewer, 'workProductivity');
    const teamKind = this.kindOf(viewer, 'team');
    const tabs = Object.fromEntries(WP_TABS.map((t) => [t, wpKind !== 'NONE' && this.tabOn(flags, t)])) as Record<WpTab, boolean>;
    return {
      workProductivity: { visible: WP_TABS.some((t) => tabs[t]), scope: wpKind, tabs },
      team: { visible: teamKind !== 'NONE' && flags['analytics.team'] === true, scope: teamKind },
    };
  }

  /** The gate of every Work and Productivity endpoint: 404 while off or unknown, 403 without access, else the scope. */
  async assertTab(viewer: any, tab: string, view: string): Promise<WorkScope> {
    if (!(WP_TABS as readonly string[]).includes(tab) || !WP_VIEWS[tab as WpTab].includes(view)) throw new NotFoundException();
    const flags = await this.flags.getAll();
    if (!this.tabOn(flags, tab as WpTab)) throw new NotFoundException();
    return this.resolve(viewer, 'workProductivity');
  }

  /** The gate of every Team endpoint. */
  async assertTeam(viewer: any, view: string): Promise<WorkScope> {
    if (!(TEAM_VIEWS as readonly string[]).includes(view)) throw new NotFoundException();
    const flags = await this.flags.getAll();
    if (flags['analytics.team'] !== true) throw new NotFoundException();
    return this.resolve(viewer, 'team');
  }

  async resolve(viewer: any, area: Area): Promise<WorkScope> {
    if (typeof viewer?.id !== 'string' || !viewer.id) throw new ForbiddenException();
    const kind = this.kindOf(viewer, area);
    if (kind === 'COMPANY') return { kind, viewerId: viewer.id, departmentId: viewDepartmentOf(viewer) };
    if (kind === 'TEAM') {
      const { userIds } = await this.hierarchy.visibleUserIds(viewer);
      return { kind, viewerId: viewer.id, userIds: [...userIds] };
    }
    throw new ForbiddenException(area === 'team' ? 'Team is for team leads, managers, HR and admins.' : 'Work and Productivity is for team leads, managers and admins.');
  }

  /** The people a scope covers, as a Prisma User filter (no Testing department, no system accounts). */
  userWhere(scope: WorkScope): Prisma.UserWhereInput {
    return this.hrScope.userWhere(scope);
  }

  private tabOn(flags: FeatureFlagMap, tab: WpTab): boolean {
    return flags['analytics.workProductivity'] === true && flags[TAB_FLAG[tab]] === true;
  }
}
