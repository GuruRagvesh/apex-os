import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { TVAService } from './tva.service';

/**
 * Decision H1 (2026-10-31): HierarchyAssignment is the single authority for
 * which employees a Manager or Team Lead may see in attendance, analytics and
 * exports.
 *
 * Off by default (`attendance_v2.hierarchyScopeEnabled`), like every other
 * rollout switch: it must not be turned on until every active employee has a
 * current TL/Manager assignment, or scoped screens would come up empty. While
 * off, callers keep their existing rules.
 *
 * Only the population is answered here. Who is company-wide (HR, Admin) and
 * which roles may open a screen at all stay with each caller.
 */
export const HIERARCHY_SCOPE_SETTING = { key: 'attendance_v2', flag: 'hierarchyScopeEnabled' } as const;

/** `company: true` means everyone; `userIds` is then empty and must be ignored. */
export type SupervisedScope = { company: boolean; userIds: string[] };

@Injectable()
export class HierarchyScopeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
  ) {}

  async enabled(): Promise<boolean> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: HIERARCHY_SCOPE_SETTING.key } });
    return (row?.value as any)?.[HIERARCHY_SCOPE_SETTING.flag] === true;
  }

  /**
   * The people `actorId` supervises on `at`: subjects of their EMPLOYEE
   * assignments, active members of departments they hold a DEPARTMENT
   * assignment for, or everyone with a COMPANY assignment. Direct links only,
   * primary rows only -- the same reading leave routing and correction
   * authority use. The actor is never in their own population.
   */
  async supervised(actorId: string, at: Date = this.tva.now()): Promise<SupervisedScope> {
    const rows = await this.prisma.hierarchyAssignment.findMany({
      where: {
        assigneeUserId: actorId,
        role: { in: ['TEAM_LEAD', 'MANAGER'] },
        isPrimary: true,
        effectiveFrom: { lte: at },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }],
      },
      select: { scope: true, subjectUserId: true, departmentId: true },
    });
    if (rows.some((r) => r.scope === 'COMPANY')) return { company: true, userIds: [] };

    const subjectIds = rows.filter((r) => r.scope === 'EMPLOYEE' && r.subjectUserId).map((r) => r.subjectUserId as string);
    const departmentIds = rows.filter((r) => r.scope === 'DEPARTMENT' && r.departmentId).map((r) => r.departmentId as string);
    if (!subjectIds.length && !departmentIds.length) return { company: false, userIds: [] };

    const or: any[] = [];
    if (subjectIds.length) or.push({ id: { in: subjectIds } });
    if (departmentIds.length) or.push({ departmentId: { in: departmentIds } });
    const users = await this.prisma.user.findMany({
      where: { isActive: true, isSystemAccount: false, id: { not: actorId }, OR: or },
      select: { id: true },
    });
    return { company: false, userIds: users.map((u) => u.id) };
  }
}
