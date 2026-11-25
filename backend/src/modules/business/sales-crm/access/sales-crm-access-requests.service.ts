import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { NotificationType } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { NotificationsService } from '../../../operations/notifications/notifications.service';
import { SalesCrmAuthorizationService, SalesCrmAccessUpdateInput } from './sales-crm-authorization.service';
import { publicEntitlement, SalesCrmEntitlement } from './sales-crm-entitlement';
import { functionLabels } from './sales-crm-access-messages';
import { crmDisplayName } from '../common/sales-crm-person';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];
const REQUESTER_ROLES = ['MANAGER', 'TEAM_LEAD'];

export interface SalesCrmAccessRequestInput {
  targetUserId: string;
  /** true asks to remove the person's explicit access settings. */
  removal?: boolean;
  mode?: 'DERIVED' | 'GRANT' | 'DENY';
  functions?: string[];
  startsAt?: string | null;
  expiresAt?: string | null;
  scopeLevel?: string | null;
  scopeDepartmentIds?: string[];
  scopeTeamIds?: string[];
  reason: string;
}

/**
 * Maker-checker for Sales CRM access (Phase 0D). Managers and Team Leads raise
 * requests for people in their own scope; only an Admin or Super Admin who is
 * not the requester decides. Approval applies the configuration through the
 * same code path as a direct admin change, inside one transaction.
 *
 * Request policy: action overrides are never requestable; they stay a direct
 * Admin/Super Admin decision.
 */
@Injectable()
export class SalesCrmAccessRequestsService {
  private readonly logger = new Logger(SalesCrmAccessRequestsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: SalesCrmAuthorizationService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(requesterId: string, input: SalesCrmAccessRequestInput) {
    const requester = await this.prisma.user.findUnique({
      where: { id: requesterId },
      select: { id: true, name: true, isActive: true, departmentId: true, role: { select: { name: true } } },
    });
    const role = requester?.role?.name ?? '';
    if (!requester?.isActive || !REQUESTER_ROLES.includes(role)) {
      throw new ForbiddenException(ADMIN_ROLES.includes(role)
        ? 'Admins change Sales CRM access directly from Users & Roles.'
        : 'Only Managers and Team Leads can request Sales CRM access changes.');
    }
    if (!input?.targetUserId || typeof input.targetUserId !== 'string') throw new BadRequestException('Choose the employee');
    if ((input as any).actionOverrides?.length) throw new BadRequestException('Action overrides cannot be requested; an Admin sets them directly.');
    const target = await this.prisma.user.findUnique({
      where: { id: input.targetUserId },
      select: { id: true, name: true, isSystemAccount: true, departmentId: true, role: { select: { name: true } } },
    });
    if (!target || target.isSystemAccount) throw new NotFoundException('Employee not found');
    if (!(await this.inRequesterScope(requester, target))) {
      throw new ForbiddenException('You can only request Sales CRM access for people in your own department or team.');
    }
    const reason = this.authz.requireReason(input.reason, 'A business reason is required');
    const removal = input.removal === true;
    const clean = removal ? null : await this.authz.validateConfig(target.role?.name ?? '', {
      mode: input.mode ?? 'GRANT',
      functions: input.functions,
      startsAt: input.startsAt,
      expiresAt: input.expiresAt,
      scopeLevel: input.scopeLevel,
      scopeDepartmentIds: input.scopeDepartmentIds,
      scopeTeamIds: input.scopeTeamIds,
      reason,
    } as SalesCrmAccessUpdateInput);
    if (removal && ADMIN_ROLES.includes(target.role?.name ?? '')) throw new BadRequestException('Admins always have full Sales CRM access');

    const pending = await this.prisma.salesCrmAccessRequest.findFirst({ where: { targetUserId: target.id, status: 'PENDING' }, select: { id: true } });
    if (pending) throw new ConflictException('There is already a pending Sales CRM access request for this employee.');

    const current = await this.authz.snapshot(target.id);
    const proposed = await this.authz.previewConfig(target.id, clean, removal);
    const profile = await this.prisma.salesCrmAccessProfile.findUnique({ where: { userId: target.id }, select: { version: true, endedAt: true } });
    if (removal && (!profile || profile.endedAt)) throw new BadRequestException('This employee has no explicit Sales CRM access settings to remove');

    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.salesCrmAccessRequest.create({
        data: {
          targetUserId: target.id,
          requestedById: requester.id,
          requestedMode: (clean?.mode ?? 'DERIVED') as any,
          requestedFunctions: (clean?.functions ?? []) as any,
          requestedScopeLevel: (clean?.scopeLevel ?? null) as any,
          requestedStartsAt: clean?.startsAt ?? null,
          requestedExpiresAt: clean?.expiresAt ?? null,
          requestedRemoval: removal,
          baseProfileVersion: profile?.version ?? null,
          reason,
          currentSnapshot: this.snapshotJson(current),
          proposedSnapshot: this.snapshotJson(proposed),
        },
      });
      if (clean?.scopeDepartmentIds.length) await tx.salesCrmAccessRequestDepartment.createMany({ data: clean.scopeDepartmentIds.map((departmentId) => ({ requestId: row.id, departmentId })) });
      if (clean?.scopeTeamIds.length) await tx.salesCrmAccessRequestTeam.createMany({ data: clean.scopeTeamIds.map((teamId) => ({ requestId: row.id, teamId })) });
      await tx.salesCrmAccessAudit.create({
        data: { userId: target.id, actorId: requester.id, action: 'REQUEST_SUBMITTED', after: { proposed: this.snapshotJson(proposed), removal } as any, reason, requestId: row.id },
      });
      return row;
    });
    await this.notifyReviewers('Sales CRM access request', `${requester.name} requested a Sales CRM access change for ${target.name}.`, created.id);
    return this.view(created.id);
  }

  async requestContext(requesterId: string, targetUserId: string) {
    const requester = await this.prisma.user.findUnique({ where: { id: requesterId }, select: { id: true, isActive: true, departmentId: true, role: { select: { name: true } } } });
    const target = await this.prisma.user.findUnique({ where: { id: targetUserId }, select: { id: true, name: true, departmentId: true, isSystemAccount: true } });
    const canRequest = Boolean(requester?.isActive && REQUESTER_ROLES.includes(requester.role?.name ?? '') && target && !target.isSystemAccount && (await this.inRequesterScope(requester!, target!)));
    if (!canRequest) throw new ForbiddenException('You can only request Sales CRM access for people in your own department or team.');
    const pending = await this.prisma.salesCrmAccessRequest.findFirst({ where: { targetUserId, status: 'PENDING' }, select: { id: true, requestedById: true, createdAt: true } });
    return {
      target: { id: target!.id, name: target!.name },
      entitlement: publicEntitlement(await this.authz.snapshot(targetUserId)),
      pendingRequest: pending ? { id: pending.id, mine: pending.requestedById === requesterId, createdAt: pending.createdAt } : null,
    };
  }

  /** A requester's own requests: status and decision, without internal scope IDs. */
  async mine(requesterId: string) {
    const rows = await this.prisma.salesCrmAccessRequest.findMany({ where: { requestedById: requesterId }, orderBy: { createdAt: 'desc' }, take: 100, select: { id: true } });
    const views = await Promise.all(rows.map((r) => this.view(r.id)));
    const strip = (snap: any) => (snap && typeof snap === 'object' && snap.scope
      ? { ...snap, scope: { level: snap.scope.level, overridden: snap.scope.overridden } }
      : snap);
    return views.map((v) => ({ ...v, current: strip(v.current), proposed: strip(v.proposed), applied: strip(v.applied) }));
  }

  /** Requests about one employee, for the Users & Roles panel (pending indicator). */
  async forTarget(targetUserId: string) {
    const rows = await this.prisma.salesCrmAccessRequest.findMany({ where: { targetUserId }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true } });
    return Promise.all(rows.map((r) => this.view(r.id)));
  }

  async cancel(requesterId: string, requestId: string, reason?: string) {
    const row = await this.prisma.salesCrmAccessRequest.findUnique({ where: { id: requestId } });
    if (!row || row.requestedById !== requesterId) throw new NotFoundException('Request not found');
    // A forwarded (assigned) request is under review and can no longer be withdrawn.
    const assigned = await (this.prisma as any).reviewQueueAssignment.findFirst({ where: { requestType: 'SALES_CRM_ACCESS_REQUEST', requestId, endedAt: null } });
    if (assigned) throw new ConflictException('This request is already under review and can no longer be cancelled.');
    const now = this.authz.now();
    const done = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.salesCrmAccessRequest.updateMany({
        where: { id: requestId, status: 'PENDING' },
        data: { status: 'CANCELLED', cancelledAt: now, cancelledById: requesterId, decisionReason: reason?.trim() || null },
      });
      if (updated.count !== 1) return false;
      await tx.salesCrmAccessAudit.create({ data: { userId: row.targetUserId, actorId: requesterId, action: 'REQUEST_CANCELLED', reason: reason?.trim() || null, requestId } });
      return true;
    });
    if (!done) throw new ConflictException('This request has already been decided.');
    await this.notifyReviewers('Sales CRM access request cancelled', 'A pending Sales CRM access request was withdrawn by its requester.', requestId);
    return this.view(requestId);
  }

  /**
   * Approve or reject. Called by the unified Review Queue, which has already
   * checked the actor is an Admin/Super Admin other than the requester; both
   * are checked again here so the rule never depends on the caller.
   */
  async decide(actorId: string, requestId: string, decision: 'APPROVE' | 'REJECT', reason: string | undefined) {
    const actor = await this.prisma.user.findUnique({ where: { id: actorId }, select: { id: true, isActive: true, role: { select: { name: true } } } });
    if (!actor?.isActive || !ADMIN_ROLES.includes(actor.role?.name ?? '')) throw new ForbiddenException('Only Admin and Super Admin can decide Sales CRM access requests');
    const row = await this.prisma.salesCrmAccessRequest.findUnique({ where: { id: requestId }, include: { requestedDepartments: true, requestedTeams: true } });
    if (!row) throw new NotFoundException('Request not found');
    if (row.requestedById === actorId) throw new ForbiddenException('You cannot decide your own request');
    if (row.status !== 'PENDING') throw new BadRequestException('This request has already been decided');
    const now = this.authz.now();

    if (decision === 'REJECT') {
      const why = this.authz.requireReason(reason, 'A reason is required to reject a request');
      const ok = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.salesCrmAccessRequest.updateMany({ where: { id: requestId, status: 'PENDING' }, data: { status: 'REJECTED', decidedById: actorId, decidedAt: now, decisionReason: why } });
        if (updated.count !== 1) return false;
        await tx.salesCrmAccessAudit.create({ data: { userId: row.targetUserId, actorId, action: 'REQUEST_REJECTED', reason: why, requestId } });
        return true;
      });
      if (!ok) throw new ConflictException('This request has already been decided');
      await this.notify(row.requestedById, 'Sales CRM access request rejected', 'Your Sales CRM access request was rejected. Open Review Queue to see the decision.', NotificationType.WARNING, requestId);
      // The employee hears only that nothing changed; never the reviewer's reason.
      await this.notify(row.targetUserId, 'Sales CRM access unchanged', 'A requested change to your Sales CRM access was not approved. Your access has not changed.', NotificationType.INFO, requestId, '/dashboard');
      return this.view(requestId);
    }

    // APPROVE
    const target = await this.prisma.user.findUnique({ where: { id: row.targetUserId }, select: { role: { select: { name: true } } } });
    const clean = row.requestedRemoval ? null : await this.authz.validateConfig(target?.role?.name ?? '', {
      mode: row.requestedMode as any,
      functions: row.requestedFunctions as any,
      startsAt: row.requestedStartsAt?.toISOString() ?? null,
      expiresAt: row.requestedExpiresAt?.toISOString() ?? null,
      scopeLevel: row.requestedScopeLevel as any,
      scopeDepartmentIds: row.requestedDepartments.map((d) => d.departmentId),
      scopeTeamIds: row.requestedTeams.map((t) => t.teamId),
      reason: row.reason,
    });
    const decisionNote = reason?.trim() ? reason.trim().slice(0, 1000) : null;
    const result = await this.prisma.$transaction(async (tx) => {
      // Stale detection: the employee's access settings must be exactly what the requester saw.
      const profile = await tx.salesCrmAccessProfile.findUnique({ where: { userId: row.targetUserId }, select: { version: true } });
      if ((profile?.version ?? null) !== (row.baseProfileVersion ?? null)) {
        throw new ConflictException('This employee\'s Sales CRM access changed after the request was raised. Reject it and ask for a new request.');
      }
      const claimed = await tx.salesCrmAccessRequest.updateMany({ where: { id: requestId, status: 'PENDING' }, data: { status: 'APPROVED', decidedById: actorId, decidedAt: now, decisionReason: decisionNote } });
      if (claimed.count !== 1) throw new ConflictException('This request has already been decided');
      const applied = row.requestedRemoval
        ? await this.authz.removeInTx(tx, actorId, row.targetUserId, row.reason, now, { expectedVersion: row.baseProfileVersion, requestId })
        : await this.authz.applyInTx(tx, actorId, row.targetUserId, clean!, now, { expectedVersion: row.baseProfileVersion, action: 'REQUEST_APPROVED_APPLIED', requestId });
      await tx.salesCrmAccessRequest.update({ where: { id: requestId }, data: { appliedSnapshot: this.snapshotJson(applied.after) } });
      return applied;
    });
    await this.authz.notifyChange(row.targetUserId, result.before, result.after);
    await this.authz.recordState(row.targetUserId, result.after).catch(() => {});
    await this.notify(row.requestedById, 'Sales CRM access request approved', 'Your Sales CRM access request was approved and applied.', NotificationType.SUCCESS, requestId);
    return this.view(requestId);
  }

  /** Review Queue rows (pending first; recent decisions for history). */
  async queueRows() {
    return this.prisma.salesCrmAccessRequest.findMany({
      where: { status: { in: ['PENDING', 'APPROVED', 'REJECTED'] } },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { requestedDepartments: { include: { department: { select: { name: true } } } }, requestedTeams: { include: { team: { select: { name: true } } } } },
    });
  }

  async view(requestId: string) {
    const row = await this.prisma.salesCrmAccessRequest.findUnique({
      where: { id: requestId },
      include: { requestedDepartments: { include: { department: { select: { id: true, name: true } } } }, requestedTeams: { include: { team: { select: { id: true, name: true } } } } },
    });
    if (!row) throw new NotFoundException('Request not found');
    const ids = [row.targetUserId, row.requestedById, row.decidedById, row.cancelledById].filter(Boolean) as string[];
    const people = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, employeeId: true, salesCrmMember: { select: { displayName: true } } } });
    const person = (id: string | null) => {
      if (!id) return null;
      const found = people.find((p) => p.id === id);
      return found ? { id: found.id, name: crmDisplayName(found) ?? found.name, employeeId: found.employeeId } : { id, name: 'Unknown', employeeId: null };
    };
    return {
      id: row.id,
      status: row.status,
      target: person(row.targetUserId),
      requester: person(row.requestedById),
      removal: row.requestedRemoval,
      requestedMode: row.requestedMode,
      requestedFunctions: row.requestedFunctions,
      requestedFunctionLabels: functionLabels(row.requestedFunctions as string[]),
      requestedScopeLevel: row.requestedScopeLevel,
      requestedDepartments: row.requestedDepartments.map((d) => d.department),
      requestedTeams: row.requestedTeams.map((t) => t.team),
      requestedStartsAt: row.requestedStartsAt,
      requestedExpiresAt: row.requestedExpiresAt,
      reason: row.reason,
      current: row.currentSnapshot,
      proposed: row.proposedSnapshot,
      applied: row.appliedSnapshot,
      decidedBy: person(row.decidedById),
      decidedAt: row.decidedAt,
      decisionReason: row.decisionReason,
      cancelledAt: row.cancelledAt,
      createdAt: row.createdAt,
    };
  }

  private snapshotJson(e: SalesCrmEntitlement): any {
    return { ...publicEntitlement(e), scope: { level: e.scope.level, overridden: e.scope.overridden, departmentIds: e.scope.departmentIds, teamIds: e.scope.teamIds } };
  }

  private async inRequesterScope(requester: { id: string; departmentId: string | null; role: { name: string } | null }, target: { id: string; departmentId: string | null }) {
    if (requester.role?.name === 'MANAGER') {
      const extra = await this.prisma.managerDeptAccess.findMany({ where: { managerId: requester.id }, select: { departmentId: true } });
      const ids = new Set([requester.departmentId, ...extra.map((e) => e.departmentId)].filter(Boolean));
      return Boolean(target.departmentId && ids.has(target.departmentId));
    }
    if (requester.role?.name === 'TEAM_LEAD') {
      const count = await this.prisma.teamMember.count({ where: { userId: target.id, team: { teamLeadId: requester.id, isActive: true } } });
      return count > 0;
    }
    return false;
  }

  private async notifyReviewers(title: string, message: string, requestId: string) {
    try {
      const admins = await this.prisma.user.findMany({ where: { isActive: true, isSystemAccount: false, role: { name: { in: ADMIN_ROLES } } }, select: { id: true } });
      for (const a of admins) await this.notifications.create(a.id, title, message, NotificationType.INFO, '/attendance/reviews?scope=company', requestId, 'SalesCrmAccessRequest');
    } catch (error: any) {
      this.logger.warn(`Sales CRM request notification failed: ${error?.message}`);
    }
  }

  private async notify(userId: string, title: string, message: string, type: NotificationType, requestId: string, link = '/attendance/reviews') {
    try {
      await this.notifications.create(userId, title, message, type, link, requestId, 'SalesCrmAccessRequest');
    } catch (error: any) {
      this.logger.warn(`Sales CRM request notification failed: ${error?.message}`);
    }
  }
}
