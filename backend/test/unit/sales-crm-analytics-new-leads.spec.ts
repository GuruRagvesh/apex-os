import 'reflect-metadata';
import { AnalyticsService } from '../../src/modules/business/sales-crm/analytics/analytics.service';
import { computeManagers } from '../../src/modules/business/sales-crm/analytics/analytics-managers';
import { computeOverview } from '../../src/modules/business/sales-crm/analytics/analytics-overview';
import { UNASSIGNED_PERSON_ID, canonicalNewLeads } from '../../src/modules/business/sales-crm/analytics/analytics-new-leads';
import { resolvePeriod } from '../../src/modules/business/sales-crm/analytics/analytics-time';
import { ALead, AnalyticsPerson } from '../../src/modules/business/sales-crm/analytics/analytics.types';

const TZ = 'Asia/Kolkata';
const period = resolvePeriod('2026-11-02', '2026-11-16', TZ)!;
const NOW = new Date('2026-11-16T12:00:00.000Z');
const rule = { canViewAll: true, actorId: 'viewer' };
const at = (iso: string) => new Date(iso);
const person = (id: string, name: string, departmentId = 'dep1'): AnalyticsPerson => ({ id, name, departmentId, departmentName: departmentId, role: 'EMPLOYEE' });
const uma = person('u1', 'Uma');
const ravi = person('u2', 'Ravi');
const creation = (type: string, by: string, when: string) => ({ id: `a-${type}-${when}`, activityType: type, comment: null, message: null, previousStage: null, newStage: null, stageDetails: null, occurredAt: at(when), createdById: by, createdByName: by });
const lead = (over: Partial<ALead> & { id: string }): ALead => ({
  ownerId: 'u1', ownerName: 'Uma', ownerDepartmentId: 'dep1', createdById: 'u1', company: `Co ${over.id}`, companyId: null, poc: 'P', stage: 'Level 2', source: 'Referral', leadScore: null,
  createdAt: at('2026-11-05T06:00:00.000Z'), info: {}, activities: [], followups: [], requirements: [], deals: [], ...over,
});
const both = (leads: ALead[], opts: { tracked?: AnalyticsPerson[]; actors?: Map<string, string | null>; employeeId?: string | null } = {}) => {
  const overview = computeOverview({ leads, period, now: NOW, rule, filters: {}, creationActors: opts.actors, employeeId: opts.employeeId });
  const managers = computeManagers({ leads, period, now: NOW, timezone: TZ, rule, filters: {}, trackedPeople: opts.tracked ?? [uma, ravi], activities: [], followups: [], wonDeals: [], creationActors: opts.actors, employeeId: opts.employeeId });
  const rows = managers.personPerformance;
  return { overview, managers, rows, sum: rows.reduce((total, row) => total + row.newLeads, 0) };
};

describe('New leads added: one canonical, distinct-lead calculation', () => {
  it('counts a lead once even when it holds both creation activity names, in both views', () => {
    const l = lead({ id: 'dup', activities: [creation('Created', 'u1', '2026-11-05T06:00:00.000Z'), creation('Lead Created', 'u1', '2026-11-05T06:00:01.000Z'), creation('Lead Created', 'u1', '2026-11-05T06:00:02.000Z')] });
    const r = both([l]);
    expect(r.overview.kpis.newClientsAdded).toBe(1);
    expect(r.managers.kpis.newLeadsAdded).toBe(1);
    expect(r.rows.find((row) => row.personId === 'u1')!.newLeads).toBe(1);
  });

  it('does not depend on the creation activity name (legacy "Lead Created" or current "Created", or none)', () => {
    const leads = [
      lead({ id: 'a', activities: [creation('Created', 'u1', '2026-11-05T06:00:00.000Z')] }),
      lead({ id: 'b', activities: [creation('Lead Created', 'u1', '2026-11-05T06:00:00.000Z')] }),
      lead({ id: 'c', activities: [] }),
    ];
    const r = both(leads);
    expect(r.overview.kpis.newClientsAdded).toBe(3);
    expect(r.managers.kpis.newLeadsAdded).toBe(3);
  });

  it('never counts the same lead id twice, even if the list repeats it', () => {
    const l = lead({ id: 'x' });
    expect(canonicalNewLeads({ leads: [l, l], period })).toHaveLength(1);
  });

  it('counts the union of separate calendar ranges and excludes the gap', () => {
    const april = resolvePeriod('2026-04-01', '2026-04-30', TZ)!;
    const june = resolvePeriod('2026-06-01', '2026-06-30', TZ)!;
    const envelope = resolvePeriod('2026-04-01', '2026-06-30', TZ)!;
    const leads = [
      lead({ id: 'apr', createdAt: at('2026-04-10T06:00:00Z') }),
      lead({ id: 'gap', createdAt: at('2026-05-10T06:00:00Z') }),
      lead({ id: 'jun', createdAt: at('2026-06-10T06:00:00Z') }),
    ];
    expect(canonicalNewLeads({ leads, period: envelope, periods: [april, june] }).map(({ lead: item }) => item.id)).toEqual(['apr', 'jun']);
  });

  it('credits the creator, not the current owner', () => {
    const r = both([lead({ id: 'moved', createdById: 'u1', ownerId: 'u2', ownerName: 'Ravi' })]);
    const byId = Object.fromEntries(r.rows.map((row) => [row.personId, row.newLeads]));
    expect(byId.u1).toBe(1);
    expect(byId.u2).toBe(0);
    expect(r.overview.kpis.newClientsAdded).toBe(r.sum);
  });

  it('falls back to the earliest creation activity actor when the creator is missing', () => {
    const l = lead({ id: 'legacy', createdById: null });
    const r = both([l], { actors: new Map([['legacy', 'u2']]) });
    expect(r.rows.find((row) => row.personId === 'u2')!.newLeads).toBe(1);
    expect(r.rows.some((row) => row.personId === UNASSIGNED_PERSON_ID)).toBe(false);
  });

  it('shows an explicit Unassigned row when no creator is known, and the totals still reconcile', () => {
    const r = both([lead({ id: 'k1' }), lead({ id: 'k2', createdById: null }), lead({ id: 'k3', createdById: 'outsider' })]);
    const unassigned = r.rows.find((row) => row.personId === UNASSIGNED_PERSON_ID)!;
    expect(unassigned).toMatchObject({ personName: 'Unassigned', newLeads: 2 });
    expect(r.overview.kpis.newClientsAdded).toBe(3);
    expect(r.managers.kpis.newLeadsAdded).toBe(3);
    expect(r.sum).toBe(3);
    expect(r.managers.kpis.newLeadsUnassigned).toBe(2);
    expect(r.managers.leaders.leadGeneration?.personId).toBe('u1');
    expect(r.rows[r.rows.length - 1].personId).toBe(UNASSIGNED_PERSON_ID);
  });

  it('adds no Unassigned row when every new lead has a visible creator', () => {
    expect(both([lead({ id: 'k1' })]).rows.some((row) => row.personId === UNASSIGNED_PERSON_ID)).toBe(false);
  });

  it('applies the Asia/Kolkata inclusive date boundary everywhere', () => {
    const leads = [
      lead({ id: 'before', createdAt: at('2026-11-01T18:29:59.000Z') }), // 23:59:59 IST on 1 Nov: outside
      lead({ id: 'first', createdAt: at('2026-11-01T18:30:00.000Z') }), // 00:00:00 IST on 2 Nov: inside
      lead({ id: 'last', createdAt: at('2026-11-16T18:29:59.000Z') }), // 23:59:59 IST on 16 Nov: inside
      lead({ id: 'after', createdAt: at('2026-11-16T18:30:00.000Z') }), // 00:00:00 IST on 17 Nov: outside
    ];
    const r = both(leads);
    expect(r.overview.kpis.newClientsAdded).toBe(2);
    expect(r.managers.kpis.newLeadsAdded).toBe(2);
    const days = r.managers.recentPattern.timeline.filter((row) => row.newLeads > 0).map((row) => row.date);
    expect(days).toEqual(['2026-11-02', '2026-11-16']);
  });

  it('puts the lead on its createdAt day in the recent pattern, one per lead', () => {
    const l = lead({ id: 'p', createdAt: at('2026-11-05T20:00:00.000Z'), activities: [creation('Created', 'u1', '2026-11-05T20:00:00.000Z'), creation('Lead Created', 'u1', '2026-11-05T20:00:00.000Z')] }); // 01:30 IST on 6 Nov
    const pattern = both([l]).managers.recentPattern.timeline.filter((row) => row.newLeads > 0);
    expect(pattern).toEqual([expect.objectContaining({ date: '2026-11-06', newLeads: 1 })]);
  });

  it('with an employee filter counts only that employee\'s leads in both views', () => {
    const leads = [lead({ id: 'm1', createdById: 'u1' }), lead({ id: 'm2', createdById: 'u2' }), lead({ id: 'm3', createdById: 'u1', ownerId: 'u2' })];
    const r = both(leads, { tracked: [uma], employeeId: 'u1' });
    expect(r.overview.kpis.newClientsAdded).toBe(2);
    expect(r.managers.kpis.newLeadsAdded).toBe(2);
    expect(r.sum).toBe(2);
  });

  it('with a department filter the tracked people are those of the department; other creators fall into Unassigned and the total holds', () => {
    const outsider = person('u9', 'Other', 'dep2');
    const leads = [lead({ id: 'd1', createdById: 'u1' }), lead({ id: 'd2', createdById: 'u9' })];
    const r = both(leads, { tracked: [uma] });
    expect(outsider.departmentId).toBe('dep2');
    expect(r.overview.kpis.newClientsAdded).toBe(2);
    expect(r.sum).toBe(2);
    expect(r.rows.find((row) => row.personId === UNASSIGNED_PERSON_ID)!.newLeads).toBe(1);
  });

  it('keeps the other manager counts untouched (calls and engagements are still activity counts)', () => {
    const managers = computeManagers({
      leads: [lead({ id: 'z' })], period, now: NOW, timezone: TZ, rule, filters: {}, trackedPeople: [uma],
      activities: [{ ...creation('Created', 'u1', '2026-11-05T06:00:00.000Z'), person: uma }, { ...creation('Call', 'u1', '2026-11-06T06:00:00.000Z'), person: uma }],
      followups: [], wonDeals: [],
    });
    expect(managers.kpis).toMatchObject({ newLeadsAdded: 1, callCount: 1 });
    expect(managers.personPerformance[0].totalActivity).toBe(2);
  });
});

describe('New leads added: the service feeds both views the same accessible, filtered leads', () => {
  const user = { id: 'viewer', salesCrmEntitlement: { hasWorkspaceAccess: true, userId: 'viewer', actions: ['analytics.view', 'deals.amount.view'] } };
  const row = (id: string, createdById: string | null, createdAt: string) => ({ id, ownerId: 'u2', createdById, company: id, companyId: null, poc: 'P', leadStage: 'Level 2', leadSource: 'Referral', score: null, createdAt: at(createdAt) });
  const build = (leadRows: any[], fallback: Array<{ leadId: string; createdById: string }> = []) => {
    const calls: any[] = [];
    const empty = { findMany: jest.fn().mockResolvedValue([]), groupBy: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) };
    const prisma: any = new Proxy({}, { get: (_t, model: string) => {
      if (model === 'lead') return { findMany: jest.fn(async (args: any) => { calls.push(args); return leadRows; }), count: jest.fn(async () => 0) };
      if (model === 'user') return { findMany: jest.fn(async () => [uma, ravi].map((p) => ({ id: p.id, name: p.name, salesCrmMember: null, departmentId: 'dep1', department: { name: 'dep1' }, role: { name: 'EMPLOYEE' } }))) };
      if (model === 'leadActivity') return { findMany: jest.fn(async (args: any) => { calls.push({ activity: args }); return args.where?.activityType?.in?.includes('Created') ? fallback : []; }) };
      return empty;
    } });
    const effective = { deletedAt: null, ownerId: { in: ['u1', 'u2'] } };
    const access: any = { buildLeadWhereForUser: jest.fn().mockResolvedValue(effective), resolveEffectiveScope: jest.fn().mockResolvedValue({ level: 'COMPANY', userIds: [], departmentIds: [] }) };
    const service = new AnalyticsService(prisma, access, { listForViewer: jest.fn().mockResolvedValue([]) } as any, { canViewContact: () => false } as any);
    return { service, calls, access, effective };
  };
  const query = { from: '2026-11-02', to: '2026-11-16' } as any;

  it('overview and managers reconcile for the same query, with a fallback creator and an Unassigned row', async () => {
    const { service } = build([row('a', 'u1', '2026-11-05T06:00:00Z'), row('b', null, '2026-11-06T06:00:00Z'), row('c', null, '2026-11-07T06:00:00Z'), row('old', 'u1', '2026-10-01T06:00:00Z')], [{ leadId: 'b', createdById: 'u2' }]);
    const overview = await service.overview(query, user);
    const managers = await service.managers(query, user);
    const rows = managers.personPerformance;
    expect(overview.kpis.newClientsAdded).toBe(3);
    expect(managers.kpis.newLeadsAdded).toBe(3);
    expect(rows.reduce((sum, r) => sum + r.newLeads, 0)).toBe(3);
    expect(Object.fromEntries(rows.map((r) => [r.personId, r.newLeads]))).toMatchObject({ u1: 1, u2: 1, [UNASSIGNED_PERSON_ID]: 1 });
  });

  it('reads leads only through the caller\'s access scope (archived and out-of-scope leads are excluded by the query) and every filter', async () => {
    const { service, calls, access, effective } = build([]);
    await service.overview({ ...query, ownerId: 'u2', departmentId: 'dep1', leadSource: 'Referral', employeeId: 'u1' }, user);
    expect(access.buildLeadWhereForUser).toHaveBeenCalledWith({}, user, { includeGrants: false });
    const where = calls[0].where;
    const text = JSON.stringify(where);
    expect(where.AND[0]).toEqual(effective);
    expect(effective.deletedAt).toBeNull();
    expect(text).toContain('"ownerId":"u2"');
    expect(text).toContain('"departmentId":"dep1"');
    expect(text).toContain('Referral');
    expect(text).toContain('"createdById":"u1"');
  });

  it('uses the one snapshot loader for both views', () => {
    const source = require('fs').readFileSync(require.resolve('../../src/modules/business/sales-crm/analytics/analytics.service.ts'), 'utf8') as string;
    expect(source.match(/await this\.snapshot\(/g)!.length).toBeGreaterThanOrEqual(2); // overview and managers (the retired drilldown was the third caller)
    expect(source).toMatch(/computeOverview\(\{[^}]*creationActors/);
    expect(source).toMatch(/computeManagers\(\{[^}]*creationActors/);
  });
});
