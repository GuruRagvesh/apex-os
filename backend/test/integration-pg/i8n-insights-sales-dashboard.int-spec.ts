/**
 * Insights dashboard 08 (Sales), Night Blue layout, against real PostgreSQL.
 *
 * Every KPI that shows a number is compared with a count-only SQL query on
 * the same rows; the expected values below are also worked out by hand.
 * Names, companies and ids are synthetic.
 *
 * "Now" is Thursday 2026-11-19 11:30 IST (06:00Z). This month: November 2026.
 * Year (April to March): 2026-2027.
 *
 * People (department): ADM admin A · HR (HR flag) A · MGR manager A ·
 *   EMP employee A · ZARA employee A · ARJUN employee B, sign-in off (has left) ·
 *   NODEP employee, no department · ADM2 admin, no department
 *
 * Leads (owner, created, source):
 *   l1 ZARA   1 Nov 00:30 IST (31 Oct UTC)  LinkedIn  -> this month
 *   l2 ZARA  31 Oct 23:30 IST               LinkedIn  -> October
 *   l3 ARJUN 18 Nov                         (null)    -> this month, No source
 *   l4 ARJUN 10 Nov                         Website   -> this month
 *   l5 ZARA   1 Aug                         Website   -> August
 *   l6 ADM   19 Nov                         ''        -> this month, No source
 *   l7 NODEP  5 Nov                         Referral  -> this month, owner has no department
 *   l8 ZARA  15 Mar 2026                    Website   -> the year before: not in this year's chart
 *   l9 NODEP 12 Feb 2026                    Referral  -> the year before, owner has no department
 *   l10 ADM2 10 Feb 2026                    Website   -> the year before, owner (an admin) has no department
 * Deal on l1, stage "Won", value 50000: never read.
 *
 * Follow-ups (lead, date text, status):
 *   f1 l1 2026-11-19 Pending -> due today   f2 l4 2026-11-19 Pending -> due today
 *   f3 l1 2026-11-18 Pending -> past (never read)  f4 l2 19/11/2026 Pending -> not a plain date: never read
 *   f5 l1 2026-11-19 Done    -> not waiting f6 l7 2026-11-19 Pending -> due today
 *
 * Admin, This month: New Leads 5 (l1 l3 l4 l6 l7); Follow-ups Due 3 (f1 f2 f6).
 *   Sources: LinkedIn 1, Referral 1, Website 1, No source 2 (40%: flagged).
 *   Department "No department": l7 only (NODEP); f6 due today.
 * ADM2 with top-bar department A, year 2025-2026, "No department": l10 only
 *   (ADM2 is in their own view; NODEP is not), so l9 is left out.
 *   Owners: I8N Admin 1, I8N Arjun 2 (has left: flagged), I8N Nodep 1, I8N Zara 1.
 *   By month: Aug 1, Oct 1, Nov 5, Dec-Mar empty (null).
 */
import { ForbiddenException } from '@nestjs/common';
import { NO_DEPARTMENT_FILTER } from '../../src/modules/platform/insights/insights-shared.definitions';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { SalesInsightsService } from '../../src/modules/platform/insights/sales/sales-insights.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const DA = 'd-i8n-a';
const DB = 'd-i8n-b';

interface Seed {
  role: string;
  dept: string | null;
  name: string;
  isActive?: boolean;
  isHR?: boolean;
}

const P: Record<string, Seed> = {
  ADM: { role: 'ADMIN', dept: DA, name: 'I8N Admin' },
  HR: { role: 'EMPLOYEE', dept: DA, name: 'I8N Hr', isHR: true },
  MGR: { role: 'MANAGER', dept: DA, name: 'I8N Manager' },
  EMP: { role: 'EMPLOYEE', dept: DA, name: 'I8N Emp' },
  ZARA: { role: 'EMPLOYEE', dept: DA, name: 'I8N Zara' },
  ARJUN: { role: 'EMPLOYEE', dept: DB, name: 'I8N Arjun', isActive: false },
  NODEP: { role: 'EMPLOYEE', dept: null, name: 'I8N Nodep' },
  ADM2: { role: 'ADMIN', dept: null, name: 'I8N Admin Two' },
};
const id = (key: string) => `u-i8n-${key.toLowerCase()}`;
const ist = (date: string, hhmm = '10:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const viewer = (key: string, extra: Record<string, unknown> = {}) => ({ id: id(key), role: { name: P[key].role }, departmentId: P[key].dept, isHR: P[key].isHR === true, ...extra });

// Company-time bounds in UTC (createdAt is stored as UTC without a zone), written out by hand (IST = UTC+05:30).
const NOV_START = '2026-10-31 18:30:00';
const TODAY_END = '2026-11-19 18:30:00';
const FY_START = '2026-03-31 18:30:00';

describe('I8N insights sales dashboard (PostgreSQL)', () => {
  let prisma: PrismaService;
  let insights: SalesInsightsService;
  const count = async (sql: string, ...params: unknown[]) => Number(((await prisma.$queryRawUnsafe(sql, ...params)) as Array<{ n: bigint }>)[0].n);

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
    await prisma.department.createMany({ data: [{ id: DA, name: 'I8N Alpha' }, { id: DB, name: 'I8N Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i8n-${name.toLowerCase()}`, name, level } as any })).id;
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
    const lead = (key: string, ownerKey: string, createdAt: Date, leadSource: string | null) => ({
      id: `l-i8n-${key}`,
      ownerId: id(ownerKey),
      departmentId: P[ownerKey].dept,
      company: `Synthetic ${key.toUpperCase()} Pvt Ltd`,
      poc: 'Synthetic Contact',
      email: `${key}@integration.invalid`,
      phone: `00000000${key.slice(1)}`,
      leadSource,
      createdAt,
    });
    await prisma.lead.createMany({
      data: [
        lead('l1', 'ZARA', ist('2026-11-01', '00:30'), 'LinkedIn'),
        lead('l2', 'ZARA', ist('2026-10-31', '23:30'), 'LinkedIn'),
        lead('l3', 'ARJUN', ist('2026-11-18'), null),
        lead('l4', 'ARJUN', ist('2026-11-10'), 'Website'),
        lead('l5', 'ZARA', ist('2026-08-01'), 'Website'),
        lead('l6', 'ADM', ist('2026-11-19', '09:00'), ''),
        lead('l7', 'NODEP', ist('2026-11-05'), 'Referral'),
        lead('l8', 'ZARA', ist('2026-03-15'), 'Website'),
        lead('l9', 'NODEP', ist('2026-02-12'), 'Referral'),
        lead('l10', 'ADM2', ist('2026-02-10'), 'Website'),
      ],
    });
    await prisma.deal.create({ data: { id: 'dl-i8n-1', leadId: 'l-i8n-l1', stage: 'Won', value: 50000 } });
    const fu = (key: string, leadKey: string, followupDate: string, status = 'Pending') => ({
      id: `f-i8n-${key}`,
      leadId: `l-i8n-${leadKey}`,
      type: 'Call',
      followupDate,
      followupTime: '10:00',
      status,
      createdById: id('ZARA'),
    });
    await prisma.followUp.createMany({
      data: [fu('f1', 'l1', '2026-11-19'), fu('f2', 'l4', '2026-11-19'), fu('f3', 'l1', '2026-11-18'), fu('f4', 'l2', '19/11/2026'), fu('f5', 'l1', '2026-11-19', 'Done'), fu('f6', 'l7', '2026-11-19')],
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  describe('KPIs equal count-only SQL on the same scope', () => {
    it('admin, This month: New Leads and Follow-ups Due; deal KPIs "—"', async () => {
      const { data } = await insights.dashboard(viewer('ADM'), { period: 'month' });
      const newLeads = await count(`SELECT count(*) AS n FROM sales_leads WHERE "createdAt" >= $1::timestamp AND "createdAt" < $2::timestamp`, NOV_START, TODAY_END);
      const due = await count(`SELECT count(*) AS n FROM sales_followups WHERE status = 'Pending' AND "followupDate" = '2026-11-19'`);
      expect([newLeads, due]).toEqual([5, 3]);
      expect(data!.kpis).toEqual({ newLeads, followupsDue: due, followupsMissed: null, openDeals: null, dealsWon: null, valueWon: null });
      // Follow-ups with an unclear date are no longer counted (that needed every waiting follow-up ever made).
      expect(data).not.toHaveProperty('leftOutFollowups');
    });

    it('admin, This year: New Leads counts April to today', async () => {
      const { data } = await insights.dashboard(viewer('ADM'), { period: 'year' });
      const n = await count(`SELECT count(*) AS n FROM sales_leads WHERE "createdAt" >= $1::timestamp AND "createdAt" < $2::timestamp`, FY_START, TODAY_END);
      expect(n).toBe(7);
      expect(data!.kpis.newLeads).toBe(n);
    });

    it('Department filter B: only leads owned by B\'s people', async () => {
      const { data } = await insights.dashboard(viewer('ADM'), { period: 'month', departmentId: DB });
      const n = await count(
        `SELECT count(*) AS n FROM sales_leads l JOIN users u ON u.id = l."ownerId" WHERE u."departmentId" = $1 AND u."isSystemAccount" = false AND l."createdAt" >= $2::timestamp AND l."createdAt" < $3::timestamp`,
        DB, NOV_START, TODAY_END,
      );
      const due = await count(
        `SELECT count(*) AS n FROM sales_followups f JOIN sales_leads l ON l.id = f."leadId" JOIN users u ON u.id = l."ownerId" WHERE u."departmentId" = $1 AND f.status = 'Pending' AND f."followupDate" = '2026-11-19'`,
        DB,
      );
      expect([n, due]).toEqual([2, 1]);
      expect(data!.kpis.newLeads).toBe(n);
      expect(data!.kpis.followupsDue).toBe(due);
      // The choices keep the whole scope; "No department" last because NODEP and ADM2 own leads.
      expect(data!.filters.departments.map((d) => d.id)).toEqual([DA, DB, NO_DEPARTMENT_FILTER]);
    });

    it('"No department": only leads whose owner has no department', async () => {
      const { data } = await insights.dashboard(viewer('ADM'), { period: 'month', departmentId: NO_DEPARTMENT_FILTER });
      const n = await count(
        `SELECT count(*) AS n FROM sales_leads l JOIN users u ON u.id = l."ownerId" WHERE u."departmentId" IS NULL AND u."isSystemAccount" = false AND l."createdAt" >= $1::timestamp AND l."createdAt" < $2::timestamp`,
        NOV_START, TODAY_END,
      );
      const due = await count(
        `SELECT count(*) AS n FROM sales_followups f JOIN sales_leads l ON l.id = f."leadId" JOIN users u ON u.id = l."ownerId" WHERE u."departmentId" IS NULL AND f.status = 'Pending' AND f."followupDate" = '2026-11-19'`,
      );
      expect([n, due]).toEqual([1, 1]);
      expect(data!.kpis).toMatchObject({ newLeads: n, followupsDue: due });
      expect(data!.charts.leadsAndWonByOwner.map((o) => o.name)).toEqual(['I8N Nodep']);
      expect(data!.filters.departmentId).toBe(NO_DEPARTMENT_FILTER);
    });

    it('Person filter: one owner\'s leads', async () => {
      const { data } = await insights.dashboard(viewer('ADM'), { period: 'month', personId: id('ZARA') });
      const n = await count(`SELECT count(*) AS n FROM sales_leads WHERE "ownerId" = $1 AND "createdAt" >= $2::timestamp AND "createdAt" < $3::timestamp`, id('ZARA'), NOV_START, TODAY_END);
      expect(n).toBe(1);
      expect(data!.kpis.newLeads).toBe(n);
      expect(data!.kpis.followupsDue).toBe(1);
    });
  });

  describe('charts', () => {
    it('Leads by Month: the April-March year, months after this one empty', async () => {
      const { data } = await insights.dashboard(viewer('ADM'), { period: 'month' });
      const rows = Object.fromEntries(data!.charts.leadsByMonth.rows.map((r) => [r.key, r.leads]));
      expect(data!.charts.leadsByMonth).toMatchObject({ fy: '2026-2027', from: '2026-04-01', to: '2027-03-31' });
      expect(rows).toEqual({
        '2026-04': 0, '2026-05': 0, '2026-06': 0, '2026-07': 0, '2026-08': 1, '2026-09': 0, '2026-10': 1, '2026-11': 5,
        '2026-12': null, '2027-01': null, '2027-02': null, '2027-03': null,
      });
    });

    it('empty groups: "No source" is its own slice with the stored count; totals add up', async () => {
      const { data } = await insights.dashboard(viewer('ADM'), { period: 'month' });
      const noSource = await count(
        `SELECT count(*) AS n FROM sales_leads WHERE coalesce(trim("leadSource"), '') = '' AND "createdAt" >= $1::timestamp AND "createdAt" < $2::timestamp`,
        NOV_START, TODAY_END,
      );
      expect(noSource).toBe(2);
      // The share is sent by the server (2 of 5).
      expect(data!.shares.noSource).toBe(40);
      expect(data!.charts.leadsBySource).toEqual([
        { source: 'LinkedIn', label: 'LinkedIn', leads: 1 },
        { source: 'Referral', label: 'Referral', leads: 1 },
        { source: 'Website', label: 'Website', leads: 1 },
        { source: null, label: 'No source', leads: noSource },
      ]);
      const sum = (rows: Array<{ leads: number }>) => rows.reduce((t, r) => t + r.leads, 0);
      expect(sum(data!.charts.leadsBySource)).toBe(data!.kpis.newLeads);
      expect(sum(data!.charts.leadsAndWonByOwner)).toBe(data!.kpis.newLeads);
    });

    it('Leads and Deals Won by Owner: A to Z, an owner with no department kept; deals won null', async () => {
      const { data } = await insights.dashboard(viewer('ADM'), { period: 'month' });
      expect(data!.charts.leadsAndWonByOwner.map((o) => [o.name, o.leads, o.hasLeft, o.department.id, o.dealsWon])).toEqual([
        ['I8N Admin', 1, false, DA, null],
        ['I8N Arjun', 2, true, DB, null],
        ['I8N Nodep', 1, false, null, null],
        ['I8N Zara', 1, false, DA, null],
      ]);
      expect(data!.charts.followupsVsWonByOwner).toBeNull();
      expect(data!.charts.valueWonTrend).toBeNull();
      expect(data!.charts.openDealsByStage).toBeNull();
    });

    it('flags come from the server rules', async () => {
      const { data } = await insights.dashboard(viewer('ADM'), { period: 'month' });
      expect(data!.flags).toMatchObject({ leadsBySource: true, leadsAndWonByOwner: true, followupsDue: false, newLeads: false });
      // Department A: l1 (LinkedIn), l6 (no source): 50% without a source; nobody who left.
      const a = await insights.dashboard(viewer('ADM'), { period: 'month', departmentId: DA });
      expect(a.data!.flags).toMatchObject({ leadsBySource: true, leadsAndWonByOwner: false });
    });

    it('no deal value, contact or email leaves the endpoint', async () => {
      const { data } = await insights.dashboard(viewer('ADM'), { period: 'month' });
      expect(JSON.stringify(data)).not.toMatch(/Synthetic|50000|integration\.invalid/);
    });
  });

  describe('scope: who sees whom', () => {
    it('managers, employees and HR are refused: Sales is for admins only', async () => {
      for (const key of ['MGR', 'EMP', 'HR']) {
        await expect(insights.dashboard(viewer(key), { period: 'month' })).rejects.toBeInstanceOf(ForbiddenException);
      }
    });

    it('an admin\'s top-bar department narrows; the Person and Department filters cannot widen it', async () => {
      const top = viewer('ADM', { viewDepartmentId: DA });
      const own = await insights.dashboard(top, { period: 'month' });
      expect(own.audience.departmentId).toBe(DA);
      expect(own.data!.kpis.newLeads).toBe(2); // l1 (Zara), l6 (the admin)
      expect(own.data!.filters.people.map((p) => p.id).sort()).toEqual([id('ADM'), id('ZARA')].sort());
      const outsidePerson = await insights.dashboard(top, { period: 'month', personId: id('ARJUN') });
      expect(outsidePerson.data!.kpis).toMatchObject({ newLeads: 0, followupsDue: 0 });
      const outsideDept = await insights.dashboard(top, { period: 'month', departmentId: DB });
      expect(outsideDept.data!.kpis).toMatchObject({ newLeads: 0, followupsDue: 0 });
      expect(outsideDept.data!.charts.leadsAndWonByOwner).toEqual([]);
      // Both at once: still nobody from outside.
      const both = await insights.dashboard(top, { period: 'year', departmentId: DB, personId: id('ARJUN') });
      expect(both.data!.kpis).toMatchObject({ newLeads: 0, followupsDue: 0 });
      // "No department" under department A: nobody in A's view lacks a department (NODEP is outside it).
      const none = await insights.dashboard(top, { period: 'month', departmentId: NO_DEPARTMENT_FILTER });
      expect(none.data!.kpis).toMatchObject({ newLeads: 0, followupsDue: 0 });
      expect(own.data!.filters.departments.map((d) => d.id)).toEqual([DA]);
    });

    it('"No department" under a top-bar department: only people with no department inside that view', async () => {
      // ADM2 has no department and views department A, so ADM2 is in the view; NODEP is not.
      const top = viewer('ADM2', { viewDepartmentId: DA });
      const all = await insights.dashboard(top, { period: 'year', fy: '2025-2026' });
      expect(all.data!.filters.departments.map((d) => d.id)).toEqual([DA, NO_DEPARTMENT_FILTER]);
      const { data } = await insights.dashboard(top, { period: 'year', fy: '2025-2026', departmentId: NO_DEPARTMENT_FILTER });
      const n = await count(
        `SELECT count(*) AS n FROM sales_leads l JOIN users u ON u.id = l."ownerId" WHERE u."departmentId" IS NULL AND u.id = $1 AND l."createdAt" >= $2::timestamp AND l."createdAt" < $3::timestamp`,
        id('ADM2'), '2025-03-31 18:30:00', FY_START,
      );
      expect(n).toBe(1);
      expect(data!.kpis.newLeads).toBe(n); // l10 only; l9 (NODEP) is outside the view
      expect(data!.charts.leadsAndWonByOwner.map((o) => o.name)).toEqual(['I8N Admin Two']);
      const today = await insights.dashboard(top, { period: 'month', departmentId: NO_DEPARTMENT_FILTER });
      expect(today.data!.kpis).toMatchObject({ newLeads: 0, followupsDue: 0 }); // f6 (NODEP) stays out
    });
  });

  it('never writes', async () => {
    const before = [await prisma.lead.count(), await prisma.followUp.count(), await prisma.deal.count(), await prisma.user.count()];
    await insights.dashboard(viewer('ADM'), { period: 'year' });
    await insights.dashboard(viewer('ADM'), { period: 'week', departmentId: DA });
    expect([await prisma.lead.count(), await prisma.followUp.count(), await prisma.deal.count(), await prisma.user.count()]).toEqual(before);
  });
});
