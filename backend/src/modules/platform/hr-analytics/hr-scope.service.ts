import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { OperationalHierarchyScopeService } from '../../../common/services/operational-hierarchy-scope.service';
import { viewDepartmentOf, viewDepartmentPeopleWhere } from '../../../common/services/view-scope';
import { EXCLUDED_DEPARTMENT_NAMES } from './hr-scope.constants';

export type HrScopeKind = 'COMPANY' | 'TEAM' | 'NONE';

export type HrScope =
  | { kind: 'COMPANY'; viewerId: string; departmentId: string | null }
  | { kind: 'TEAM'; viewerId: string; userIds: string[] }
  | { kind: 'NONE'; viewerId: string };

const COMPANY_ROLES = ['ADMIN', 'SUPER_ADMIN'];
const TEAM_ROLES = ['MANAGER', 'TEAM_LEAD'];

function roleOf(user: any): string {
  const role = user?.role;
  return typeof role === 'string' ? role : role?.name ?? '';
}

/**
 * Whom an HR Management tab counts. Every HR Management endpoint goes through
 * here (owner's table, build prompt Part 5):
 *
 *  - COMPANY: Super Admin, Admin and the HR flag on any role. Every person who
 *    is not a system account, of every role, people who have left included
 *    (each tab decides by date whether they count). An admin's top-bar
 *    department narrows it the way view-scope.ts does everywhere else.
 *  - TEAM: Managers and Team Leads. Exactly the people
 *    OperationalHierarchyScopeService.visibleUserIds() gives them: the one
 *    scope helper. Empty when they lead nobody; never a company fallback.
 *  - NONE: everyone else. The endpoints answer 403.
 *
 * People in EXCLUDED_DEPARTMENT_NAMES (the "Testing" department) are never
 * counted, whatever the scope.
 *
 * Known difference from the Attendance Console (not changed here): the console
 * picks a leader's team from the `reportingManager` / `teamLeadName` text and
 * whole managed departments, with no system-account filter; this uses the
 * typed hierarchy links, so the two can disagree on "my team".
 */
@Injectable()
export class HrScopeService {
  constructor(private readonly hierarchy: OperationalHierarchyScopeService) {}

  kindOf(viewer: any): HrScopeKind {
    const role = roleOf(viewer);
    if (COMPANY_ROLES.includes(role) || viewer?.isHR === true) return 'COMPANY';
    if (TEAM_ROLES.includes(role)) return 'TEAM';
    return 'NONE';
  }

  async resolve(viewer: any): Promise<HrScope> {
    if (typeof viewer?.id !== 'string' || !viewer.id) throw new ForbiddenException();
    const kind = this.kindOf(viewer);
    if (kind === 'COMPANY') return { kind, viewerId: viewer.id, departmentId: viewDepartmentOf(viewer) };
    if (kind === 'TEAM') {
      const { userIds } = await this.hierarchy.visibleUserIds(viewer);
      return { kind, viewerId: viewer.id, userIds: [...userIds] };
    }
    return { kind, viewerId: viewer.id };
  }

  /** The people a scope covers, as a Prisma User filter. */
  userWhere(scope: HrScope): Prisma.UserWhereInput {
    if (scope.kind === 'NONE') return { id: { in: [] } };
    const parts: Prisma.UserWhereInput[] = [
      { isSystemAccount: false },
      { OR: [{ departmentId: null }, { department: { is: { name: { notIn: [...EXCLUDED_DEPARTMENT_NAMES] } } } }] },
    ];
    if (scope.kind === 'COMPANY' && scope.departmentId) parts.push(viewDepartmentPeopleWhere(scope.departmentId));
    if (scope.kind === 'TEAM') parts.push({ id: { in: scope.userIds } });
    return { AND: parts };
  }
}
