/**
 * Work and Productivity and Team scope against real PostgreSQL (PR 1).
 * Same synthetic people as hr1, ids prefixed wp1. The "Testing" department and
 * system accounts are never counted; a leader counts only their team; a leader
 * with no team counts nobody; employees are refused; the HR flag opens Team but
 * not Work and Productivity; nothing is written.
 *
 *   COMPANY            = ADM HR MGR MGR2 TL E1 E3 LEFT       = 8
 *   TEAM (MGR)         = E1                                 = 1
 *   TEAM (MGR2)        = nobody                             = 0
 */
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { HrScopeService } from '../../src/modules/platform/hr-analytics/hr-scope.service';
import { FeatureFlagsService } from '../../src/modules/platform/feature-flags/feature-flags.service';
import { WorkAccessService } from '../../src/modules/platform/work-analytics/work-access.service';
import { WorkAnalyticsService } from '../../src/modules/platform/work-analytics/work-analytics.service';
import { WorkdayAnalyticsService } from '../../src/modules/platform/work-analytics/workday/workday-analytics.service';
import { ProductivityAnalyticsService } from '../../src/modules/platform/work-analytics/productivity/productivity-analytics.service';
import { TicketsAnalyticsService } from '../../src/modules/platform/work-analytics/tickets/tickets-analytics.service';
import { TVAService } from '../../src/common/services/tva.service';
import { TicketTimingService } from '../../src/common/services/ticket-timing.service';
import { teamTodayOf } from './team-today-of';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const DA = 'd-wp1-alpha';
const DB = 'd-wp1-beta';
const DT = 'd-wp1-testing';
const P = (s: string) => `u-wp1-${s}`;
const PEOPLE: Record<string, { role: string; dept: string | null; isHR?: boolean; active?: boolean; system?: boolean }> = {
  [P('adm')]: { role: 'ADMIN', dept: null },
  [P('hr')]: { role: 'EMPLOYEE', dept: DA, isHR: true },
  [P('mgr')]: { role: 'MANAGER', dept: DA },
  [P('mgr2')]: { role: 'MANAGER', dept: DB },
  [P('tl')]: { role: 'TEAM_LEAD', dept: DB },
  [P('e1')]: { role: 'EMPLOYEE', dept: DA },
  [P('e2')]: { role: 'EMPLOYEE', dept: DT },
  [P('e3')]: { role: 'EMPLOYEE', dept: null },
  [P('left')]: { role: 'EMPLOYEE', dept: DA, active: false },
  [P('sys')]: { role: 'EMPLOYEE', dept: DA, system: true },
};

describe('Work and Productivity and Team scope (real PostgreSQL)', () => {
  let prisma: PrismaService;
  let views: WorkAnalyticsService;
  const viewer = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    role: { name: PEOPLE[id].role },
    isHR: PEOPLE[id].isHR === true,
    departmentId: PEOPLE[id].dept,
    ...extra,
  });
  const rowCounts = async () => ({
    users: await prisma.user.count(),
    settings: await prisma.appSetting.count(),
    events: await prisma.operationalEvent.count(),
  });

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE hierarchy_assignments, organization_reporting_lines, manager_dept_access, app_settings,
        operational_events, users, roles, departments RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'HR1 Alpha' }, { id: DB, name: 'HR1 Beta' }, { id: DT, name: 'Testing' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-wp1-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const [id, p] of Object.entries(PEOPLE)) {
      await prisma.user.create({
        data: {
          id,
          roleId: roleIds[p.role],
          name: id.replace('u-wp1-', 'Person '),
          departmentId: p.dept,
          email: `${id}@integration.invalid`,
          password: 'x',
          isHR: p.isHR === true,
          isActive: p.active !== false,
          isSystemAccount: p.system === true,
        } as any,
      });
    }
    for (const subject of [P('e1'), P('e2')]) {
      await prisma.hierarchyAssignment.create({
        data: { id: `ha-wp1-${subject}`, scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: subject, assigneeUserId: P('mgr'), effectiveFrom: new Date('2026-01-01T00:00:00Z') } as any,
      });
    }
    await prisma.appSetting.create({
      data: { key: 'feature_flags', value: { 'analytics.workProductivity': true, 'analytics.workProductivity.tickets': true, 'analytics.team': true } } as any,
    });

    const hierarchy = new OperationalHierarchyScopeService(prisma);
    const access = new WorkAccessService(new FeatureFlagsService(prisma), hierarchy, new HrScopeService(hierarchy));
    const tva = new TVAService({ get: () => undefined } as any);
    const ticketsService = new TicketsAnalyticsService(prisma, tva, new TicketTimingService(prisma, tva), access);
    const workdayService = new WorkdayAnalyticsService(prisma, tva, access);
    views = new WorkAnalyticsService(access, prisma, ticketsService, workdayService, teamTodayOf(prisma, tva, access, hierarchy, ticketsService, workdayService), new ProductivityAnalyticsService(prisma, tva, access, ticketsService), null as any);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('Tickets: admin counts the company, a manager their team, a manager with no team nobody', async () => {
    expect((await views.wpView(viewer(P('adm')), 'tickets', 'analytics')).scope).toEqual({ kind: 'COMPANY', description: 'Whole company', peopleInScope: 8 });
    expect((await views.wpView(viewer(P('mgr')), 'tickets', 'people')).scope).toEqual({ kind: 'TEAM', description: 'Your team', peopleInScope: 1 });
    expect((await views.wpView(viewer(P('mgr2')), 'tickets', 'reviews')).scope).toEqual({ kind: 'TEAM', description: 'No team is assigned to you', peopleInScope: 0 });
  });

  it('W&P refuses employees and the HR flag alone; a switched-off tab is 404', async () => {
    await expect(views.wpView(viewer(P('e1')), 'tickets', 'analytics')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(views.wpView(viewer(P('hr')), 'tickets', 'analytics')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(views.wpView(viewer(P('adm')), 'workday', 'overview')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('Team: the HR flag sees the company, a team lead their team, employees are refused', async () => {
    expect((await views.teamView(viewer(P('hr')), 'today')).scope).toMatchObject({ kind: 'COMPANY', peopleInScope: 8 });
    expect((await views.teamView(viewer(P('mgr')), 'weekly')).scope).toMatchObject({ kind: 'TEAM', peopleInScope: 1 });
    await expect(views.teamView(viewer(P('e1')), 'today')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('no view writes anything', async () => {
    const before = await rowCounts();
    await views.wpView(viewer(P('adm')), 'tickets', 'attention');
    await views.teamView(viewer(P('adm')), 'weekly');
    await views.teamView(viewer(P('tl')), 'today');
    expect(await rowCounts()).toEqual(before);
  });
});
