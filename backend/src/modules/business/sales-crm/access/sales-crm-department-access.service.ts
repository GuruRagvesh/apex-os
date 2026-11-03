import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { EventLoggerService } from '../../../../common/services/event-logger.service';
import { SalesCrmAuthorizationService } from './sales-crm-authorization.service';
import { SalesCrmAccessReconcilerService } from './sales-crm-access-reconciler.service';
import { evaluateSalesCrmEntitlement } from './sales-crm-entitlement';

/**
 * Department.salesCrmDefaultAccess, by department id only. Never inferred from
 * a department's name. Changing it moves no one between departments; explicit
 * denials keep overriding it.
 */
@Injectable()
export class SalesCrmDepartmentAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: SalesCrmAuthorizationService,
    private readonly reconciler: SalesCrmAccessReconcilerService,
    private readonly events: EventLoggerService,
  ) {}

  async list() {
    const rows = await this.prisma.department.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, salesCrmDefaultAccess: true } });
    const counts = await this.prisma.user.groupBy({ by: ['departmentId'], where: { isActive: true, isSystemAccount: false }, _count: { _all: true } });
    const byDept = new Map(counts.map((c) => [c.departmentId, c._count._all]));
    return rows.map((r) => ({ ...r, activeUsers: byDept.get(r.id) ?? 0 }));
  }

  /** Who would gain or lose workspace access if the flag were set to `enabled`. */
  async preview(departmentId: string, enabled: boolean) {
    const dept = await this.prisma.department.findUnique({ where: { id: departmentId }, select: { id: true, name: true, salesCrmDefaultAccess: true } });
    if (!dept) throw new NotFoundException('Department not found');
    const users = await this.prisma.user.findMany({
      where: { departmentId, isActive: true, isSystemAccount: false },
      select: { id: true, name: true, employeeId: true, role: { select: { name: true } } },
      orderBy: { name: 'asc' },
    });
    const now = this.authz.now();
    const rows = [] as Array<{ id: string; name: string; employeeId: string | null; role: string | null; before: string; after: string; changes: boolean; note: string | null }>;
    for (const u of users) {
      const loaded = await this.authz.load(this.prisma, u.id);
      if (!loaded) continue;
      const before = evaluateSalesCrmEntitlement(loaded.user, loaded.profile, loaded.ctx, now);
      const after = evaluateSalesCrmEntitlement({ ...loaded.user, departmentDefaultAccess: enabled }, loaded.profile, loaded.ctx, now);
      rows.push({
        id: u.id, name: u.name, employeeId: u.employeeId, role: u.role?.name ?? null,
        before: before.hasWorkspaceAccess ? before.accessSource : before.status,
        after: after.hasWorkspaceAccess ? after.accessSource : after.status,
        changes: before.hasWorkspaceAccess !== after.hasWorkspaceAccess,
        note: after.status === 'EXPLICIT_DENY' ? 'Explicit denial keeps overriding the department' : null,
      });
    }
    return {
      department: dept,
      enabled,
      activeUsers: rows.length,
      gaining: rows.filter((r) => r.changes && enabled).length,
      losing: rows.filter((r) => r.changes && !enabled).length,
      explicitDenials: rows.filter((r) => r.note).length,
      users: rows,
    };
  }

  async set(actorId: string, departmentId: string, enabled: unknown, reason: unknown) {
    if (typeof enabled !== 'boolean') throw new BadRequestException('enabled must be true or false');
    const why = this.authz.requireReason(typeof reason === 'string' ? reason : '', 'A reason is required to change a department\'s Sales CRM default');
    const dept = await this.prisma.department.findUnique({ where: { id: departmentId }, select: { id: true, name: true, salesCrmDefaultAccess: true } });
    if (!dept) throw new NotFoundException('Department not found');
    if (dept.salesCrmDefaultAccess === enabled) return { department: dept, changed: false };
    // Record everyone's current state first, so the change below is noticed.
    const members = await this.prisma.user.findMany({ where: { departmentId, isSystemAccount: false }, select: { id: true } });
    await this.reconciler.reconcileAll(members.map((m) => m.id));
    const updated = await this.prisma.department.update({ where: { id: departmentId }, data: { salesCrmDefaultAccess: enabled }, select: { id: true, name: true, salesCrmDefaultAccess: true } });
    await this.events.log({
      actorId,
      entityType: 'Department',
      entityId: departmentId,
      action: 'SALES_CRM_DEPARTMENT_DEFAULT_CHANGED',
      fromState: String(dept.salesCrmDefaultAccess),
      toState: String(enabled),
      metadata: { reason: why, departmentName: dept.name },
    }).catch(() => {});
    // Tell the people whose effective access just changed (idempotent).
    const result = await this.reconciler.reconcileAll(members.map((m) => m.id));
    return { department: updated, changed: true, notified: result.notified };
  }
}
