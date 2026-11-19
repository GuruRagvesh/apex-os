/**
 * Insights dashboard 08 (Sales) against real PostgreSQL.
 *
 * Every expected number below is worked out by hand from the rows seeded
 * here, not from the code under test. Names, companies and ids are synthetic.
 *
 * "Now" is Thursday 2026-11-19 11:30 IST (06:00Z). This month: November 2026.
 * Reporting weeks (Mon to Sun), last 8: 28 Sep, 5 Oct, 12 Oct, 19 Oct,
 * 26 Oct, 2 Nov, 9 Nov, 16 Nov (this week).
 *
 * Stand-ins: the switch = on, processing mode = SHADOW (sales counts do not
 * depend on it). Everything else is real: Prisma, the scope helper.
 *
 * People (department): ADM admin A · HR (HR flag) A · EMP employee A ·
 *   ZARA employee A · ARJUN employee B, sign-in off (has left)
 *
 * Leads (owner, stored stage, created, source):
 *   l1 Zara   Created        1 Nov 00:30 IST (31 Oct UTC)  LinkedIn  -> this month
 *   l2 Zara   Level 1       31 Oct 23:30 IST               LinkedIn  -> last month
 *   l3 Arjun  Qualification 18 Nov                         (none)    -> this month; Other
 *   l4 Arjun  Level 1       10 Nov                         Website   -> this month
 *   l5 Zara   Closed         1 Aug                         Website   -> older than 8 weeks
 *   l6 Admin  Hold          19 Nov                         Website   -> this month
 * Deal d1 on l1, stage "Won", ₹50,000, created today: never read, deal numbers stay "—".
 *
 * Follow-ups (lead, date text, time, status):
 *   f1 l1 2026-11-19 15:00 Pending   -> today
 *   f2 l4 2026-11-19 —     Pending   -> today, no time (last)
 *   f3 l1 2026-11-18 10:00 Pending   -> past: "missed" is not shown, not counted
 *   f4 l2 19/11/2026 10:00 Pending   -> not a plain date: left out, counted aside (1)
 *   f5 l1 2026-11-19 11:00 Done      -> not waiting: not counted
 *   f6 l3 2026-11-20 10:00 Pending   -> tomorrow
 *
 * Whole company (admin):
 *   new leads this month = l1 l3 l4 l6 = 4; follow-ups due today = f1 f2 = 2;
 *   missed, deals open, deals won, won value = null.
 *   steps: Created 1, Level 1 2 (l2 l4), Closed 1, Hold 1, Other 1 (l3); 1 other text.
 *   sources this month: Website 2 (l4 l6), LinkedIn 1 (l1), not set 1 (l3).
 *   weeks: 26 Oct week = l2 + l1 = 2; 9 Nov week = l4 = 1; 16 Nov week = l3 + l6 = 2
 *     -> [0,0,0,0,2,0,1,2]
 *   owners A to Z: Arjun I8 2 (has left), I8 Admin 1, Zara I8 3.
 * Admin with top-bar department B (B's people, B's managers, the admin):
 *   leads l3 l4 l6 -> new 3, total 3; today f2 = 1; left out 0; owners Arjun 2, Admin 1.
 * Admin with top-bar department A: leads l1 l2 l5 l6 -> new l1 l6 = 2; today f1 = 1; left out 1.
 * HR, employee: refused.
 */
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { SalesInsightsService } from '../../src/modules/platform/insights/sales/sales-insights.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const DA = 'd-i8-a';
const DB = 'd-i8-b';

interface Seed {
  role: string;
  dept: string;
  name: string;
  isActive?: boolean;
  isHR?: boolean;
}

const P: Record<string, Seed> = {
  ADM: { role: 'ADMIN', dept: DA, name: 'I8 Admin' },
  HR: { role: 'EMPLOYEE', dept: DA, name: 'I8 Hr', isHR: true },
  EMP: { role: 'EMPLOYEE', dept: DA, name: 'Emp I8' },
  ZARA: { role: 'EMPLOYEE', dept: DA, name: 'Zara I8' },
  ARJUN: { role: 'EMPLOYEE', dept: DB, name: 'Arjun I8', isActive: false },
};
const id = (key: string) => `u-i8-${key.toLowerCase()}`;
const ist = (date: string, hhmm = '10:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const viewer = (key: string, extra: Record<string, unknown> = {}) => ({ id: id(key), role: { name: P[key].role }, departmentId: P[key].dept, isHR: P[key].isHR === true, ...extra });

describe('I8 insights sales numbers (PostgreSQL)', () => {
  let prisma: PrismaService;
  let insights: SalesInsightsService;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
    const availability = new InsightsAvailabilityService(
      { get: async () => ({ sales: true }) } as any,
      { mode: async () => ({ mode: 'SHADOW' }) } as any,
    );
    insights = new SalesInsightsService(prisma, tva, scopes, availability);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        sales_deals, sales_requirements, sales_followups, sales_lead_activities, sales_leads,
        hierarchy_assignments, organization_reporting_lines, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I8 Alpha' }, { id: DB, name: 'I8 Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i8-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const [key, s] of Object.entries(P)) {
      await prisma.user.create({
        data: {
          id: id(key),
          roleId: roleIds[s.role],
          name: s.name,
          departmentId: s.dept,
          email: `${id(key)}@integration.invalid`,
          password: 'x',
          isHR: s.isHR === true,
          isActive: s.isActive ?? true,
        } as any,
      });
    }
    const lead = (key: string, ownerKey: string, leadStage: string, createdAt: Date, leadSource: string | null) => ({
      id: `l-i8-${key}`,
      ownerId: id(ownerKey),
      departmentId: P[ownerKey].dept,
      company: `Synthetic ${key.toUpperCase()} Pvt Ltd`,
      poc: 'Synthetic Contact',
      email: `${key}@integration.invalid`,
      phone: `00000000${key.slice(1)}`,
      leadStage,
      leadSource,
      createdAt,
    });
    await prisma.lead.createMany({
      data: [
        lead('l1', 'ZARA', 'Created', ist('2026-11-01', '00:30'), 'LinkedIn'),
        lead('l2', 'ZARA', 'Level 1', ist('2026-10-31', '23:30'), 'LinkedIn'),
        lead('l3', 'ARJUN', 'Qualification', ist('2026-11-18'), null),
        lead('l4', 'ARJUN', 'Level 1', ist('2026-11-10'), 'Website'),
        lead('l5', 'ZARA', 'Closed', ist('2026-08-01'), 'Website'),
        lead('l6', 'ADM', 'Hold', ist('2026-11-19', '09:00'), 'Website'),
      ],
    });
    await prisma.deal.create({ data: { id: 'dl-i8-1', leadId: 'l-i8-l1', stage: 'Won', value: 50000 } });
    const fu = (key: string, leadKey: string, followupDate: string, followupTime: string | null, status = 'Pending') => ({
      id: `f-i8-${key}`,
      leadId: `l-i8-${leadKey}`,
      type: 'Call',
      followupDate,
      followupTime,
      status,
      createdById: id('ZARA'),
    });
    await prisma.followUp.createMany({
      data: [
        fu('f1', 'l1', '2026-11-19', '15:00'),
        fu('f2', 'l4', '2026-11-19', null),
        fu('f3', 'l1', '2026-11-18', '10:00'),
        fu('f4', 'l2', '19/11/2026', '10:00'),
        fu('f5', 'l1', '2026-11-19', '11:00', 'Done'),
        fu('f6', 'l3', '2026-11-20', '10:00'),
      ],
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('whole company (admin): the six numbers', async () => {
    const { data, audience } = await insights.overview(viewer('ADM'));
    expect(audience).toEqual({ kind: 'COMPANY', departmentId: null, currentReportsOnly: false });
    expect(data!.numbers).toEqual({ newLeadsThisMonth: 4, followupsDueToday: 2, followupsMissed: null, dealsOpen: null, dealsWonThisMonth: null, wonValueThisMonth: null });
    expect(data!.leftOutFollowups).toBe(1);
    expect(data!.totalLeads).toBe(6);
    expect(data!.deals).toBeNull();
  });

  it('whole company: the visuals', async () => {
    const { data } = await insights.overview(viewer('ADM'));
    const steps = Object.fromEntries(data!.steps.map((s) => [s.step, s.leads]));
    expect(steps).toMatchObject({ Created: 1, 'Level 1': 2, Closed: 1, Hold: 1, Other: 1, Cold: 0 });
    expect(data!.steps[data!.steps.length - 1].step).toBe('Other');
    expect(data!.otherStageTexts).toBe(1);
    expect(data!.sources).toEqual([
      { source: 'Website', leads: 2 },
      { source: 'LinkedIn', leads: 1 },
      { source: null, leads: 1 },
    ]);
    expect(data!.weeks.map((w) => w.leads)).toEqual([0, 0, 0, 0, 2, 0, 1, 2]);
    expect(data!.weeks[4]).toEqual({ from: '2026-10-26', to: '2026-11-01', leads: 2, isCurrent: false });
    expect(data!.callsToday.map((c) => [c.followupId, c.company, c.owner.name, c.time])).toEqual([
      ['f-i8-f1', 'Synthetic L1 Pvt Ltd', 'Zara I8', '15:00'],
      ['f-i8-f2', 'Synthetic L4 Pvt Ltd', 'Arjun I8', null],
    ]);
    expect(data!.owners.map((o) => [o.name, o.leads, o.hasLeft, o.department?.name])).toEqual([
      ['Arjun I8', 2, true, 'I8 Beta'],
      ['I8 Admin', 1, false, 'I8 Alpha'],
      ['Zara I8', 3, false, 'I8 Alpha'],
    ]);
    // No contact names or money leave the endpoint.
    expect(JSON.stringify(data)).not.toMatch(/Synthetic Contact|50000|integration\.invalid/);
  });

  it('admin with top-bar department B: only leads owned by B\'s people (and the admin)', async () => {
    const { data, audience } = await insights.overview(viewer('ADM', { viewDepartmentId: DB }));
    expect(audience.departmentId).toBe(DB);
    expect(data!.departmentView).toBe(true);
    expect(data!.numbers.newLeadsThisMonth).toBe(3);
    expect(data!.totalLeads).toBe(3);
    expect(data!.numbers.followupsDueToday).toBe(1);
    expect(data!.callsToday.map((c) => c.followupId)).toEqual(['f-i8-f2']);
    expect(data!.leftOutFollowups).toBe(0);
    expect(data!.owners.map((o) => [o.name, o.leads])).toEqual([
      ['Arjun I8', 2],
      ['I8 Admin', 1],
    ]);
  });

  it('admin with top-bar department A', async () => {
    const { data } = await insights.overview(viewer('ADM', { viewDepartmentId: DA }));
    expect(data!.numbers.newLeadsThisMonth).toBe(2);
    expect(data!.totalLeads).toBe(4);
    expect(data!.numbers.followupsDueToday).toBe(1);
    expect(data!.leftOutFollowups).toBe(1);
  });

  it('HR and employees are refused', async () => {
    for (const key of ['HR', 'EMP']) {
      await expect(insights.overview(viewer(key))).rejects.toBeInstanceOf(ForbiddenException);
    }
  });
});
