import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { NO_RECORDS, SalesAccessService } from '../../../../common/services/sales-access.service';
import { CURRENT_DUPLICATE_ATTEMPT_ACTION, DashboardMode, LEGACY_DUPLICATE_ATTEMPT_ACTION } from './dashboard.constants';
import {
  DashDeal,
  DashFollowup,
  DashLead,
  DashRequirement,
  MoneyRule,
  computeActionBoard,
  computeNeedsAttention,
  computeOwnerPerformance,
  computeSummary,
} from './dashboard-formulas';
import { rangeStart, timezoneOf } from './dashboard-time';
import { DashboardQueryDto } from './dto/dashboard-query.dto';

const LEAD_SELECT = { id: true, ownerId: true, company: true, poc: true, leadStage: true, createdAt: true, owner: { select: { name: true } } } as const;
const LEAD_ORDER: Prisma.LeadOrderByWithRelationInput[] = [{ createdAt: 'asc' }, { id: 'asc' }];

/**
 * The Sales CRM Dashboard (WP-16): the standalone CRM's D01-D13 on Apex data, strictly read-only.
 *
 * - Which leads a person sees comes only from the current Sales CRM entitlement (`SalesAccessService`): `team` mode is the
 *   caller's effective record scope, `personal` mode is their own leads. Archived leads never count. Former-owner grants are
 *   not counted (a grant is a read-only view, not work the person owns).
 * - Every endpoint is a fixed number of bounded queries (leads, deals, requirements, open follow-ups, leads without
 *   activity, audit rows), joined to the caller's scope in SQL; nothing loops queries per lead.
 * - Deal money is `value_next`, shown only with `deals.amount.view` or for leads the person owns; a figure that includes a
 *   hidden deal is `null`.
 * - It writes nothing: no audit, activity, event or notification.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalesAccessService,
  ) {}

  async summary(query: DashboardQueryDto, user: any) {
    const now = new Date();
    const timezone = timezoneOf(user);
    const start = rangeStart(query.dateRange, timezone, now);
    const where = await this.leadWhere(query.mode, user, { start });
    const [leads, deals, requirements] = await Promise.all([this.leads(where), this.deals(where), this.requirements(where)]);
    return { ...computeSummary({ leads, deals, requirements, rule: this.moneyRule(user), now }), meta: this.meta(query, timezone, start) };
  }

  async actionBoard(query: DashboardQueryDto, user: any) {
    const now = new Date();
    const timezone = timezoneOf(user);
    const where = await this.leadWhere(query.mode, user, { authored: true });
    const [leads, followups, requirements] = await Promise.all([this.leads(where), this.openFollowups(where), this.requirements(where)]);
    return { ...computeActionBoard({ leads, followups, requirements, actorId: user.id, mode: query.mode, timezone, now }), meta: this.meta(query, timezone, undefined) };
  }

  async ownerPerformance(query: DashboardQueryDto, user: any) {
    const now = new Date();
    const timezone = timezoneOf(user);
    const start = rangeStart(query.dateRange, timezone, now);
    const where = await this.leadWhere(query.mode, user, { start });
    const [leads, deals, followups, requirements, withoutActivity] = await Promise.all([
      this.leads(where), this.deals(where), this.openFollowups(where), this.requirements(where), this.leadsWithoutActivity(where),
    ]);
    const { rows, ensure } = computeOwnerPerformance({ leads, deals, followups, requirements, leadsWithoutActivity: withoutActivity, now });
    for (const attempt of await this.duplicateAttempts(user, start)) ensure(attempt.userId, attempt.userName).duplicateAttempts += 1;
    return [...rows.values()].sort((a, b) => b.leads - a.leads);
  }

  async needsAttention(query: DashboardQueryDto, user: any) {
    const now = new Date();
    const where = await this.leadWhere(query.mode, user, { authored: true });
    const [leads, deals, followups, requirements, withoutActivity, withFollowups] = await Promise.all([
      this.leads(where), this.deals(where), this.openFollowups(where), this.requirements(where), this.leadsWithoutActivity(where), this.leadsWithAnyFollowup(where),
    ]);
    return computeNeedsAttention({ leads, followups, requirements, deals, leadsWithoutActivity: withoutActivity, leadsWithFollowups: withFollowups, actorId: user.id, mode: query.mode, now });
  }

  // ── scope ────────────────────────────────────────────────────────────────

  /**
   * The lead filter for this caller. Always inside the entitlement scope (and never archived). `authored` (action board and
   * needs attention, personal mode) also reaches leads where the person wrote a follow-up or a requirement, but only inside
   * that same scope, grants included.
   */
  private async leadWhere(mode: DashboardMode, user: any, options: { start?: Date; authored?: boolean } = {}): Promise<Prisma.LeadWhereInput> {
    const effective = await this.access.buildLeadWhereForUser({}, user, { includeGrants: false });
    if (this.isNoRecords(effective)) return NO_RECORDS as Prisma.LeadWhereInput;
    const clauses: Prisma.LeadWhereInput[] = [effective];
    if (mode === 'personal') {
      if (options.authored) {
        const withGrants = await this.access.buildLeadWhereForUser({}, user);
        clauses.pop();
        clauses.push(withGrants, { OR: [{ ownerId: user.id }, { followups: { some: { createdById: user.id } } }, { requirements: { some: { createdById: user.id } } }] });
      } else {
        clauses.push({ ownerId: user.id });
      }
    }
    if (options.start) clauses.push({ createdAt: { gte: options.start } });
    return { AND: clauses };
  }

  private isNoRecords(where: any): boolean {
    return Array.isArray(where?.id?.in) && where.id.in.length === 0;
  }

  private moneyRule(user: any): MoneyRule {
    const actions: string[] = user?.salesCrmEntitlement?.actions ?? [];
    return { canViewAll: actions.includes('deals.amount.view'), actorId: user.id };
  }

  private meta(query: DashboardQueryDto, timezone: string, start: Date | undefined) {
    return { mode: query.mode, dateRange: query.dateRange, timezone, rangeStart: start ? start.toISOString() : null };
  }

  // ── bounded reads ────────────────────────────────────────────────────────

  private async leads(where: Prisma.LeadWhereInput): Promise<DashLead[]> {
    const rows = await this.prisma.lead.findMany({ where, select: LEAD_SELECT, orderBy: LEAD_ORDER });
    return rows.map((row) => ({ id: row.id, ownerId: row.ownerId, ownerName: row.owner?.name ?? null, company: row.company, poc: row.poc, leadStage: row.leadStage, createdAt: row.createdAt }));
  }

  private async deals(where: Prisma.LeadWhereInput): Promise<DashDeal[]> {
    const rows = await this.prisma.deal.findMany({ where: { lead: where }, select: { id: true, leadId: true, stage: true, valueNext: true, lead: { select: { ownerId: true } } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return rows.map((row) => ({ id: row.id, leadId: row.leadId, leadOwnerId: row.lead.ownerId, stage: row.stage, amount: row.valueNext }));
  }

  private async requirements(where: Prisma.LeadWhereInput): Promise<DashRequirement[]> {
    const rows = await this.prisma.requirement.findMany({
      where: { lead: where }, select: { id: true, leadId: true, status: true, createdById: true, createdBy: { select: { name: true } } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.filter((row) => row.leadId).map((row) => ({ id: row.id, leadId: row.leadId as string, status: row.status, createdById: row.createdById, createdByName: row.createdBy?.name ?? null }));
  }

  /** Follow-ups that are not completed and have a due time (migrated history may have none). */
  private async openFollowups(where: Prisma.LeadWhereInput): Promise<DashFollowup[]> {
    const rows = await this.prisma.followUp.findMany({
      where: { lead: where, status: { not: 'Completed' }, dueAt: { not: null } },
      select: { id: true, leadId: true, type: true, nextAction: true, status: true, dueAt: true, createdById: true, createdBy: { select: { name: true } } },
      orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => ({ id: row.id, leadId: row.leadId, type: row.type, nextAction: row.nextAction, status: row.status, dueAt: row.dueAt as Date, createdById: row.createdById, createdByName: row.createdBy?.name ?? null }));
  }

  private async leadsWithoutActivity(where: Prisma.LeadWhereInput): Promise<Set<string>> {
    const rows = await this.prisma.lead.findMany({ where: { AND: [where, { activities: { none: {} } }] }, select: { id: true } });
    return new Set(rows.map((row) => row.id));
  }

  /** Leads with at least one follow-up of any status (the Level 1 "no callback" rule counts completed ones too). */
  private async leadsWithAnyFollowup(where: Prisma.LeadWhereInput): Promise<Set<string>> {
    const rows = await this.prisma.lead.findMany({ where: { AND: [where, { followups: { some: {} } }] }, select: { id: true } });
    return new Set(rows.map((row) => row.id));
  }

  /**
   * D12 duplicate-attempt counts: every valid imported source audit row (SalesCrmLegacyAuditLog, historical events only) plus every
   * valid Apex audit row (ActivityLog, events since cutover only), each counted once, seen through the caller's audit scope
   * (everyone's attempts in the effective audit scope for a person holding `crm.audit.view`, otherwise their own). The two stores
   * hold different events and share no stable identifier, so rows are never merged by time, user or any other guess; a duplicate
   * created by the migration is fixed in the migration mapping, not here.
   */
  private async duplicateAttempts(user: any, start: Date | undefined): Promise<Array<{ userId: string; userName: string; at: Date }>> {
    const auditWhere = await this.access.buildAuditWhere(user, 'userId');
    const scope = this.isNoRecords(auditWhere) ? { userId: user.id } : auditWhere;
    const createdAt = start ? { gte: start } : undefined;
    const [legacy, current] = await Promise.all([
      this.prisma.salesCrmLegacyAuditLog.findMany({
        where: { action: LEGACY_DUPLICATE_ATTEMPT_ACTION, status: 'FAILURE', userId: { not: null }, ...(createdAt ? { createdAt } : {}), ...(scope.userId ? { userId: scope.userId } : {}) },
        select: { userId: true, createdAt: true, user: { select: { name: true } } },
      }),
      this.prisma.activityLog.findMany({
        where: { action: CURRENT_DUPLICATE_ATTEMPT_ACTION, ...(createdAt ? { createdAt } : {}), ...scope },
        select: { userId: true, createdAt: true, user: { select: { name: true } } },
      }),
    ]);
    const rows: Array<{ userId: string; userName: string; at: Date }> = [];
    for (const row of legacy) if (row.userId && row.user) rows.push({ userId: row.userId, userName: row.user.name, at: row.createdAt });
    for (const row of current) if (row.user) rows.push({ userId: row.userId, userName: row.user.name, at: row.createdAt });
    return rows;
  }
}
