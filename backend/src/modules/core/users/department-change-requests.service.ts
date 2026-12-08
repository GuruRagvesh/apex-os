import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { NotificationType } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AccessPolicyService } from '../../../common/services/access-policy.service';
import { EventLoggerService } from '../../../common/services/event-logger.service';
import { TVAService } from '../../../common/services/tva.service';
import { NotificationEventService } from '../../operations/notifications/notification-event.service';
import { TeamsService } from '../../operations/team/teams.service';
import { UsersService } from './users.service';

/**
 * Departments redesign (owner rules, 29-30 Nov): hierarchy changes made from
 * the Departments page are approval REQUESTS on the existing change-request
 * table (EmployeeProfileChangeRequest), not instant edits.
 *
 *  TEAM_LEAD        "Make team lead of {team}". Approvers: the department's
 *                   Manager (its head) and HR (isHR, which includes HR Admin).
 *                   On approval the team's teamLeadId becomes the person; the
 *                   person's company role is not changed.
 *  DEPARTMENT_MOVE  Add a person to this department, whether they are in
 *                   another department or in none (owner, 7 Dec: every
 *                   addition is a request). Approvers: this department's
 *                   Manager (its head) and HR; Admin and Super Admin too, as
 *                   they hold every HR right. On approval the person's
 *                   departmentId changes through UsersService, and the
 *                   department's Team Leads get a notice for their record.
 *
 * One approval from any listed approver decides the request. Nobody approves a
 * request they raised or a request about themselves. Approvers are worked out
 * live (at listing and at approval), so a new department head or HR person
 * sees requests that are already waiting.
 */
export const HIERARCHY_REQUEST_TYPES = {
  TEAM_LEAD: 'TEAM_LEAD_ASSIGNMENT',
  DEPARTMENT_MOVE: 'DEPARTMENT_MOVE',
} as const;
export type HierarchyRequestKind = keyof typeof HIERARCHY_REQUEST_TYPES;
export const HIERARCHY_REQUEST_PENDING = 'PENDING_APPROVAL';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];
const TYPE_LABELS: Record<string, string> = {
  [HIERARCHY_REQUEST_TYPES.TEAM_LEAD]: 'Team lead',
  [HIERARCHY_REQUEST_TYPES.DEPARTMENT_MOVE]: 'Department move',
};

/** The single entry stored in `changes` for these request types. */
export interface HierarchyRequestDetail {
  kind: HierarchyRequestKind;
  field: 'teamLead' | 'departmentId';
  fieldLabel: string;
  oldValue: string | null;
  newValue: string;
  userId: string;
  userName: string;
  /** The department the request belongs to: the team's department, or the move's destination. */
  departmentId: string;
  departmentName: string;
  teamId?: string;
  teamName?: string;
  fromDepartmentId?: string;
  fromDepartmentName?: string;
  toDepartmentId?: string;
  toDepartmentName?: string;
}

export interface ApproverContext {
  id: string;
  isAdmin: boolean;
  isHR: boolean;
  headOf: Set<string>;
}

export function kindOf(requestType: string | null | undefined): HierarchyRequestKind | null {
  if (requestType === HIERARCHY_REQUEST_TYPES.TEAM_LEAD) return 'TEAM_LEAD';
  if (requestType === HIERARCHY_REQUEST_TYPES.DEPARTMENT_MOVE) return 'DEPARTMENT_MOVE';
  return null;
}

export function detailOf(request: any): HierarchyRequestDetail | null {
  const first = Array.isArray(request?.changes) ? request.changes[0] : null;
  return first && typeof first === 'object' && first.kind ? (first as HierarchyRequestDetail) : null;
}

/** The routing rule, in one place: who may approve or reject this request. */
export function canDecideHierarchyRequest(ctx: ApproverContext, request: any): boolean {
  const kind = kindOf(request?.requestType);
  const detail = detailOf(request);
  if (!kind || !detail) return false;
  if (request.requestedById === ctx.id || request.targetUserId === ctx.id) return false;
  if (kind === 'TEAM_LEAD') return ctx.isHR || ctx.headOf.has(detail.departmentId);
  return ctx.isAdmin || ctx.isHR || ctx.headOf.has(detail.toDepartmentId ?? detail.departmentId);
}

/** "move X from A to B", or "add X to B" when X had no department. */
function moveWords(detail: HierarchyRequestDetail): string {
  return detail.fromDepartmentId
    ? `move ${detail.userName} from ${detail.fromDepartmentName} to ${detail.toDepartmentName}`
    : `add ${detail.userName} to ${detail.toDepartmentName}`;
}

@Injectable()
export class DepartmentChangeRequestsService {
  constructor(
    private prisma: PrismaService,
    private access: AccessPolicyService,
    private eventLogger: EventLoggerService,
    @Inject(forwardRef(() => NotificationEventService))
    private notifications: NotificationEventService,
    private tva: TVAService,
    private moduleRef: ModuleRef,
    @Optional() private users?: UsersService,
  ) {}

  handles(request: any): boolean {
    return kindOf(request?.requestType) !== null;
  }

  private teams(): TeamsService {
    const service = this.moduleRef.get(TeamsService, { strict: false });
    if (!service) throw new Error('TeamsService is not available');
    return service;
  }

  private idOf(user: any): string {
    return user?.id ?? user?.sub;
  }

  private async actor(user: any) {
    const id = this.idOf(user);
    const actor = id ? await this.prisma.user.findUnique({ where: { id }, include: { role: true } }) : null;
    if (!actor || !actor.isActive) throw new ForbiddenException('Your account cannot make this request');
    return actor;
  }

  /** Database-hydrated approver facts (a stale token may lack isHR). */
  async approverContext(userId: string): Promise<ApproverContext> {
    const actor = await this.prisma.user.findUnique({ where: { id: userId }, include: { role: true } });
    const roleName = (actor as any)?.role?.name ?? '';
    const heads = actor?.isActive
      ? await this.prisma.managerDeptAccess.findMany({ where: { managerId: userId }, select: { departmentId: true } })
      : [];
    return {
      id: userId,
      isAdmin: Boolean(actor?.isActive) && ADMIN_ROLES.includes(roleName),
      isHR: Boolean(actor?.isActive) && Boolean(actor?.isHR),
      headOf: new Set((heads ?? []).map((h) => h.departmentId)),
    };
  }

  /** Active user ids who may decide a request of this shape (for notifications and the no-approver check). */
  private async approverIds(kind: HierarchyRequestKind, routeDepartmentId: string, excludeIds: string[]): Promise<string[]> {
    const heads = await this.prisma.managerDeptAccess.findMany({
      where: { departmentId: routeDepartmentId, manager: { isActive: true } },
      select: { managerId: true },
    });
    const or: any[] = [{ isHR: true }];
    if (kind === 'DEPARTMENT_MOVE') or.push({ role: { name: { in: ADMIN_ROLES } } });
    const headIds = (heads ?? []).map((h) => h.managerId);
    if (headIds.length) or.push({ id: { in: headIds } });
    const rows = await this.prisma.user.findMany({ where: { isActive: true, OR: or }, select: { id: true } });
    return [...new Set((rows ?? []).map((r) => r.id))].filter((id) => !excludeIds.includes(id));
  }

  private async assertNoPending(kind: HierarchyRequestKind, userId: string) {
    const pending = await this.prisma.employeeProfileChangeRequest.findFirst({
      where: { targetUserId: userId, requestType: HIERARCHY_REQUEST_TYPES[kind], status: HIERARCHY_REQUEST_PENDING },
      select: { id: true },
    });
    if (pending) {
      throw new ConflictException(kind === 'TEAM_LEAD'
        ? 'A team lead request for this person is already waiting for approval.'
        : 'A request to add this person to a department is already waiting for approval.');
    }
  }

  private cleanReason(reason: unknown): string | null {
    if (reason === undefined || reason === null) return null;
    if (typeof reason !== 'string') throw new BadRequestException('Reason must be text');
    const trimmed = reason.trim();
    if (trimmed.length > 1000) throw new BadRequestException('Reason must be at most 1000 characters');
    return trimmed || null;
  }

  private async createRequest(kind: HierarchyRequestKind, actor: any, detail: HierarchyRequestDetail, reason: string | null, routeDepartmentId: string) {
    const approvers = await this.approverIds(kind, routeDepartmentId, [actor.id, detail.userId]);
    if (approvers.length === 0) {
      throw new BadRequestException('Nobody else can approve this request yet. Assign the department a Manager or give someone HR access first.');
    }
    let request: any;
    try {
      request = await this.prisma.employeeProfileChangeRequest.create({
        data: {
          targetUserId: detail.userId,
          requestedById: actor.id,
          requestType: HIERARCHY_REQUEST_TYPES[kind],
          status: HIERARCHY_REQUEST_PENDING,
          changes: [detail] as any,
          reason,
          currentApproverId: null,
        },
      });
    } catch (error: any) {
      if (error?.code === 'P2002') {
        throw new ConflictException('A request for this person is already waiting for approval.');
      }
      throw error;
    }
    this.eventLogger.log({
      actorId: actor.id,
      entityType: 'EmployeeProfileChangeRequest',
      entityId: request.id,
      action: 'CHANGE_REQUEST_CREATED',
      metadata: { targetUserId: detail.userId, requestType: request.requestType, departmentId: detail.departmentId, teamId: detail.teamId },
    }).catch(() => {});
    const title = kind === 'TEAM_LEAD' ? 'Team lead request to approve' : detail.fromDepartmentId ? 'Department move request to approve' : 'Department addition to approve';
    const message = kind === 'TEAM_LEAD'
      ? `${actor.name} asked to make ${detail.userName} team lead of ${detail.teamName}.`
      : `${actor.name} asked to ${moveWords(detail)}.`;
    await Promise.all(approvers.map((approverId) => this.notifications.sendNotification(approverId, 'system', {
      title,
      message,
      type: NotificationType.INFO,
      link: '/admin/approvals',
      entityId: request.id,
      entityType: 'EmployeeProfileChangeRequest',
      dedupeKey: `hierarchy-request:${request.id}:${approverId}`,
    }).catch(() => {})));
    return this.present(request);
  }

  /** POST /teams/:id/lead-requests. ADMIN, SUPER_ADMIN, or a MANAGER whose scope includes the team's department. */
  async createTeamLeadRequest(teamId: string, body: { userId?: string; reason?: string }, requester: any) {
    const actor = await this.actor(requester);
    const userId = typeof body?.userId === 'string' ? body.userId : '';
    if (!userId) throw new BadRequestException('Choose the person to make team lead');
    const reason = this.cleanReason(body?.reason);
    const team = await this.teams().checkTeamLeadCandidate(teamId, userId);
    const roleName = (actor as any).role?.name ?? '';
    if (!ADMIN_ROLES.includes(roleName)) {
      const inScope = roleName === 'MANAGER'
        && (await this.access.managedDepartmentIds(actor as any)).includes(team.departmentId);
      if (!inScope) throw new ForbiddenException('You do not have permission to request a team lead in this department');
    }
    await this.assertNoPending('TEAM_LEAD', userId);
    const person = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true } });
    if (!person) throw new NotFoundException('Person not found');
    const detail: HierarchyRequestDetail = {
      kind: 'TEAM_LEAD',
      field: 'teamLead',
      fieldLabel: `Team lead of ${team.name}`,
      oldValue: team.teamLead?.name ?? null,
      newValue: person.name,
      userId,
      userName: person.name,
      departmentId: team.departmentId,
      departmentName: team.department?.name ?? '',
      teamId: team.id,
      teamName: team.name,
    };
    return this.createRequest('TEAM_LEAD', actor, detail, reason, team.departmentId);
  }

  /**
   * POST /departments/:id/move-requests. ADMIN, SUPER_ADMIN, or a MANAGER whose
   * scope includes the destination department. The person may be in another
   * department or in none: every addition waits for approval (owner, 7 Dec).
   */
  async createDepartmentMoveRequest(departmentId: string, body: { userId?: string; reason?: string }, requester: any) {
    const actor = await this.actor(requester);
    const userId = typeof body?.userId === 'string' ? body.userId : '';
    if (!userId) throw new BadRequestException('Choose the person to move');
    const reason = this.cleanReason(body?.reason);
    const to = await this.prisma.department.findUnique({ where: { id: departmentId }, select: { id: true, name: true } });
    if (!to) throw new NotFoundException('Department not found');
    const roleName = (actor as any).role?.name ?? '';
    if (!ADMIN_ROLES.includes(roleName)) {
      const inScope = roleName === 'MANAGER'
        && (await this.access.managedDepartmentIds(actor as any)).includes(departmentId);
      if (!inScope) throw new ForbiddenException('You do not have permission to request moves into this department');
    }
    const person = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, isActive: true, departmentId: true, department: { select: { id: true, name: true } } },
    });
    if (!person) throw new NotFoundException('Person not found');
    if (!person.isActive) throw new BadRequestException('Only an active person can be moved');
    if (person.departmentId === departmentId) throw new BadRequestException('This person is already in this department');
    await this.assertNoPending('DEPARTMENT_MOVE', userId);
    const fromName = person.departmentId ? person.department?.name ?? '' : '';
    const detail: HierarchyRequestDetail = {
      kind: 'DEPARTMENT_MOVE',
      field: 'departmentId',
      fieldLabel: 'Department',
      oldValue: person.departmentId ? fromName : 'No department',
      newValue: to.name,
      userId,
      userName: person.name,
      departmentId: to.id,
      departmentName: to.name,
      ...(person.departmentId ? { fromDepartmentId: person.departmentId, fromDepartmentName: fromName } : {}),
      toDepartmentId: to.id,
      toDepartmentName: to.name,
    };
    return this.createRequest('DEPARTMENT_MOVE', actor, detail, reason, to.id);
  }

  /**
   * GET /departments/:id/pending-requests: pending requests touching this
   * department, for the page's "request pending" chips. Same viewers as the
   * department detail: Admin and HR company-wide, a Manager or Team Lead for a
   * department in their scope.
   */
  async listDepartmentPending(departmentId: string, requester: any) {
    const dept = await this.prisma.department.findUnique({ where: { id: departmentId }, select: { id: true } });
    if (!dept) throw new NotFoundException('Department not found');
    if (!this.access.isHrOrAdmin(requester)) {
      const roleName = this.access.roleName(requester);
      const allowed = (roleName === 'MANAGER' || roleName === 'TEAM_LEAD')
        && (await this.access.managedDepartmentIds(requester)).includes(departmentId);
      if (!allowed) throw new ForbiddenException('You do not have permission to view this department');
    }
    const rows = await this.prisma.employeeProfileChangeRequest.findMany({
      where: { requestType: { in: Object.values(HIERARCHY_REQUEST_TYPES) }, status: HIERARCHY_REQUEST_PENDING },
      orderBy: { createdAt: 'asc' },
      include: { requestedBy: { select: { id: true, name: true } } },
    });
    return (rows ?? [])
      .filter((row: any) => {
        const d = detailOf(row);
        if (!d) return false;
        return d.departmentId === departmentId || d.fromDepartmentId === departmentId || d.toDepartmentId === departmentId;
      })
      .map((row: any) => {
        const d = detailOf(row)!;
        return {
          id: row.id,
          kind: kindOf(row.requestType),
          userId: row.targetUserId,
          userName: d.userName,
          teamId: d.teamId,
          teamName: d.teamName,
          fromDepartmentId: d.fromDepartmentId,
          fromDepartmentName: d.fromDepartmentName,
          toDepartmentId: d.toDepartmentId,
          toDepartmentName: d.toDepartmentName,
          requestedById: row.requestedById,
          requestedByName: row.requestedBy?.name ?? null,
          reason: row.reason ?? null,
          createdAt: row.createdAt,
        };
      });
  }

  /** Adds readable labels for the Pending approvals screen. */
  present<T extends Record<string, any>>(request: T): T & { kind: HierarchyRequestKind | null; requestTypeLabel: string } {
    const kind = kindOf(request?.requestType);
    return { ...request, kind, requestTypeLabel: TYPE_LABELS[request?.requestType] ?? request?.requestType };
  }

  /** Keeps only the hierarchy requests this approver may decide, and labels them. */
  async filterForApprover(userId: string, rows: any[]): Promise<any[]> {
    if (!rows.some((row) => this.handles(row))) return rows;
    const ctx = await this.approverContext(userId);
    return rows
      .filter((row) => !this.handles(row) || canDecideHierarchyRequest(ctx, row))
      .map((row) => (this.handles(row) ? this.present(row) : row));
  }

  private async assertCanDecide(request: any, requester: any) {
    const ctx = await this.approverContext(this.idOf(requester));
    if (!canDecideHierarchyRequest(ctx, request)) {
      throw new ForbiddenException('Not authorized to decide this request');
    }
  }

  async approve(request: any, requester: any, note?: string) {
    if (request.status !== HIERARCHY_REQUEST_PENDING) throw new ConflictException('This request has already been processed');
    await this.assertCanDecide(request, requester);
    const approverId = this.idOf(requester);
    const detail = detailOf(request);
    if (!detail) throw new BadRequestException('This request is incomplete; reject it instead');

    // Claim first so two approvers cannot both apply it; put it back if applying fails.
    const claimed = await this.prisma.employeeProfileChangeRequest.updateMany({
      where: { id: request.id, status: HIERARCHY_REQUEST_PENDING },
      data: { status: 'APPROVED', adminApproverId: approverId, adminDecision: 'APPROVED', approvedAt: this.tva.now(), currentApproverId: null },
    });
    if (!claimed?.count) throw new ConflictException('This request has already been processed');
    try {
      await this.apply(request, detail, approverId);
    } catch (error) {
      await this.prisma.employeeProfileChangeRequest.update({
        where: { id: request.id },
        data: { status: HIERARCHY_REQUEST_PENDING, adminApproverId: null, adminDecision: null, approvedAt: null },
      });
      throw error;
    }

    this.eventLogger.log({
      actorId: approverId,
      entityType: 'EmployeeProfileChangeRequest',
      entityId: request.id,
      action: 'CHANGE_REQUEST_APPROVED',
      metadata: { newStatus: 'APPROVED', note, requestType: request.requestType, targetUserId: request.targetUserId },
    }).catch(() => {});
    const message = detail.kind === 'TEAM_LEAD'
      ? `${detail.userName} is now team lead of ${detail.teamName}.`
      : detail.fromDepartmentId
        ? `${detail.userName} moved from ${detail.fromDepartmentName} to ${detail.toDepartmentName}.`
        : `${detail.userName} was added to ${detail.toDepartmentName}.`;
    for (const recipient of new Set([request.requestedById, request.targetUserId])) {
      await this.notifications.sendNotification(recipient, 'system', {
        title: detail.kind === 'TEAM_LEAD' ? 'Team lead request approved' : detail.fromDepartmentId ? 'Department move approved' : 'Department addition approved',
        message,
        type: NotificationType.INFO,
        entityId: request.id,
        entityType: 'EmployeeProfileChangeRequest',
      }).catch(() => {});
    }
    if (detail.kind === 'DEPARTMENT_MOVE') await this.notifyTeamLeads(request, detail, approverId);
    return this.present({ ...request, status: 'APPROVED', adminApproverId: approverId, adminDecision: 'APPROVED' });
  }

  /** Record copy (owner, 7 Dec): the department's Team Leads hear about every approved addition. No action needed from them. */
  private async notifyTeamLeads(request: any, detail: HierarchyRequestDetail, approverId: string) {
    const toId = detail.toDepartmentId ?? detail.departmentId;
    const teams = await this.prisma.team.findMany({
      where: { departmentId: toId, isActive: true, teamLeadId: { not: null }, teamLead: { isActive: true } },
      select: { teamLeadId: true },
    });
    const skip = new Set([request.requestedById, request.targetUserId, approverId]);
    const leads = [...new Set((teams ?? []).map((t) => t.teamLeadId as string))].filter((id) => !skip.has(id));
    const added = detail.fromDepartmentId
      ? `${detail.userName} moved from ${detail.fromDepartmentName} to ${detail.toDepartmentName}.`
      : `${detail.userName} was added to ${detail.toDepartmentName}.`;
    await Promise.all(leads.map((leadId) => this.notifications.sendNotification(leadId, 'system', {
      title: `New member in ${detail.toDepartmentName}`,
      message: `${added} For your record; nothing to do.`,
      type: NotificationType.INFO,
      entityId: request.id,
      entityType: 'EmployeeProfileChangeRequest',
      dedupeKey: `hierarchy-record:${request.id}:${leadId}`,
    }).catch(() => {})));
  }

  private async apply(request: any, detail: HierarchyRequestDetail, approverId: string) {
    if (detail.kind === 'TEAM_LEAD') {
      if (!detail.teamId) throw new BadRequestException('This request has no team; reject it instead');
      await this.teams().applyApprovedTeamLead(detail.teamId, request.targetUserId);
      return;
    }
    const person = await this.prisma.user.findUnique({ where: { id: request.targetUserId }, select: { departmentId: true, isActive: true } });
    if (!person) throw new NotFoundException('Person not found');
    if ((person.departmentId ?? null) !== (detail.fromDepartmentId ?? null)) {
      throw new ConflictException('This person changed department after the request was made. Reject this request.');
    }
    if (!this.users) throw new Error('UsersService is not available');
    await this.users.update(request.targetUserId, { departmentId: detail.toDepartmentId }, approverId);
  }

  async reject(request: any, requester: any, reasonValue?: string) {
    if (request.status !== HIERARCHY_REQUEST_PENDING) throw new ConflictException('This request has already been processed');
    await this.assertCanDecide(request, requester);
    const approverId = this.idOf(requester);
    const reason = typeof reasonValue === 'string' ? reasonValue.trim() : '';
    const updated = await this.prisma.employeeProfileChangeRequest.update({
      where: { id: request.id },
      data: {
        status: 'REJECTED', rejectionReason: reason || null, rejectedAt: this.tva.now(),
        adminApproverId: approverId, adminDecision: 'REJECTED', currentApproverId: null,
      },
    });
    this.eventLogger.log({
      actorId: approverId,
      entityType: 'EmployeeProfileChangeRequest',
      entityId: request.id,
      action: 'CHANGE_REQUEST_REJECTED',
      metadata: { reason, requestType: request.requestType },
    }).catch(() => {});
    const detail = detailOf(request);
    const what = detail?.kind === 'TEAM_LEAD'
      ? `making ${detail.userName} team lead of ${detail.teamName}`
      : detail?.fromDepartmentId
        ? `moving ${detail.userName} to ${detail.toDepartmentName}`
        : `adding ${detail?.userName ?? 'this person'} to ${detail?.toDepartmentName ?? 'a department'}`;
    await this.notifications.sendNotification(request.requestedById, 'system', {
      title: 'Request rejected',
      message: `Your request for ${what} was rejected.${reason ? ` Reason: ${reason}` : ''}`,
      type: NotificationType.INFO,
      entityId: request.id,
      entityType: 'EmployeeProfileChangeRequest',
    }).catch(() => {});
    return this.present(updated);
  }
}
