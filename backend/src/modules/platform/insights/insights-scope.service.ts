import { ForbiddenException, Injectable } from '@nestjs/common';
import { OperationalHierarchyScopeService } from '../../../common/services/operational-hierarchy-scope.service';
import { viewDepartmentOf, viewDepartmentPeopleWhere } from '../../../common/services/view-scope';

/**
 * Who an insights page counts. Every insights endpoint goes through here.
 *
 *  - SELF: employees and interns. Only "My attendance".
 *  - TEAM: team leads and managers. Everyone below them in the reporting line,
 *    as OperationalHierarchyScopeService.visibleUserIds() answers it today:
 *    active, non-system people only, from the current reporting tree. People
 *    who have left are therefore not in a team view (the page says so).
 *  - COMPANY: admins, super admins and HR (a flag on any role). Everyone whose
 *    attendance applies, of every role, admins included, people who have left
 *    included for the days they worked. Only system accounts are excluded.
 *    visibleUserIds() is NOT used here because it drops admins, the viewer
 *    and anyone inactive. Whether attendance applies on a day is decided by
 *    the stored DailyAttendance row itself: none is written for a person or a
 *    day it does not apply to.
 *
 * An admin's top-bar department narrows the company view exactly as other
 * services narrow it (view-scope.ts): its members, the managers heading it,
 * and the admin themself.
 */
/**
 * Page filters (the Department and Person filters). They only ever narrow a
 * scope: a person or department outside it simply matches nobody.
 */
export interface InsightsFilter {
  departmentId: string | null;
  personId: string | null;
}

export type InsightsScope = (
  | { audience: 'SELF'; viewerId: string; userIds: string[] }
  | { audience: 'TEAM'; viewerId: string; userIds: string[]; currentReportsOnly: true }
  | { audience: 'COMPANY'; viewerId: string; departmentId: string | null }
) & { filter?: InsightsFilter };

const COMPANY_ROLES = ['ADMIN', 'SUPER_ADMIN'];
const TEAM_ROLES = ['MANAGER', 'TEAM_LEAD'];

function roleOf(user: any): string {
  const role = user?.role;
  return typeof role === 'string' ? role : role?.name ?? '';
}

@Injectable()
export class InsightsScopeService {
  constructor(private readonly hierarchy: OperationalHierarchyScopeService) {}

  async resolve(viewer: any): Promise<InsightsScope> {
    if (!viewer?.id) throw new ForbiddenException();
    const role = roleOf(viewer);
    if (COMPANY_ROLES.includes(role) || viewer.isHR === true) {
      return { audience: 'COMPANY', viewerId: viewer.id, departmentId: viewDepartmentOf(viewer) };
    }
    if (TEAM_ROLES.includes(role)) {
      const { userIds } = await this.hierarchy.visibleUserIds(viewer);
      return { audience: 'TEAM', viewerId: viewer.id, userIds, currentReportsOnly: true };
    }
    return { audience: 'SELF', viewerId: viewer.id, userIds: [viewer.id] };
  }

  /** Today, This month and This year are for team leads and above. */
  assertTeamOrCompany(scope: InsightsScope): Exclude<InsightsScope, { audience: 'SELF' }> {
    if (scope.audience === 'SELF') throw new ForbiddenException('These attendance pages are for team leads, managers, HR and admins.');
    return scope;
  }

  /**
   * The same scope, narrowed by the page's Department and Person filters.
   * Never widens: a person outside the scope leaves nobody, and a department
   * is applied on top of whoever the scope already holds.
   */
  narrow(scope: InsightsScope, filter: Partial<InsightsFilter>): InsightsScope {
    const departmentId = filter.departmentId || null;
    const personId = filter.personId || null;
    if (!departmentId && !personId) return scope;
    const narrowed = { departmentId, personId };
    if (scope.audience === 'COMPANY') return { ...scope, filter: narrowed };
    const userIds = personId ? scope.userIds.filter((id) => id === personId) : scope.userIds;
    return { ...scope, userIds, filter: narrowed };
  }

  /** A where-clause fragment for any model with `userId` and a `user` relation. */
  rowUserFilter(scope: InsightsScope): Record<string, unknown> {
    const filter = scope.filter;
    if (scope.audience !== 'COMPANY') {
      const where: Record<string, unknown> = { userId: { in: scope.userIds } };
      if (filter?.departmentId) where.user = { departmentId: filter.departmentId };
      return where;
    }
    const user: Record<string, unknown> = { isSystemAccount: false };
    if (scope.departmentId) Object.assign(user, viewDepartmentPeopleWhere(scope.departmentId, scope.viewerId));
    if (filter?.departmentId) user.departmentId = filter.departmentId;
    const where: Record<string, unknown> = { user };
    if (filter?.personId) where.userId = filter.personId;
    return where;
  }

  /** The same population as a `User` where clause. */
  userFilter(scope: InsightsScope): Record<string, unknown> {
    const filter = scope.filter;
    if (scope.audience !== 'COMPANY') {
      const where: Record<string, unknown> = { id: { in: scope.userIds } };
      if (filter?.departmentId) where.departmentId = filter.departmentId;
      return where;
    }
    const where: Record<string, unknown> = { isSystemAccount: false };
    if (scope.departmentId) Object.assign(where, viewDepartmentPeopleWhere(scope.departmentId, scope.viewerId));
    if (filter?.departmentId) where.departmentId = filter.departmentId;
    if (filter?.personId) where.id = filter.personId;
    return where;
  }
}
