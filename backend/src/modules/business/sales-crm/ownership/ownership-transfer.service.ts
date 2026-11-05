import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { ownershipRequestScopeWhere, SalesAccessService } from '../../../../common/services/sales-access.service';
import { EventLoggerService, OperationalAction } from '../../../../common/services/event-logger.service';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { SalesCrmDeliveryEnvelope } from '../common/sales-crm-common.types';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { lockLead, lockOwnershipRequest } from '../common/sales-crm-row-locks';
import { LeadAccessPolicy } from '../leads/lead-access.policy';
import { LeadOwnerEligibilityService } from '../leads/lead-owner-eligibility.service';
import { recordActivityMonotonically } from '../leads/lead-activity-clock';
import { LeadOwnershipRecorder } from '../leads/lead-ownership.recorder';
import { CreateOwnershipRequestDto } from './dto/create-ownership-request.dto';
import { OwnershipDecisionDto, OwnershipRequestListQueryDto } from './dto/ownership-decision.dto';
import { OwnershipApproverResolver } from './ownership-approver.resolver';

type Decision = 'APPROVED' | 'REJECTED';

const REQUEST_INCLUDE = {
  lead: { select: { id: true, company: true, leadStage: true, deletedAt: true } },
  requestedBy: { select: { id: true, name: true } },
  fromOwner: { select: { id: true, name: true, departmentId: true } },
  toOwner: { select: { id: true, name: true, departmentId: true } },
  approvals: {
    include: { approver: { select: { id: true, name: true } }, department: { select: { id: true, name: true } } },
    orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
  },
} satisfies Prisma.SalesCrmOwnershipTransferRequestInclude;

const LIST_LIMIT = 500;

/** Ownership request shape returned by every route: migration columns are internal and are removed. */
export function toOwnershipRequestView(request: any) {
  const { legacyId, legacyRequestedById, legacyFromOwnerId, legacyToOwnerId, migrationBatchId, ...rest } = request;
  void legacyId; void legacyRequestedById; void legacyFromOwnerId; void legacyToOwnerId; void migrationBatchId;
  return {
    ...rest,
    leadArchived: Boolean(request.lead?.deletedAt),
    lead: request.lead ? { id: request.lead.id, company: request.lead.company, leadStage: request.lead.leadStage } : request.lead,
    approvals: (request.approvals ?? []).map((approval: any) => {
      const { legacyId: approvalLegacyId, legacyApproverId, migrationBatchId: approvalBatch, ...approvalRest } = approval;
      void approvalLegacyId; void legacyApproverId; void approvalBatch;
      return approvalRest;
    }),
  };
}

/**
 * Ownership-transfer approval workflow (WP-11a). Ported from the standalone
 * CRM's OwnershipTransferService with three deliberate differences:
 *
 *  - Request creation takes the lead row lock before checking for a pending
 *    request, so two simultaneous requests serialise and only one becomes
 *    PENDING (the source read-then-wrote and could create both).
 *  - A decision takes the request row lock first. Two approvers deciding at the
 *    same moment run one after the other, so the last approval always sees the
 *    first one and completes the request (the source could leave it PENDING
 *    forever). Reject and final approval take the same lock, so they cannot race.
 *  - Final approval re-checks, under the lock, that the lead is not archived,
 *    still belongs to the requested-from owner and that the proposed owner is
 *    still active and eligible to own leads (LeadOwnerEligibilityService); otherwise 409 and nothing changes (D11-2). There is no
 *    cancellation (D11-2) and no new direct-change route (D11-3).
 *
 * Admin and Super Admin may decide a request they are not assigned to; that
 * decides every remaining approval and is audited as an override (D11-4), unless
 * they are the requester, current owner or proposed owner (separation of duties).
 * Requests and decisions are audit-only events (D11-6).
 */
@Injectable()
export class OwnershipTransferService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalesAccessService,
    private readonly policy: LeadAccessPolicy,
    private readonly resolver: OwnershipApproverResolver,
    private readonly recorder: LeadOwnershipRecorder,
    private readonly events: SalesCrmEventsService,
    private readonly eventLogger: EventLoggerService,
    private readonly ownerEligibility: LeadOwnerEligibilityService,
  ) {}

  async create(leadId: string, dto: CreateOwnershipRequestDto, user: any) {
    const lead = await this.access.findAccessibleLead(leadId, user, { owner: { select: { id: true, departmentId: true } } }, 'read');
    if (lead.ownerId !== user.id) {
      throw new ForbiddenException('Only the current owner can request an ownership transfer');
    }
    if (dto.newOwnerId === lead.ownerId) throw new BadRequestException('The selected user already owns this lead');

    const target = await this.prisma.user.findUnique({ where: { id: dto.newOwnerId }, select: { id: true, isActive: true, departmentId: true } });
    if (!target || !target.isActive) throw new BadRequestException('New owner is not active');
    // The proposed owner must be someone who may own leads right now (the same rule as every other owner change).
    await this.ownerEligibility.assertEligible(target.id, 'New owner');
    if (!lead.owner?.departmentId || !target.departmentId) {
      throw new BadRequestException('Both owners must belong to a department before transfer');
    }
    const departmentIds = [lead.owner.departmentId];
    if (target.departmentId !== lead.owner.departmentId) departmentIds.push(target.departmentId);

    // Nothing is written until every affected department has an eligible approver.
    const approvers = await this.resolver.resolve(departmentIds, [...new Set([lead.ownerId, user.id, target.id])]);
    const reason = dto.reason.trim();
    const now = new Date();

    const outcome = await this.prisma.$transaction(async (tx) => {
      const locked = await lockLead(tx, leadId);
      if (!locked || locked.deletedAt) throw new NotFoundException('Lead not found');
      if (locked.ownerId !== user.id) {
        throw new ConflictException({ code: SALES_CRM_ERROR.OWNERSHIP_STALE, message: 'The lead owner changed. Reload the lead and try again.' });
      }
      const stillActive = await tx.user.findUnique({ where: { id: target.id }, select: { isActive: true } });
      if (!stillActive?.isActive) throw new BadRequestException('New owner is not active');
      await this.ownerEligibility.assertEligible(target.id, 'New owner');

      const pending = await tx.salesCrmOwnershipTransferRequest.findFirst({ where: { leadId, status: 'PENDING' }, select: { id: true } });
      if (pending) {
        throw new ConflictException({ code: SALES_CRM_ERROR.OWNERSHIP_REQUEST_PENDING, message: 'A pending ownership transfer already exists for this lead' });
      }

      const created = await tx.salesCrmOwnershipTransferRequest.create({
        data: {
          leadId,
          requestedById: user.id,
          fromOwnerId: lead.ownerId,
          toOwnerId: target.id,
          reason,
          crossDepartment: departmentIds.length === 2,
          approvals: { create: approvers },
        },
        include: REQUEST_INCLUDE,
      });
      await recordActivityMonotonically(tx, leadId, now);
      await tx.leadActivity.create({
        data: { leadId, activityType: 'Ownership Transfer Requested', comment: reason, stage: lead.leadStage, createdById: user.id, occurredAt: now },
      });
      const envelopes = await this.events.record(tx, {
        eventType: 'lead.owner_transfer_requested',
        aggregateId: leadId,
        actorId: user.id,
        leadId,
        title: 'Ownership transfer requested',
        message: `An ownership transfer was requested for ${lead.company}`,
        metadata: { requestId: created.id, fromOwnerId: lead.ownerId, toOwnerId: target.id, approverIds: approvers.map((a) => a.approverId) },
      });
      return { created, envelopes };
    });

    this.events.deliverAfterCommit(outcome.envelopes);
    return toOwnershipRequestView(outcome.created);
  }

  async list(query: OwnershipRequestListQueryDto, user: any) {
    const scope = ownershipRequestScopeWhere(user.id, this.policy.isAdmin(user));
    const filters: Prisma.SalesCrmOwnershipTransferRequestWhereInput[] = [scope];
    if (query?.status) filters.push({ status: query.status });
    if (query?.leadId) filters.push({ leadId: query.leadId });
    const requests = await this.prisma.salesCrmOwnershipTransferRequest.findMany({
      where: { AND: filters },
      include: REQUEST_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: LIST_LIMIT,
    });
    return requests.map(toOwnershipRequestView);
  }

  approve(id: string, dto: OwnershipDecisionDto, user: any) {
    return this.decide(id, 'APPROVED', dto, user);
  }

  reject(id: string, dto: OwnershipDecisionDto, user: any) {
    return this.decide(id, 'REJECTED', dto, user);
  }

  private async decide(id: string, decision: Decision, dto: OwnershipDecisionDto, user: any) {
    // 1. Visibility and authority, from a plain read. Everything that decides the
    //    outcome is checked again under the row lock below.
    const isAdmin = this.policy.isAdmin(user);
    const scope = ownershipRequestScopeWhere(user.id, isAdmin);
    const seen = await this.prisma.salesCrmOwnershipTransferRequest.findFirst({ where: { AND: [{ id }, scope] }, include: { approvals: true } });
    if (!seen) throw new NotFoundException('Ownership request not found');
    // Separation of duties: the requester, the current owner and the proposed owner can never decide
    // this request, not even as an Admin / Super Admin override.
    if ([seen.requestedById, seen.fromOwnerId, seen.toOwnerId].includes(user.id)) {
      throw new ForbiddenException({
        code: SALES_CRM_ERROR.OWNERSHIP_SELF_APPROVAL,
        message: 'You cannot approve or reject an ownership transfer you requested, currently own or would receive',
      });
    }
    const ownApproval = seen.approvals.find((approval) => approval.approverId === user.id);
    const override = !ownApproval && isAdmin;
    if (!ownApproval && !override) {
      throw new ForbiddenException('Only an assigned approver can decide this request');
    }
    if (seen.status !== 'PENDING') {
      throw new BadRequestException({ code: SALES_CRM_ERROR.OWNERSHIP_INVALID_TRANSITION, message: 'Ownership request is no longer pending' });
    }
    if (ownApproval && ownApproval.decision !== 'PENDING') {
      throw new BadRequestException({ code: SALES_CRM_ERROR.OWNERSHIP_INVALID_TRANSITION, message: 'This approval has already been decided' });
    }

    const comment = dto.comment?.trim() || undefined;
    const outcome = await this.prisma.$transaction(async (tx) => {
      // 2. Serialise every decision on this request.
      const locked = await lockOwnershipRequest(tx, id);
      if (!locked) throw new NotFoundException('Ownership request not found');
      if (locked.status !== 'PENDING') {
        throw new ConflictException({ code: SALES_CRM_ERROR.OWNERSHIP_REQUEST_CONFLICT, message: 'The ownership request was decided by someone else. Reload and check its outcome.' });
      }
      const request = await tx.salesCrmOwnershipTransferRequest.findUniqueOrThrow({ where: { id }, include: { approvals: true } });
      const mine = request.approvals.find((approval) => approval.approverId === user.id);
      const targets = mine ? [mine] : request.approvals.filter((approval) => approval.decision === 'PENDING');
      if (targets.length === 0 || targets.some((approval) => approval.decision !== 'PENDING')) {
        throw new ConflictException({ code: SALES_CRM_ERROR.OWNERSHIP_REQUEST_CONFLICT, message: 'This approval was already decided. Reload and check its outcome.' });
      }

      const now = new Date();
      const marked = await tx.salesCrmOwnershipTransferApproval.updateMany({
        where: { id: { in: targets.map((approval) => approval.id) }, decision: 'PENDING' },
        data: { decision, comment, decidedAt: now },
      });
      if (marked.count !== targets.length) {
        throw new ConflictException({ code: SALES_CRM_ERROR.OWNERSHIP_REQUEST_CONFLICT, message: 'This approval was already decided. Reload and check its outcome.' });
      }
      const meta = { requestId: id, override, ...(override ? { originalApproverIds: targets.map((approval) => approval.approverId) } : {}) };

      let envelopes: SalesCrmDeliveryEnvelope[];
      let ownerChange: { from: string; to: string } | undefined;
      if (decision === 'REJECTED') {
        await this.closeRequest(tx, id, 'REJECTED', now);
        envelopes = await this.events.record(tx, {
          eventType: 'lead.owner_transfer_rejected', aggregateId: request.leadId, actorId: user.id, leadId: request.leadId,
          title: 'Ownership transfer rejected', message: 'An ownership transfer request was rejected', metadata: meta,
        });
      } else {
        const remaining = await tx.salesCrmOwnershipTransferApproval.count({ where: { requestId: id, decision: { not: 'APPROVED' } } });
        if (remaining > 0) {
          envelopes = await this.events.record(tx, {
            eventType: 'lead.owner_transfer_partially_approved', aggregateId: request.leadId, actorId: user.id, leadId: request.leadId,
            title: 'Ownership transfer partially approved', message: 'An ownership transfer request was approved by one department', metadata: meta,
          });
        } else {
          const completed = await this.complete(tx, request, user.id, now, meta);
          envelopes = completed.envelopes;
          ownerChange = completed.ownerChange;
        }
      }
      const result = await tx.salesCrmOwnershipTransferRequest.findUniqueOrThrow({ where: { id }, include: REQUEST_INCLUDE });
      return { result, envelopes, ownerChange, leadId: request.leadId };
    });

    this.events.deliverAfterCommit(outcome.envelopes);
    if (outcome.ownerChange) {
      this.eventLogger.log({
        actorId: user.id, entityType: 'Lead', entityId: outcome.leadId, action: OperationalAction.LEAD_OWNER_CHANGED,
        fromState: outcome.ownerChange.from, toState: outcome.ownerChange.to,
      }).catch(() => {});
    }
    return toOwnershipRequestView(outcome.result);
  }

  /** Final approval: stale checks, owner change, history, former-owner grant, activity, request status. Runs under the request lock. */
  private async complete(
    tx: Prisma.TransactionClient,
    request: { id: string; leadId: string; fromOwnerId: string | null; toOwnerId: string | null; reason: string },
    actorId: string,
    now: Date,
    meta: Record<string, unknown>,
  ) {
    const stale = (message: string) => new ConflictException({ code: SALES_CRM_ERROR.OWNERSHIP_STALE, message });

    if (!request.fromOwnerId || !request.toOwnerId) throw stale('This request has no current or proposed owner and cannot be approved');
    const lockedLead = await lockLead(tx, request.leadId);
    if (!lockedLead || lockedLead.deletedAt) throw stale('The lead was archived');
    if (lockedLead.ownerId !== request.fromOwnerId) throw stale('The lead owner changed since this request was made');
    const toOwner = await tx.user.findUnique({ where: { id: request.toOwnerId }, select: { id: true, isActive: true, departmentId: true } });
    if (!toOwner || !toOwner.isActive) throw stale('The proposed owner is no longer active');
    // Access may have been revoked since the request was made. Throwing here rolls back the approval mark too.
    if (!(await this.ownerEligibility.isEligible(toOwner.id))) throw stale('The proposed owner no longer has Sales CRM access to own leads');

    const lead = await tx.lead.findUniqueOrThrow({ where: { id: request.leadId }, select: { company: true, leadStage: true } });
    const moved = await tx.lead.updateMany({
      where: { id: request.leadId, ownerId: request.fromOwnerId, deletedAt: null },
      data: { ownerId: toOwner.id, departmentId: toOwner.departmentId },
    });
    if (moved.count !== 1) throw stale('The lead owner changed since this request was made');

    await this.recorder.record(tx, {
      leadId: request.leadId, fromOwnerId: request.fromOwnerId, toOwnerId: toOwner.id, actorId,
      reason: request.reason, stage: lead.leadStage, transferRequestId: request.id, occurredAt: now,
    });
    await recordActivityMonotonically(tx, request.leadId, now);
    await this.closeRequest(tx, request.id, 'APPROVED', now);
    const envelopes = await this.events.record(tx, {
      eventType: 'lead.owner_changed', aggregateId: request.leadId, actorId, leadId: request.leadId,
      title: 'Lead owner changed', message: `${lead.company} was reassigned`,
      metadata: { ...meta, transferRequestId: request.id, fromOwnerId: request.fromOwnerId, toOwnerId: toOwner.id },
    });
    return { envelopes, ownerChange: { from: request.fromOwnerId, to: toOwner.id } };
  }

  private async closeRequest(tx: Prisma.TransactionClient, id: string, status: Decision, now: Date) {
    const closed = await tx.salesCrmOwnershipTransferRequest.updateMany({ where: { id, status: 'PENDING' }, data: { status, completedAt: now } });
    if (closed.count !== 1) {
      throw new ConflictException({ code: SALES_CRM_ERROR.OWNERSHIP_REQUEST_CONFLICT, message: 'The ownership request was decided by someone else. Reload and check its outcome.' });
    }
  }
}
