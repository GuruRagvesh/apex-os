import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { NO_RECORDS, SalesAccessService, narrowToReporting, peerTeamUserIds } from '../../../../common/services/sales-access.service';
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
  OwnerRow,
  UNASSIGNED_ID,
} from './dashboard-formulas';
import { rangeStart, timezoneOf } from './dashboard-time';
import { CRM_ACTIVE_MEMBER_WHERE } from '../access/sales-crm-access.constants';
import { DashboardQueryDto } from './dto/dashboard-query.dto';
import { crmDisplayName } from '../common/sales-crm-person';

const LEAD_SELECT = { id: true, ownerId: true, company: true, poc: true, leadStage: true, createdAt: true, owner: { select: { name: true, salesCrmMember: { select: { displayName: true } } } } } as const;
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

  /**
   * D12 Owner Performance. The ROWS are the people the caller may see (ACTIVE Sales CRM members inside the caller's record scope),
   * so a member with no work yet still appears, with zeroes; the NUMBERS are the unchanged D12 formulas over the caller's leads:
   *   Leads = scoped leads the person owns; Deals = active deals on those leads; Follow-ups = open follow-ups assigned to the person
   *   (their creator, or the lead's owner when none is recorded); Requirements = requirements they created that are not yet a Deal;
   *   Risk = their overdue follow-ups plus owned leads with no activity past stage Created; Duplicates = duplicate-attempt audit rows.
   * Work still held by someone who is not a permitted ACTIVE member (a removed user, a nonmember, a person outside scope) never
   * becomes a row. A fixed number of grouped queries, merged by user id.
   */
  async ownerPerformance(query: DashboardQueryDto, user: any) {
    const now = new Date();
    const timezone = timezoneOf(user);
    const start = rangeStart(query.dateRange, timezone, now);
    const where = await this.leadWhere(query.mode, user, { start });
    const [leads, deals, followups, requirements, withoutActivity, people] = await Promise.all([
      this.leads(where), this.deals(where), this.openFollowups(where), this.requirements(where), this.leadsWithoutActivity(where), this.permittedMembers(query.mode, user),
    ]);
    const { rows, ensure } = computeOwnerPerformance({ leads, deals, followups, requirements, leadsWithoutActivity: withoutActivity, now });
    for (const attempt of await this.duplicateAttempts(user, start)) ensure(attempt.userId, attempt.userName).duplicateAttempts += 1;

    const empty = (id: string, name: string): OwnerRow => ({ ownerId: id, ownerName: name, leads: 0, followups: 0, requirements: 0, deals: 0, risk: 0, duplicateAttempts: 0 });
    const result: OwnerRow[] = people.map((person) => ({ ...(rows.get(person.id) ?? empty(person.id, person.name)), ownerName: person.name }));
    // Leads with no owner at all are real work with no person; team views keep showing them, personal views never do.
    const unassigned = rows.get(UNASSIGNED_ID);
    if (unassigned && query.mode !== 'personal') result.push(unassigned);
    // The approved order (most leads first), made deterministic: ties by name A-Z, then id.
    return result.sort((a, b) => b.leads - a.leads || a.ownerName.localeCompare(b.ownerName, 'en', { sensitivity: 'base' }) || (a.ownerId < b.ownerId ? -1 : a.ownerId > b.ownerId ? 1 : 0));
  }

  /**
   * Who may be a row: ACTIVE Sales CRM members (active, non-system) inside the caller's effective record scope. COMPANY is every
   * such member; DEPARTMENT and TEAM are the members that scope covers; OWN, and the personal view, is only the caller. Named by the
   * CRM display name, then the Apex name; one row per user id.
   */
  private async permittedMembers(mode: DashboardMode, user: any): Promise<Array<{ id: string; name: string }>> {
    let ids: string[] | null;
    if (mode === 'personal') {
      ids = [user.id];
    } else {
      const scope = await this.access.resolveEffectiveScope(user);
      if (!scope) return [];
      ids = scope.level === 'COMPANY' ? null : scope.userIds;
    }
    if (ids && ids.length === 0) return [];
    const members = await this.prisma.user.findMany({
      where: { isActive: true, isSystemAccount: false, ...CRM_ACTIVE_MEMBER_WHERE, ...(ids ? { id: { in: [...new Set(ids)] } } : {}) },
      select: { id: true, name: true, salesCrmMember: { select: { displayName: true } } },
    });
    const byId = new Map<string, { id: string; name: string }>();
    for (const member of members) if (!byId.has(member.id)) byId.set(member.id, { id: member.id, name: crmDisplayName(member) ?? member.name });
    return [...byId.values()];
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
    const effective = narrowToReporting(await this.access.buildLeadWhereForUser({}, user, { includeGrants: false }), user, await peerTeamUserIds(this.prisma, user));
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
    return rows.map((row) => ({ id: row.id, ownerId: row.ownerId, ownerName: crmDisplayName(row.owner), company: row.company, poc: row.poc, leadStage: row.leadStage, createdAt: row.createdAt }));
  }

  private async deals(where: Prisma.LeadWhereInput): Promise<DashDeal[]> {
    const rows = await this.prisma.deal.findMany({ where: { lead: where }, select: { id: true, leadId: true, stage: true, valueNext: true, wonAt: true, lead: { select: { ownerId: true } } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return rows.map((row) => ({ id: row.id, leadId: row.leadId, leadOwnerId: row.lead.ownerId, stage: row.stage, amount: row.valueNext, wonAt: row.wonAt }));
  }

  private async requirements(where: Prisma.LeadWhereInput): Promise<DashRequirement[]> {
    const rows = await this.prisma.requirement.findMany({
      where: { lead: where }, select: { id: true, leadId: true, status: true, createdById: true, createdBy: { select: { name: true, salesCrmMember: { select: { displayName: true } } } } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.filter((row) => row.leadId).map((row) => ({ id: row.id, leadId: row.leadId as string, status: row.status, createdById: row.createdById, createdByName: crmDisplayName(row.createdBy) }));
  }

  /** Follow-ups that are not completed and have a due time (migrated history may have none). */
  private async openFollowups(where: Prisma.LeadWhereInput): Promise<DashFollowup[]> {
    const rows = await this.prisma.followUp.findMany({
      where: { lead: where, status: { not: 'Completed' }, dueAt: { not: null } },
      select: { id: true, leadId: true, type: true, nextAction: true, status: true, dueAt: true, createdById: true, createdBy: { select: { name: true, salesCrmMember: { select: { displayName: true } } } } },
      orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => ({ id: row.id, leadId: row.leadId, type: row.type, nextAction: row.nextAction, status: row.status, dueAt: row.dueAt as Date, createdById: row.createdById, createdByName: crmDisplayName(row.createdBy) }));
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
        select: { userId: true, createdAt: true, user: { select: { name: true, salesCrmMember: { select: { displayName: true } } } } },
      }),
      this.prisma.activityLog.findMany({
        where: { action: CURRENT_DUPLICATE_ATTEMPT_ACTION, ...(createdAt ? { createdAt } : {}), ...scope },
        select: { userId: true, createdAt: true, user: { select: { name: true, salesCrmMember: { select: { displayName: true } } } } },
      }),
    ]);
    const rows: Array<{ userId: string; userName: string; at: Date }> = [];
    for (const row of legacy) if (row.userId && row.user) rows.push({ userId: row.userId, userName: crmDisplayName(row.user) ?? row.user.name, at: row.createdAt });
    for (const row of current) if (row.user) rows.push({ userId: row.userId, userName: crmDisplayName(row.user) ?? row.user.name, at: row.createdAt });
    return rows;
  }
}
