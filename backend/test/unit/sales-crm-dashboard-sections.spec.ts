/**
 * Unified Sales Analytics Dashboard (2026-11-25): the approved role matrix, the section / filter / scope / export authority on the
 * server, the per-metric definitions (Leads with No Task, calls, connected calls, meetings, follow-ups, requirements, revenue) and
 * the filter contract. Pure or mocked: no database.
 */
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DASHBOARD_ROLE_ACTIONS } from '../../src/modules/business/sales-crm/access/sales-crm-access.constants';
import { EntitlementProfileInput, EntitlementUserInput, actionsFor, evaluateSalesCrmEntitlement } from '../../src/modules/business/sales-crm/access/sales-crm-entitlement';
import { isCompletedCall, isCompletedMeeting, isConnectedCall, isLeadWithNoTask, classifyFollowup } from '../../src/modules/business/sales-crm/analytics/analytics-metrics';
import { computeManagers } from '../../src/modules/business/sales-crm/analytics/analytics-managers';
import { computeRequirementsReport, requirementGroup, trainerSelection } from '../../src/modules/business/sales-crm/analytics/analytics-requirements';
import { resolvePeriod } from '../../src/modules/business/sales-crm/analytics/analytics-time';
import { AnalyticsService } from '../../src/modules/business/sales-crm/analytics/analytics.service';
import { DashboardSectionsService, visualsWithDepartments } from '../../src/modules/business/sales-crm/dashboard/dashboard-sections.service';
import { DashboardSectionsController } from '../../src/modules/business/sales-crm/dashboard/dashboard-sections.controller';
import { SALES_CRM_REQUIREMENTS } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { LIFETIME_FROM, allowedSections, dashboardCapabilities, defaultGroupBy, resolveDashboardRange, resolveDashboardRanges, servedSections, SALES_ANALYTICS_DEPARTMENTS, salesDepartmentIndex } from '../../src/modules/business/sales-crm/dashboard/dashboard-sections';
import { exportTables, funnelFromStages, requirementsClientsSection, revenueSection, sumMoney } from '../../src/modules/business/sales-crm/dashboard/dashboard-section-payloads';

const NOW = new Date('2026-11-25T06:30:00.000Z'); // 12:00 in Asia/Kolkata
const TZ = 'Asia/Kolkata';
const PERIOD = 'period-1';

const person = (over: Partial<EntitlementUserInput> = {}): EntitlementUserInput => ({
  id: 'u1', roleName: 'EMPLOYEE', departmentId: 'dept-sales', isActive: true, isSystemAccount: false, employmentState: 'ACTIVE', accessEndsAt: null,
  crmMember: true, departmentDefaultAccess: true, currentEmploymentPeriodId: PERIOD, ...over,
});
const profile = (functions: string[], overrides: EntitlementProfileInput['actionOverrides'] = []): EntitlementProfileInput => ({
  mode: 'GRANT', startsAt: null, expiresAt: null, scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [], functions, actionOverrides: overrides,
  reason: null, endedAt: null, employmentPeriodId: PERIOD, version: 1,
});
const entitle = (roleName: string, functions: string[] = ['SALES'], overrides: EntitlementProfileInput['actionOverrides'] = []) =>
  evaluateSalesCrmEntitlement(person({ roleName }), profile(functions, overrides), { managedDepartmentIds: ['dept-sales'], ledTeamIds: ['team-a'] }, NOW);

// The report tabs (2026-11-30): Leads & Follow-up combined, Activity and Trainers added, Data Health hidden.
const REPORTS = ['leads-followup', 'activity', 'requirements-clients', 'revenue', 'trainers'];
const MATRIX: Record<string, { sections: string[]; filters: boolean; export: boolean; import: boolean; scope: string }> = {
  EMPLOYEE: { sections: ['dashboard'], filters: false, export: false, import: false, scope: 'OWN' },
  // Team Leads read Trainers since #274 (owner approval 8 Dec 2026); they still hold no Revenue action.
  TEAM_LEAD: { sections: ['leads-followup', 'activity', 'requirements-clients', 'trainers'], filters: true, export: true, import: false, scope: 'TEAM' },
  MANAGER: { sections: REPORTS, filters: true, export: true, import: false, scope: 'DEPARTMENT' },
  ADMIN: { sections: REPORTS, filters: true, export: true, import: true, scope: 'COMPANY' },
  SUPER_ADMIN: { sections: REPORTS, filters: true, export: true, import: true, scope: 'COMPANY' },
};

describe('approved role matrix', () => {
  it.each(Object.entries(MATRIX))('%s: sections, filter bar, Quick Add, Import, Export and scope', (roleName, expected) => {
    const e = entitle(roleName, ['SALES', 'PRE_SALES']);
    expect(e.hasWorkspaceAccess).toBe(true);
    expect(e.scope.level).toBe(expected.scope);
    const caps = dashboardCapabilities(e.actions);
    expect(caps).toEqual({ sections: expected.sections, filters: expected.filters, export: expected.export, import: expected.import, quickAdd: true });
  });

  it('active CRM membership is still required: a non-member admin opens nothing', () => {
    const e = evaluateSalesCrmEntitlement(person({ roleName: 'SUPER_ADMIN', crmMember: false }), null, { managedDepartmentIds: [], ledTeamIds: [] }, NOW);
    expect(e.hasWorkspaceAccess).toBe(false);
    expect(dashboardCapabilities(e.actions)).toEqual({ sections: [], filters: false, export: false, import: false, quickAdd: false });
  });

  it('an employee with the Leadership function (analytics.view) still gets only the Dashboard section', () => {
    const e = entitle('EMPLOYEE', ['LEADERSHIP']);
    expect(e.actions).toContain('analytics.view');
    expect(allowedSections(e.actions)).toEqual(['dashboard']);
  });

  it('an ALLOW override never hands out a dashboard action; a DENY override removes one', () => {
    const allowAll = Object.keys(DASHBOARD_ROLE_ACTIONS).map((action) => ({ action, effect: 'ALLOW' as const }));
    expect(dashboardCapabilities(entitle('EMPLOYEE', ['SALES'], allowAll).actions).sections).toEqual(['dashboard']);
    expect(dashboardCapabilities(entitle('TEAM_LEAD', ['SALES'], allowAll).actions).sections).not.toContain('revenue');
    const denied = entitle('MANAGER', ['SALES'], [{ action: 'dashboard.revenue.view', effect: 'DENY' }]);
    expect(allowedSections(denied.actions)).not.toContain('revenue');
  });

  it('an Admin can give one Team Lead Sales Reports with an ALLOW override; nobody else gains it that way (22 Dec 2026)', () => {
    const allow = [{ action: 'dashboard.reports.view', effect: 'ALLOW' as const }];
    expect(entitle('TEAM_LEAD', ['SALES'], allow).actions).toContain('dashboard.reports.view');
    expect(entitle('TEAM_LEAD', ['SALES']).actions).not.toContain('dashboard.reports.view');
    expect(entitle('EMPLOYEE', ['SALES'], allow).actions).not.toContain('dashboard.reports.view');
    expect(actionsFor('INTERN', ['SALES'], allow)).not.toContain('dashboard.reports.view');
  });

  it('Pre-Sales keeps lead import on the Leads page but never sees Import on the Dashboard', () => {
    const e = entitle('EMPLOYEE', ['PRE_SALES']);
    expect(e.actions).toContain('leads.import');
    expect(dashboardCapabilities(e.actions).import).toBe(false);
  });

  it('interns never hold a dashboard section action', () => {
    expect(actionsFor('INTERN', ['LEADERSHIP', 'SALES']).filter((a) => a.startsWith('dashboard.'))).toEqual([]);
  });
});

describe('Leads with No Task: exact rule', () => {
  const base = { stage: 'Created', activityTypes: ['Lead Created'], followupCount: 0 };
  it('creation event only qualifies (both creation vocabularies)', () => {
    expect(isLeadWithNoTask(base)).toBe(true);
    expect(isLeadWithNoTask({ ...base, activityTypes: ['Created'] })).toBe(true);
  });
  it('creation event plus a manual activity does not qualify', () => {
    for (const manual of ['Call', 'Email', 'Meeting', 'Note', 'Status Changed', 'Lead Updated']) expect(isLeadWithNoTask({ ...base, activityTypes: ['Lead Created', manual] })).toBe(false);
  });
  it('creation event plus a follow-up (open or completed) does not qualify; follow-ups are the CRM tasks', () => {
    expect(isLeadWithNoTask({ ...base, followupCount: 1 })).toBe(false);
  });
  it('creation event plus a task does not qualify (a task is a follow-up record)', () => {
    expect(isLeadWithNoTask({ ...base, followupCount: 3 })).toBe(false);
  });
  it('an old lead with meaningful activity does not qualify, however long ago the work happened', () => {
    expect(isLeadWithNoTask({ stage: 'Created', activityTypes: ['Created', 'Call'], followupCount: 0 })).toBe(false);
  });
  it('a requirement of any status means the lead was worked on (owner 2026-12-09)', () => {
    expect(isLeadWithNoTask({ ...base, requirementCount: 1 })).toBe(false);
  });
  it('a legacy lead with no creation event and no work qualifies (documented safe treatment)', () => {
    expect(isLeadWithNoTask({ stage: 'Created', activityTypes: [], followupCount: 0 })).toBe(true);
  });
  it('only leads still at Created count (owner 2026-12-09): any other stage, Level 0 to Closed, Invalid or Hold, never does', () => {
    for (const stage of ['Cold', 'Level 0', 'Level 1', 'Level 6', 'Closed', 'Invalid', 'Hold']) expect(isLeadWithNoTask({ ...base, stage })).toBe(false);
    expect(isLeadWithNoTask({ ...base, stage: 'created' })).toBe(true);
  });

  it('the database query applies the same rule inside the caller scope, with the owner as the person', async () => {
    const count = jest.fn().mockResolvedValue(4);
    const prisma: any = { lead: { count, findMany: jest.fn().mockResolvedValue([]) }, user: { findMany: jest.fn().mockResolvedValue([]) } };
    const effective = { deletedAt: null, ownerId: { in: ['u1', 'u2'] } };
    const access: any = { buildLeadWhereForUser: jest.fn().mockResolvedValue(effective) };
    const service = new AnalyticsService(prisma, access, {} as any, { canViewContact: () => false } as any);
    const user = { id: 'u1', salesCrmEntitlement: { userId: 'u1', hasWorkspaceAccess: true } };
    const result = await service.leadsWithNoTask({ from: '2026-11-01', to: '2026-11-25', employeeId: 'u2' } as any, user);
    expect(result.count).toBe(4);
    const where = count.mock.calls[0][0].where.AND;
    expect(where).toContainEqual(effective);
    expect(where).toContainEqual({ ownerId: 'u2' });
    expect(where).toContainEqual({ followups: { none: {} } });
    expect(where).toContainEqual({ requirements: { none: {} } });
    expect(where).toContainEqual({ leadStage: { equals: 'Created', mode: 'insensitive' } });
    expect(where).toContainEqual({ activities: { none: { activityType: { notIn: ['Lead Created', 'Created'] } } } });
    expect(JSON.stringify(where)).not.toContain('Level 1');
  });
});

describe('calls, connected calls and meetings', () => {
  it('a completed call is only an explicit Call activity', () => {
    expect(isCompletedCall('Call')).toBe(true);
    expect(isCompletedCall('Teams Call')).toBe(true);
    for (const other of ['Follow-up', 'Status Changed', 'Meeting', 'Follow-up Done', 'Missed Call', 'Call Dropped', 'Reconnected']) expect(isCompletedCall(other)).toBe(false);
  });
  it('connected is only an explicit two-way outcome, never inferred from a stage', () => {
    expect(isConnectedCall({ callOutcome: 'Connected' })).toBe(true);
    expect(isConnectedCall({ callOutcome: 'Callback requested' })).toBe(false);
    expect(isConnectedCall({ newStage: 'Level 3' })).toBe(false);
    expect(isConnectedCall(null)).toBe(false);
  });
  it('a completed meeting is only an explicit Meeting activity; Level 3 is not a meeting', () => {
    expect(isCompletedMeeting('Meeting')).toBe(true);
    expect(isCompletedMeeting('Status Changed')).toBe(false);
    expect(isCompletedMeeting('Follow-up')).toBe(false);
  });

  const uma = { id: 'u1', name: 'Uma', departmentId: 'd', departmentName: 'D', role: null };
  const period = resolvePeriod('2026-11-01', '2026-11-25', TZ)!;
  const act = (activityType: string, extra: Record<string, unknown> = {}) => ({
    id: `${activityType}-${Math.random()}`, activityType, comment: null, message: null, previousStage: null, newStage: null, stageDetails: null,
    occurredAt: new Date('2026-11-10T06:00:00Z'), createdById: 'u1', createdByName: 'Uma', person: uma, ...extra,
  });
  const run = (activities: any[], followups: any[] = [], wonDeals: any[] = [], canViewAll = true) => computeManagers({
    leads: [], period, now: NOW, timezone: TZ, rule: { canViewAll, actorId: 'viewer' }, filters: {}, trackedPeople: [uma], activities, followups, wonDeals, granularity: 'week',
  });

  it('counts calls, connected, other calls and meetings from explicit activities only', () => {
    const result = run([
      act('Call', { stageDetails: { callOutcome: 'Connected' } }),
      act('Call', { stageDetails: { callOutcome: 'Callback requested' } }),
      act('Call', { stageDetails: { callOutcome: 'Busy' } }),
      act('Meeting'),
      act('Status Changed', { previousStage: 'Level 2', newStage: 'Level 3' }),
    ], [
      // A scheduled callback and a scheduled meeting are follow-ups: never a completed call or meeting.
      { id: 'f1', status: 'Pending', dueAt: new Date('2026-11-26T06:00:00Z'), completedAt: null, createdById: 'u1', person: uma },
    ]);
    expect(result.kpis).toMatchObject({ callCount: 3, connectedCalls: 1, otherCalls: 2, meetings: 1, stageChanges: 1 });
    expect(result.personPerformance[0]).toMatchObject({ calls: 3, connectedCalls: 1, otherCalls: 2, meetings: 1 });
    expect(result.recentPattern.granularity).toBe('week');
  });

  it('follow-up classifications keep the grace and miss windows', () => {
    const due = new Date('2026-11-24T06:00:00Z');
    expect(classifyFollowup(due, new Date('2026-11-24T06:04:00Z'), NOW)).toBe('onTime');
    expect(classifyFollowup(due, new Date('2026-11-24T08:00:00Z'), NOW)).toBe('completedLate');
    expect(classifyFollowup(due, null, NOW)).toBe('missed');
    expect(classifyFollowup(new Date('2026-11-25T06:00:00Z'), null, NOW)).toBe('overdue');
    expect(classifyFollowup(new Date('2026-11-26T06:00:00Z'), null, NOW)).toBe('pending');
  });

  it('revenue trend comes from won deals by their won date; hidden money is null, not zero', () => {
    const won = (amount: number, wonAt: string, leadOwnerId = 'u1') => ({ deal: { id: `${amount}`, leadId: 'l', leadOwnerId, stage: 'Won', status: 'Won', amount: new Prisma.Decimal(amount), wonAt: new Date(wonAt) }, person: uma });
    const visible = run([], [], [won(1000, '2026-11-03T06:00:00Z'), won(2500.5, '2026-11-04T06:00:00Z'), won(10, '2026-11-20T06:00:00Z')]);
    expect(visible.revenueTrend).toEqual([{ date: '2026-11-02', value: 3500.5, deals: 2 }, { date: '2026-11-16', value: 10, deals: 1 }]);
    const hidden = run([], [], [won(1000, '2026-11-03T06:00:00Z', 'someone-else')], false);
    expect(hidden.revenueTrend[0].value).toBeNull();
    expect(sumMoney([0, 0])).toBe(0);
    expect(sumMoney([5, null])).toBeNull();
  });
});

describe('requirements and clients', () => {
  it('groups canonical statuses and trainer selection', () => {
    expect(requirementGroup('Deal')).toBe('converted');
    expect(requirementGroup('In Progress')).toBe('fulfilled');
    expect(requirementGroup('Cancelled')).toBe('cancelled');
    expect(requirementGroup('Requirement Received')).toBe('pending');
    expect(trainerSelection(['SELECTED', 'APPROVED'])).toBe('approved');
    expect(trainerSelection(['REVIEWING'])).toBe('shortlisted');
    expect(trainerSelection([])).toBe('none');
  });
  it('reports by client record, by owner and in the period', () => {
    const period = resolvePeriod('2026-11-01', '2026-11-25', TZ)!;
    const report = computeRequirementsReport([
      { status: 'Deal', createdAt: new Date('2026-11-05T06:00:00Z'), responsibleId: 'u1', responsibleName: 'Uma', clientName: 'Acme', trainerStatuses: ['APPROVED'] },
      { status: 'Requirement Received', createdAt: new Date('2026-10-05T06:00:00Z'), responsibleId: null, responsibleName: null, clientName: null, trainerStatuses: [] },
    ], period);
    expect(report.kpis).toEqual({ total: 2, addedInPeriod: 1, pending: 1, converted: 1, fulfilled: 0, cancelled: 0 });
    expect(report.byClient.map((row) => row.clientName)).toEqual(['Acme', 'No client record']);
    expect(report.byOwner.map((row) => row.personName)).toEqual(['Uma', 'Unassigned']);
  });
  it('carries no money unless the person may open Revenue', () => {
    const overview: any = { companyAnalysis: [{ companyId: 'c', companyName: 'Acme', leadCount: 1, requirementsCount: 1, informationCompleteness: 50, pipelineValue: 900, revenueAdded: 100 }], requirementContributors: [{ companyId: 'c', companyName: 'Acme', requirementCount: 1, requirementStatusDistribution: {}, requirementOwner: 'Uma', currentLeadOwners: ['Uma'], lastRequirementAt: null, openPipeline: 900, wonRevenue: 100 }], companyWiseLeads: [] };
    const requirements: any = { kpis: {}, byStatus: [], byClient: [], byOwner: [], trainerSelection: [] };
    const hidden = requirementsClientsSection({ overview, requirements, includeMoney: false });
    expect(JSON.stringify(hidden)).not.toMatch(/pipelineValue|revenueAdded|openPipeline|wonRevenue|900/);
    expect(requirementsClientsSection({ overview, requirements, includeMoney: true }).companies[0]).toMatchObject({ pipelineValue: 900 });
  });
});

describe('filter contract', () => {
  it('people without the filter bar always get their lifetime', () => {
    expect(resolveDashboardRange({}, false, TZ, NOW)).toMatchObject({ from: LIFETIME_FROM, to: '2026-11-25', basis: 'lifetime' });
  });
  it('precedence: From+To, then Month, then Period (default this month)', () => {
    expect(resolveDashboardRange({ from: '2026-10-01', to: '2026-10-15', month: '2026-09', period: 'week' }, true, TZ, NOW)).toMatchObject({ from: '2026-10-01', to: '2026-10-15', basis: 'custom' });
    expect(resolveDashboardRange({ month: '2026-02', period: 'week' }, true, TZ, NOW)).toMatchObject({ from: '2026-02-01', to: '2026-02-28', basis: 'month' });
    expect(resolveDashboardRange({ period: 'week' }, true, TZ, NOW)).toMatchObject({ from: '2026-11-23', to: '2026-11-25', basis: 'period' });
    expect(resolveDashboardRange({}, true, TZ, NOW)).toMatchObject({ from: '2026-11-01', to: '2026-11-25', period: 'month' });
    expect(resolveDashboardRange({ period: 'all' }, true, TZ, NOW)).toMatchObject({ from: LIFETIME_FROM, basis: 'lifetime' });
  });
  it('From may not be later than To, and they come together', () => {
    expect(() => resolveDashboardRange({ from: '2026-11-10', to: '2026-11-01' }, true, TZ, NOW)).toThrow('From must not be later than To');
    expect(() => resolveDashboardRange({ from: '2026-11-10' }, true, TZ, NOW)).toThrow('together');
  });
  it('normalizes calendar ranges, merges overlaps and adjacent days, and keeps real gaps excluded', () => {
    expect(resolveDashboardRanges({ ranges: '2026-06-01:2026-06-30,2026-04-01:2026-04-30' }, true, TZ, NOW)).toEqual({
      range: { from: '2026-04-01', to: '2026-06-30', basis: 'custom', period: null, month: null },
      ranges: [{ from: '2026-04-01', to: '2026-04-30' }, { from: '2026-06-01', to: '2026-06-30' }],
    });
    expect(resolveDashboardRanges({ ranges: '2026-04-01:2026-04-30,2026-05-01:2026-05-07' }, true, TZ, NOW).ranges)
      .toEqual([{ from: '2026-04-01', to: '2026-05-07' }]);
    expect(() => resolveDashboardRanges({ ranges: '2026-06-30:2026-06-01' }, true, TZ, NOW)).toThrow('invalid');
  });
  it('chart grouping defaults from the range length', () => {
    expect(defaultGroupBy({ from: '2026-11-01', to: '2026-11-25' } as any)).toBe('day');
    expect(defaultGroupBy({ from: '2026-09-01', to: '2026-11-25' } as any)).toBe('week');
    expect(defaultGroupBy({ from: LIFETIME_FROM, to: '2026-11-25' } as any)).toBe('month');
  });
});

describe('DashboardSectionsService authority', () => {
  const people = [
    { id: 'tl', name: 'Tara Lead', departmentId: 'dept-sales', departmentName: 'Sales & Delivery', role: 'TEAM_LEAD' },
    { id: 'm1', name: 'Mona', departmentId: 'dept-sales', departmentName: 'Sales & Delivery', role: 'EMPLOYEE' },
    { id: 'r1', name: 'Rhea', departmentId: 'dept-rnd', departmentName: 'AI and R&D', role: 'EMPLOYEE' },
  ];
  const overview = { stageDistribution: [{ stage: 'Level 1', leadCount: 2 }], activeLeads: 2, kpis: { requirementsAdded: 1, pipelineValue: null, revenueAdded: 500, conversionRate: 0, leadInformationRatio: 0 }, companyAnalysis: [], requirementContributors: [], companyWiseLeads: [], newBusinessVsRepeatBusiness: [], sourceBreakdown: [], ownerQuality: [], missingFields: [] };
  const managers = { kpis: { newLeadsAdded: 1, callCount: 0, connectedCalls: 0, otherCalls: 0, meetings: 0, engagements: 0, stageChanges: 0, informationAdded: 0 }, attentionCounts: { overdueTasks: 1, missedTasks: 2, pendingTasks: 0 }, recentPattern: { granularity: 'day', timeline: [] }, personPerformance: [], followups: { onTime: 0, completedLate: 0, timeline: [], onTimeRate: 0 }, leaders: {}, revenueTrend: [] };
  const build = (actions: string[], level = 'TEAM') => {
    const analytics: any = {
      scopePeople: jest.fn().mockResolvedValue({ level, unrestricted: level === 'COMPANY', people }),
      overview: jest.fn().mockResolvedValue(overview), managers: jest.fn().mockResolvedValue(managers), lifecycle: jest.fn().mockResolvedValue({ totalMovements: 0, transitions: [], stages: [] }),
      leadsWithNoTask: jest.fn().mockResolvedValue({ count: 3, records: [] }), followupWorklist: jest.fn().mockResolvedValue({ dueToday: 0, open: 0, overdueCount: 0, overdue: [] }),
      requirementsReport: jest.fn(), filterOptions: jest.fn().mockResolvedValue({ leadSources: ['Web'] }), companyOptions: jest.fn().mockResolvedValue([]),
      actionBoardRows: jest.fn().mockResolvedValue({ followups: [], requirements: [] }), personalCards: jest.fn().mockResolvedValue({ total: 5, active: 4, newLeads: 2, requirements: 1, overdue: 1, noTask: 3, newLeadsFrom: '2026-12-05', newLeadsTo: '2026-12-11' }), createdLeadInstants: jest.fn().mockResolvedValue([]), firstCreatedLead: jest.fn().mockResolvedValue(null),
      funnelStageCounts: jest.fn().mockResolvedValue([]), transitionPairs: jest.fn().mockResolvedValue([]), transitionLeads: jest.fn().mockResolvedValue({ total: 0, records: [] }),

      companyInScope: jest.fn().mockResolvedValue(true),
      leadsFollowupVisuals: jest.fn().mockResolvedValue({ createdByOwnerDepartment: [], leadsOverTime: [], leadsByPerson: [], leadsByStage: [], stageTotal: 0, followupsCreated: [], followupsDue: [], conversion: [] }),
      activityReport: jest.fn().mockResolvedValue({
        kpis: { totalActivities: 9, leadActivities: 6, completedCalls: 2, meetingsHeld: 1, requirementActivities: 2, followupsCompleted: 1, informationFieldsAdded: 4, stageChanges: 3 },
        typeByPerson: [], typeOverTime: [], stageChangeRate: [], informationAddedRate: [], callsMeetingsOverTime: [], workDistribution: [],
        table: [{ personId: 'm1', personName: 'Mona', totalActivities: 9, leadActivities: 6, completedCalls: 2, meetingsHeld: 1, requirementActivities: 2, followupsCompleted: 1, informationFieldsAdded: 4, stageChanges: 3 }],
      }),
    };
    const dashboard: any = {
      actionBoard: jest.fn().mockResolvedValue({ summary: {}, workList: [], overdueFollowups: [] }), needsAttention: jest.fn().mockResolvedValue([]),
      ownerPerformance: jest.fn().mockResolvedValue([{ ownerId: 'tl', ownerName: 'Tara Lead' }, { ownerId: 'm1', ownerName: 'Mona' }]),
    };
    const exportsService: any = { recordGeneratedExport: jest.fn().mockResolvedValue({}) };
    const trainers: any = { poolStats: jest.fn().mockResolvedValue({ empanelledTrainers: 12, readyAvailable: 5, assignedOnRole: 4, averageRating: 4.2 }) };
    const user = { id: 'tl', salesCrmEntitlement: { userId: 'tl', hasWorkspaceAccess: true, actions: ['crm.workspace.open', ...actions], scope: { level } } };
    return { service: new DashboardSectionsService(analytics, dashboard, exportsService, trainers), analytics, dashboard, exportsService, trainers, user };
  };
  const EMPLOYEE: string[] = [];
  const TEAM_LEAD = ['dashboard.analytics.view', 'dashboard.export', 'deals.amount.view'];
  const MANAGER = [...TEAM_LEAD, 'dashboard.data_health.view', 'dashboard.revenue.view'];

  it.each(['leads-followup', 'leads', 'activity', 'follow-up', 'requirements-clients', 'data-health', 'revenue', 'trainers', 'nonsense'])('an employee opening %s is refused uniformly and nothing is read', async (section) => {
    const { service, analytics, user } = build(EMPLOYEE, 'OWN');
    const error = await service.section(section, {}, user).catch((e) => e);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect(error.getResponse().message).toBe('This report is not part of your Sales CRM access');
    expect(analytics.overview).not.toHaveBeenCalled();
    expect(analytics.scopePeople).not.toHaveBeenCalled();
  });

  it.each(['data-health', 'revenue', 'trainers'])('a team lead opening %s is refused and nothing is read', async (section) => {
    const { service, analytics, trainers, user } = build(TEAM_LEAD);
    await expect(service.section(section, {}, user)).rejects.toBeInstanceOf(ForbiddenException);
    expect(analytics.overview).not.toHaveBeenCalled();
    expect(trainers.poolStats).not.toHaveBeenCalled();
  });

  it('an employee gets the lifetime Dashboard of their own data; any main filter parameter is refused', async () => {
    const { service, analytics, dashboard, user } = build(EMPLOYEE, 'OWN');
    const result = await service.section('dashboard', {}, user);
    expect(result.range).toMatchObject({ from: LIFETIME_FROM, basis: 'lifetime' });
    // Personal cards (owner 2026-12-11): the one person's own figures, with the Leads page click-through for that person.
    expect(result.data).toMatchObject({ kpis: { totalLeads: 5, activeLeads: 4, newLeads: 2, requirements: 1, overdueFollowups: 1, leadsWithNoTask: 3 } });
    expect(analytics.personalCards).toHaveBeenCalledWith(user, 'tl');
    expect(result.data).toMatchObject({ cardsDrill: { ownerId: 'tl', newLeadsFrom: '2026-12-05', newLeadsTo: '2026-12-11' } });
    expect(analytics.overview.mock.calls[0][0]).toMatchObject({ from: LIFETIME_FROM, ownerId: undefined });
    // The four blocks show the signed-in employee; the graphs use this month (the KPIs keep the lifetime view).
    expect(analytics.actionBoardRows.mock.calls[0][1]).toEqual({ personId: 'tl', departmentId: undefined, companyKey: undefined });
    expect(analytics.createdLeadInstants.mock.calls[0][2]).toBe('tl');
    expect(result.data).toMatchObject({ person: { id: 'tl', isSelf: true } });
    void dashboard;
    for (const query of [{ departmentId: 'dept-sales' }, { personId: 'm1' }, { period: 'all' }, { from: '2026-01-01', to: '2026-02-01' }, { source: 'Web' }, { stage: 'Level 1' }, { companyKey: 'acme' }, { month: '2026-01' }]) {
      await expect(service.section('dashboard', query as any, user)).rejects.toBeInstanceOf(ForbiddenException);
    }
    // The local chart grouping is not a main filter.
    await expect(service.section('dashboard', { groupBy: 'month' }, user)).resolves.toMatchObject({ groupBy: 'month' });
  });

  it('a person outside the scope is refused with the same message as a missing one', async () => {
    const { service, user } = build(TEAM_LEAD);
    const outside = await service.section('leads', { personId: 'stranger' }, user).catch((e) => e);
    for (const error of [outside]) {
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(error.getResponse().message).toBe('This filter is outside your Sales CRM access');
    }
  });

  it('an in-scope person filter is owner-attributed for lead metrics and actor-attributed for work metrics', async () => {
    const { service, analytics, user } = build(TEAM_LEAD);
    const result = await service.section('leads', { personId: 'm1', period: 'week', stage: 'Level 1', source: 'Web', companyKey: 'acme' }, user);
    const thisWeek = resolveDashboardRange({ period: 'week' }, true, TZ, new Date()).from;
    expect(analytics.overview.mock.calls[0][0]).toMatchObject({ ownerId: 'm1', stages: ['Level 1'], leadSource: 'Web', companyKey: 'acme', from: thisWeek });
    expect(analytics.overview.mock.calls[0][0].employeeId).toBeUndefined();
    expect(analytics.managers.mock.calls[0][0]).toMatchObject({ employeeId: 'm1' });
    expect(analytics.lifecycle.mock.calls[0][0]).toMatchObject({ employeeId: 'm1' });
    expect(result.filters).toMatchObject({ person: 'Mona' });
  });

  it('validates the department inside the caller scope and applies it to every report query and the Action Board', async () => {
    const { service, analytics, user } = build(TEAM_LEAD);
    const result = await service.section('leads', { departmentId: 'dept-sales', period: 'week' }, user);
    expect(result.filters).toMatchObject({ department: 'Sales & Delivery' });
    expect(analytics.overview.mock.calls.at(-1)[0]).toMatchObject({ departmentId: 'dept-sales' });
    expect(analytics.managers.mock.calls.at(-1)[0]).toMatchObject({ departmentId: 'dept-sales' });
    expect(analytics.actionBoardRows.mock.calls.at(-1)[1]).toMatchObject({ departmentId: 'dept-sales' });
    await expect(service.section('leads', { departmentId: 'outside' }, user)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('the combined Leads report defaults to the signed-in user and contains only the approved blocks', async () => {
    const { service, analytics, dashboard, user } = build(TEAM_LEAD);
    const own: any = await service.section('leads', {}, user);
    expect(own.data.person).toEqual({ id: 'tl', isSelf: true });
    expect(Object.keys(own.data).sort()).toEqual(['actionBoard', 'companies', 'kpis', 'lifecycle', 'newLeadsOverTime', 'newLeadsWindow', 'person', 'pipelineSnapshot', 'stageTransitions', 'window']);
    expect(own.groupBy).toBe('week');
    const other: any = await service.section('leads', { personId: 'm1', stage: 'Level 1', source: 'Web', period: 'week' }, user);
    expect(other.data.person).toEqual({ id: 'm1', isSelf: false });
    for (const fn of [analytics.createdLeadInstants, analytics.transitionPairs]) expect(fn.mock.calls.at(-1)[2]).toBe('m1');
    expect(analytics.funnelStageCounts).not.toHaveBeenCalled();
    // Action Board: Person and Company only — never Stage, Source or dates.
    expect(analytics.actionBoardRows.mock.calls.at(-1)[1]).toEqual({ personId: 'm1', departmentId: undefined, companyKey: undefined });
    expect(dashboard.actionBoard).not.toHaveBeenCalled();
    expect(dashboard.needsAttention).not.toHaveBeenCalled();
    expect(dashboard.ownerPerformance).not.toHaveBeenCalled();
    await expect(service.section('leads', { personId: 'stranger' }, user)).rejects.toBeInstanceOf(ForbiddenException);
    for (const removed of ['dashboard']) await expect(service.section(removed, {}, user)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('From later than To is a 400', async () => {
    const { service, user } = build(TEAM_LEAD);
    await expect(service.section('leads', { from: '2026-11-10', to: '2026-11-01' }, user)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('filter options need the filter bar and stay inside the scope', async () => {
    const employee = build(EMPLOYEE, 'OWN');
    await expect(employee.service.filterOptions(employee.user)).rejects.toBeInstanceOf(ForbiddenException);
    const lead = build(TEAM_LEAD);
    const options = await lead.service.filterOptions(lead.user);
    expect(options.people.map((p) => p.id).sort()).toEqual(['m1', 'r1', 'tl']);
    // Only the sales departments the scope reaches are offered: AI and R&D is not (2026-12-01).
    expect(options.departments).toEqual([{ id: 'dept-sales', name: 'Sales & Delivery' }]);
    expect(options).not.toHaveProperty('businessUnits');
  });

  it('export: refused without dashboard.export; otherwise logged with filters, scope and range, without internal ids', async () => {
    const employee = build(EMPLOYEE, 'OWN');
    await expect(employee.service.export('dashboard', {}, employee.user)).rejects.toBeInstanceOf(ForbiddenException);
    const { service, exportsService, user } = build(TEAM_LEAD);
    const result = await service.export('leads', { personId: 'm1', format: 'pdf' }, user);
    expect(exportsService.recordGeneratedExport).toHaveBeenCalledWith(expect.objectContaining({ collection: 'dashboard.leads', format: 'pdf', actorId: 'tl', filters: expect.objectContaining({ person: 'Mona', scopeLevel: 'TEAM' }) }));
    expect(result).toMatchObject({ scopeLevel: 'TEAM', filters: { person: 'Mona' } });
    expect(JSON.stringify((result as any).tables)).not.toMatch(/"(ownerId|personId|leadId|companyKey)"/);
    await expect(service.export('revenue', {}, user)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('revenue exports keep hidden money as "Hidden", never 0', () => {
    const payload = revenueSection({ overview: { ...overview, newBusinessVsRepeatBusiness: [], companyAnalysis: [] } as any, managers: { ...managers, revenueTrend: [{ date: '2026-11-01', value: null, deals: 1 }] } as any });
    const tables = exportTables('revenue', payload);
    expect(tables[0].rows).toContainEqual({ Measure: 'Pipeline value', Value: 'Hidden' });
    expect(tables[0].rows).toContainEqual({ Measure: 'Won revenue', Value: 500 });
    expect(tables[1].rows).toEqual([{ Period: '2026-11-01', 'Won revenue': 'Hidden', 'Deals won': 1 }]);
  });

  it('a manager opens every report tab and the legacy report keys, but not the Employee Dashboard section', async () => {
    const { service, analytics, user } = build([...MANAGER, 'trainers.view'], 'DEPARTMENT');
    analytics.requirementsReport.mockResolvedValue({ kpis: {}, byStatus: [], byClient: [], byOwner: [], trainerSelection: [] });
    for (const section of [...REPORTS, 'leads', 'follow-up', 'data-health']) await expect(service.section(section, {}, user)).resolves.toMatchObject({ section, scopeLevel: 'DEPARTMENT' });
    for (const removed of ['dashboard']) await expect(service.section(removed, {}, user)).rejects.toBeInstanceOf(ForbiddenException);
  });

  // ── 2026-11-30 restructure ────────────────────────────────────────────
  it('Leads & Follow-up: one request carrying both existing reports exactly as their own sections build them', async () => {
    const { service, analytics, user } = build(TEAM_LEAD);
    const combined: any = await service.section('leads-followup', { personId: 'm1', period: 'week', source: 'Web' }, user);
    expect(Object.keys(combined.data).sort()).toEqual(['followup', 'leads', 'visuals']);
    expect(combined.groupBy).toBe('week');
    // The six visuals come from one server aggregation with the lead filters (Owner = current owner) and the work filters (Owner = actor).
    expect(analytics.leadsFollowupVisuals).toHaveBeenCalledTimes(1);
    const [visualLeadQuery, visualWorkQuery, , buckets] = analytics.leadsFollowupVisuals.mock.calls[0];
    expect(visualLeadQuery).toMatchObject({ ownerId: 'm1', leadSource: 'Web' });
    expect(visualWorkQuery).toMatchObject({ employeeId: 'm1', leadSource: 'Web' });
    expect(buckets.length).toBeGreaterThan(0);
    expect(combined.data.visuals).toMatchObject({ granularity: 'week', buckets: expect.any(Array) });
    // Weekly buckets start on Monday.
    for (const bucket of combined.data.visuals.buckets) expect(new Date(`${bucket.key}T00:00:00Z`).getUTCDay()).toBe(1);
    // One managers read serves both parts (with the Leads no-task count), plus the Follow-up worklist.
    expect(analytics.managers).toHaveBeenCalledTimes(1);
    expect(analytics.followupWorklist).toHaveBeenCalledTimes(1);
    expect(analytics.managers.mock.calls[0][0]).toMatchObject({ employeeId: 'm1', leadSource: 'Web' });
    const leads: any = await service.section('leads', { personId: 'm1', period: 'week', source: 'Web' }, user);
    const followup: any = await service.section('follow-up', { personId: 'm1', period: 'week', source: 'Web' }, user);
    expect(combined.data.leads).toEqual(leads.data);
    expect(combined.data.followup).toEqual(followup.data);
    // The person, department and company rules are the section's own: out of scope is the uniform refusal.
    for (const query of [{ personId: 'stranger' }, { departmentId: 'outside' }, { departmentId: 'dept-sales', personId: 'outside-person' }]) {
      const error = await service.section('leads-followup', query, user).catch((e) => e);
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(error.getResponse().message).toBe('This filter is outside your Sales CRM access');
    }
  });

  it('Activity: canonical summary, visuals and table from one aggregation with the work filters; Overview\'s legacy figures kept', async () => {
    const { service, analytics, user } = build(TEAM_LEAD);
    analytics.managers.mockResolvedValueOnce({ ...managers, kpis: { ...managers.kpis, callCount: 2, connectedCalls: 1, otherCalls: 1, meetings: 1, stageChanges: 7 }, attentionCounts: { ...managers.attentionCounts, highScoreEngagements: 0 } });
    const result: any = await service.section('activity', { departmentId: 'dept-sales', period: 'week' }, user);
    expect(result.groupBy).toBe('week');
    expect(result.data.kpis).toMatchObject({ calls: 2, meetings: 1 });
    expect(result.data.summary).toEqual({ totalActivities: 9, leadActivities: 6, completedCalls: 2, meetingsHeld: 1, requirementActivities: 2, followupsCompleted: 1, informationFieldsAdded: 4, stageChanges: 3 });
    expect(result.data.categories.map((c: any) => c.label)).toEqual(['Other Lead Activity', 'Calls', 'Meetings', 'Follow-ups', 'Requirements', 'Client Activity', 'Information Added', 'Stage Changes']);
    expect(result.data.sources.map((s: any) => s.label)).toEqual(['Lead work', 'Follow-up work', 'Requirement work', 'Client work']);
    expect(result.data).not.toHaveProperty('people');
    expect(analytics.activityReport).toHaveBeenCalledTimes(1);
    expect(analytics.activityReport.mock.calls[0][0]).toMatchObject({ departmentId: 'dept-sales' });
    await expect(service.section('activity', { personId: 'stranger' }, user)).rejects.toBeInstanceOf(ForbiddenException);
    // The export is the same canonical table.
    const tables = exportTables('activity', result.data);
    expect(tables[0].rows).toContainEqual({ Measure: 'Completed calls', Value: 2 });
    expect(tables[1].rows[0]).toMatchObject({ Person: 'Mona', 'Total activities': 9, 'Information fields added': 4 });
  });

  it('Trainers: needs trainers.view on top of the report action; pool figures from the Trainers page, selection from the scoped requirements report', async () => {
    const { service, analytics, trainers, user } = build([...TEAM_LEAD, 'trainers.view']);
    analytics.requirementsReport.mockResolvedValue({ kpis: {}, byStatus: [], byClient: [], byOwner: [], trainerSelection: [{ status: 'SELECTED', label: 'Selected', count: 3 }] });
    const result: any = await service.section('trainers', { departmentId: 'dept-sales' }, user);
    expect(result.data).toEqual({ poolScope: 'company', kpis: { empanelledTrainers: 12, readyAvailable: 5, assignedOnRole: 4, averageRating: 4.2 }, trainerSelection: [{ status: 'SELECTED', label: 'Selected', count: 3 }] });
    expect(trainers.poolStats).toHaveBeenCalledTimes(1);
    expect(analytics.requirementsReport.mock.calls[0][0]).toMatchObject({ departmentId: 'dept-sales' });
    expect(JSON.stringify(result.data)).not.toMatch(/dailyRate|email|phone/);
    await expect(service.section('trainers', { personId: 'stranger' }, user)).rejects.toBeInstanceOf(ForbiddenException);
    // trainers.view without the report action opens nothing.
    const employee = build(['trainers.view'], 'OWN');
    await expect(employee.service.section('trainers', {}, employee.user)).rejects.toBeInstanceOf(ForbiddenException);
    expect(employee.trainers.poolStats).not.toHaveBeenCalled();
  });

  it('a manager without the Revenue action is refused Revenue, and a DENY on trainers.view hides Trainers', async () => {
    const noRevenue = build(['dashboard.analytics.view', 'trainers.view'], 'DEPARTMENT');
    await expect(noRevenue.service.section('revenue', {}, noRevenue.user)).rejects.toBeInstanceOf(ForbiddenException);
    expect(noRevenue.analytics.overview).not.toHaveBeenCalled();
    expect(allowedSections(['crm.workspace.open', 'dashboard.analytics.view', 'dashboard.revenue.view'])).toEqual(['leads-followup', 'activity', 'requirements-clients', 'revenue']);
    expect(allowedSections(['crm.workspace.open', 'dashboard.analytics.view', 'trainers.view'])).toEqual(['leads-followup', 'activity', 'requirements-clients', 'trainers']);
  });

  it('legacy report keys stay answerable under their own actions but are never offered as tabs', async () => {
    const actions = ['crm.workspace.open', ...MANAGER];
    expect(allowedSections(actions)).not.toEqual(expect.arrayContaining(['leads']));
    expect(allowedSections(actions)).not.toContain('follow-up');
    expect(allowedSections(actions)).not.toContain('data-health');
    expect(servedSections(actions)).toEqual(expect.arrayContaining(['leads', 'follow-up', 'data-health']));
    expect(servedSections(['crm.workspace.open', ...TEAM_LEAD])).not.toContain('data-health');
    expect(servedSections(['crm.workspace.open'])).toEqual(['dashboard']);
  });

  it('the Department filter accepts only the sales departments inside the scope; another department is the uniform refusal', async () => {
    const { service, analytics, user } = build(TEAM_LEAD);
    const refused = await service.section('leads-followup', { departmentId: 'dept-rnd' }, user).catch((e) => e);
    expect(refused).toBeInstanceOf(ForbiddenException);
    expect(refused.getResponse().message).toBe('This filter is outside your Sales CRM access');
    expect(analytics.leadsFollowupVisuals).not.toHaveBeenCalled();
    await expect(service.section('leads-followup', { departmentId: 'dept-sales' }, user)).resolves.toMatchObject({ filters: { department: 'Sales & Delivery' } });
    expect(salesDepartmentIndex({ id: SALES_ANALYTICS_DEPARTMENTS[1].id, name: 'renamed' })).toBe(1);
    expect(salesDepartmentIndex({ id: 'other', name: 'corporate training' })).toBe(1);
    expect(salesDepartmentIndex({ id: 'other', name: 'AI and R&D' })).toBe(-1);
  });

  it('Leads by Department: current owner department, one slice per authorized sales department, others never folded in', async () => {
    const rows = [
      { departmentId: 'dept-sales', departmentName: 'Sales & Delivery', leads: 6 },
      { departmentId: 'dept-ct', departmentName: 'Corporate Training', leads: 2 },
      { departmentId: 'dept-rnd', departmentName: 'AI and R&D', leads: 5 },
      { departmentId: null, departmentName: null, leads: 3 },
    ];
    const both = visualsWithDepartments({ createdByOwnerDepartment: rows }, [{ id: 'dept-sales', name: 'Sales & Delivery' }, { id: 'dept-ct', name: 'Corporate Training' }]);
    expect(both).toEqual({ leadsByDepartment: [{ departmentId: 'dept-sales', departmentName: 'Sales & Delivery', leads: 6 }, { departmentId: 'dept-ct', departmentName: 'Corporate Training', leads: 2 }], leadsOutsideSalesDepartments: 8 });
    // Only one department authorized: only its slice exists; nothing of the other department is returned.
    const one = visualsWithDepartments({ createdByOwnerDepartment: rows }, [{ id: 'dept-ct', name: 'Corporate Training' }]);
    expect(one.leadsByDepartment).toEqual([{ departmentId: 'dept-ct', departmentName: 'Corporate Training', leads: 2 }]);
    // Nothing created: zero slices (the browser shows an empty state, never invented equal slices).
    expect(visualsWithDepartments({ createdByOwnerDepartment: [] }, [{ id: 'dept-sales', name: 'Sales & Delivery' }]).leadsByDepartment).toEqual([{ departmentId: 'dept-sales', departmentName: 'Sales & Delivery', leads: 0 }]);
  });

  it('exports the combined section as both reports\' tables, each marked with its part', () => {
    const tables = exportTables('leads-followup', {
      leads: { kpis: {}, actionBoard: { counts: {} }, newLeadsOverTime: [], companies: [], stageTransitions: [], pipelineSnapshot: [], lifecycle: { transitions: [] } },
      followup: { kpis: {}, followups: { timeline: [] }, activityPeople: [] },
    });
    expect(tables.map((table) => table.title)).toEqual(expect.arrayContaining(['Leads: Headline figures', 'Follow-up: Headline figures', 'Follow-up: Activity by person']));
  });
});

describe('funnel', () => {
  it('groups stages, keeps each group\'s stages for the Leads drilldown, and marks the open bottleneck', () => {
    const rows = funnelFromStages([{ stage: 'Created', leadCount: 1 }, { stage: 'Level 2', leadCount: 5 }, { stage: 'Closed', leadCount: 9 }]);
    expect(rows.find((row) => row.groupName === 'Level 2')).toMatchObject({ count: 5, isBottleneck: true, stages: ['Level 2'] });
    expect(rows.find((row) => row.groupName === 'Closed')).toMatchObject({ count: 9, isBottleneck: false });
  });
});

describe('route contract', () => {
  const required = (method?: string) => [
    ...(Reflect.getMetadata(SALES_CRM_REQUIREMENTS, DashboardSectionsController) ?? []),
    ...(method ? Reflect.getMetadata(SALES_CRM_REQUIREMENTS, (DashboardSectionsController.prototype as any)[method]) ?? [] : []),
  ];
  it('every route needs workspace access and crm.workspace.open; filters and export need their own actions', () => {
    expect(required().some((item: any) => item.workspace)).toBe(true);
    const actions = (method: string) => required(method).flatMap((item: any) => item.actions ?? []);
    for (const method of ['capabilities', 'section']) expect(actions(method)).toEqual(['crm.workspace.open']);
    expect(actions('filterOptions')).toContain('dashboard.analytics.view');
    expect(actions('export')).toContain('dashboard.export');
  });
  it('the section service holds no role-name gate', () => {
    const source = require('fs').readFileSync(require.resolve('../../src/modules/business/sales-crm/dashboard/dashboard-sections.service.ts'), 'utf8') as string;
    expect(source).not.toMatch(/roleName|role\.name|'MANAGER'|'TEAM_LEAD'|'ADMIN'/);
  });
});

// ── 2026-11-26 additions: PDF + CSV export, drilldowns, company filter, leaders ──────────────────────────────────────────
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { DashboardDrilldownQueryDto, DashboardExportQueryDto } from '../../src/modules/business/sales-crm/dashboard/dto/dashboard-section-query.dto';
import { csvCell, exportCsv } from '../../src/modules/business/sales-crm/dashboard/dashboard-section-payloads';
import { HIGH_SCORE_THRESHOLD } from '../../src/modules/business/sales-crm/analytics/analytics.constants';
import { leader } from '../../src/modules/business/sales-crm/analytics/analytics-metrics';

describe('export formats', () => {
  const errors = async (format: string) => validate(plainToInstance(DashboardExportQueryDto, { format }));
  it('accepts PDF and CSV; refuses JSON and Excel before anything runs', async () => {
    expect(await errors('pdf')).toHaveLength(0);
    expect(await errors('csv')).toHaveLength(0);
    expect((await errors('json')).length).toBeGreaterThan(0);
    expect((await errors('excel')).length).toBeGreaterThan(0);
  });

  it('CSV cells escape commas, quotes and line breaks, and neutralise spreadsheet formulas', () => {
    expect(csvCell('Acme, Inc')).toBe('"Acme, Inc"');
    expect(csvCell('Say "hi"')).toBe('"Say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    for (const danger of ['=SUM(A1)', '+1', '-2+3', '@cmd', '\tx']) expect(csvCell(danger).replace(/^"/, '')[0]).toBe("'");
    expect(csvCell('=1,2')).toBe('"\'=1,2"');
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(null)).toBe('');
    expect(csvCell(['a', 'b'])).toBe('"a, b"');
  });

  it('CSV carries the timestamp, scope, period and filters, readable labels, UTF-8 BOM and no ids', () => {
    const csv = exportCsv({ section: 'leads', snapshotAt: '2026-11-26T05:00:00.000Z', scopeLevel: 'TEAM', range: { from: '2026-11-01', to: '2026-11-26', basis: 'period' }, filters: { person: 'Mona', company: null }, tables: [{ title: 'People', rows: [{ Person: 'Mona', 'Leads added': 2 }] }, { title: 'Empty', rows: [] }] });
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('Data as of,2026-11-26T05:00:00.000Z\r\n');
    expect(csv).toContain('Scope,Team\r\n');
    expect(csv).toContain('Period,2026-11-01 to 2026-11-26\r\n');
    expect(csv).toContain('Person,Mona\r\n');
    expect(csv).toContain('People\r\nPerson,Leads added\r\nMona,2\r\n');
    expect(csv).toContain('Empty\r\nNothing to show for these filters.');
    expect(csv).not.toMatch(/personId|leadId|companyKey/);
  });
});

describe('export logging and authority', () => {
  const people = [{ id: 'tl', name: 'Tara Lead', departmentId: 'd1', departmentName: 'Sales', role: 'TEAM_LEAD' }];
  const setup = (actions: string[]) => {
    const analytics: any = {
      scopePeople: jest.fn().mockResolvedValue({ level: 'TEAM', unrestricted: false, people }),
      overview: jest.fn().mockResolvedValue({ stageDistribution: [], activeLeads: 0, kpis: { requirementsAdded: 0 }, companyAnalysis: [], requirementContributors: [], companyWiseLeads: [], newBusinessVsRepeatBusiness: [], sourceBreakdown: [], ownerQuality: [], missingFields: [] }),
      managers: jest.fn().mockResolvedValue({ kpis: { newLeadsAdded: 0 }, attentionCounts: { overdueTasks: 0, missedTasks: 0 }, recentPattern: { timeline: [] }, personPerformance: [] }),
      leadsWithNoTask: jest.fn().mockResolvedValue({ count: 0, records: [] }),
      lifecycle: jest.fn().mockResolvedValue({ totalMovements: 0, transitions: [], stages: [] }),
      companyInScope: jest.fn(async (_user: any, key: string) => key === 'acme'),
      drilldownRecords: jest.fn().mockResolvedValue({ kind: 'x', total: 0, records: [] }),
      actionBoardRows: jest.fn().mockResolvedValue({ followups: [], requirements: [] }), personalCards: jest.fn().mockResolvedValue({ total: 5, active: 4, newLeads: 2, requirements: 1, overdue: 1, noTask: 3, newLeadsFrom: '2026-12-05', newLeadsTo: '2026-12-11' }), createdLeadInstants: jest.fn().mockResolvedValue([]), firstCreatedLead: jest.fn().mockResolvedValue(null),
      funnelStageCounts: jest.fn().mockResolvedValue([]), transitionPairs: jest.fn().mockResolvedValue([]), transitionLeads: jest.fn().mockResolvedValue({ total: 0, records: [] }),

    };
    const dashboard: any = { actionBoard: jest.fn().mockResolvedValue({ summary: {}, workList: [], overdueFollowups: [] }), needsAttention: jest.fn().mockResolvedValue([]), ownerPerformance: jest.fn().mockResolvedValue([]) };
    const exportsService: any = { recordGeneratedExport: jest.fn().mockResolvedValue({}) };
    const user = { id: 'tl', salesCrmEntitlement: { userId: 'tl', hasWorkspaceAccess: true, actions: ['crm.workspace.open', ...actions], scope: { level: 'TEAM' } } };
    return { service: new DashboardSectionsService(analytics, dashboard, exportsService, {} as any), analytics, exportsService, user };
  };
  const TL = ['dashboard.analytics.view', 'dashboard.export'];

  it('PDF returns the report data and writes exactly one log row', async () => {
    const { service, exportsService, user } = setup(TL);
    const result: any = await service.export('leads', { format: 'pdf' }, user);
    expect(result).toMatchObject({ format: 'pdf', section: 'leads', scopeLevel: 'TEAM' });
    expect(exportsService.recordGeneratedExport).toHaveBeenCalledTimes(1);
    expect(exportsService.recordGeneratedExport.mock.calls[0][0]).toMatchObject({ format: 'pdf', collection: 'dashboard.leads' });
  });

  it('CSV returns the file and writes exactly one log row named like the file', async () => {
    const { service, exportsService, user } = setup(TL);
    const result: any = await service.export('leads', { format: 'csv' }, user);
    expect(result.fileName).toMatch(/^sales-analytics-leads-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(result.csv).toContain('Headline figures');
    expect(exportsService.recordGeneratedExport).toHaveBeenCalledTimes(1);
    expect(exportsService.recordGeneratedExport.mock.calls[0][0]).toMatchObject({ format: 'csv', fileName: result.fileName });
  });

  it('no log when authorisation or validation fails', async () => {
    const employee = setup([]);
    await expect(employee.service.export('dashboard', { format: 'csv' }, employee.user)).rejects.toBeInstanceOf(ForbiddenException);
    const lead = setup(TL);
    await expect(lead.service.export('revenue', { format: 'csv' }, lead.user)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(lead.service.export('leads', { format: 'csv', personId: 'stranger' }, lead.user)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(lead.service.export('leads', { format: 'csv', companyKey: 'other-co' }, lead.user)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(lead.service.export('leads', { format: 'pdf', from: '2026-11-10', to: '2026-11-01' }, lead.user)).rejects.toBeInstanceOf(BadRequestException);
    expect(employee.exportsService.recordGeneratedExport).not.toHaveBeenCalled();
    expect(lead.exportsService.recordGeneratedExport).not.toHaveBeenCalled();
  });

  it('company filter: an in-scope company is accepted, any other key is refused with the uniform message', async () => {
    const { service, analytics, user } = setup(TL);
    await expect(service.section('leads', { companyKey: 'acme' }, user)).resolves.toMatchObject({ filters: { company: 'acme' } });
    expect(analytics.overview.mock.calls[0][0]).toMatchObject({ companyKey: 'acme' });
    const refused = await service.section('leads', { companyKey: 'cmsomeoneelsescompany' }, user).catch((e) => e);
    expect(refused.getResponse().message).toBe('This filter is outside your Sales CRM access');
  });

  it('a shared link carries no authority: the same address is revalidated against the opener, who cannot inherit a wider scope', async () => {
    const shared = { personId: 'm9', companyKey: 'acme', period: 'month' as const };
    const narrower = setup(TL); // the opener's scope does not hold m9
    await expect(narrower.service.section('leads', shared, narrower.user)).rejects.toBeInstanceOf(ForbiddenException);
    const employee = setup([]);
    await expect(employee.service.section('dashboard', { period: 'month' }, employee.user)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('drilldowns: each kind runs under its host section, filters and scope; unknown kinds and refused sections are uniform 403s', async () => {
    const lead = setup(TL);
    await lead.service.drilldown('stage-movement', { previousStage: 'Level 1', newStage: 'Level 2', personId: 'tl', companyKey: 'acme' }, lead.user);
    expect(lead.analytics.drilldownRecords).toHaveBeenCalledWith('stage-movement', expect.objectContaining({ employeeId: 'tl', companyKey: 'acme' }), lead.user, { previousStage: 'Level 1', newStage: 'Level 2' });
    for (const kind of ['followups-pending', 'followups-missed', 'followups-overdue', 'high-score', 'information-added']) await expect(lead.service.drilldown(kind, {}, lead.user)).resolves.toMatchObject({ kind: 'x' });
    await expect(lead.service.drilldown('nonsense', {}, lead.user)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(lead.service.drilldown('stage-movement', { personId: 'stranger' }, lead.user)).rejects.toBeInstanceOf(ForbiddenException);
    const employee = setup([]);
    // Employees reach their own follow-up lists from the Dashboard, never Stage Movement, High-score or Information Added.
    await expect(employee.service.drilldown('followups-missed', {}, employee.user)).resolves.toBeDefined();
    for (const kind of ['stage-movement', 'high-score', 'information-added']) await expect(employee.service.drilldown(kind, {}, employee.user)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(employee.service.drilldown('followups-missed', { personId: 'tl' }, employee.user)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('drilldown query validation: stages must be real stages', async () => {
    expect((await validate(plainToInstance(DashboardDrilldownQueryDto, { previousStage: 'Level 9' }))).length).toBeGreaterThan(0);
    expect(await validate(plainToInstance(DashboardDrilldownQueryDto, { previousStage: 'Level 1', newStage: 'Level 2' }))).toHaveLength(0);
  });
});

describe('AnalyticsService record lists stay inside the caller scope', () => {
  const effective = { deletedAt: null, ownerId: { in: ['u1', 'u2'] } };
  const build = () => {
    const calls: Record<string, any[]> = {};
    const track = (model: string, rows: any[] = []) => ({ findMany: jest.fn(async (args: any) => { (calls[model] ??= []).push(args); return rows; }), count: jest.fn(async (args: any) => { (calls[model] ??= []).push(args); return rows.length; }) });
    const now = Date.now();
    const prisma: any = {
      leadActivity: track('leadActivity', [{ id: 'a1', occurredAt: new Date(), previousStage: 'Level 1', newStage: 'Level 2', createdById: 'u1', stageDetails: { addedFields: ['industry', 'website'] }, lead: { id: 'l1', company: 'Acme' } }]),
      followUp: track('followUp', [
        { id: 'f1', type: 'Call', status: 'Pending', dueAt: new Date(now + 3_600_000), createdById: 'u1', lead: { id: 'l1', company: 'Acme' } },
        { id: 'f2', type: 'Meeting', status: 'Pending', dueAt: new Date(now - 3 * 86_400_000), createdById: 'u1', lead: { id: 'l2', company: 'Globex' } },
      ]),
      lead: track('lead', [{ id: 'l3', company: 'Initech', leadStage: 'Level 3', score: 90, ownerId: 'u2' }]),
      user: { findMany: jest.fn().mockResolvedValue([{ id: 'u1', name: 'Uma', salesCrmMember: null, departmentId: 'd', department: { name: 'D' }, role: { name: 'EMPLOYEE' } }]) },
      team: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const access: any = { buildLeadWhereForUser: jest.fn().mockResolvedValue(effective), resolveEffectiveScope: jest.fn().mockResolvedValue({ level: 'TEAM', userIds: ['u1', 'u2'], departmentIds: [] }) };
    const user = { id: 'u1', salesCrmEntitlement: { userId: 'u1', hasWorkspaceAccess: true, actions: [], scope: { teamIds: [] } } };
    return { service: new AnalyticsService(prisma, access, {} as any, { canViewContact: () => false } as any), calls, user };
  };
  const query = { from: '2026-11-01', to: '2026-11-26', companyKey: 'acme' } as any;

  it('stage movement: scoped lead, both stages, period and actors in scope; safe fields only', async () => {
    const { service, calls, user } = build();
    const result = await service.drilldownRecords('stage-movement', query, user, { previousStage: 'Level 1', newStage: 'Level 2' });
    const where = JSON.stringify(calls.leadActivity[0].where);
    expect(where).toContain('"previousStage":"Level 1"');
    expect(where).toContain('"newStage":"Level 2"');
    expect(where).toContain(JSON.stringify(effective));
    expect(where).toContain('"companyId":"acme"');
    expect(where).toContain('"createdById":{"in":["u1"]}');
    expect(Object.keys(result.records[0]).sort()).toEqual(['actor', 'changedAt', 'company', 'id', 'leadId', 'newStage', 'poc', 'previousStage']);
    await expect(service.drilldownRecords('stage-movement', query, user, {})).rejects.toBeInstanceOf(BadRequestException);
  });

  it('pending and missed follow-ups use the canonical classification and only scoped leads', async () => {
    const { service, calls, user } = build();
    const pending = await service.drilldownRecords('followups-pending', query, user);
    const missed = await service.drilldownRecords('followups-missed', query, user);
    expect(pending.records.map((r) => r.id)).toEqual(['f1']);
    expect(missed.records.map((r) => r.id)).toEqual(['f2']);
    expect(missed.records[0]).toMatchObject({ status: 'Missed', daysOverdue: 3, responsible: 'Uma', leadId: 'l2' });
    expect(JSON.stringify(calls.followUp[0].where)).toContain(JSON.stringify(effective));
    expect(JSON.stringify(missed.records)).not.toMatch(/phone|email|linkedin/i);
  });

  it('high-score uses the named threshold and an engagement in the period', async () => {
    const { service, calls, user } = build();
    expect(HIGH_SCORE_THRESHOLD).toBe(80);
    const result = await service.drilldownRecords('high-score', query, user);
    const where = JSON.stringify(calls.lead[0].where);
    expect(where).toContain(`"score":{"gte":${HIGH_SCORE_THRESHOLD}}`);
    expect(where).toContain('"notIn"');
    expect(result.records[0]).toMatchObject({ leadId: 'l3', score: 90, stage: 'Level 3' });
  });

  it('information added lists only Lead Updated activities that filled fields, with field names but no values', async () => {
    const { service, calls, user } = build();
    const result = await service.drilldownRecords('information-added', query, user);
    expect(JSON.stringify(calls.leadActivity[0].where)).toContain('"activityType":"Lead Updated"');
    expect(result.records[0]).toMatchObject({ leadId: 'l1', fieldsAdded: 2, fields: ['industry', 'website'], actor: 'Uma' });
  });

  it('companyInScope checks the key inside the caller scope', async () => {
    const { service, calls, user } = build();
    await service.companyInScope(user, 'acme');
    expect(JSON.stringify(calls.lead[0].where)).toContain(JSON.stringify(effective));
  });
});

describe('Activity Leaders', () => {
  it('stable ties: highest value, then name A-Z, then id; zero never leads', () => {
    const rows = [{ personId: 'b', personName: 'Zed', calls: 3 }, { personId: 'a', personName: 'Amy', calls: 3 }, { personId: 'c', personName: 'Amy', calls: 3 }, { personId: 'd', personName: 'Bob', calls: 0 }];
    expect(leader(rows, 'calls')).toMatchObject({ personId: 'a', value: 3 });
    expect(leader([{ personId: 'd', personName: 'Bob', calls: 0 }], 'calls')).toBeNull();
  });

  it('leaders cover calls, connected calls, meetings, follow-ups and engagements from explicit work only', () => {
    const uma = { id: 'u1', name: 'Uma', departmentId: 'd', departmentName: 'D', role: null };
    const ravi = { id: 'u2', name: 'Ravi', departmentId: 'd', departmentName: 'D', role: null };
    const period = resolvePeriod('2026-11-01', '2026-11-25', TZ)!;
    const act = (activityType: string, person: any, extra: Record<string, unknown> = {}) => ({ id: Math.random().toString(), activityType, comment: null, message: null, previousStage: null, newStage: null, stageDetails: null, occurredAt: new Date('2026-11-10T06:00:00Z'), createdById: person.id, createdByName: person.name, person, ...extra });
    const result = computeManagers({
      leads: [], period, now: NOW, timezone: TZ, rule: { canViewAll: true, actorId: 'x' }, filters: {}, trackedPeople: [uma, ravi], wonDeals: [],
      activities: [act('Call', uma, { stageDetails: { callOutcome: 'Busy' } }), act('Call', uma, { stageDetails: { callOutcome: 'Busy' } }), act('Call', ravi, { stageDetails: { callOutcome: 'Connected' } }), act('Meeting', ravi), act('Status Changed', uma, { newStage: 'Level 3' })],
      followups: [{ id: 'f', status: 'Pending', dueAt: new Date('2026-11-30T06:00:00Z'), completedAt: null, createdById: 'u1', person: uma }],
    });
    expect(result.leaders.calling).toMatchObject({ personName: 'Uma', value: 2 });
    expect(result.leaders.connectedCalls).toMatchObject({ personName: 'Ravi', value: 1 });
    expect(result.leaders.meetings).toMatchObject({ personName: 'Ravi', value: 1 }); // Level 3 is not a meeting
    expect(result.leaders.followups).toBeNull(); // a scheduled follow-up is not completed work
    expect(result.leaders.engagements).toMatchObject({ personName: 'Ravi', value: 2 }); // a 2-2 tie with Uma goes to the name A-Z
  });
});
