/**
 * Work and Productivity and Team: who may open them, whom they count, and the
 * switches. No database. Owner decisions of 9 Dec 2026 (Step 0, Q1-Q15):
 *  - W&P: Admin and Super Admin COMPANY; Manager and Team Lead TEAM; the HR
 *    flag alone gives nothing (Q11); Employee and Intern 403.
 *  - Team: Admin, Super Admin and the HR flag COMPANY; Manager and Team Lead
 *    TEAM; Employee and Intern 403.
 *  - Switch off (the default): 404. A W&P tab needs the parent switch too.
 *  - A leader with no team gets an empty team, never company data.
 */
import 'reflect-metadata';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { HrScopeService } from '../../src/modules/platform/hr-analytics/hr-scope.service';
import { TEAM_VIEWS, WP_TABS, WP_VIEWS, WorkAccessService } from '../../src/modules/platform/work-analytics/work-access.service';
import { WorkAnalyticsService } from '../../src/modules/platform/work-analytics/work-analytics.service';
import { WorkdayAnalyticsService } from '../../src/modules/platform/work-analytics/workday/workday-analytics.service';
import { TVAService } from '../../src/common/services/tva.service';
import { BadRequestException } from '@nestjs/common';
import { TeamAnalyticsController, WorkAnalyticsController } from '../../src/modules/platform/work-analytics/work-analytics.controller';
import { DEFINITIONS_VERSION } from '../../src/modules/platform/work-analytics/work-analytics.definitions';
import { FEATURE_FLAGS } from '../../src/modules/platform/feature-flags/feature-flags.definitions';

const user = (name: string, extra: Record<string, unknown> = {}) => ({ id: `u-${name.toLowerCase()}`, role: { name }, isHR: false, departmentId: 'd-home', ...extra });
const SUPER = user('SUPER_ADMIN');
const ADMIN = user('ADMIN');
const HR_EMPLOYEE = user('EMPLOYEE', { isHR: true });
const HR_MANAGER = user('MANAGER', { isHR: true, id: 'u-hr-manager' });
const MANAGER = user('MANAGER');
const TEAM_LEAD = user('TEAM_LEAD');
const EMPLOYEE = user('EMPLOYEE');
const INTERN = user('INTERN');

type Flags = Record<(typeof FEATURE_FLAGS)[number], boolean>;
const ALL_OFF = Object.fromEntries(FEATURE_FLAGS.map((k) => [k, false])) as Flags;
const ALL_ON = Object.fromEntries(FEATURE_FLAGS.map((k) => [k, true])) as Flags;

function hierarchy(teams: Record<string, string[]> = {}) {
  return { visibleUserIds: jest.fn(async (viewer: any) => ({ userIds: teams[viewer.id] ?? [] })) };
}
const flags = (map: Flags) => ({ getAll: jest.fn(async () => map) });

function build(map: Flags, teams: Record<string, string[]> = { 'u-manager': ['a', 'b'], 'u-team_lead': ['c'] }) {
  const h = hierarchy(teams);
  const access = new WorkAccessService(flags(map) as any, h as any, new HrScopeService(h as any));
  // Only a read is available: any write would throw.
  const prisma = { user: { count: jest.fn(async (_args?: unknown) => 7) } };
  // The Tickets and Workday numbers have their own tests; here only who reaches them, with which scope.
  const tickets = { view: jest.fn(async (_scope?: unknown, view?: string, _query?: unknown) => ({ filters: {}, options: {}, data: { view } })) };
  const workday = { view: jest.fn(async (_scope?: unknown, view?: string, _query?: unknown) => ({ filters: {}, options: {}, data: { view } })) };
  const team = { today: jest.fn(async (_scope?: unknown, _viewer?: unknown) => ({ view: 'today' })) };
  const productivity = { view: jest.fn(async (_scope?: unknown, view?: string, _query?: unknown) => ({ filters: {}, options: {}, data: { view } })) };
  const approvals = { approvals: jest.fn(async (_viewer?: unknown) => ({ view: 'approvals' })) };
  const views = new WorkAnalyticsService(access, prisma as any, tickets as any, workday as any, team as any, productivity as any, approvals as any);
  return { access, views, prisma, h, tickets, workday, team, productivity, approvals };
}

describe('W&P and Team: switches off (the default)', () => {
  it('nothing is visible and every view answers 404 for every role', async () => {
    const { access, views } = build(ALL_OFF);
    for (const viewer of [SUPER, ADMIN, HR_EMPLOYEE, MANAGER, TEAM_LEAD, EMPLOYEE, INTERN]) {
      const a = await access.access(viewer);
      expect(a.workProductivity.visible).toBe(false);
      expect(a.team.visible).toBe(false);
      await expect(views.wpView(viewer, 'tickets', 'analytics')).rejects.toBeInstanceOf(NotFoundException);
      await expect(views.teamView(viewer, 'today')).rejects.toBeInstanceOf(NotFoundException);
    }
  });

  it('a tab switch without the parent switch stays off', async () => {
    const { views, access } = build({ ...ALL_OFF, 'analytics.workProductivity.tickets': true });
    await expect(views.wpView(ADMIN, 'tickets', 'analytics')).rejects.toBeInstanceOf(NotFoundException);
    expect((await access.access(ADMIN)).workProductivity.tabs.tickets).toBe(false);
  });

  it('tabs are released one at a time', async () => {
    const { views, access } = build({ ...ALL_OFF, 'analytics.workProductivity': true, 'analytics.workProductivity.tickets': true });
    await expect(views.wpView(ADMIN, 'tickets', 'analytics')).resolves.toMatchObject({ view: 'analytics' });
    await expect(views.wpView(ADMIN, 'workday', 'overview')).rejects.toBeInstanceOf(NotFoundException);
    expect((await access.access(ADMIN)).workProductivity.tabs).toEqual({ tickets: true, workday: false, productivity: false });
  });
});

describe('W&P: who may open it (switches on)', () => {
  it('Admin and Super Admin see the company', async () => {
    const { views } = build(ALL_ON);
    for (const viewer of [SUPER, ADMIN]) {
      await expect(views.wpView(viewer, 'tickets', 'people')).resolves.toMatchObject({ scope: { kind: 'COMPANY', description: 'Whole company', peopleInScope: 7 } });
    }
  });

  it('Manager and Team Lead see exactly their team', async () => {
    const { views, h } = build(ALL_ON);
    await expect(views.wpView(MANAGER, 'workday', 'overview')).resolves.toMatchObject({ scope: { kind: 'TEAM', description: 'Your team' } });
    await expect(views.wpView(TEAM_LEAD, 'productivity', 'gaps')).resolves.toMatchObject({ scope: { kind: 'TEAM' } });
    expect(h.visibleUserIds).toHaveBeenCalledTimes(2);
  });

  it('Employee, Intern and an HR-flagged employee get 403 (HR is not given W&P, Q11)', async () => {
    const { views, access } = build(ALL_ON);
    for (const viewer of [EMPLOYEE, INTERN, HR_EMPLOYEE]) {
      await expect(views.wpView(viewer, 'tickets', 'analytics')).rejects.toBeInstanceOf(ForbiddenException);
      expect((await access.access(viewer)).workProductivity.visible).toBe(false);
    }
  });

  it('an HR-flagged manager sees only their team on W&P', async () => {
    const { views } = build(ALL_ON, { 'u-hr-manager': ['x'] });
    await expect(views.wpView(HR_MANAGER, 'tickets', 'analytics')).resolves.toMatchObject({ scope: { kind: 'TEAM' } });
  });

  it('unknown tabs and views answer 404 (Projects is not built)', async () => {
    const { views } = build(ALL_ON);
    await expect(views.wpView(ADMIN, 'projects', 'overview')).rejects.toBeInstanceOf(NotFoundException);
    await expect(views.wpView(ADMIN, 'tickets', 'overview')).rejects.toBeInstanceOf(NotFoundException);
    await expect(views.wpView(ADMIN, '__proto__', 'x')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('every listed view answers', async () => {
    const { views } = build(ALL_ON);
    for (const tab of WP_TABS) for (const view of WP_VIEWS[tab]) await expect(views.wpView(ADMIN, tab, view)).resolves.toMatchObject({ page: `workProductivity.${tab}`, view });
    expect(WP_TABS).toEqual(['tickets', 'workday', 'productivity']);
  });
});

describe('Team: who may open it (switch on)', () => {
  it('Admin, Super Admin and the HR flag see the company', async () => {
    const { views } = build(ALL_ON);
    for (const viewer of [SUPER, ADMIN, HR_EMPLOYEE, HR_MANAGER]) await expect(views.teamView(viewer, 'today')).resolves.toMatchObject({ scope: { kind: 'COMPANY' } });
  });

  it('Manager and Team Lead see their team; Employee and Intern get 403', async () => {
    const { views } = build(ALL_ON);
    await expect(views.teamView(MANAGER, 'weekly')).resolves.toMatchObject({ scope: { kind: 'TEAM' } });
    await expect(views.teamView(TEAM_LEAD, 'approvals')).resolves.toMatchObject({ scope: { kind: 'TEAM' } });
    for (const viewer of [EMPLOYEE, INTERN]) await expect(views.teamView(viewer, 'today')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('a manager with no team gets an empty team and the words for it, never company data', async () => {
    const { views, prisma } = build(ALL_ON, {});
    prisma.user.count.mockResolvedValueOnce(0);
    const res = await views.teamView(MANAGER, 'today');
    expect(res.scope).toEqual({ kind: 'TEAM', description: 'No team is assigned to you', peopleInScope: 0 });
    const where = prisma.user.count.mock.calls[0][0] as any;
    expect(JSON.stringify(where)).toContain('"id":{"in":[]}');
  });

  it('unknown views answer 404; every listed view answers', async () => {
    const { views } = build(ALL_ON);
    await expect(views.teamView(ADMIN, 'history')).rejects.toBeInstanceOf(NotFoundException);
    for (const view of TEAM_VIEWS) await expect(views.teamView(ADMIN, view)).resolves.toMatchObject({ page: 'team', view });
  });

  it('Today is built from the Team Today service with the gate scope; Weekly overview is not built yet', async () => {
    const { views, team } = build(ALL_ON);
    await expect(views.teamView(MANAGER, 'today')).resolves.toMatchObject({ state: 'ready', data: { view: 'today' } });
    expect(team.today).toHaveBeenCalledWith({ kind: 'TEAM', viewerId: MANAGER.id, userIds: ['a', 'b'] }, MANAGER);
    await expect(views.teamView(ADMIN, 'weekly')).resolves.toMatchObject({ state: 'not_built' });
    expect(team.today).toHaveBeenCalledTimes(1);
  });

  it('Approvals is built from the Team Approvals service for the viewer, after the same gate', async () => {
    const { views, approvals } = build(ALL_ON);
    await expect(views.teamView(TEAM_LEAD, 'approvals')).resolves.toMatchObject({ state: 'ready', data: { view: 'approvals' } });
    expect(approvals.approvals).toHaveBeenCalledWith(TEAM_LEAD);
    for (const viewer of [EMPLOYEE, INTERN]) await expect(views.teamView(viewer, 'approvals')).rejects.toBeInstanceOf(ForbiddenException);
    expect(approvals.approvals).toHaveBeenCalledTimes(1);
  });

  it('a signed-out or malformed viewer is refused', async () => {
    const { views } = build(ALL_ON);
    await expect(views.teamView(undefined, 'today')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(views.teamView({ role: { name: 'ADMIN' } }, 'today')).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('scope filter and response frame', () => {
  it('counts no Testing department and no system accounts; an admin top-bar department narrows the company', async () => {
    const { views, prisma } = build(ALL_ON);
    await views.wpView({ ...ADMIN, viewDepartmentId: 'd-sales' }, 'tickets', 'analytics');
    const where = JSON.stringify(prisma.user.count.mock.calls[0][0]);
    expect(where).toContain('"isSystemAccount":false');
    expect(where).toContain('"notIn":["Testing"]');
    expect(where).toContain('d-sales');
  });

  it('returns the time zone, rules version and an empty frame for views not built yet', async () => {
    const { views } = build(ALL_ON);
    const res = await views.teamView(ADMIN, 'weekly');
    expect(res).toMatchObject({ timeZone: 'Asia/Kolkata', definitionsVersion: DEFINITIONS_VERSION, state: 'not_built', kpis: [], charts: [], rows: [] });
    expect(Number.isNaN(Date.parse(res.snapshotAt))).toBe(false);
  });

  it('Productivity views are built, with the resolved scope (a manager: their team only)', async () => {
    const { views, productivity } = build(ALL_ON);
    const res = await views.wpView(MANAGER, 'productivity', 'gaps', { kind: 'noWorkday' });
    expect(res).toMatchObject({ state: 'ready', data: { view: 'gaps' } });
    expect(productivity.view).toHaveBeenCalledWith({ kind: 'TEAM', viewerId: MANAGER.id, userIds: ['a', 'b'] }, 'gaps', { kind: 'noWorkday' });
  });

  it('Tickets views are built, with the resolved scope (a manager: their team only)', async () => {
    const { views, tickets } = build(ALL_ON);
    const res = await views.wpView(MANAGER, 'tickets', 'reviews', { q: 'x' });
    expect(res).toMatchObject({ state: 'ready', data: { view: 'reviews' } });
    expect(tickets.view).toHaveBeenCalledWith({ kind: 'TEAM', viewerId: MANAGER.id, userIds: ['a', 'b'] }, 'reviews', { q: 'x' });
  });

  it('the Workday CSV is refused like the page: employees 403, Workday switched off 404, nothing reaches the numbers', async () => {
    const on = build(ALL_ON);
    await expect(on.views.workdayPeopleCsv(EMPLOYEE, {})).rejects.toBeInstanceOf(ForbiddenException);
    const off = build({ ...ALL_ON, 'analytics.workProductivity.workday': false });
    await expect(off.views.workdayPeopleCsv(ADMIN, {})).rejects.toBeInstanceOf(NotFoundException);
    expect(on.workday.view).not.toHaveBeenCalled();
    expect(off.workday.view).not.toHaveBeenCalled();
  });

  it('the Workday CSV: the people view rows with the same scope and filters, "—" for missing, formula-safe', async () => {
    const { views, workday } = build(ALL_ON);
    const row = (over: object) => ({
      userId: 'a', name: 'Asha Rao', department: 'Alpha', isTeamLead: false, workdays: 20, hours: 160.5, averageWorkdayMinutes: 465,
      meetingHours: 12, breakHours: 15, autoClosed: 3, now: 'IN_MEETING', reasons: ['3 auto-closed', 'workday still open'], ...over,
    });
    workday.view.mockResolvedValueOnce({
      filters: { from: '2026-04', to: '2026-11', departmentId: null, q: 'a' },
      options: {},
      data: { view: 'people', rows: [row({}), row({ userId: 'b', name: '=HYPERLINK("x")', department: null, isTeamLead: true, workdays: null, hours: null, averageWorkdayMinutes: null, meetingHours: null, breakHours: null, autoClosed: null, now: null, reasons: [] })] },
    } as any);
    const csv = await views.workdayPeopleCsv(MANAGER, { q: 'a', from: '2026-04' });
    expect(workday.view).toHaveBeenCalledWith({ kind: 'TEAM', viewerId: MANAGER.id, userIds: ['a', 'b'] }, 'people', { q: 'a', from: '2026-04' });
    expect(csv.filename).toBe('workday-by-person-2026-04-to-2026-11.csv');
    const lines = csv.body.replace(/^﻿/, '').trimEnd().split('\r\n');
    expect(lines[0]).toBe('Person,Department,Team lead,Workdays,Workday hours,Average workday,Meeting hours,Break hours,Auto-closed,Now,Needs a look');
    expect(lines[1]).toBe('Asha Rao,Alpha,,20,160.5,7h 45m,12,15,3,In a meeting,3 auto-closed; workday still open');
    expect(lines[2]).toBe(`"'=HYPERLINK(""x"")",—,Yes,—,—,—,—,—,—,—,`);
  });

  it('the Tickets CSV is refused like the page: employees 403, switch off 404', async () => {
    await expect(build(ALL_ON).views.ticketsPeopleCsv(EMPLOYEE, {})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(build(ALL_OFF).views.ticketsPeopleCsv(ADMIN, {})).rejects.toBeInstanceOf(NotFoundException);
  });

  it('Workday views are built, with the resolved scope (a manager: their team only)', async () => {
    const { views, workday } = build(ALL_ON);
    const res = await views.wpView(MANAGER, 'workday', 'people', { from: '2026-10' });
    expect(res).toMatchObject({ state: 'ready', data: { view: 'people' }, scope: { kind: 'TEAM' } });
    expect(workday.view).toHaveBeenCalledWith({ kind: 'TEAM', viewerId: MANAGER.id, userIds: ['a', 'b'] }, 'people', { from: '2026-10' });
  });

  it('Workday: switch off 404, employee and intern 403, unknown view 404, and nothing reaches the numbers', async () => {
    const off = build({ ...ALL_ON, 'analytics.workProductivity.workday': false });
    await expect(off.views.wpView(ADMIN, 'workday', 'overview')).rejects.toBeInstanceOf(NotFoundException);
    const on = build(ALL_ON);
    for (const viewer of [EMPLOYEE, INTERN, HR_EMPLOYEE]) await expect(on.views.wpView(viewer, 'workday', 'overview')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(on.views.wpView(ADMIN, 'workday', 'reviews')).rejects.toBeInstanceOf(NotFoundException);
    expect(off.workday.view).not.toHaveBeenCalled();
    expect(on.workday.view).not.toHaveBeenCalled();
  });
});

describe('Workday service: filters narrow, never widen', () => {
  function workdayService(people: Array<{ id: string; department: { id: string; name: string } | null }>) {
    const h = hierarchy({ 'u-manager': ['a', 'b'] });
    const access = new WorkAccessService(flags(ALL_ON) as any, h as any, new HrScopeService(h as any));
    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockReturnValue(new Date('2026-11-20T06:00:00.000Z'));
    // Reads only: any write would throw.
    const prisma = {
      user: { findMany: jest.fn(async (_args?: unknown) => people), count: jest.fn(async () => people.length) },
      workSession: { findFirst: jest.fn(async () => null), findMany: jest.fn(async () => []), groupBy: jest.fn(async () => []), fields: { startWorkAt: 'startWorkAt' } },
    };
    return { service: new WorkdayAnalyticsService(prisma as any, tva, access), prisma };
  }
  const TEAM = { kind: 'TEAM' as const, viewerId: 'u-manager', userIds: ['a', 'b'] };

  it('a department outside the scope is 400; bad, reversed, future and too-long months are 400', async () => {
    const { service } = workdayService([{ id: 'a', department: { id: 'd-alpha', name: 'Alpha' } }]);
    await expect(service.view(TEAM, 'overview', { departmentId: 'd-beta' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.view(TEAM, 'overview', { from: '2026-13' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.view(TEAM, 'overview', { from: '2026-11', to: '2026-10' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.view(TEAM, 'overview', { to: '2026-12' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.view(TEAM, 'overview', { from: '2023-01', to: '2026-01' })).rejects.toBeInstanceOf(BadRequestException);
    const ok = await service.view(TEAM, 'overview', { departmentId: 'd-alpha' });
    expect(ok.filters).toEqual({ from: '2026-04', to: '2026-11', departmentId: 'd-alpha', q: null });
    expect(ok.options).toEqual({ departments: [{ id: 'd-alpha', name: 'Alpha' }], firstMonth: null, currentMonth: '2026-11', financialYearStart: '2026-04' });
  });

  it('people are read through the scope filter: the team only, no Testing department, no system accounts', async () => {
    const { service, prisma } = workdayService([]);
    const res = await service.view(TEAM, 'people', {});
    expect(res.data).toMatchObject({ view: 'people', rows: [] });
    const where = JSON.stringify(prisma.user.findMany.mock.calls[0][0]);
    expect(where).toContain('"isSystemAccount":false');
    expect(where).toContain('"notIn":["Testing"]');
    expect(where).toContain('"in":["a","b"]');
  });
});

describe('route guards', () => {
  it('both controllers require a signed-in user', () => {
    for (const ctl of [WorkAnalyticsController, TeamAnalyticsController]) {
      expect(Reflect.getMetadata(GUARDS_METADATA, ctl)).toEqual([JwtAuthGuard]);
    }
  });
});
