import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesAccessService } from '../../../../common/services/sales-access.service';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { SalesCrmIdempotencyService } from '../common/sales-crm-idempotency.service';
import { runIdempotently } from '../common/sales-crm-idempotent-run';
import { assertNotStale, parseExpectedUpdatedAt } from '../common/sales-crm-record-access';
import { LeadAccessPolicy } from '../leads/lead-access.policy';
import { recordActivityMonotonically } from '../leads/lead-activity-clock';
import { DEAL_STAGES } from './deal.constants';
import { canViewDealMoney, toDealRowView } from './deal-view';
import { CreateDealDto, DealListQueryDto, UpdateDealDto } from './dto/deal.dto';

const LEAD_FOR_ROW = { select: { id: true, company: true, ownerId: true, leadStage: true, owner: { select: { id: true, name: true } } } } as const;

/** Round to two decimals the way the numeric(15,2) column does (the DTO already rejects more than two). */
const money = (value: number) => new Prisma.Decimal(value.toFixed(2));

/**
 * Deals (WP-14), ported from the standalone CRM's `addDeal` / `updateDeal` and its "load every lead" Deals page.
 *
 * - The list is the deals of the leads the caller's record scope reaches (never "all leads, then filter"), paged, with money
 *   `null` unless the caller has `deals.amount.view` or owns the lead.
 * - Create and update need the lead's owner or an admin (a former owner is read-only) and the `deals.work` action.
 * - Money is dual-written: the Float `value` and the Decimal `value_next` always change together, and reads use `value_next`
 *   (WP-06 expand, WP-14 switch, WP-23 contract). Changing the amount needs money visibility.
 * - Moving a deal to Won records who won it (and their department, and their team when they are in exactly one); moving it
 *   to Lost clears that attribution; any other stage clears both. Re-saving a Won deal keeps its original winner.
 * - Create is idempotent on `creationRequestId`; update is guarded by `expectedUpdatedAt` under a row lock, so a stale edit
 *   writes nothing and two simultaneous edits cannot both win.
 */
@Injectable()
export class DealsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalesAccessService,
    private readonly policy: LeadAccessPolicy,
    private readonly events: SalesCrmEventsService,
    private readonly idempotency: SalesCrmIdempotencyService,
  ) {}

  async list(query: DealListQueryDto, user: any) {
    const leadWhere = await this.access.buildLeadWhereForUser({}, user);
    const where: Prisma.DealWhereInput = {
      lead: query.search ? { AND: [leadWhere, { company: { contains: query.search, mode: 'insensitive' } }] } : leadWhere,
      ...(query.stage ? { stage: query.stage } : {}),
      ...(query.paymentStatus ? { paymentStatus: query.paymentStatus } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.leadId ? { leadId: query.leadId } : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.deal.count({ where }),
      this.prisma.deal.findMany({
        where, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize,
        include: { lead: LEAD_FOR_ROW },
      }),
    ]);
    return { items: rows.map((row) => toDealRowView(row, user, this.policy)), total, page: query.page, pageSize: query.pageSize };
  }

  async create(leadId: string, dto: CreateDealDto, user: any) {
    const lead = await this.access.findAccessibleLead(leadId, user, undefined, 'write');
    if (!this.policy.canMutate(lead, user)) throw new ForbiddenException('Only the lead owner or an admin can add a deal to this lead');
    await this.assertRequirementBelongs(this.prisma, leadId, dto.requirementId);

    const stage = dto.stage ?? DEAL_STAGES[0];
    const paymentStatus = dto.paymentStatus ?? 'Pending';
    const value = dto.value ?? 0;
    const { creationRequestId, ...fields } = dto;
    const created = await runIdempotently({ prisma: this.prisma, idempotency: this.idempotency, events: this.events }, {
      scope: 'deal-create',
      actorId: user.id,
      rawKey: creationRequestId,
      payload: { leadId, actorId: user.id, dto: fields },
      // A deal has no request-id column: the first request's row is the newest one this person created on the lead after the key was claimed.
      replay: async (claimedAt) => {
        const found = await this.prisma.deal.findFirst({ where: { leadId, stage, createdAt: { gte: claimedAt } }, orderBy: { createdAt: 'desc' } });
        return found ? { id: found.id } : null;
      },
      run: async (tx) => {
        const now = new Date();
        const row = await tx.deal.create({
          data: {
            leadId, requirementId: dto.requirementId, stage, status: dto.status ?? 'Active', paymentStatus,
            value, valueNext: money(value),
            expectedCloseAt: dto.expectedCloseAt ? new Date(dto.expectedCloseAt) : undefined,
            ...(stage === 'Won' ? { wonAt: now, ...(await this.attribution(tx, user)) } : {}),
            ...(stage === 'Lost' ? { lostAt: now } : {}),
          },
        });
        await recordActivityMonotonically(tx, leadId, now);
        await tx.leadActivity.create({
          data: { leadId, activityType: 'Deal Added', comment: `Deal moved to ${stage}`, stage: lead.leadStage, message: `Payment status: ${paymentStatus}`, createdById: user.id, occurredAt: now },
        });
        const envelopes = await this.events.record(tx, {
          eventType: 'deal.created', aggregateId: row.id, actorId: user.id, leadId,
          title: 'Deal created', message: `${user.name ?? 'Someone'} created a deal (${stage}) for ${lead.company}`, actionUrl: '/sales-crm/deals', metadata: { leadId, stage },
        });
        return { result: { id: row.id }, envelopes };
      },
    });
    return this.detail(created.id, user);
  }

  async update(id: string, dto: UpdateDealDto, user: any) {
    const expected = parseExpectedUpdatedAt(dto.expectedUpdatedAt);
    const existing = await this.prisma.deal.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Deal not found');
    // An out-of-scope lead answers like a missing deal (no existence leak); a lead the caller can see but not change is 403.
    const lead = await this.access.findAccessibleLead(existing.leadId, user, undefined, 'read').catch(() => { throw new NotFoundException('Deal not found'); });
    if (!this.policy.canMutate(lead, user)) throw new ForbiddenException('Only the lead owner or an admin can change this deal');

    const changed = (Object.keys(dto) as (keyof UpdateDealDto)[]).filter((key) => key !== 'expectedUpdatedAt' && dto[key] !== undefined);
    if (changed.length === 0) throw new BadRequestException('Provide at least one field to change');
    if (dto.value !== undefined && !canViewDealMoney(lead, user)) {
      throw new ForbiddenException({ code: SALES_CRM_ERROR.DEAL_AMOUNT_FORBIDDEN, message: 'You are not allowed to change deal amounts on this lead.' });
    }

    const envelopes = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string; updatedAt: Date; stage: string }[]>`SELECT id, "updatedAt", stage FROM "sales_deals" WHERE id = ${id} FOR UPDATE`;
      const locked = rows[0];
      if (!locked) throw new NotFoundException('Deal not found');
      assertNotStale(expected, locked.updatedAt);
      if (dto.requirementId) await this.assertRequirementBelongs(tx, existing.leadId, dto.requirementId);

      const now = new Date();
      const stageChange = dto.stage !== undefined && dto.stage !== locked.stage;
      const data: Prisma.DealUncheckedUpdateInput = {
        ...(dto.stage !== undefined ? { stage: dto.stage } : {}),
        ...(dto.paymentStatus !== undefined ? { paymentStatus: dto.paymentStatus } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.requirementId !== undefined ? { requirementId: dto.requirementId } : {}),
        ...(dto.expectedCloseAt !== undefined ? { expectedCloseAt: dto.expectedCloseAt === null ? null : new Date(dto.expectedCloseAt) } : {}),
        ...(dto.value !== undefined ? { value: dto.value, valueNext: money(dto.value) } : {}),
      };
      if (stageChange && dto.stage === 'Won') Object.assign(data, { wonAt: now, lostAt: null, ...(await this.attribution(tx, user)) });
      else if (stageChange && dto.stage === 'Lost') Object.assign(data, { lostAt: now, wonAt: null, wonById: null, wonByDepartmentId: null, wonByTeamId: null });
      else if (stageChange) Object.assign(data, { wonAt: null, lostAt: null, wonById: null, wonByDepartmentId: null, wonByTeamId: null });
      await tx.deal.update({ where: { id }, data });
      await recordActivityMonotonically(tx, existing.leadId, now);
      await tx.leadActivity.create({
        data: {
          leadId: existing.leadId, activityType: 'Deal Updated', stage: lead.leadStage, createdById: user.id, occurredAt: now,
          comment: dto.stage !== undefined ? `Deal moved to ${dto.stage}` : 'Deal details updated',
          message: dto.paymentStatus !== undefined ? `Payment status: ${dto.paymentStatus}` : undefined,
        },
      });
      return this.events.record(tx, {
        eventType: 'deal.updated', aggregateId: id, actorId: user.id, leadId: existing.leadId,
        title: 'Deal updated', message: `${user.name ?? 'Someone'} updated a deal for ${lead.company}`, actionUrl: '/sales-crm/deals', metadata: { leadId: existing.leadId, stage: dto.stage ?? locked.stage },
      });
    });
    this.events.deliverAfterCommit(envelopes);
    return this.detail(id, user);
  }

  private async detail(id: string, user: any) {
    const row = await this.prisma.deal.findUnique({ where: { id }, include: { lead: LEAD_FOR_ROW } });
    if (!row) throw new NotFoundException('Deal not found');
    return toDealRowView(row, user, this.policy);
  }

  /** The requirement must belong to the same lead (the source's validateRequirementLink). */
  private async assertRequirementBelongs(db: Prisma.TransactionClient | PrismaService, leadId: string, requirementId?: string | null) {
    if (!requirementId) return;
    const found = await db.requirement.findFirst({ where: { id: requirementId, leadId }, select: { id: true } });
    if (!found) throw new BadRequestException('The requirement does not belong to this lead');
  }

  /** Who won the deal: the person, their department, and their team when they are in exactly one active team (never a guess). */
  private async attribution(tx: Prisma.TransactionClient, user: any) {
    const teams = await tx.teamMember.findMany({ where: { userId: user.id, team: { isActive: true } }, select: { teamId: true }, take: 2 });
    return { wonById: user.id as string, wonByDepartmentId: (user.departmentId as string | null) ?? null, wonByTeamId: teams.length === 1 ? teams[0].teamId : null };
  }
}

