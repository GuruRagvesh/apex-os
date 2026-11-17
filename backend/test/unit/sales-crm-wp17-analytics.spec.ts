import 'reflect-metadata';
import { Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SALES_CRM_REQUIREMENTS } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { AnalyticsController } from '../../src/modules/business/sales-crm/analytics/analytics.controller';
import { AnalyticsDrilldownQueryDto, AnalyticsQueryDto } from '../../src/modules/business/sales-crm/analytics/dto/analytics-query.dto';
import { computeDrilldown, computeLifecycle } from '../../src/modules/business/sales-crm/analytics/analytics-lifecycle';
import { computeManagers } from '../../src/modules/business/sales-crm/analytics/analytics-managers';
import { computeOverview } from '../../src/modules/business/sales-crm/analytics/analytics-overview';
import { resolvePeriod } from '../../src/modules/business/sales-crm/analytics/analytics-time';
import { ADeal, ALead, AnalyticsPerson } from '../../src/modules/business/sales-crm/analytics/analytics.types';

const NOW = new Date('2026-11-16T12:00:00.000Z');
const period = resolvePeriod('2026-11-01', '2026-11-16', 'Asia/Kolkata')!;
const day = (d: string) => new Date(`${d}T06:00:00.000Z`);
const rule = (canViewAll: boolean, actorId = 'viewer') => ({ canViewAll, actorId });

let seq = 0;
const deal = (over: Partial<ADeal> & { leadId: string }): ADeal => ({ id: `d${++seq}`, leadOwnerId: 'u1', stage: 'Proposal Sent', status: 'Active', amount: new Prisma.Decimal(1000), wonAt: null, ...over });
const lead = (over: Partial<ALead> & { id: string }): ALead => ({
  ownerId: 'u1', ownerName: 'Uma', ownerDepartmentId: 'dep1', createdById: 'u1', company: `Co ${over.id}`, companyId: null, poc: 'P', stage: 'Level 2', source: 'Referral', leadScore: null,
  createdAt: day('2026-11-05'), info: {}, activities: [], followups: [], requirements: [], deals: [], ...over,
});
const activity = (type: string, at: string, by = 'u1', extra: Record<string, unknown> = {}) => ({
  id: `a${++seq}`, activityType: type, comment: null, message: null, previousStage: null, newStage: null, stageDetails: null, occurredAt: day(at), createdById: by, createdByName: by === 'u1' ? 'Uma' : 'Ravi', ...extra,
});
const person = (id: string, name: string): AnalyticsPerson => ({ id, name, departmentId: 'dep1', departmentName: 'Sales', role: 'EMPLOYEE' });
const uma = person('u1', 'Uma');
const ravi = person('u2', 'Ravi');

describe('WP-17 route contract (decision D1: entitlement, never role names)', () => {
  const actions = (method: string) => (Reflect.getMetadata(SALES_CRM_REQUIREMENTS, AnalyticsController) ?? []).flatMap((item: any) => item.actions ?? []).concat((Reflect.getMetadata(SALES_CRM_REQUIREMENTS, AnalyticsController.prototype[method as keyof AnalyticsController] as any) ?? []).flatMap((item: any) => item.actions ?? []));
  it('requires workspace access and analytics.view on every route', () => {
    const classRequirements = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, AnalyticsController) ?? [];
    expect(classRequirements.some((item: any) => item.workspace)).toBe(true);
    for (const method of ['filterOptions', 'overview', 'managers', 'lifecycle', 'drilldown']) expect(actions(method)).toContain('analytics.view');
  });
  it('contains no role-name gate', () => {
    const source = require('fs').readFileSync(require.resolve('../../src/modules/business/sales-crm/analytics/analytics.service.ts'), 'utf8') as string;
    expect(source).not.toMatch(/SystemRoleCode|actor\.role|\.role ===|roleName/);
  });
});

describe('WP-17 query validation', () => {
  const check = async (cls: any, body: Record<string, unknown>) => validate(plainToInstance(cls, body));
  it('accepts Apex ids and a comma list of stages, and rejects bad input', async () => {
    const ok = plainToInstance(AnalyticsQueryDto, { from: '2026-11-01', to: '2026-11-16', ownerId: 'cmabc123xyz', stages: 'Level 1, Level 2' });
    expect(await validate(ok)).toHaveLength(0);
    expect(ok.stages).toEqual(['Level 1', 'Level 2']);
    expect((await check(AnalyticsQueryDto, { to: '2026-11-16' })).length).toBeGreaterThan(0);
    expect((await check(AnalyticsQueryDto, { from: 'x', to: '2026-11-16' })).length).toBeGreaterThan(0);
    expect((await check(AnalyticsQueryDto, { from: '2026-11-01', to: '2026-11-16', stages: 'Level 9' })).length).toBeGreaterThan(0);
    expect((await check(AnalyticsQueryDto, { from: '2026-11-01', to: '2026-11-16', ownerId: 'bad id!' })).length).toBeGreaterThan(0);
    expect((await check(AnalyticsDrilldownQueryDto, { from: '2026-11-01', to: '2026-11-16', kind: 'nope' })).length).toBeGreaterThan(0);
    expect(await check(AnalyticsDrilldownQueryDto, { from: '2026-11-01', to: '2026-11-16', kind: 'attention.overdue' })).toHaveLength(0);
  });
});

describe('WP-17 overview (A01-A09) on a controlled dataset', () => {
  const leads: ALead[] = [
    lead({ id: 'l1', stage: 'Level 5', companyId: 'c1', company: 'Acme', createdAt: day('2026-11-05'), leadScore: 90,
      activities: [activity('Created', '2026-11-05'), activity('Call', '2026-11-06'), activity('Status Changed', '2026-11-07', 'u1', { previousStage: 'Level 4', newStage: 'Level 5' })],
      requirements: [{ id: 'r1', status: 'New Requirement', createdAt: day('2026-11-06'), createdById: 'u1', createdByName: 'Uma', ownerName: 'Uma' }],
      deals: [deal({ leadId: 'l1', amount: new Prisma.Decimal('500.50') }), deal({ leadId: 'l1', stage: 'Won', wonAt: day('2026-11-10'), amount: new Prisma.Decimal(2000) })] }),
    lead({ id: 'l2', stage: 'Level 2', companyId: 'c1', company: 'Acme', createdAt: day('2026-10-01'), activities: [activity('Email', '2026-11-02'), activity('Note', '2026-11-03')] }),
    lead({ id: 'l3', stage: 'Closed', company: ' Beta  Ltd ', createdAt: day('2026-11-12'), ownerId: 'u2', ownerName: 'Ravi', leadScore: 10, deals: [deal({ leadId: 'l3', leadOwnerId: 'u2', amount: new Prisma.Decimal(300) })] }),
  ];
  const overview = computeOverview({ leads, period, now: NOW, rule: rule(true), filters: {} });

  it('A01-A07', () => {
    expect(overview.kpis.newClientsAdded).toBe(2); // l1 and l3 were created in the period
    expect(overview.kpis.newClientsApproached).toBe(1); // l1's Call only: Created is a system activity (decision D5), l3 has none
    expect(overview.kpis.pipelineValue).toBe(500.5); // only the active deal on a Level 5/6 lead
    expect(overview.kpis.requirementsAdded).toBe(1);
    expect(overview.kpis.revenueAdded).toBe(2000);
    expect(overview.kpis.conversionRate).toBe(33.3); // l1 is at Level 5; 1 of 3
    expect(overview.kpis.leadInformationRatio).toBe(0);
  });

  it('A08 stage rows cover all 17 stages with counts, percentages and stage age', () => {
    expect(overview.stageDistribution).toHaveLength(17);
    const l5 = overview.stageDistribution.find((row) => row.stage === 'Level 5')!;
    expect(l5).toMatchObject({ leadCount: 1, percentageOfTotal: 33.3, requirementsCount: 1 });
    expect(l5.averageStageAgeDays).toBe(9); // since the Status Changed into Level 5 on 7 November
    expect(overview.activeLeads).toBe(2);
  });

  it('A09 groups by company id or normalized name', () => {
    expect(overview.companyAnalysis.map((row) => [row.companyId, row.leadCount])).toEqual([['c1', 2], ['beta ltd', 1]]);
    expect(overview.newBusinessVsRepeatBusiness).toHaveLength(1);
    expect(overview.newBusinessVsRepeatBusiness[0]).toMatchObject({ companyId: 'c1', stage: 'Level 5', clientType: 'New Client', newBusinessPipeline: 500.5, repeatRevenue: 0, businessValue: 500.5 });
    expect(overview.requirementContributors).toHaveLength(1);
  });

  it('shows hidden money as null and never as a partial total or zero (decision D6)', () => {
    const hidden = computeOverview({ leads, period, now: NOW, rule: rule(false, 'someone-else'), filters: {} });
    expect(hidden.kpis.pipelineValue).toBeNull();
    expect(hidden.kpis.revenueAdded).toBeNull();
    expect(hidden.companyAnalysis.every((row) => row.pipelineValue === null)).toBe(true);
    expect(hidden.newBusinessVsRepeatBusiness[0].businessValue).toBeNull();
    expect(hidden.kpis.newClientsAdded).toBe(2); // counts stay visible
    const owner = computeOverview({ leads, period, now: NOW, rule: rule(false, 'u1'), filters: {} });
    expect(owner.kpis.pipelineValue).toBe(500.5); // the owner of every deal in the figure
    const mixed = computeOverview({ leads: [...leads], period, now: NOW, rule: rule(false, 'u2'), filters: {} });
    expect(mixed.kpis.pipelineValue).toBeNull(); // u2 owns l3 but not l1's deals
  });

  it('does not let a hidden amount decide an order', () => {
    const two = [
      lead({ id: 'a', stage: 'Level 5', company: 'Zed', ownerId: 'x', deals: [deal({ leadId: 'a', leadOwnerId: 'x', amount: new Prisma.Decimal(9) })] }),
      lead({ id: 'b', stage: 'Level 5', company: 'Alpha', ownerId: 'y', deals: [deal({ leadId: 'b', leadOwnerId: 'y', amount: new Prisma.Decimal(99999) })] }),
    ];
    const rows = computeOverview({ leads: two, period, now: NOW, rule: rule(false, 'nobody'), filters: {} }).newBusinessVsRepeatBusiness;
    expect(rows.map((row) => row.companyName)).toEqual(['Alpha', 'Zed']); // by name, not by the hidden values
  });

  it('is empty and finite with no leads', () => {
    const empty = computeOverview({ leads: [], period, now: NOW, rule: rule(true), filters: {} });
    expect(empty.kpis).toMatchObject({ newClientsAdded: 0, conversionRate: 0, leadInformationRatio: 0, pipelineValue: 0 });
    expect(empty.stageDistribution.every((row) => row.leadCount === 0 && row.averageStageAgeDays === 0)).toBe(true);
  });
});

describe('WP-17 manager analysis (A10)', () => {
  const dueAt = (iso: string) => new Date(iso);
  const baseLeads = [lead({ id: 'm1', stage: 'Level 5', leadScore: 85, activities: [activity('Call', '2026-11-08')], deals: [deal({ leadId: 'm1', amount: new Prisma.Decimal(700) })], followups: [{ id: 'f9', status: 'Pending', dueAt: dueAt('2026-11-20T10:00:00Z'), completedAt: null, createdById: 'u1' }] }), lead({ id: 'm2', stage: 'Level 1' })];
  const withPerson = (a: ReturnType<typeof activity>, p: AnalyticsPerson) => ({ ...a, person: p });
  const run = (r = rule(true)) => computeManagers({
    leads: baseLeads, period, now: NOW, timezone: 'Asia/Kolkata', rule: r, filters: {}, trackedPeople: [uma, ravi],
    activities: [
      withPerson(activity('Created', '2026-11-05'), uma),
      withPerson(activity('Lead Created', '2026-11-06'), uma),
      withPerson(activity('Call', '2026-11-08', 'u1', { stageDetails: { callOutcome: 'Connected' } }), uma),
      withPerson(activity('Call', '2026-11-08', 'u1', { stageDetails: { callOutcome: 'Busy' } }), uma),
      withPerson(activity('Email', '2026-11-09'), ravi),
      withPerson(activity('Status Changed', '2026-11-09', 'u2', { previousStage: 'Level 4', newStage: 'Level 5' }), ravi),
      withPerson(activity('Follow-up Done', '2026-11-10', 'u2', { stageDetails: { completedFollowupId: 'f1' } }), ravi),
      withPerson(activity('Lead Updated', '2026-11-11', 'u2', { stageDetails: { addedFields: ['a', 'b'] } }), ravi),
    ],
    followups: [
      { id: 'f1', status: 'Completed', dueAt: dueAt('2026-11-10T10:00:00Z'), completedAt: dueAt('2026-11-10T10:03:00Z'), createdById: 'u1', person: uma },
      { id: 'f2', status: 'Completed', dueAt: dueAt('2026-11-10T10:00:00Z'), completedAt: dueAt('2026-11-10T11:00:00Z'), createdById: 'u1', person: uma },
      { id: 'f3', status: 'Pending', dueAt: dueAt('2026-11-14T10:00:00Z'), completedAt: null, createdById: 'u1', person: uma }, // missed (more than 24 h)
      { id: 'f4', status: 'Pending', dueAt: dueAt('2026-11-16T11:00:00Z'), completedAt: null, createdById: 'u2', person: ravi }, // overdue (1 h)
      { id: 'f5', status: 'Pending', dueAt: dueAt('2026-11-16T12:30:00Z'), completedAt: null, createdById: 'u2', person: ravi }, // pending
    ],
    wonDeals: [{ deal: deal({ leadId: 'm1', amount: new Prisma.Decimal(1500), stage: 'Won', wonAt: day('2026-11-12') }), person: ravi }],
  });

  it('counts the work of each person, with Created and Lead Created both as new leads and neither as engagement', () => {
    const rows = Object.fromEntries(run().personPerformance.map((row) => [row.personId, row]));
    expect(rows.u1).toMatchObject({ newLeads: 2, calls: 2, connectedCalls: 1, otherCalls: 1, connectionRate: 50, engagementActivities: 2, stageChanges: 0, currentLeadPortfolio: 2 });
    expect(rows.u2).toMatchObject({ engagementActivities: 1, stageChanges: 1, conversionsPerformed: 1, informationAdded: 2 });
    expect(run().kpis).toMatchObject({ newLeadsAdded: 2, callCount: 2, connectedCalls: 1, engagements: 3, stageChanges: 1, informationAdded: 2 });
  });

  it('classifies follow-ups with the 5-minute grace and the 24-hour miss, and credits the person who completed', () => {
    const result = run();
    expect(result.followups).toMatchObject({ onTime: 1, completedLate: 1, missed: 1, overdue: 1, pending: 1, onTimeRate: 50 });
    expect(result.attentionCounts).toMatchObject({ overdueTasks: 1, missedTasks: 1, pendingTasks: 1, leadsWithNoTask: 1, highScoreEngagements: 1 });
    const rows = Object.fromEntries(result.personPerformance.map((row) => [row.personId, row]));
    expect(rows.u2.onTimeFollowups).toBe(1); // Ravi completed f1
    expect(rows.u1.missedFollowups).toBe(1);
    expect(rows.u2.overdueFollowups).toBe(1);
    expect(result.leaders.calling).toMatchObject({ personId: 'u1', value: 2 });
    expect(result.recentPattern.granularity).toBe('day');
  });

  it('hides pipeline and revenue figures the viewer may not see', () => {
    const visible = Object.fromEntries(run(rule(true)).personPerformance.map((row) => [row.personId, row]));
    expect(visible.u1.pipelineOwned).toBe(700);
    expect(visible.u2.revenueGenerated).toBe(1500);
    const hidden = Object.fromEntries(run(rule(false, 'nobody')).personPerformance.map((row) => [row.personId, row]));
    expect(hidden.u1.pipelineOwned).toBeNull();
    expect(hidden.u2.revenueGenerated).toBeNull();
    expect(hidden.u1.revenueGenerated).toBe(0); // no deals in the figure, so nothing is hidden
  });
});

describe('WP-17 lifecycle and drilldown (A11, A12)', () => {
  it('groups stage moves by person, department and direction', () => {
    const move = (by: string, from: string, to: string) => ({ createdById: by, personName: by, actorDepartmentId: null, personDepartmentId: 'dep1', personDepartmentName: 'Sales', previousStage: from, newStage: to });
    const result = computeLifecycle({ moves: [move('u1', 'Level 1', 'Level 2'), move('u1', 'Level 1', 'Level 2'), move('u1', 'Level 3', 'Level 2'), move('u2', 'Level 1', 'Level 2'), { ...move('u2', 'Level 1', 'Level 2'), previousStage: null }], departmentNames: new Map(), filters: {} });
    expect(result.totalMovements).toBe(4);
    expect(result.stages).toHaveLength(17);
    const forward = result.transitions.find((row) => row.employeeId === 'u1' && row.previousStage === 'Level 1')!;
    expect(forward).toMatchObject({ movementCount: 2, direction: 'forward', departmentName: 'Sales' });
    expect(result.transitions.find((row) => row.previousStage === 'Level 3')!.direction).toBe('backward');
  });

  it('lists the records behind each attention metric', () => {
    const leads = [
      lead({ id: 'o', followups: [{ id: 'x1', status: 'Pending', dueAt: new Date('2026-11-16T11:00:00Z'), completedAt: null, createdById: 'u1' }] }),
      lead({ id: 'mi', followups: [{ id: 'x2', status: 'Pending', dueAt: new Date('2026-11-10T11:00:00Z'), completedAt: null, createdById: 'u1' }] }),
      lead({ id: 'none', stage: 'Level 3' }),
      lead({ id: 'closed', stage: 'Closed' }),
      lead({ id: 'hs', leadScore: 80, activities: [activity('Call', '2026-11-08')] }),
      lead({ id: 'info', activities: [activity('Lead Updated', '2026-11-08')] }),
    ];
    const ids = (kind: any) => computeDrilldown({ kind, key: '', leads, period, now: NOW }).records.map((record: any) => record.leadId);
    expect(ids('attention.overdue')).toEqual(['o']);
    expect(ids('attention.missed')).toEqual(['mi']);
    expect(ids('attention.pending')).toEqual([]);
    expect(ids('attention.no-task')).toEqual(['none', 'hs', 'info']);
    expect(ids('attention.high-score')).toEqual(['hs']);
    expect(ids('attention.information')).toEqual(['info']);
  });

  it('finds a company by key and a stage movement in the period, exposing no phone or email', () => {
    const leads = [lead({ id: 'k1', companyId: 'c9', company: 'Nine', activities: [activity('Status Changed', '2026-11-08', 'u1', { previousStage: 'Level 1', newStage: 'Level 2' })] })];
    const company = computeDrilldown({ kind: 'company', key: 'c9', leads, period, now: NOW });
    expect(company.title).toBe('Nine');
    expect(Object.keys(company.records[0]).sort()).toEqual(['company', 'leadId', 'owner', 'poc', 'stage']);
    const movement: any = computeDrilldown({ kind: 'stage-movement', key: 'Level 1|Level 2', leads, period, now: NOW });
    expect(movement.records).toHaveLength(1);
    expect(movement.records[0]).toMatchObject({ previousStage: 'Level 1', newStage: 'Level 2', changedBy: 'Uma' });
    expect((computeDrilldown({ kind: 'company', key: 'zzz', leads, period, now: NOW })).title).toBe('Company');
  });
});
