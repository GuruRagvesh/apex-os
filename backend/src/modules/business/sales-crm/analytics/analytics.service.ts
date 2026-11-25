import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { ResolvedCrmScope, SalesAccessService } from '../../../../common/services/sales-access.service';
import { CRM_ACTIVE_MEMBER_WHERE } from '../access/sales-crm-access.constants';
import { MoneyRule } from '../dashboard/dashboard-formulas';
import { ANALYTICS_STAGES, ANALYTICS_SYSTEM_ACTIVITY_TYPES, LEAD_CREATED_ACTIVITY_TYPES } from './analytics.constants';
import { canonicalNewLeads } from './analytics-new-leads';
import { computeDrilldown, computeLifecycle, DrilldownKind, LifecycleMove } from './analytics-lifecycle';
import { computeManagers, ManagerActivity, ManagerFollowup, ManagerWonDeal } from './analytics-managers';
import { computeOverview } from './analytics-overview';
import { Period, analyticsTimezone, resolvePeriod } from './analytics-time';
import { AActivity, ADeal, AFollowup, ALead, ARequirement, AnalyticsPerson } from './analytics.types';
import { AnalyticsDrilldownQueryDto, AnalyticsQueryDto } from './dto/analytics-query.dto';
import { crmDisplayName } from '../common/sales-crm-person';
import { LeadOwnerEligibilityService } from '../leads/lead-owner-eligibility.service';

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
  ) {}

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
    const { leads, period, now } = await this.snapshot(query, user, { activities: 'overview', info: true, followups: 'completed', requirements: true, deals: true });
    const creationActors = await this.creationActors(leads, period);
    return computeOverview({ leads, period, now, rule: this.moneyRule(user), filters: query, creationActors, employeeId: query.employeeId ?? null });
  }

  async managers(query: AnalyticsQueryDto, user: any) {
    const scope = await this.scope(user);
    const { leads, period, now } = await this.snapshot(query, user, { activities: 'none', info: false, followups: 'open', requirements: false, deals: true });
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
    const activityWhere: Prisma.LeadActivityWhereInput = { AND: [byPerson('createdById', 'actorTeamId'), department('actorDepartmentId', 'createdBy'), { occurredAt: { gte: period.from, lt: period.toExclusive } }, { createdBy: { isNot: null } }, { lead: leadFilter }] };
    const highScoreWhere: Prisma.LeadWhereInput = {
      AND: [
        ...this.snapshotFilters(await this.scopedLeadWhere(user), query),
        { score: { gte: 80 } },
        { activities: { some: { occurredAt: { gte: period.from, lt: period.toExclusive }, activityType: { notIn: [...ANALYTICS_SYSTEM_ACTIVITY_TYPES] } } } },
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
            where: { AND: [byPerson('wonById', 'wonByTeamId'), query.departmentId ? { wonByDepartmentId: query.departmentId } : {}, { stage: 'Won', wonAt: { gte: period.from, lt: period.toExclusive } }, { wonBy: { isNot: null } }, { lead: leadFilter }] },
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
    return computeManagers({ leads, period, now, timezone, rule: this.moneyRule(user), filters: query, trackedPeople, activities, followups, wonDeals, highScoreLeadIds: new Set(highScore.map((lead) => lead.id)), creationActors, employeeId: query.employeeId ?? null });
  }

  async lifecycle(query: AnalyticsQueryDto, user: any) {
    const scope = await this.scope(user);
    const period = this.period(query, user);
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
              { occurredAt: { gte: period.from, lt: period.toExclusive } },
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

  async drilldown(query: AnalyticsDrilldownQueryDto, user: any) {
    const key = query.key ?? '';
    if (query.kind === 'manager') return this.drilldownPerson(query, user, key);
    const { leads, period, now } = await this.snapshot(query, user, { activities: 'period', info: false, followups: 'open', requirements: false, deals: false });
    return computeDrilldown({ kind: query.kind as Exclude<DrilldownKind, 'manager'>, key, leads, period, now });
  }

  /** The leads one person worked on. The person must have touched a lead the caller may see; the list is only those leads. */
  private async drilldownPerson(query: AnalyticsDrilldownQueryDto, user: any, key: string) {
    this.assertEntitled(user);
    this.period(query, user);
    const effective = await this.scopedLeadWhere(user);
    if (Array.isArray((effective as any)?.id?.in) && (effective as any).id.in.length === 0) throw new NotFoundException('Person not found');
    const filters = this.snapshotFilters(effective, query);
    const involved = { OR: [{ ownerId: key }, { createdById: key }, { activities: { some: { createdById: key } } }, { followups: { some: { createdById: key } } }, { requirements: { some: { createdById: key } } }] };
    const [involvedCount, person] = await Promise.all([
      this.prisma.lead.count({ where: { AND: [...filters, involved] } }),
      this.prisma.user.findFirst({ where: { id: key, isActive: true }, select: { id: true, name: true, salesCrmMember: { select: { displayName: true } } } }),
    ]);
    if (!involvedCount || !person) throw new NotFoundException('Person not found');
    const rows = await this.prisma.lead.findMany({
      where: { AND: [...filters, { OR: [{ ownerId: key }, { createdById: key }, { activities: { some: { createdById: key } } }] }] },
      select: { id: true, company: true, poc: true, leadStage: true, ownerId: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const owners = await this.peopleByIds(rows.map((row) => row.ownerId), []);
    return { kind: query.kind, title: crmDisplayName(person) ?? person.name, records: rows.map((lead) => ({ leadId: lead.id, company: lead.company, poc: lead.poc, owner: owners.get(lead.ownerId as string)?.name ?? 'Unassigned', stage: lead.leadStage })) };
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
    const period = resolvePeriod(query.from, query.to, analyticsTimezone(user));
    if (!period) throw new BadRequestException('from must be before or equal to to');
    return period;
  }

  /** The leads the caller's entitlement reaches (never archived, former-owner grants not counted). */
  private async scopedLeadWhere(user: any): Promise<Prisma.LeadWhereInput> {
    return this.access.buildLeadWhereForUser({}, user, { includeGrants: false });
  }

  /** Request filters on leads, without any actor restriction: the lead side of the people's work. */
  private workLeadWhere(query: AnalyticsQueryDto): Prisma.LeadWhereInput {
    return {
      deletedAt: null,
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
    ];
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
      where: unrestricted ? { isActive: true, isSystemAccount: false, ...CRM_ACTIVE_MEMBER_WHERE } : { isActive: true, isSystemAccount: false, id: { in: resolved.userIds }, ...CRM_ACTIVE_MEMBER_WHERE },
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

  private async snapshot(query: AnalyticsQueryDto, user: any, options: SnapshotOptions): Promise<{ leads: ALead[]; period: Period; now: Date }> {
    this.assertEntitled(user);
    const period = this.period(query, user);
    const effective = await this.scopedLeadWhere(user);
    const noRecords = Array.isArray((effective as any)?.id?.in) && (effective as any).id.in.length === 0;
    if (noRecords) return { leads: [], period, now: new Date() };
    const leadWhere: Prisma.LeadWhereInput = { AND: this.snapshotFilters(effective, query) };
    const inPeriod = { gte: period.from, lt: period.toExclusive };

    const noActivities = options.activities === 'none';
    const activityWhere: Prisma.LeadActivityWhereInput = { lead: leadWhere, ...(options.activities === 'overview' ? { OR: [{ activityType: 'Status Changed' }, { occurredAt: inPeriod }] } : { occurredAt: inPeriod }) };
    const followupWhere: Prisma.FollowUpWhereInput = { lead: leadWhere, dueAt: { not: null }, ...(options.followups === 'completed' ? { OR: [{ status: { not: 'Completed' } }, { completedAt: inPeriod }] } : { status: { not: 'Completed' } }) };
    const [rows, activityRows, followupRows, requirementRows, dealRows, detailRows, commentRows] = await Promise.all([
      this.prisma.lead.findMany({ where: leadWhere, select: options.info ? LEAD_SELECT : LEAD_BASE_SELECT, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }) as Promise<LeadRow[]>,
      noActivities ? Promise.resolve([]) : this.prisma.leadActivity.findMany({ where: activityWhere, select: ACTIVITY_LIGHT, orderBy: ACTIVITY_ORDER }),
      this.prisma.followUp.findMany({ where: followupWhere, select: { id: true, leadId: true, status: true, dueAt: true, completedAt: true, createdById: true }, orderBy: [{ dueAt: 'asc' }, { id: 'asc' }] }),
      options.requirements ? this.prisma.requirement.findMany({ where: { lead: leadWhere }, select: { id: true, leadId: true, status: true, createdAt: true, createdById: true, ownerId: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }) : Promise.resolve([]),
      options.deals ? this.prisma.deal.findMany({ where: { lead: leadWhere }, select: { id: true, leadId: true, stage: true, status: true, valueNext: true, wonAt: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }) : Promise.resolve([]),
      // Call outcomes are read only by the overview's business comparison.
      options.activities === 'overview' ? this.prisma.leadActivity.findMany({ where: { lead: leadWhere, occurredAt: inPeriod, activityType: 'Call' }, select: { id: true, stageDetails: true } }) : Promise.resolve([]),
      // The latest-activity text is shown only for Level 5 and Level 6 businesses.
      options.activities === 'overview' ? this.prisma.leadActivity.findMany({ where: { AND: [{ lead: leadWhere }, { lead: { leadStage: { in: ['Level 5', 'Level 6'] } } }, { occurredAt: inPeriod }] }, select: { id: true, comment: true, message: true } }) : Promise.resolve([]),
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
