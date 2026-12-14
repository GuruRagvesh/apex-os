import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { ResolvedCrmScope, SalesAccessService, narrowToReporting, overdueFollowupLeadCondition, peerTeamUserIds, reportingPeopleWhere } from '../../../../common/services/sales-access.service';
import { LEAD_INACTIVE_STAGES, LEAD_KPI_FILTERS } from '../leads/lead-kpis';
import { CRM_ACTIVE_MEMBER_WHERE } from '../access/sales-crm-access.constants';
import { LeadAccessPolicy } from '../leads/lead-access.policy';
import { MoneyRule } from '../dashboard/dashboard-formulas';
import { ANALYTICS_STAGES, HIGH_SCORE_THRESHOLD, ANALYTICS_SYSTEM_ACTIVITY_TYPES, LEAD_CREATED_ACTIVITY_TYPES } from './analytics.constants';
import { classifyFollowup, completedFollowupId, informationAddedCount, normalizedCompanyKey, percentage } from './analytics-metrics';
import {
  ActivityEvent,
  TimeBucket,
  bucketIndex,
  classifyClientActivity,
  classifyLeadActivity,
  classifyRequirementActivity,
  computeActivitySection,
  conversionByPersonOverTime,
  countByPersonOverTime,
  dedupeEvents,
  followupEvents,
} from './analytics-activity';
import { AchievementsPayload, LeadStageHistory, REPEAT_FROM, computeAchievements, unavailableAchievements } from './analytics-achievements';
import { followupCategory } from '../dashboard/dashboard-overview';

const STAGE_CHANGE_ACTIVITY_TYPES = ['Status Changed', 'Stage Change'];

/** The Dashboard record lists (see `drilldownRecords`). */
export const DASHBOARD_DRILLDOWN_KINDS = ['stage-movement', 'followups-pending', 'followups-overdue', 'followups-missed', 'high-score', 'information-added'] as const;
export type DashboardDrilldownKind = (typeof DASHBOARD_DRILLDOWN_KINDS)[number];
import { computeRequirementsReport } from './analytics-requirements';
import { todayBounds } from '../dashboard/dashboard-time';
import { canonicalNewLeads } from './analytics-new-leads';
import { computeLifecycle, LifecycleMove } from './analytics-lifecycle';
import { computeManagers, ManagerActivity, ManagerFollowup, ManagerWonDeal } from './analytics-managers';
import { computeOverview } from './analytics-overview';
import { Period, analyticsTimezone, periodEnvelope, resolvePeriod } from './analytics-time';
import { AActivity, ADeal, AFollowup, ALead, ARequirement, AnalyticsPerson } from './analytics.types';
import { AnalyticsQueryDto } from './dto/analytics-query.dto';
import { crmDisplayName } from '../common/sales-crm-person';
import { LeadOwnerEligibilityService } from '../leads/lead-owner-eligibility.service';

/** The people a caller may list, narrowed by the reporting hierarchy (never a peer or a senior). */
function withReportingPeople(where: Prisma.UserWhereInput, user: any, peerTeam: readonly string[] = []): Prisma.UserWhereInput {
  const clause = reportingPeopleWhere(user);
  if (!clause) return where;
  return { AND: [where, clause, ...(peerTeam.length ? [{ id: { notIn: [...peerTeam] } }] : [])] };
}

const PERSON_SELECT = { id: true, name: true, salesCrmMember: { select: { displayName: true } }, departmentId: true, department: { select: { name: true } }, role: { select: { name: true } } } as const;
type PersonRow = Prisma.UserGetPayload<{ select: typeof PERSON_SELECT }>;
const toPerson = (row: PersonRow): AnalyticsPerson => ({ id: row.id, name: crmDisplayName(row) ?? row.name, departmentId: row.departmentId, departmentName: row.department?.name ?? null, role: row.role?.name ?? null });

/** Lead columns only: the children are read in their own bounded queries (below), never as nested includes. */
const LEAD_SELECT = {
  id: true, ownerId: true, createdById: true, company: true, companyId: true, poc: true, leadStage: true, leadSource: true, score: true, createdAt: true,
  designation: true, location: true, industry: true, serviceInterest: true, alternatePhone: true, website: true, headquarters: true, department: true, companySize: true,
  technologies: true, groupOwner: true, initialNotes: true, tags: true, tagsNext: true, customFields: true, gender: true, age: true, customerSegment: true,
  partnerName: true, qualificationResult: true, branch: true, incomeRange: true,
} as const satisfies Prisma.LeadSelect;
const LEAD_BASE_SELECT = { id: true, ownerId: true, createdById: true, company: true, companyId: true, poc: true, leadStage: true, leadSource: true, score: true, createdAt: true } as const satisfies Prisma.LeadSelect;
type LeadRow = Prisma.LeadGetPayload<{ select: typeof LEAD_SELECT }>;

/** Activity types whose `stageDetails` a calculation reads; every other activity is read without that JSON column. */
const DETAIL_TYPES = ['Call', 'Follow-up Done', 'Lead Updated'];
const ACTIVITY_LIGHT = { id: true, leadId: true, activityType: true, previousStage: true, newStage: true, occurredAt: true, createdById: true } as const;
const ACTIVITY_ORDER: Prisma.LeadActivityOrderByWithRelationInput[] = [{ occurredAt: 'asc' }, { id: 'asc' }];

interface Scope {
  resolved: ResolvedCrmScope;
  unrestricted: boolean;
  people: AnalyticsPerson[];
  teamIds: string[];
}

interface SnapshotOptions {
  /** `overview`: every Status Changed activity plus the period's (stage age, conversion, engagement); `period`: only the period's; `none`: no activities. */
  activities: 'overview' | 'period' | 'none';
  /** The information-completeness columns (only the overview reads them). */
  info: boolean;
  /** `completed`: open follow-ups plus those completed in the period; `open`: open follow-ups only. */
  followups: 'completed' | 'open';
  requirements: boolean;
  deals: boolean;
}

/**
 * Sales CRM Analytics (WP-17): the standalone CRM's A01-A13 on Apex data, strictly read-only.
 *
 * - Authority is the `analytics.view` entitlement and record scope is the entitlement's scope (company, department,
 *   team, own); nothing is decided from a role name. Former-owner grants are not counted.
 * - Deal money is `value_next`, visible only with `deals.amount.view` or on leads the person owns; a figure that
 *   includes a hidden deal is `null`.
 * - It writes nothing: no audit, activity, event or notification (the export is the only writer and lives elsewhere).
 * - Every view is a fixed number of bounded queries: lead columns, then each child set read once with only the rows and
 *   columns the calculation uses, people resolved from one lookup. Nothing loops queries per lead or per person.
 */
@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalesAccessService,
    private readonly leadOwners: LeadOwnerEligibilityService,
    /** Decides who sees a lead's phone and email on Today's Action Board (the Leads screen's contact rule). */
    private readonly leadPolicy: LeadAccessPolicy,
  ) {}

  /** The lead's phone and email for Today's Action Board, only for a viewer the Leads screen would show them to (lead-access.policy). */
  private boardContact(lead: { ownerId?: string | null; departmentId?: string | null; email?: string | null; phone?: string | null; alternatePhone?: string | null; accessGrants?: Array<{ userId?: string | null; revokedAt?: Date | null }> } | null | undefined, user: any) {
    if (!lead || !this.leadPolicy.canViewContact(lead, user)) return { phone: '', email: '' };
    return { phone: (lead.phone || lead.alternatePhone || '').trim(), email: (lead.email ?? '').trim() };
  }

  async filterOptions(query: AnalyticsQueryDto, user: any) {
    const scope = await this.scope(user);
    const where = await this.scopedLeadWhere(user);
    const [owners, sourceRows, eligible] = await Promise.all([
      this.prisma.lead.findMany({ where, distinct: ['ownerId'], select: { owner: { select: { id: true, name: true, salesCrmMember: { select: { displayName: true } }, department: { select: { id: true, name: true } } } } } }),
      this.prisma.lead.groupBy({ by: ['leadSource'], where }),
      this.leadOwners.listForViewer(user),
    ]);
    const ownerMap = new Map<string, string>();
    const departments = new Map<string, string>();
    // Owners are listed only when they are ACTIVE CRM members (scope.people is member-only); a lead owned by a non-member never makes them a filter option.
    const memberIds = new Set(scope.people.map((person) => person.id));
    for (const row of owners) {
      if (!row.owner || !memberIds.has(row.owner.id)) continue;
      if (row.owner.department) departments.set(row.owner.department.id, row.owner.department.name);
    }
    // The Owner choices are the people who may own leads inside the caller's scope (members only), whether or not they hold a lead yet.
    for (const person of eligible) if (memberIds.has(person.id)) ownerMap.set(person.id, person.name);
    const sources = new Map<string, string>();
    for (const row of sourceRows) {
      for (const rawSource of (row.leadSource ?? '').split(',')) {
        const source = rawSource.trim().replace(/\s+/g, ' ');
        if (!source) continue;
        const key = source.toLocaleLowerCase('en-US');
        if (!sources.has(key)) sources.set(key, source);
      }
    }
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
    return {
      filters: query,
      owners: [...ownerMap].map(([id, name]) => ({ id, name })).sort(byName),
      departments: [...departments].map(([id, name]) => ({ id, name })).sort(byName),
      leadSources: [...sources.values()].sort((a, b) => a.localeCompare(b)),
      stages: [...ANALYTICS_STAGES],
      employees: scope.people.map(({ id, name }) => ({ id, name })),
    };
  }

  async overview(query: AnalyticsQueryDto, user: any) {
    const { leads, period, periods, now } = await this.snapshot(query, user, { activities: 'overview', info: true, followups: 'completed', requirements: true, deals: true });
    const creationActors = await this.creationActors(leads, period);
    return computeOverview({ leads, period, periods, now, rule: this.moneyRule(user), filters: query, creationActors, employeeId: query.employeeId ?? null });
  }

  async managers(query: AnalyticsQueryDto, user: any, options: { granularity?: 'day' | 'week' | 'month'; leadsWithNoTask?: number } = {}) {
    const scope = await this.scope(user);
    const { leads, period, periods, now } = await this.snapshot(query, user, { activities: 'none', info: false, followups: 'open', requirements: false, deals: true });
    const timezone = analyticsTimezone(user);
    const trackedPeople = scope.people.filter((person) => (!query.employeeId || person.id === query.employeeId) && (!query.ownerId || person.id === query.ownerId) && (!query.departmentId || person.departmentId === query.departmentId));
    const trackedIds = new Set(trackedPeople.map((person) => person.id));
    if (query.employeeId && !trackedIds.has(query.employeeId)) throw new ForbiddenException('Employee is outside the analytics scope');

    const canRead = scope.unrestricted || trackedIds.size > 0 || scope.teamIds.length > 0;
    const leadFilter = this.workLeadWhere(query);
    const byPerson = (personField: string, teamField: string): any =>
      query.employeeId
        ? { [personField]: query.employeeId }
        : scope.unrestricted
          ? {}
          : { OR: [{ [personField]: { in: [...trackedIds] } }, ...(scope.teamIds.length ? [{ [teamField]: { in: scope.teamIds } }] : [])] };
    const department = (departmentField: string, personRelation: string) =>
      query.departmentId ? { OR: [{ [departmentField]: query.departmentId }, { [departmentField]: null, [personRelation]: { departmentId: query.departmentId } }] } : {};

    // The period's work of the people in scope: the common columns for every row, `stageDetails` only for the types that read it.
    const activityWhere: Prisma.LeadActivityWhereInput = { AND: [byPerson('createdById', 'actorTeamId'), department('actorDepartmentId', 'createdBy'), this.timeWhere('occurredAt', periods), { createdBy: { isNot: null } }, { lead: leadFilter }] };
    const highScoreWhere: Prisma.LeadWhereInput = {
      AND: [
        ...this.snapshotFilters(await this.scopedLeadWhere(user), query),
        { score: { gte: HIGH_SCORE_THRESHOLD } },
        { activities: { some: { AND: [this.timeWhere('occurredAt', periods), { activityType: { notIn: [...ANALYTICS_SYSTEM_ACTIVITY_TYPES] } }] } } },
      ],
    };
    const [lightRows, detailRows] = canRead
      ? await Promise.all([
          this.prisma.leadActivity.findMany({ where: activityWhere, select: ACTIVITY_LIGHT, orderBy: ACTIVITY_ORDER }),
          this.prisma.leadActivity.findMany({ where: { AND: [activityWhere, { activityType: { in: DETAIL_TYPES } }] }, select: { id: true, stageDetails: true } }),
        ])
      : [[], []];
    const details = new Map(detailRows.map((row) => [row.id, row.stageDetails]));
    const completedIds = [...new Set(lightRows.flatMap((row) => { const id = row.activityType === 'Follow-up Done' ? (details.get(row.id) as any)?.completedFollowupId : null; return typeof id === 'string' ? [id] : []; }))];

    const assignment = byPerson('createdById', 'assignedTeamId');
    const responsible = scope.unrestricted ? {} : { OR: [assignment, ...(completedIds.length ? [{ id: { in: completedIds } }] : [])] };
    const [followupRows, wonRows, highScore] = canRead
      ? await Promise.all([
          this.prisma.followUp.findMany({
            where: { AND: [responsible, department('assignedDepartmentId', 'createdBy'), { dueAt: { not: null } }, { createdBy: { isNot: null } }, { lead: leadFilter }] },
            select: { id: true, status: true, dueAt: true, completedAt: true, createdById: true },
            orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
          }),
          this.prisma.deal.findMany({
            where: { AND: [byPerson('wonById', 'wonByTeamId'), query.departmentId ? { wonByDepartmentId: query.departmentId } : {}, { stage: 'Won' }, this.timeWhere('wonAt', periods), { wonBy: { isNot: null } }, { lead: leadFilter }] },
            select: { id: true, leadId: true, stage: true, status: true, valueNext: true, wonAt: true, wonById: true, lead: { select: { ownerId: true } } },
            orderBy: [{ wonAt: 'asc' }, { id: 'asc' }],
          }),
          this.prisma.lead.findMany({ where: highScoreWhere, select: { id: true } }),
        ])
      : [[], [], []];
    const people = await this.peopleByIds([...lightRows.map((r) => r.createdById), ...followupRows.map((r) => r.createdById), ...wonRows.map((r) => r.wonById)], scope.people);
    const person = (id: string | null) => people.get(id as string) as AnalyticsPerson;
    const activities: ManagerActivity[] = lightRows.map((row) => ({
      id: row.id, activityType: row.activityType, comment: null, message: null, previousStage: row.previousStage, newStage: row.newStage, stageDetails: details.get(row.id) ?? null,
      occurredAt: row.occurredAt, createdById: row.createdById, createdByName: person(row.createdById).name, person: person(row.createdById),
    }));
    const followups: ManagerFollowup[] = followupRows.map((row) => ({ id: row.id, status: row.status, dueAt: row.dueAt as Date, completedAt: row.completedAt, createdById: row.createdById, person: person(row.createdById) }));
    const wonDeals: ManagerWonDeal[] = wonRows.map((row) => ({ deal: { id: row.id, leadId: row.leadId, leadOwnerId: row.lead.ownerId, stage: row.stage, status: row.status, amount: row.valueNext, wonAt: row.wonAt }, person: person(row.wonById) }));
    // Leads scored 80 or more with an engagement activity in the period are read in the same parallel batch as the work rows, so no lead's activity list is loaded.
    const creationActors = await this.creationActors(leads, period);
    return computeManagers({ leads, period, periods, now, timezone, rule: this.moneyRule(user), filters: query, trackedPeople, activities, followups, wonDeals, highScoreLeadIds: new Set(highScore.map((lead) => lead.id)), creationActors, employeeId: query.employeeId ?? null, granularity: options.granularity, leadsWithNoTask: options.leadsWithNoTask ?? (await this.leadsWithNoTask(query, user)).count });
  }

  async lifecycle(query: AnalyticsQueryDto, user: any) {
    const scope = await this.scope(user);
    const periods = this.periods(query, user);
    const personIds = scope.people.map(({ id }) => id);
    if (query.employeeId && !personIds.includes(query.employeeId) && !scope.unrestricted) throw new ForbiddenException('Employee is outside the analytics scope');
    const canRead = scope.unrestricted || personIds.length > 0 || scope.teamIds.length > 0;
    const actor: any = query.employeeId
      ? { createdById: query.employeeId }
      : scope.unrestricted
        ? {}
        : { OR: [{ createdById: { in: personIds } }, ...(scope.teamIds.length ? [{ actorTeamId: { in: scope.teamIds } }] : [])] };
    const lead: Prisma.LeadWhereInput = { ...this.workLeadWhere(query), ...(query.departmentId ? { owner: { departmentId: query.departmentId } } : {}) };
    const rows = canRead
      ? await this.prisma.leadActivity.findMany({
          where: {
            AND: [
              actor,
              { activityType: 'Status Changed' },
              query.departmentId ? { OR: [{ actorDepartmentId: query.departmentId }, { actorDepartmentId: null, createdBy: { departmentId: query.departmentId } }] } : {},
              this.timeWhere('occurredAt', periods),
              { createdBy: { isNot: null } },
              { lead },
            ],
          },
          select: { createdById: true, actorDepartmentId: true, previousStage: true, newStage: true },
        })
      : [];
    const people = await this.peopleByIds(rows.map((row) => row.createdById), scope.people);
    const departmentIds = [...new Set(rows.flatMap((row) => (row.actorDepartmentId ? [row.actorDepartmentId] : [])))];
    const departmentNames = new Map(departmentIds.length ? (await this.prisma.department.findMany({ where: { id: { in: departmentIds } }, select: { id: true, name: true } })).map((d) => [d.id, d.name] as [string, string]) : []);
    const moves: LifecycleMove[] = rows.map((row) => {
      const who = people.get(row.createdById as string) as AnalyticsPerson;
      return { createdById: row.createdById as string, personName: who.name, actorDepartmentId: row.actorDepartmentId, personDepartmentId: who.departmentId, personDepartmentName: who.departmentName, previousStage: row.previousStage, newStage: row.newStage };
    });
    return computeLifecycle({ moves, departmentNames, filters: query });
  }

  // ── unified Dashboard readers (2026-11-25) ────────────────────────────────

  /** The caller's effective scope level and the ACTIVE CRM members it covers (the only people a filter or a row may name). */
  async scopePeople(user: any): Promise<{ level: ResolvedCrmScope['level']; unrestricted: boolean; people: AnalyticsPerson[] }> {
    this.assertEntitled(user);
    const scope = await this.scope(user);
    // Local screenshot fixtures remain usable accounts, but are not business filter choices.
    const fixtures = scope.people.length ? await this.prisma.user.findMany({
      where: {
        id: { in: scope.people.map((person) => person.id) },
        email: { endsWith: '@apex.local', mode: 'insensitive' },
        name: { startsWith: 'QC ' },
      },
      select: { id: true, email: true, name: true },
    }) : [];
    const fixtureIds = new Set(fixtures.filter((person) =>
      person.email?.toLowerCase().endsWith('@apex.local') && person.name?.startsWith('QC ')
    ).map((person) => person.id));
    return { level: scope.resolved.level, unrestricted: scope.unrestricted, people: scope.people.filter((person) => !fixtureIds.has(person.id)) };
  }

  /** Company / Lead filter choices: the companies of the caller's scoped leads (company record id, else the lower-cased name). */
  async companyOptions(user: any, limit = 500): Promise<Array<{ key: string; name: string }>> {
    this.assertEntitled(user);
    const effective = await this.scopedLeadWhere(user);
    if (Array.isArray((effective as any)?.id?.in) && (effective as any).id.in.length === 0) return [];
    const rows = await this.prisma.lead.findMany({ where: effective, distinct: ['companyId', 'company'], select: { companyId: true, company: true }, orderBy: [{ company: 'asc' }] });
    const options = new Map<string, string>();
    for (const row of rows) {
      const key = normalizedCompanyKey(row.companyId, row.company);
      if (key && !options.has(key)) options.set(key, row.company.trim());
    }
    return [...options].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name)).slice(0, limit);
  }

  /**
   * Leads with No Task (owner 2026-12-09): scoped leads still at Created that nobody has touched since creation: no stage change, no
   * activity, no follow-up and no requirement of any status, and no activity entry other than the automatic creation event. A person filter means the lead owner. It is a state, so the period is not applied.
   */
  async leadsWithNoTask(query: AnalyticsQueryDto, user: any, limit = 0): Promise<{ count: number; records: Array<{ leadId: string; company: string; poc: string; owner: string; stage: string }> }> {
    this.assertEntitled(user);
    const effective = await this.scopedLeadWhere(user);
    if (Array.isArray((effective as any)?.id?.in) && (effective as any).id.in.length === 0) return { count: 0, records: [] };
    const ownerQuery = { ...query, ownerId: query.ownerId ?? query.employeeId, employeeId: undefined };
    const where: Prisma.LeadWhereInput = {
      AND: [
        ...this.snapshotFilters(effective, ownerQuery),
        { leadStage: { equals: 'Created', mode: 'insensitive' } },
        { followups: { none: {} } },
        { requirements: { none: {} } },
        { activities: { none: { activityType: { notIn: [...LEAD_CREATED_ACTIVITY_TYPES] } } } },
      ],
    };
    const [count, rows] = await Promise.all([
      this.prisma.lead.count({ where }),
      limit > 0 ? this.prisma.lead.findMany({ where, select: { id: true, company: true, poc: true, leadStage: true, ownerId: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: limit }) : Promise.resolve([]),
    ]);
    const owners = await this.peopleByIds(rows.map((row) => row.ownerId), []);
    return { count, records: rows.map((row) => ({ leadId: row.id, company: row.company, poc: row.poc, owner: owners.get(row.ownerId as string)?.name ?? 'Unassigned', stage: row.leadStage })) };
  }

  /**
   * The Personal Dashboard cards (owner 2026-12-11) for one person, inside the caller's scope, all time unless stated:
   *   Total Leads: the leads the person owns; Active Leads: of those, not Closed, Invalid or Hold; New Leads: of those, created in the
   *   last 7 days including today; Requirements: requirements the person added; Overdue Follow-ups: the person's leads with an overdue
   *   follow-up; Leads with No Task: the Leads with No Task report rule on the person's leads.
   * Each lead card uses the same condition as the Leads page filter its click opens, so the list reproduces the number.
   */
  async personalCards(user: any, personId: string, now = new Date()) {
    this.assertEntitled(user);
    const effective = await this.scopedLeadWhere(user);
    const owned: Prisma.LeadWhereInput = { AND: [effective, { ownerId: personId }] };
    const and = (extra: Prisma.LeadWhereInput): Prisma.LeadWhereInput => ({ AND: [owned, extra] });
    const timezone = analyticsTimezone(user);
    const { end } = todayBounds(timezone, now);
    const weekStart = new Date(end.getTime() - 7 * 86_400_000);
    const [total, active, newLeads, requirements, overdue, noTask] = await Promise.all([
      this.prisma.lead.count({ where: owned }),
      this.prisma.lead.count({ where: and({ leadStage: { notIn: [...LEAD_INACTIVE_STAGES] } }) }),
      this.prisma.lead.count({ where: and({ createdAt: { gte: weekStart, lt: end } }) }),
      this.prisma.requirement.count({ where: { createdById: personId, OR: [{ leadId: null }, { lead: effective }] } }),
      this.prisma.lead.count({ where: and(overdueFollowupLeadCondition(now) as Prisma.LeadWhereInput) }),
      this.prisma.lead.count({ where: and(LEAD_KPI_FILTERS.noTask as unknown as Prisma.LeadWhereInput) }),
    ]);
    const day = (instant: Date) => instant.toLocaleDateString('en-CA', { timeZone: timezone });
    return { total, active, newLeads, requirements, overdue, noTask, newLeadsFrom: day(weekStart), newLeadsTo: day(new Date(end.getTime() - 1)) };
  }

  /**
   * Follow-up work list: open follow-ups on scoped leads (request lead filters applied), attributed to their creator (the canonical
   * assignee of a follow-up). Returns the count due today in the caller's zone and the overdue and missed ones, oldest first.
   */
  async followupWorklist(query: AnalyticsQueryDto, user: any, limit = 50) {
    this.assertEntitled(user);
    const timezone = analyticsTimezone(user);
    const effective = await this.scopedLeadWhere(user);
    if (Array.isArray((effective as any)?.id?.in) && (effective as any).id.in.length === 0) return { dueToday: 0, open: 0, overdueCount: 0, overdue: [] };
    const leadQuery = { ...query, ownerId: undefined, employeeId: undefined, departmentId: undefined };
    const person = query.employeeId ?? query.ownerId;
    const where: Prisma.FollowUpWhereInput = {
      AND: [
        { lead: { AND: this.snapshotFilters(effective, leadQuery) } },
        { status: { not: 'Completed' } },
        { dueAt: { not: null } },
        person ? { createdById: person } : {},
        query.departmentId ? { OR: [{ assignedDepartmentId: query.departmentId }, { assignedDepartmentId: null, createdBy: { departmentId: query.departmentId } }] } : {},
      ],
    };
    const now = new Date();
    const { start, end } = todayBounds(timezone, now);
    const rows = await this.prisma.followUp.findMany({
      where,
      select: { id: true, leadId: true, type: true, nextAction: true, dueAt: true, createdById: true, lead: { select: { company: true, poc: true } } },
      orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
    });
    const people = await this.peopleByIds(rows.map((row) => row.createdById), []);
    const late = rows.flatMap((row) => {
      const status = classifyFollowup(row.dueAt as Date, null, now);
      return status === 'overdue' || status === 'missed' ? [{ row, status }] : [];
    });
    return {
      dueToday: rows.filter((row) => (row.dueAt as Date) >= start && (row.dueAt as Date) < end).length,
      open: rows.length,
      overdueCount: late.length,
      overdue: late.slice(0, limit).map(({ row, status }) => ({
        followupId: row.id, leadId: row.leadId, company: row.lead.company, poc: row.lead.poc ?? '', type: row.type, nextAction: row.nextAction ?? '', dueAt: (row.dueAt as Date).toISOString(),
        responsible: people.get(row.createdById as string)?.name ?? 'Unassigned', status,
      })),
    };
  }

  /**
   * Requirements & Clients from the canonical Requirement records on scoped leads. A person filter means the requirement owner (its
   * creator when it has no owner). Client names come from the client record; a requirement without one is grouped as "No client record".
   */
  async requirementsReport(query: AnalyticsQueryDto, user: any) {
    this.assertEntitled(user);
    const periods = this.periods(query, user);
    const period = periodEnvelope(periods);
    const effective = await this.scopedLeadWhere(user);
    const empty = { kpis: { total: 0, addedInPeriod: 0, pending: 0, converted: 0, fulfilled: 0, cancelled: 0 }, byStatus: [], byClient: [], byOwner: [], trainerSelection: [] };
    if (Array.isArray((effective as any)?.id?.in) && (effective as any).id.in.length === 0) return empty;
    const leadQuery = { ...query, ownerId: undefined, employeeId: undefined, departmentId: undefined };
    const person = query.employeeId ?? query.ownerId;
    const rows = await this.prisma.requirement.findMany({
      where: {
        AND: [
          { lead: { AND: this.snapshotFilters(effective, leadQuery) } },
          person ? { OR: [{ ownerId: person }, { ownerId: null, createdById: person }] } : {},
          query.departmentId ? { OR: [{ owner: { departmentId: query.departmentId } }, { ownerId: null, createdBy: { departmentId: query.departmentId } }] } : {},
        ],
      },
      select: { id: true, status: true, createdAt: true, ownerId: true, createdById: true, client: { select: { companyName: true } }, trainerMappings: { select: { status: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const people = await this.peopleByIds(rows.map((row) => row.ownerId ?? row.createdById), []);
    return computeRequirementsReport(rows.map((row) => ({
      status: row.status, createdAt: row.createdAt, responsibleId: row.ownerId ?? row.createdById, responsibleName: people.get((row.ownerId ?? row.createdById) as string)?.name ?? null,
      clientName: row.client?.companyName ?? null, trainerStatuses: row.trainerMappings.map((mapping) => String(mapping.status)),
    })), period, periods);
  }

  /**
   * The unified Dashboard's record lists (2026-11-26). Every list is read inside the caller's effective lead scope (a record outside it
   * is never returned, even when its actor is in scope) with the request filters applied, and returns only safe fields: the lead's id
   * (for the exact Lead Detail link), its company label, stages, actor names, dates and counts. No contact field, amount or scope id.
   *   - stage-movement: Status Changed activities from one stage to another in the period, by the people in scope (or the Person filter);
   *   - followups-pending / -overdue / -missed: open follow-ups by the canonical classification (`classifyFollowup`), by their creator;
   *   - high-score: leads scored HIGH_SCORE_THRESHOLD or more with an engagement activity in the period (the manager analysis rule);
   *   - information-added: Lead Updated activities in the period that filled at least one empty field (`informationAddedCount`).
   */
  async drilldownRecords(kind: DashboardDrilldownKind, query: AnalyticsQueryDto, user: any, params: { previousStage?: string; newStage?: string } = {}, limit = 200) {
    this.assertEntitled(user);
    const periods = this.periods(query, user);
    const effective = await this.scopedLeadWhere(user);
    const empty = { kind, total: 0, records: [] as Array<Record<string, string | number | null | string[]>> };
    if (Array.isArray((effective as any)?.id?.in) && (effective as any).id.in.length === 0) return empty;
    const person = query.employeeId ?? query.ownerId;
    const leadScope: Prisma.LeadWhereInput = { AND: this.snapshotFilters(effective, { ...query, ownerId: undefined, employeeId: undefined, departmentId: undefined }) };
    const occurredInPeriod = this.timeWhere('occurredAt', periods);
    const actorDepartment: Prisma.LeadActivityWhereInput = query.departmentId ? { OR: [{ actorDepartmentId: query.departmentId }, { actorDepartmentId: null, createdBy: { departmentId: query.departmentId } }] } : {};
    const actorScope = async (): Promise<Prisma.LeadActivityWhereInput> => {
      if (person) return { createdById: person };
      const scope = await this.scope(user);
      if (scope.unrestricted) return {};
      return { OR: [{ createdById: { in: scope.people.map((p) => p.id) } }, ...(scope.teamIds.length ? [{ actorTeamId: { in: scope.teamIds } }] : [])] };
    };
    const names = async (ids: Array<string | null>) => this.peopleByIds(ids, []);

    if (kind === 'stage-movement') {
      if (!params.previousStage || !params.newStage) throw new BadRequestException('previousStage and newStage are required');
      const where: Prisma.LeadActivityWhereInput = { AND: [{ activityType: 'Status Changed' }, { previousStage: params.previousStage }, { newStage: params.newStage }, occurredInPeriod, { createdBy: { isNot: null } }, await actorScope(), actorDepartment, { lead: leadScope }] };
      const [total, rows] = await Promise.all([
        this.prisma.leadActivity.count({ where }),
        this.prisma.leadActivity.findMany({ where, select: { id: true, occurredAt: true, previousStage: true, newStage: true, createdById: true, lead: { select: { id: true, company: true, poc: true } } }, orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }], take: limit }),
      ]);
      const people = await names(rows.map((row) => row.createdById));
      return { kind, total, records: rows.map((row) => ({ id: row.id, leadId: row.lead.id, company: row.lead.company, poc: row.lead.poc ?? '', previousStage: row.previousStage, newStage: row.newStage, actor: people.get(row.createdById as string)?.name ?? 'Unknown', changedAt: row.occurredAt.toISOString() })) };
    }

    if (kind === 'followups-pending' || kind === 'followups-overdue' || kind === 'followups-missed') {
      const wanted = kind === 'followups-pending' ? 'pending' : kind === 'followups-overdue' ? 'overdue' : 'missed';
      const rows = await this.prisma.followUp.findMany({
        where: { AND: [{ lead: leadScope }, { status: { not: 'Completed' } }, { dueAt: { not: null } }, person ? { createdById: person } : {}, query.departmentId ? { OR: [{ assignedDepartmentId: query.departmentId }, { assignedDepartmentId: null, createdBy: { departmentId: query.departmentId } }] } : {}] },
        select: { id: true, type: true, status: true, dueAt: true, createdById: true, lead: { select: { id: true, company: true, poc: true } } },
        orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
      });
      const now = new Date();
      const matching = rows.filter((row) => classifyFollowup(row.dueAt as Date, null, now) === wanted);
      const people = await names(matching.slice(0, limit).map((row) => row.createdById));
      return {
        kind, total: matching.length,
        records: matching.slice(0, limit).map((row) => ({
          id: row.id, leadId: row.lead.id, company: row.lead.company, poc: row.lead.poc ?? '', type: row.type, dueAt: (row.dueAt as Date).toISOString(), status: wanted === 'pending' ? 'Pending' : wanted === 'overdue' ? 'Overdue' : 'Missed',
          responsible: people.get(row.createdById as string)?.name ?? 'Unassigned', daysOverdue: wanted === 'pending' ? 0 : Math.max(0, Math.floor((now.getTime() - (row.dueAt as Date).getTime()) / 86_400_000)),
        })),
      };
    }

    if (kind === 'high-score') {
      const where: Prisma.LeadWhereInput = { AND: [...this.snapshotFilters(effective, query), { score: { gte: HIGH_SCORE_THRESHOLD } }, { activities: { some: { AND: [occurredInPeriod, { activityType: { notIn: [...ANALYTICS_SYSTEM_ACTIVITY_TYPES] } }] } } }] };
      const [total, rows] = await Promise.all([
        this.prisma.lead.count({ where }),
        this.prisma.lead.findMany({ where, select: { id: true, company: true, poc: true, leadStage: true, score: true, ownerId: true }, orderBy: [{ score: 'desc' }, { id: 'asc' }], take: limit }),
      ]);
      const owners = await names(rows.map((row) => row.ownerId));
      return { kind, total, records: rows.map((row) => ({ id: row.id, leadId: row.id, company: row.company, poc: row.poc ?? '', stage: row.leadStage, score: row.score, owner: owners.get(row.ownerId as string)?.name ?? 'Unassigned' })) };
    }

    // information-added
    const where: Prisma.LeadActivityWhereInput = { AND: [{ activityType: 'Lead Updated' }, occurredInPeriod, { createdBy: { isNot: null } }, await actorScope(), actorDepartment, { lead: { AND: [leadScope, this.workLeadWhere(query)] } }] };
    const rows = await this.prisma.leadActivity.findMany({ where, select: { id: true, occurredAt: true, stageDetails: true, createdById: true, lead: { select: { id: true, company: true, poc: true } } }, orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }] });
    const matching = rows.filter((row) => informationAddedCount(row.stageDetails) > 0);
    const people = await names(matching.slice(0, limit).map((row) => row.createdById));
    return {
      kind, total: matching.length,
      records: matching.slice(0, limit).map((row) => {
        const added = (row.stageDetails as any)?.addedFields;
        const fields = Array.isArray(added) ? added.filter((f: unknown) => typeof f === 'string') : typeof added === 'string' ? added.split(',').map((f: string) => f.trim()).filter(Boolean) : [];
        return { id: row.id, leadId: row.lead.id, company: row.lead.company, poc: row.lead.poc ?? '', actor: people.get(row.createdById as string)?.name ?? 'Unknown', addedAt: row.occurredAt.toISOString(), fieldsAdded: informationAddedCount(row.stageDetails), fields };
      }),
    };
  }

  /** Whether a Company / Lead filter key names a company the caller's scope reaches (CRM company id, else the company name). */
  async companyInScope(user: any, key: string): Promise<boolean> {
    this.assertEntitled(user);
    const effective = await this.scopedLeadWhere(user);
    if (Array.isArray((effective as any)?.id?.in) && (effective as any).id.in.length === 0) return false;
    return (await this.prisma.lead.count({ where: { AND: [effective, this.companyWhere(key)] }, take: 1 })) > 0;
  }

  // ── main Dashboard blocks (2026-11-26) ────────────────────────────────────

  /**
   * Today's Action Board rows for ONE person (the follow-up's creator; a requirement's owner, else its creator), inside the caller's
   * lead scope, with only the Business Unit and Company / Lead filters (Stage, Source and dates never apply). Reads are bounded: open
   * follow-ups due on the given Asia/Kolkata day, and requirements created in the given window. Rows carry safe fields only.
   */
  async actionBoardRows(user: any, filters: { personId?: string; departmentId?: string; companyKey?: string }, today: { start: Date; end: Date }, requirementsSince: Date) {
    this.assertEntitled(user);
    const effective = await this.scopedLeadWhere(user);
    if (Array.isArray((effective as any)?.id?.in) && (effective as any).id.in.length === 0) return { followups: [], requirements: [] };
    const leadScope: Prisma.LeadWhereInput = { AND: [effective, ...(filters.companyKey ? [this.companyWhere(filters.companyKey)] : [])] };
    const department = filters.departmentId;
    const [followups, requirements] = await Promise.all([
      this.prisma.followUp.findMany({
        where: {
          AND: [
            // 2026-12-11: the board shows today's follow-ups (done ones included, for Planned Calls) and the open ones of the six days
            // before (Follow-ups Due), on the leads the person owns. Cancelled ones never show.
            { lead: leadScope }, filters.personId ? { lead: { ownerId: filters.personId } } : {},
            { dueAt: { gte: new Date(today.start.getTime() - 6 * 86_400_000), lt: today.end } }, { status: { notIn: ['Cancelled', 'Canceled'] } },
            department ? { OR: [{ assignedDepartmentId: department }, { assignedDepartmentId: null, createdBy: { departmentId: department } }] } : {},
          ],
        },
        select: { id: true, type: true, status: true, dueAt: true, nextAction: true, lead: { select: { id: true, company: true, poc: true, leadStage: true, ownerId: true, departmentId: true, email: true, phone: true, alternatePhone: true, accessGrants: { select: { userId: true, revokedAt: true } } } } },
        orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.requirement.findMany({
        where: {
          AND: [
            { lead: leadScope }, { createdAt: { gt: requirementsSince } }, filters.personId ? { OR: [{ ownerId: filters.personId }, { ownerId: null, createdById: filters.personId }] } : {},
            department ? { OR: [{ owner: { departmentId: department } }, { ownerId: null, createdBy: { departmentId: department } }] } : {},
          ],
        },
        select: { id: true, code: true, title: true, status: true, createdAt: true, lead: { select: { id: true, company: true, poc: true, ownerId: true, departmentId: true, email: true, phone: true, alternatePhone: true, accessGrants: { select: { userId: true, revokedAt: true } } } }, client: { select: { companyName: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
    ]);
    return {
      followups: followups.map((row) => ({ id: row.id, type: row.type, status: row.status, dueAt: row.dueAt as Date, nextAction: row.nextAction ?? '', leadId: row.lead.id, company: row.lead.company, poc: row.lead.poc ?? '', stage: row.lead.leadStage, ...this.boardContact(row.lead, user) })),
      requirements: requirements.map((row) => ({ id: row.id, code: row.code, title: row.title, status: row.status, createdAt: row.createdAt, leadId: row.lead?.id ?? null, company: row.client?.companyName ?? row.lead?.company ?? 'No client record', poc: row.lead?.poc ?? '', ...this.boardContact(row.lead, user) })),
    };
  }

  /** The lead filters of the shared graph filter set (company, source, stage, business unit of the owner), inside the caller's scope. */
  private async graphLeadWhere(user: any, query: AnalyticsQueryDto): Promise<Prisma.LeadWhereInput | null> {
    const effective = await this.scopedLeadWhere(user);
    if (Array.isArray((effective as any)?.id?.in) && (effective as any).id.in.length === 0) return null;
    return { AND: this.snapshotFilters(effective, { ...query, ownerId: undefined, employeeId: undefined }) };
  }

  /** New Leads over time: `Lead.createdAt` of leads the person created in [from, to), under the shared graph filters. */
  async createdLeadInstants(user: any, query: AnalyticsQueryDto, personId: string | undefined, from: Date, toExclusive: Date, periods: Period[] = [{ from, toExclusive }]): Promise<Date[]> {
    this.assertEntitled(user);
    const where = await this.graphLeadWhere(user, query);
    if (!where) return [];
    const rows = await this.prisma.lead.findMany({ where: { AND: [where, personId ? { createdById: personId } : {}, this.timeWhere('createdAt', periods)] }, select: { createdAt: true } });
    return rows.map((row) => row.createdAt);
  }

  /** The person's earliest created lead under the filters (where an "All time" chart starts). */
  async firstCreatedLead(user: any, query: AnalyticsQueryDto, personId?: string): Promise<Date | null> {
    const where = await this.graphLeadWhere(user, query);
    if (!where) return null;
    const row = await this.prisma.lead.findFirst({ where: { AND: [where, personId ? { createdById: personId } : {}] }, select: { createdAt: true }, orderBy: [{ createdAt: 'asc' }] });
    return row?.createdAt ?? null;
  }

  /** Lead Funnel: leads the person owns that were created in [from, to), counted by their CURRENT stage (one grouped query). */
  /** Leads by current stage for the funnel. `periods: null` means All time: no creation-date limit. */
  async funnelStageCounts(user: any, query: AnalyticsQueryDto, personId: string | undefined, from: Date, toExclusive: Date, periods: Period[] | null = [{ from, toExclusive }]): Promise<Array<{ stage: string; leadCount: number }>> {
    this.assertEntitled(user);
    const where = await this.graphLeadWhere(user, query);
    if (!where) return [];
    const rows = await this.prisma.lead.groupBy({ by: ['leadStage'], where: { AND: [where, personId ? { ownerId: personId } : {}, periods ? this.timeWhere('createdAt', periods) : {}] }, _count: { _all: true } });
    return rows.map((row) => ({ stage: row.leadStage, leadCount: row._count._all }));
  }

  private transitionWhere(where: Prisma.LeadWhereInput, personId: string | undefined, from: Date, toExclusive: Date, pair?: { previousStage: string; newStage: string }, periods: Period[] = [{ from, toExclusive }]): Prisma.LeadActivityWhereInput {
    return {
      AND: [
        { activityType: 'Status Changed' }, personId ? { createdById: personId } : {}, this.timeWhere('occurredAt', periods),
        pair ? { previousStage: pair.previousStage, newStage: pair.newStage } : { previousStage: { not: null }, newStage: { not: null } },
        { lead: where },
      ],
    };
  }

  /**
   * Stage Changes by Person: one row per (lead, previous stage, new stage) the person moved in [from, to) by `occurredAt`, de-duplicated
   * in the database (DISTINCT), so a lead moved Level 1 → Level 2 three times is one row.
   */
  async transitionPairs(user: any, query: AnalyticsQueryDto, personId: string | undefined, from: Date, toExclusive: Date, periods: Period[] = [{ from, toExclusive }]) {
    this.assertEntitled(user);
    const where = await this.graphLeadWhere(user, query);
    if (!where) return [];
    return this.prisma.leadActivity.findMany({ where: this.transitionWhere(where, personId, from, toExclusive, undefined, periods), distinct: ['leadId', 'previousStage', 'newStage'], select: { leadId: true, previousStage: true, newStage: true } });
  }

  /** The unique leads behind one transition bar (one row per lead, newest change first), safe fields only. */
  async transitionLeads(user: any, query: AnalyticsQueryDto, personId: string | undefined, from: Date, toExclusive: Date, pair: { previousStage: string; newStage: string }, limit = 200, periods: Period[] = [{ from, toExclusive }]) {
    this.assertEntitled(user);
    const where = await this.graphLeadWhere(user, query);
    if (!where) return { total: 0, records: [] };
    const activityWhere = this.transitionWhere(where, personId, from, toExclusive, pair, periods);
    const rows = await this.prisma.leadActivity.findMany({ where: activityWhere, distinct: ['leadId'], select: { leadId: true, occurredAt: true, lead: { select: { company: true, leadStage: true } } }, orderBy: [{ leadId: 'asc' }, { occurredAt: 'desc' }] });
    const sorted = rows.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime() || a.leadId.localeCompare(b.leadId));
    return {
      total: sorted.length,
      records: sorted.slice(0, limit).map((row) => ({ id: row.leadId, leadId: row.leadId, company: row.lead.company, previousStage: pair.previousStage, newStage: pair.newStage, currentStage: row.lead.leadStage, changedAt: row.occurredAt.toISOString() })),
    };
  }

  // ── canonical activity (2026-12-01) ───────────────────────────────────────

  /**
   * The authorized people a work report covers: the caller's scope (ACTIVE members), narrowed by the Department filter (the person's
   * department) and the Owner / Person filter (the actor). A person filter outside the scope is refused, never answered empty.
   */
  private async trackedPeople(query: AnalyticsQueryDto, user: any): Promise<AnalyticsPerson[]> {
    const scope = await this.scope(user);
    const person = query.employeeId ?? query.ownerId;
    const tracked = scope.people.filter((p) => (!person || p.id === person) && (!query.departmentId || p.departmentId === query.departmentId));
    if (person && !tracked.some((p) => p.id === person)) throw new ForbiddenException('Employee is outside the analytics scope');
    return tracked;
  }

  /**
   * Canonical activity events (`analytics-activity`) performed by the people in view during the period. Actor-attributed: each event
   * belongs to the person who did it. The lead filters (Company / Lead, Stage, Source) apply to every lead-linked event through its lead;
   * requirement activities apply them through the requirement's lead; client activities have no lead, so they are included only when no
   * lead filter is set (a lead filter is never matched by a record it cannot describe). A fixed number of bounded queries, run together.
   */
  async activityEvents(query: AnalyticsQueryDto, user: any): Promise<{ events: ActivityEvent[]; people: AnalyticsPerson[] }> {
    this.assertEntitled(user);
    const people = await this.trackedPeople(query, user);
    const ids = people.map((person) => person.id);
    if (!ids.length) return { events: [], people };
    const periods = this.periods(query, user);
    const leadFilter: Prisma.LeadWhereInput = this.workLeadWhere({ ...query, ownerId: undefined, employeeId: undefined } as AnalyticsQueryDto);
    const leadLevelFilter = Boolean(query.companyKey || query.leadSource || query.stages?.length);
    const actors = { createdById: { in: ids } };
    const occurred = this.timeWhere('occurredAt', periods);

    const [leadRows, detailRows, doneRows, createdFollowups, requirementRows, clientRows] = await Promise.all([
      this.prisma.leadActivity.findMany({ where: { AND: [actors, occurred, { lead: leadFilter }] }, select: { id: true, leadId: true, activityType: true, newStage: true, occurredAt: true, createdById: true } }),
      this.prisma.leadActivity.findMany({ where: { AND: [actors, occurred, { lead: leadFilter }, { activityType: 'Lead Updated' }] }, select: { id: true, stageDetails: true } }),
      // Who completed which follow-up: every Follow-up Done row of the period (any actor), so a completion is credited to its real completer.
      this.prisma.leadActivity.findMany({ where: { AND: [occurred, { activityType: 'Follow-up Done' }, { createdById: { not: null } }, { lead: leadFilter }] }, select: { createdById: true, stageDetails: true } }),
      this.prisma.followUp.findMany({ where: { AND: [actors, this.timeWhere('createdAt', periods), { lead: leadFilter }] }, select: { id: true, leadId: true, createdAt: true, createdById: true, completedAt: true, status: true } }),
      this.prisma.salesCrmRequirementActivity.findMany({
        where: { AND: [actors, occurred, leadLevelFilter ? { requirement: { lead: leadFilter } } : {}] },
        select: { id: true, requirementId: true, activityType: true, metadata: true, occurredAt: true, createdById: true, requirement: { select: { leadId: true } } },
      }),
      leadLevelFilter ? Promise.resolve([]) : this.prisma.salesCrmClientActivity.findMany({ where: { AND: [actors, occurred] }, select: { id: true, activityType: true, occurredAt: true, createdById: true } }),
    ]);

    const completer = new Map<string, string>();
    for (const row of doneRows) {
      const id = completedFollowupId(row.stageDetails);
      if (id && row.createdById && !completer.has(id)) completer.set(id, row.createdById);
    }
    const tracked = new Set(ids);
    const completedFollowups = await this.prisma.followUp.findMany({
      where: { AND: [{ status: 'Completed' }, this.timeWhere('completedAt', periods), { lead: leadFilter }, { OR: [actors, { id: { in: [...completer].filter(([, actor]) => tracked.has(actor)).map(([id]) => id) } }] }] },
      select: { id: true, leadId: true, createdAt: true, createdById: true, completedAt: true, status: true },
    });

    const details = new Map(detailRows.map((row) => [row.id, row.stageDetails]));
    const events = dedupeEvents([
      ...leadRows.map((row) => classifyLeadActivity({ ...row, stageDetails: details.get(row.id) })),
      ...createdFollowups.flatMap((row) => followupEvents(row, null, { created: true, completed: false })),
      ...completedFollowups.flatMap((row) => followupEvents(row, completer.get(row.id) ?? null, { created: false, completed: true })),
      ...requirementRows.map((row) => classifyRequirementActivity({ ...row, leadId: row.requirement?.leadId ?? null })),
      ...clientRows.map((row) => classifyClientActivity(row)),
    ]).filter((event) => tracked.has(event.actorId));
    return { events, people };
  }

  /**
   * The Leads & Follow-up visuals (2026-12-01), aggregated here so only chart-ready numbers leave the server:
   *   leads over time   distinct leads by `Lead.createdAt` in each bucket (lead filters, Owner = current owner);
   *   leads by person   distinct leads by current owner, every authorized person (zeros kept), no date window (a state, like Total Leads);
   *   leads by stage    distinct leads by current stage, all 17 stages in CRM order (zeros kept), no date window;
   *   follow-ups created by person over time   distinct follow-ups by `createdAt`, credited to their creator;
   *   follow-ups due by person over time       distinct open follow-ups (not Completed / Cancelled) by `dueAt`, credited to their creator
   *                                            (the existing follow-up responsibility rule);
   *   conversion rate by person over time      see `conversionByPersonOverTime`.
   */
  async leadsFollowupVisuals(leadQuery: AnalyticsQueryDto, workQuery: AnalyticsQueryDto, user: any, buckets: TimeBucket[]) {
    this.assertEntitled(user);
    const periods = this.periods(leadQuery, user);
    const people = await this.trackedPeople(workQuery, user);
    const ids = people.map((person) => person.id);
    const effective = await this.scopedLeadWhere(user);
    const noRecords = Array.isArray((effective as any)?.id?.in) && (effective as any).id.in.length === 0;
    const leadWhere: Prisma.LeadWhereInput = { AND: this.snapshotFilters(effective, leadQuery) };
    const workLead = this.workLeadWhere({ ...workQuery, ownerId: undefined, employeeId: undefined } as AnalyticsQueryDto);
    const creators = { createdById: { in: ids } };
    const [created, createdByOwner, byOwner, byStage, followupsCreated, followupsDue, activity] = await Promise.all([
      noRecords ? Promise.resolve([]) : this.prisma.lead.findMany({ where: { AND: [leadWhere, this.timeWhere('createdAt', periods)] }, select: { createdAt: true } }),
      // Leads created in the period by current owner (one grouped query), for Leads by Department.
      noRecords ? Promise.resolve([]) : this.prisma.lead.groupBy({ by: ['ownerId'], where: { AND: [leadWhere, this.timeWhere('createdAt', periods)] }, _count: { _all: true } }),
      noRecords ? Promise.resolve([]) : this.prisma.lead.groupBy({ by: ['ownerId'], where: leadWhere, _count: { _all: true } }),
      noRecords ? Promise.resolve([]) : this.prisma.lead.groupBy({ by: ['leadStage'], where: leadWhere, _count: { _all: true } }),
      ids.length ? this.prisma.followUp.findMany({ where: { AND: [creators, this.timeWhere('createdAt', periods), { lead: workLead }] }, select: { createdById: true, createdAt: true } }) : Promise.resolve([]),
      ids.length ? this.prisma.followUp.findMany({ where: { AND: [creators, { status: { notIn: ['Completed', 'Cancelled', 'Canceled'] } }, { completedAt: null }, this.timeWhere('dueAt', periods), { lead: workLead }] }, select: { createdById: true, dueAt: true } }) : Promise.resolve([]),
      this.activityEvents(workQuery, user),
    ]);
    const leadsOverTime = buckets.map(() => 0);
    for (const row of created) { const index = bucketIndex(buckets, row.createdAt); if (index >= 0) leadsOverTime[index]++; }
    const owned = new Map(byOwner.map((row) => [row.ownerId, row._count._all]));
    const stageCounts = new Map(byStage.map((row) => [row.leadStage, row._count._all]));
    const stageTotal = byStage.reduce((sum, row) => sum + row._count._all, 0);
    const refs = people.map(({ id, name }) => ({ id, name }));
    // Created leads by the current owner's department: one row per department (null = no owner or an owner without a department).
    const owners = await this.peopleByIds(createdByOwner.map((row) => row.ownerId), people);
    const byDepartment = new Map<string | null, { departmentId: string | null; departmentName: string | null; leads: number }>();
    for (const row of createdByOwner) {
      const owner = row.ownerId ? owners.get(row.ownerId) : undefined;
      const key = owner?.departmentId ?? null;
      const entry = byDepartment.get(key) ?? { departmentId: key, departmentName: owner?.departmentName ?? null, leads: 0 };
      entry.leads += row._count._all;
      byDepartment.set(key, entry);
    }
    return {
      createdByOwnerDepartment: [...byDepartment.values()],
      leadsOverTime,
      leadsByPerson: refs
        .map((person) => ({ personId: person.id, personName: person.name, leads: owned.get(person.id) ?? 0 }))
        .sort((a, b) => b.leads - a.leads || a.personName.localeCompare(b.personName, 'en', { sensitivity: 'base' })),
      leadsByStage: ANALYTICS_STAGES.map((stage) => ({ stage, leads: stageCounts.get(stage) ?? 0, percent: percentage(stageCounts.get(stage) ?? 0, stageTotal) })),
      stageTotal,
      followupsCreated: countByPersonOverTime(followupsCreated.map((row) => ({ personId: row.createdById, at: row.createdAt })), refs, buckets),
      followupsDue: countByPersonOverTime(followupsDue.map((row) => ({ personId: row.createdById, at: row.dueAt as Date })), refs, buckets),
      conversion: conversionByPersonOverTime(activity.events, refs, buckets),
    };
  }

  /**
   * The Activity section from canonical events: KPIs, the visuals and the person table (`computeActivitySection`), plus the Overview's
   * eight achievement cards from the same events (`achievements`). An achievement read that fails marks only its cards unavailable.
   */
  async activityReport(workQuery: AnalyticsQueryDto, user: any, buckets: TimeBucket[]) {
    const { events, people } = await this.activityEvents(workQuery, user);
    const refs = people.map(({ id, name }) => ({ id, name }));
    const achievements = await this.achievements(workQuery, user, events, refs).catch(() => unavailableAchievements());
    return { ...computeActivitySection(events, refs, buckets), achievements };
  }

  /**
   * The rows behind the achievement cards (see `analytics-achievements`), for the people in view and the selected period, with the
   * same lead filters as the canonical events. A fixed number of bounded queries; each one that fails leaves its cards unavailable.
   */
  private async achievements(query: AnalyticsQueryDto, user: any, events: ActivityEvent[], people: Array<{ id: string; name: string }>): Promise<AchievementsPayload> {
    const ids = people.map((person) => person.id);
    if (!ids.length) return computeAchievements({ people, events, createdLeads: [], transitions: [], callsDone: [], callsDue: [], level6History: [] });
    const periods = this.periods(query, user);
    const leadFilter: Prisma.LeadWhereInput = this.workLeadWhere({ ...query, ownerId: undefined, employeeId: undefined } as AnalyticsQueryDto);
    const tracked = new Set(ids);
    const occurred = this.timeWhere('occurredAt', periods);
    const safe = <T>(promise: Promise<T>): Promise<T | null> => promise.catch(() => null);

    const createdLeads = safe((async () => {
      const rows = await this.prisma.lead.findMany({ where: { AND: [leadFilter, this.timeWhere('createdAt', periods), { OR: [{ createdById: { in: ids } }, { createdById: null }] }] }, select: { id: true, createdById: true } });
      const missing = rows.filter((row) => !row.createdById).map((row) => row.id);
      const creators = new Map<string, string>();
      for (let i = 0; i < missing.length; i += 5000) {
        const found = await this.prisma.leadActivity.findMany({
          where: { leadId: { in: missing.slice(i, i + 5000) }, activityType: { in: [...LEAD_CREATED_ACTIVITY_TYPES] }, createdById: { not: null } },
          select: { leadId: true, createdById: true }, orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
        });
        for (const row of found) if (!creators.has(row.leadId) && row.createdById) creators.set(row.leadId, row.createdById);
      }
      return rows.map((row) => ({ leadId: row.id, creatorId: row.createdById ?? creators.get(row.id) ?? null }));
    })());

    const transitions = safe(this.prisma.leadActivity.findMany({
      where: { AND: [{ createdById: { in: ids } }, occurred, { activityType: { in: STAGE_CHANGE_ACTIVITY_TYPES } }, { lead: leadFilter }] },
      select: { id: true, leadId: true, createdById: true, previousStage: true, newStage: true, occurredAt: true },
    }).then((rows) => rows.map((row) => ({ id: row.id, leadId: row.leadId, actorId: row.createdById as string, previousStage: row.previousStage, newStage: row.newStage, occurredAt: row.occurredAt }))));

    // Completed call follow-ups, credited to the completer named by their Follow-up Done row (else the scheduler).
    const callsDone = safe((async () => {
      const doneRows = await this.prisma.leadActivity.findMany({ where: { AND: [occurred, { activityType: 'Follow-up Done' }, { createdById: { not: null } }, { lead: leadFilter }] }, select: { createdById: true, stageDetails: true } });
      const completer = new Map<string, string>();
      for (const row of doneRows) { const id = completedFollowupId(row.stageDetails); if (id && row.createdById && !completer.has(id)) completer.set(id, row.createdById); }
      const byTracked = [...completer].filter(([, actor]) => tracked.has(actor)).map(([id]) => id);
      const rows = await this.prisma.followUp.findMany({
        where: { AND: [{ status: 'Completed' }, this.timeWhere('completedAt', periods), { lead: leadFilter }, { OR: [{ createdById: { in: ids } }, ...(byTracked.length ? [{ id: { in: byTracked } }] : [])] }] },
        select: { id: true, leadId: true, type: true, createdById: true },
      });
      return rows.flatMap((row) => {
        const by = completer.get(row.id) ?? row.createdById;
        return followupCategory(row.type) === 'calls' && by && tracked.has(by) ? [{ id: row.id, leadId: row.leadId, completerId: by }] : [];
      });
    })());

    // Call follow-ups due in the period, by the person who scheduled them (cancelled ones were never due to be made).
    const callsDue = safe(this.prisma.followUp.findMany({
      where: { AND: [{ createdById: { in: ids } }, this.timeWhere('dueAt', periods), { status: { notIn: ['Cancelled', 'Canceled'] } }, { lead: leadFilter }] },
      select: { id: true, type: true, createdById: true, status: true },
    }).then((rows) => rows.flatMap((row) => (followupCategory(row.type) === 'calls' && row.createdById ? [{ id: row.id, creatorId: row.createdById, completed: row.status.trim().toLowerCase() === 'completed' }] : []))));

    // Stage history of the worked leads that were ever at Level 6 (current stage, or any recorded move into or out of it).
    const level6History = safe((async () => {
      const leadIds = [...new Set(events.flatMap((event) => (event.leadId ? [event.leadId] : [])))];
      const histories: LeadStageHistory[] = [];
      for (let i = 0; i < leadIds.length; i += 5000) {
        const chunk = leadIds.slice(i, i + 5000);
        const leads = await this.prisma.lead.findMany({
          where: { id: { in: chunk }, OR: [{ leadStage: REPEAT_FROM }, { activities: { some: { activityType: { in: STAGE_CHANGE_ACTIVITY_TYPES }, OR: [{ newStage: REPEAT_FROM }, { previousStage: REPEAT_FROM }] } } }] },
          select: { id: true, leadStage: true },
        });
        if (!leads.length) continue;
        const changes = await this.prisma.leadActivity.findMany({
          where: { leadId: { in: leads.map((lead) => lead.id) }, activityType: { in: STAGE_CHANGE_ACTIVITY_TYPES } },
          select: { id: true, leadId: true, previousStage: true, newStage: true, occurredAt: true }, orderBy: ACTIVITY_ORDER,
        });
        const byLead = new Map<string, LeadStageHistory['changes']>();
        for (const change of changes) {
          if (change.previousStage && change.newStage && change.previousStage.trim() === change.newStage.trim()) continue;
          const list = byLead.get(change.leadId) ?? [];
          list.push({ id: change.id, previousStage: change.previousStage, newStage: change.newStage, occurredAt: change.occurredAt });
          byLead.set(change.leadId, list);
        }
        for (const lead of leads) histories.push({ leadId: lead.id, currentStage: lead.leadStage, changes: byLead.get(lead.id) ?? [] });
      }
      return histories;
    })());

    const [created, moved, done, due, history] = await Promise.all([createdLeads, transitions, callsDone, callsDue, level6History]);
    return computeAchievements({ people, events, createdLeads: created, transitions: moved, callsDone: done, callsDue: due, level6History: history });
  }

  // ── scope and loaders ─────────────────────────────────────────────────────

  /**
   * The creator of each period-created lead's earliest creation activity, read only for leads whose own `createdById` is
   * missing (the documented fallback of "New leads added"). One bounded query per chunk; leads with a creator cost nothing.
   */
  private async creationActors(leads: ALead[], period: Period): Promise<Map<string, string | null>> {
    const actors = new Map<string, string | null>();
    const needing = canonicalNewLeads({ leads, period }).filter(({ lead }) => !lead.createdById).map(({ lead }) => lead.id);
    for (let i = 0; i < needing.length; i += 5000) {
      const rows = await this.prisma.leadActivity.findMany({
        where: { leadId: { in: needing.slice(i, i + 5000) }, activityType: { in: [...LEAD_CREATED_ACTIVITY_TYPES] }, createdById: { not: null } },
        select: { leadId: true, createdById: true },
        orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
      });
      for (const row of rows) if (!actors.has(row.leadId)) actors.set(row.leadId, row.createdById);
    }
    return actors;
  }

  private moneyRule(user: any): MoneyRule {
    const actions: string[] = user?.salesCrmEntitlement?.actions ?? [];
    return { canViewAll: actions.includes('deals.amount.view'), actorId: user.id };
  }

  private period(query: AnalyticsQueryDto, user: any): Period {
    return periodEnvelope(this.periods(query, user));
  }

  private periods(query: AnalyticsQueryDto, user: any): Period[] {
    const timezone = analyticsTimezone(user);
    const inputs = query.selectedRanges?.length ? query.selectedRanges : [{ from: query.from, to: query.to }];
    const periods = inputs.map((range) => resolvePeriod(range.from, range.to, timezone));
    if (periods.some((period) => !period)) throw new BadRequestException('from must be before or equal to to');
    return periods as Period[];
  }

  private timeWhere(field: string, periods: readonly Period[]): any {
    const clauses = periods.map((period) => ({ [field]: { gte: period.from, lt: period.toExclusive } }));
    return clauses.length === 1 ? clauses[0] : { OR: clauses };
  }

  /** The leads the caller's entitlement reaches (never archived, former-owner grants not counted). */
  private async scopedLeadWhere(user: any): Promise<Prisma.LeadWhereInput> {
    return narrowToReporting(await this.access.buildLeadWhereForUser({}, user, { includeGrants: false }), user, await peerTeamUserIds(this.prisma, user));
  }

  /** Request filters on leads, without any actor restriction: the lead side of the people's work. */
  private workLeadWhere(query: AnalyticsQueryDto): Prisma.LeadWhereInput {
    return {
      deletedAt: null,
      ...(query.companyKey ? this.companyWhere(query.companyKey) : {}),
      ...(query.ownerId ? { ownerId: query.ownerId } : {}),
      ...(query.leadSource ? { leadSource: { contains: query.leadSource, mode: 'insensitive' as const } } : {}),
      ...(query.stages?.length ? { leadStage: { in: query.stages } } : {}),
    };
  }

  /** The caller's scope AND every request filter, as clauses to AND together. */
  private snapshotFilters(effective: Prisma.LeadWhereInput, query: AnalyticsQueryDto): Prisma.LeadWhereInput[] {
    return [
      effective,
      ...(query.ownerId ? [{ ownerId: query.ownerId }] : []),
      ...(query.departmentId ? [{ owner: { departmentId: query.departmentId } }] : []),
      ...(query.leadSource ? [{ leadSource: { contains: query.leadSource, mode: 'insensitive' as const } }] : []),
      ...(query.employeeId ? [{ OR: [{ ownerId: query.employeeId }, { createdById: query.employeeId }, { activities: { some: { createdById: query.employeeId } } }] }] : []),
      ...(query.stages?.length ? [{ leadStage: { in: query.stages } }] : []),
      ...(query.companyKey ? [this.companyWhere(query.companyKey)] : []),
    ];
  }

  /** One company: the CRM company record, or (for leads without one) the same company name ignoring case. */
  private companyWhere(key: string): Prisma.LeadWhereInput {
    return { OR: [{ companyId: key }, { companyId: null, company: { equals: key.trim(), mode: 'insensitive' } }] };
  }

  /** One lookup for every person a result names; people already known (the actor's scope) are not read again. */
  private async peopleByIds(ids: Array<string | null | undefined>, known: AnalyticsPerson[]): Promise<Map<string, AnalyticsPerson>> {
    const map = new Map(known.map((person) => [person.id, person]));
    const missing = [...new Set(ids.filter((id): id is string => Boolean(id) && !map.has(id as string)))];
    if (missing.length) for (const row of await this.prisma.user.findMany({ where: { id: { in: missing } }, select: PERSON_SELECT })) map.set(row.id, toPerson(row));
    return map;
  }

  /** The call must have passed the Sales CRM guard: an evaluated entitlement for this very person. Anything else is refused, never answered empty. */
  private assertEntitled(user: any) {
    const entitlement = user?.salesCrmEntitlement;
    if (!user?.id || !entitlement?.hasWorkspaceAccess || entitlement.userId !== user.id) throw new ForbiddenException('Sales CRM access is required');
  }

  private async scope(user: any): Promise<Scope> {
    const resolved = await this.access.resolveEffectiveScope(user);
    if (!resolved) throw new ForbiddenException('Sales CRM access is required');
    const unrestricted = resolved.level === 'COMPANY';
    const rows = await this.prisma.user.findMany({
      // Only active CRM members are ever listed or totalled; the wider Apex directory never reaches Analytics.
      // Reporting hierarchy: never a peer or a senior (reportingPeopleWhere).
      where: withReportingPeople(unrestricted ? { isActive: true, isSystemAccount: false, ...CRM_ACTIVE_MEMBER_WHERE } : { isActive: true, isSystemAccount: false, id: { in: resolved.userIds }, ...CRM_ACTIVE_MEMBER_WHERE }, user, await peerTeamUserIds(this.prisma, user)),
      select: PERSON_SELECT,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    let teamIds: string[] = [];
    if (resolved.level === 'TEAM') {
      const wanted: string[] = user?.salesCrmEntitlement?.scope?.teamIds ?? [];
      teamIds = wanted.length ? (await this.prisma.team.findMany({ where: { id: { in: wanted }, isActive: true }, select: { id: true } })).map((team) => team.id) : [];
    } else if (resolved.level === 'DEPARTMENT' && resolved.departmentIds.length) {
      teamIds = (await this.prisma.team.findMany({ where: { departmentId: { in: resolved.departmentIds }, isActive: true }, select: { id: true } })).map((team) => team.id);
    }
    return { resolved, unrestricted, people: rows.map(toPerson), teamIds };
  }

  private async snapshot(query: AnalyticsQueryDto, user: any, options: SnapshotOptions): Promise<{ leads: ALead[]; period: Period; periods: Period[]; now: Date }> {
    this.assertEntitled(user);
    const periods = this.periods(query, user);
    const period = periodEnvelope(periods);
    const effective = await this.scopedLeadWhere(user);
    const noRecords = Array.isArray((effective as any)?.id?.in) && (effective as any).id.in.length === 0;
    if (noRecords) return { leads: [], period, periods, now: new Date() };
    const leadWhere: Prisma.LeadWhereInput = { AND: this.snapshotFilters(effective, query) };
    const occurredInPeriod = this.timeWhere('occurredAt', periods);
    const completedInPeriod = this.timeWhere('completedAt', periods);

    const noActivities = options.activities === 'none';
    const activityWhere: Prisma.LeadActivityWhereInput = { lead: leadWhere, ...(options.activities === 'overview' ? { OR: [{ activityType: 'Status Changed' }, occurredInPeriod] } : occurredInPeriod) };
    const followupWhere: Prisma.FollowUpWhereInput = { lead: leadWhere, dueAt: { not: null }, ...(options.followups === 'completed' ? { OR: [{ status: { not: 'Completed' } }, completedInPeriod] } : { status: { not: 'Completed' } }) };
    const [rows, activityRows, followupRows, requirementRows, dealRows, detailRows, commentRows] = await Promise.all([
      this.prisma.lead.findMany({ where: leadWhere, select: options.info ? LEAD_SELECT : LEAD_BASE_SELECT, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }) as Promise<LeadRow[]>,
      noActivities ? Promise.resolve([]) : this.prisma.leadActivity.findMany({ where: activityWhere, select: ACTIVITY_LIGHT, orderBy: ACTIVITY_ORDER }),
      this.prisma.followUp.findMany({ where: followupWhere, select: { id: true, leadId: true, status: true, dueAt: true, completedAt: true, createdById: true }, orderBy: [{ dueAt: 'asc' }, { id: 'asc' }] }),
      options.requirements ? this.prisma.requirement.findMany({ where: { lead: leadWhere }, select: { id: true, leadId: true, status: true, createdAt: true, createdById: true, ownerId: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }) : Promise.resolve([]),
      options.deals ? this.prisma.deal.findMany({ where: { lead: leadWhere }, select: { id: true, leadId: true, stage: true, status: true, valueNext: true, wonAt: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }) : Promise.resolve([]),
      // Call outcomes are read only by the overview's business comparison.
      options.activities === 'overview' ? this.prisma.leadActivity.findMany({ where: { lead: leadWhere, ...occurredInPeriod, activityType: 'Call' }, select: { id: true, stageDetails: true } }) : Promise.resolve([]),
      // The latest-activity text is shown only for Level 5 and Level 6 businesses.
      options.activities === 'overview' ? this.prisma.leadActivity.findMany({ where: { AND: [{ lead: leadWhere }, { lead: { leadStage: { in: ['Level 5', 'Level 6'] } } }, occurredInPeriod] }, select: { id: true, comment: true, message: true } }) : Promise.resolve([]),
    ]);

    const people = await this.peopleByIds([...rows.map((r) => r.ownerId), ...rows.map((r) => r.createdById), ...activityRows.map((r) => r.createdById), ...requirementRows.flatMap((r) => [r.createdById, r.ownerId])], []);
    const detail = new Map<string, unknown>(detailRows.map((row) => [row.id, row.stageDetails]));
    const text = new Map(commentRows.map((row) => [row.id, row]));
    const group = <T extends { leadId: string }>(items: T[]) => { const map = new Map<string, T[]>(); for (const item of items) { const list = map.get(item.leadId) ?? []; list.push(item); map.set(item.leadId, list); } return map; };
    const activitiesBy = group<AActivity & { leadId: string }>(activityRows.map((a) => ({ id: a.id, leadId: a.leadId, activityType: a.activityType, comment: text.get(a.id)?.comment ?? null, message: text.get(a.id)?.message ?? null, previousStage: a.previousStage, newStage: a.newStage, stageDetails: detail.get(a.id) ?? null, occurredAt: a.occurredAt, createdById: a.createdById, createdByName: people.get(a.createdById as string)?.name ?? null })));
    const followupsBy = group<AFollowup & { leadId: string }>(followupRows.map((f) => ({ id: f.id, leadId: f.leadId, status: f.status, dueAt: f.dueAt as Date, completedAt: f.completedAt, createdById: f.createdById })));
    const requirementsBy = group<ARequirement & { leadId: string }>(requirementRows.filter((r) => r.leadId).map((r) => ({ id: r.id, leadId: r.leadId as string, status: r.status, createdAt: r.createdAt, createdById: r.createdById, createdByName: people.get(r.createdById as string)?.name ?? null, ownerName: people.get(r.ownerId as string)?.name ?? null })));
    const ownerOf = new Map(rows.map((row) => [row.id, row.ownerId]));
    const dealsBy = group<ADeal>(dealRows.map((d) => ({ id: d.id, leadId: d.leadId, leadOwnerId: ownerOf.get(d.leadId) ?? null, stage: d.stage, status: d.status, amount: d.valueNext, wonAt: d.wonAt })));
    const strip = <T extends { leadId?: string }>(list: T[] = []) => list.map(({ leadId, ...rest }) => {
      void leadId;
      return rest;
    });

    return {
      leads: rows.map((row) => this.toLead(row, people, strip(activitiesBy.get(row.id)) as AActivity[], strip(followupsBy.get(row.id)) as AFollowup[], strip(requirementsBy.get(row.id)) as ARequirement[], dealsBy.get(row.id) ?? [])),
      period,
      periods,
      now: new Date(),
    };
  }

  private toLead(row: LeadRow, people: Map<string, AnalyticsPerson>, activities: AActivity[], followups: AFollowup[], requirements: ARequirement[], deals: ADeal[]): ALead {
    const tags = row.tagsNext?.length ? row.tagsNext : Array.isArray(row.tags) ? (row.tags as unknown[]).filter((t): t is string => typeof t === 'string') : [];
    const owner = row.ownerId ? people.get(row.ownerId) : undefined;
    return {
      id: row.id,
      ownerId: row.ownerId,
      ownerName: owner?.name ?? 'Unassigned',
      ownerDepartmentId: owner?.departmentId ?? null,
      createdById: row.createdById,
      company: row.company,
      companyId: row.companyId,
      poc: row.poc,
      stage: row.leadStage,
      source: row.leadSource ?? '',
      leadScore: row.score,
      createdAt: row.createdAt,
      info: {
        designation: row.designation, location: row.location, source: row.leadSource, industry: row.industry, serviceInterest: row.serviceInterest, alternatePhone: row.alternatePhone,
        website: row.website, headquarters: row.headquarters, department: row.department, companySize: row.companySize, technologies: row.technologies, groupOwner: row.groupOwner,
        initialNotes: row.initialNotes, leadScore: row.score, tags, customFields: row.customFields, gender: row.gender, age: row.age, customerSegment: row.customerSegment,
        partnerName: row.partnerName, qualificationResult: row.qualificationResult, branch: row.branch, incomeRange: row.incomeRange,
      },
      activities,
      followups,
      requirements,
      deals,
    };
  }
}
