import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { OperationalAction } from '../../../common/services/event-logger.service';

/**
 * DEPARTMENT MEMBERSHIP SYNCHRONIZATION: the one owner of the organisation projection.
 *
 * INVARIANT (see docs/features/DEPARTMENT_MEMBERSHIP_SYNC.md)
 *   - `User.departmentId` is the AUTHORITATIVE current department. Access, attendance, leave, approvals, tickets and the Sales CRM
 *     all read it.
 *   - `UserDepartmentMembership` is only the organisation-chart / matrix PROJECTION of it: exactly one primary row, and it is the
 *     user's current department. Non-primary rows are legitimate secondary (matrix) memberships and are never touched here.
 *   - `UserRoleAssignment` keeps one primary, non-team assignment that carries the user's canonical role and current department.
 *   - Neither table is ever an authorisation source.
 *
 * Every canonical writer of `User.departmentId` (create, reactivate, rehire, the legacy department edit, a completed transfer)
 * calls `sync` inside the SAME transaction as the department change, so the projection can never drift from the user. A preview
 * never calls it. When nothing needs to change, nothing is written and no audit event is recorded.
 *
 * The service holds no database handle: it works on the transaction (or client) it is given, so a failure anywhere, the audit
 * write included, rolls the whole unit back.
 */

export interface DepartmentSyncMeta {
  /** The person doing it. Must be an existing user (the audit event's actor). */
  actorId: string;
  /** A person-readable reason, written to the audit event. */
  reason: string;
  /** Which writer or tool asked, e.g. USER_CREATED, TRANSFER_COMPLETED, RECONCILE_TOOL. */
  operation: string;
}

/**
 * Optional, explicit and per-user: used by the reconciliation tool to move a person's org-chart supervisor and legacy reporting
 * manager in the same unit of work. Writers never pass it.
 */
export interface DepartmentSyncReporting {
  supervisorUserId?: string;
  /** The legacy free-text `User.reportingManager` (a person's name). `null` clears it. */
  reportingManagerName?: string | null;
}

export interface DepartmentSyncPlan {
  userId: string;
  userName: string;
  departmentId: string | null;
  departmentName: string | null;
  changed: boolean;
  blockers: string[];
  membership: {
    create: { departmentName: string } | null;
    promote: { id: string; departmentName: string } | null;
    removeStalePrimary: Array<{ id: string; departmentName: string }>;
    preservedSecondary: Array<{ id: string; departmentName: string }>;
    previousPrimary: string | null;
  };
  roleAssignment: {
    action: 'NONE' | 'MOVE' | 'CREATE' | 'BLOCKED';
    id: string | null;
    fromDepartment: string | null;
    toDepartment: string | null;
    fromRole: string | null;
    toRole: string | null;
  };
  reporting: {
    line: { action: 'NONE' | 'CREATE' | 'UPDATE'; fromSupervisor: string | null; toSupervisor: string | null; fromDepartment: string | null; toDepartment: string | null } | null;
    reportingManager: { from: string | null; to: string | null } | null;
  };
}

export interface DepartmentSyncResult extends DepartmentSyncPlan {
  applied: boolean;
  auditEventId: string | null;
}

type Db = any;

const membershipId = (userId: string, departmentId: string) => `membership_${createHash('md5').update(`${userId}:${departmentId}`).digest('hex')}`;

@Injectable()
export class DepartmentMembershipSyncService {
  /** READ ONLY. What `sync` would write for this user, and why it would refuse. */
  async plan(db: Db, userId: string, reporting?: DepartmentSyncReporting): Promise<DepartmentSyncPlan> {
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, departmentId: true, roleId: true, isSystemAccount: true, reportingManager: true, role: { select: { name: true } }, department: { select: { name: true } } },
    });
    if (!user) throw new NotFoundException('User not found');

    const plan: DepartmentSyncPlan = {
      userId: user.id,
      userName: user.name,
      departmentId: user.departmentId ?? null,
      departmentName: user.department?.name ?? null,
      changed: false,
      blockers: [],
      membership: { create: null, promote: null, removeStalePrimary: [], preservedSecondary: [], previousPrimary: null },
      roleAssignment: { action: 'NONE', id: null, fromDepartment: null, toDepartment: null, fromRole: null, toRole: user.role?.name ?? null },
      reporting: { line: null, reportingManager: null },
    };
    if (user.isSystemAccount) plan.blockers.push('SYSTEM_ACCOUNT: system accounts have no organisation membership');

    const [memberships, assignments] = await Promise.all([
      db.userDepartmentMembership.findMany({ where: { userId }, select: { id: true, departmentId: true, isPrimary: true, department: { select: { name: true } } }, orderBy: { id: 'asc' } }),
      db.userRoleAssignment.findMany({ where: { userId }, select: { id: true, roleId: true, departmentId: true, teamId: true, isPrimary: true, role: { select: { name: true } }, department: { select: { name: true } } }, orderBy: { id: 'asc' } }),
    ]);
    plan.membership.previousPrimary = memberships.find((m: any) => m.isPrimary)?.department?.name ?? null;

    // A person with no department has no projection to align (nothing is removed either).
    if (!user.departmentId) return plan;
    const department = await db.department.findUnique({ where: { id: user.departmentId }, select: { id: true, name: true } });
    if (!department) {
      plan.blockers.push('DEPARTMENT_NOT_FOUND: the user\'s department does not exist');
      return plan;
    }
    plan.departmentName = department.name;
    if (plan.blockers.length) return plan;

    // ── membership: exactly one primary row, and it is the user's department ────────────────────────────────────────────
    const target = memberships.find((m: any) => m.departmentId === user.departmentId);
    const stalePrimaries = memberships.filter((m: any) => m.isPrimary && m.departmentId !== user.departmentId);
    if (!target) plan.membership.create = { departmentName: department.name };
    else if (!target.isPrimary) plan.membership.promote = { id: target.id, departmentName: department.name };
    if (stalePrimaries.length > 1) plan.blockers.push(`AMBIGUOUS_PRIMARY: ${stalePrimaries.length} stale primary memberships (${stalePrimaries.map((m: any) => m.department?.name).join(', ')}); resolve by hand`);
    else plan.membership.removeStalePrimary = stalePrimaries.map((m: any) => ({ id: m.id, departmentName: m.department?.name ?? '?' }));
    plan.membership.preservedSecondary = memberships.filter((m: any) => !m.isPrimary && m.departmentId !== user.departmentId).map((m: any) => ({ id: m.id, departmentName: m.department?.name ?? '?' }));

    // ── role assignment: one primary, non-team row carrying the canonical role and the current department ─────────────────
    const primaries = assignments.filter((a: any) => a.isPrimary && a.teamId === null);
    const exact = primaries.find((a: any) => a.roleId === user.roleId && a.departmentId === user.departmentId);
    if (primaries.length === 0) {
      plan.roleAssignment = { ...plan.roleAssignment, action: 'CREATE', toDepartment: department.name };
    } else if (primaries.length === 1) {
      const only = primaries[0];
      plan.roleAssignment = { action: exact ? 'NONE' : 'MOVE', id: only.id, fromDepartment: only.department?.name ?? null, toDepartment: department.name, fromRole: only.role?.name ?? null, toRole: user.role?.name ?? null };
    } else {
      plan.roleAssignment = { ...plan.roleAssignment, action: 'BLOCKED', toDepartment: department.name };
      plan.blockers.push(`AMBIGUOUS_ROLE_ASSIGNMENT: ${primaries.length} primary role assignments; resolve by hand`);
    }
    // A non-matching row that is ALSO primary next to an exact one is a conflict, never silently deleted (covered by length > 1 above).

    // ── optional explicit reporting alignment (the reconciliation tool only) ────────────────────────────────────────────
    if (reporting?.supervisorUserId !== undefined) {
      const [line, supervisor] = await Promise.all([
        db.organizationReportingLine.findUnique({ where: { subjectUserId_scopeKey: { subjectUserId: userId, scopeKey: 'PRIMARY' } }, select: { id: true, supervisorId: true, departmentId: true, supervisor: { select: { name: true } }, department: { select: { name: true } } } }),
        db.user.findUnique({ where: { id: reporting.supervisorUserId }, select: { id: true, name: true, isActive: true, isSystemAccount: true } }),
      ]);
      if (!supervisor || !supervisor.isActive || supervisor.isSystemAccount) plan.blockers.push('SUPERVISOR_INVALID: the supervisor must be an active, non-system person');
      else if (supervisor.id === userId) plan.blockers.push('SUPERVISOR_INVALID: a person cannot supervise themselves');
      else if (await this.reportsUnder(db, supervisor.id, userId)) plan.blockers.push('SUPERVISOR_CYCLE: that supervisor already reports (directly or indirectly) to this person');
      else {
        const same = line && line.supervisorId === supervisor.id && line.departmentId === user.departmentId;
        plan.reporting.line = { action: same ? 'NONE' : line ? 'UPDATE' : 'CREATE', fromSupervisor: line?.supervisor?.name ?? null, toSupervisor: supervisor.name, fromDepartment: line?.department?.name ?? null, toDepartment: department.name };
      }
    }
    if (reporting && 'reportingManagerName' in reporting) {
      const next = typeof reporting.reportingManagerName === 'string' ? reporting.reportingManagerName.trim() || null : null;
      if ((user.reportingManager ?? null) !== next) plan.reporting.reportingManager = { from: user.reportingManager ?? null, to: next };
    }

    plan.changed = Boolean(
      plan.membership.create || plan.membership.promote || plan.membership.removeStalePrimary.length ||
      plan.roleAssignment.action === 'MOVE' || plan.roleAssignment.action === 'CREATE' ||
      (plan.reporting.line && plan.reporting.line.action !== 'NONE') || plan.reporting.reportingManager,
    );
    return plan;
  }

  /**
   * Aligns the projection with `User.departmentId` and records ONE typed audit event, inside the caller's transaction.
   * Nothing is written, and nothing is audited, when the projection already matches. Any refusal or failed write throws, which
   * rolls the caller's transaction back (the department change included).
   */
  async sync(tx: Db, userId: string, meta: DepartmentSyncMeta, reporting?: DepartmentSyncReporting): Promise<DepartmentSyncResult> {
    if (!meta?.actorId || !meta.reason?.trim() || !meta.operation) throw new BadRequestException('Department synchronization needs an actor, an operation and a reason');
    // Serialise concurrent changes to this person: the plan below is read under the lock.
    await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;
    const plan = await this.plan(tx, userId, reporting);
    if (plan.blockers.length) {
      const system = plan.blockers.some((b) => b.startsWith('SYSTEM_ACCOUNT') || b.startsWith('DEPARTMENT_NOT_FOUND'));
      const error = { message: plan.blockers.join('; '), code: 'DEPARTMENT_SYNC_REFUSED', blockers: plan.blockers };
      throw system ? new BadRequestException(error) : new ConflictException(error);
    }
    if (!plan.changed) return { ...plan, applied: false, auditEventId: null };

    const user = await tx.user.findUnique({ where: { id: userId }, select: { departmentId: true, roleId: true } });
    const departmentId = user.departmentId as string;
    const conflict = (what: string) => new ConflictException({ message: `The organisation record for this person changed while it was being aligned (${what}). Nothing was written; try again.`, code: 'DEPARTMENT_SYNC_CONFLICT' });

    // membership: create or promote the target first, then remove the stale primary
    if (plan.membership.create) {
      await tx.userDepartmentMembership.create({ data: { id: membershipId(userId, departmentId), userId, departmentId, isPrimary: true, isDepartmentLead: false } });
    } else if (plan.membership.promote) {
      const promoted = await tx.userDepartmentMembership.updateMany({ where: { id: plan.membership.promote.id, userId, departmentId, isPrimary: false }, data: { isPrimary: true } });
      if (promoted.count !== 1) throw conflict('membership promotion');
    }
    for (const stale of plan.membership.removeStalePrimary) {
      const removed = await tx.userDepartmentMembership.deleteMany({ where: { id: stale.id, userId, isPrimary: true, NOT: { departmentId } } });
      if (removed.count !== 1) throw conflict('stale membership removal');
    }

    // role assignment: one primary, non-team row with the canonical role and the current department
    if (plan.roleAssignment.action === 'MOVE') {
      const moved = await tx.userRoleAssignment.updateMany({ where: { id: plan.roleAssignment.id, userId, isPrimary: true, teamId: null }, data: { departmentId, roleId: user.roleId } });
      if (moved.count !== 1) throw conflict('role assignment move');
    } else if (plan.roleAssignment.action === 'CREATE') {
      await tx.userRoleAssignment.create({ data: { id: randomUUID(), userId, roleId: user.roleId, departmentId, teamId: null, isPrimary: true } });
    }

    // optional reporting alignment
    const line = plan.reporting.line;
    if (line && line.action !== 'NONE' && reporting?.supervisorUserId) {
      if (line.action === 'CREATE') {
        await tx.organizationReportingLine.create({ data: { id: randomUUID(), subjectUserId: userId, supervisorId: reporting.supervisorUserId, departmentId, scopeKey: 'PRIMARY' } });
      } else {
        const updated = await tx.organizationReportingLine.updateMany({ where: { subjectUserId: userId, scopeKey: 'PRIMARY' }, data: { supervisorId: reporting.supervisorUserId, departmentId } });
        if (updated.count !== 1) throw conflict('reporting line');
      }
    }
    if (plan.reporting.reportingManager) {
      await tx.user.update({ where: { id: userId }, data: { reportingManager: plan.reporting.reportingManager.to } });
    }

    // one typed audit event, same transaction: only the facts of this change
    const event = await tx.operationalEvent.create({
      data: {
        actorId: meta.actorId,
        entityType: 'User',
        entityId: userId,
        action: OperationalAction.DEPARTMENT_MEMBERSHIP_SYNCED,
        fromState: plan.membership.previousPrimary ?? 'NONE',
        toState: plan.departmentName,
        metadata: {
          operation: meta.operation,
          reason: meta.reason.trim(),
          user: { id: userId, name: plan.userName },
          previousDepartment: plan.membership.previousPrimary,
          newDepartment: plan.departmentName,
          primaryMembership: {
            created: plan.membership.create?.departmentName ?? null,
            promoted: plan.membership.promote?.departmentName ?? null,
            removed: plan.membership.removeStalePrimary.map((m) => m.departmentName),
          },
          roleAssignment: plan.roleAssignment.action === 'NONE' ? null : { action: plan.roleAssignment.action, fromDepartment: plan.roleAssignment.fromDepartment, toDepartment: plan.roleAssignment.toDepartment },
          reportingLine: line && line.action !== 'NONE' ? { action: line.action, fromSupervisor: line.fromSupervisor, toSupervisor: line.toSupervisor, fromDepartment: line.fromDepartment, toDepartment: line.toDepartment } : null,
          reportingManager: plan.reporting.reportingManager,
        },
      },
      select: { id: true },
    });
    return { ...plan, applied: true, auditEventId: event.id };
  }

  /** True when `candidate` already reports to `subjectId` (directly or through any chain): making them supervisor would loop. */
  private async reportsUnder(db: Db, candidateId: string, subjectId: string): Promise<boolean> {
    const seen = new Set<string>();
    let current: string | null = candidateId;
    while (current && !seen.has(current)) {
      if (current === subjectId) return true;
      seen.add(current);
      const up: { supervisorId: string } | null = await db.organizationReportingLine.findUnique({ where: { subjectUserId_scopeKey: { subjectUserId: current, scopeKey: 'PRIMARY' } }, select: { supervisorId: true } });
      current = up?.supervisorId ?? null;
    }
    return false;
  }
}
