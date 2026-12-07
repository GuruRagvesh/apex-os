/**
 * Staging (512 MB) ran out of memory repeatedly from 25 Nov 2026. Profile
 * photos are stored inline in User.photoUrl as base64 data URIs, and several
 * hot paths loaded the whole user row on every call:
 *   - the JWT strategy (every authenticated request),
 *   - AccessPolicyService.hydrateUser,
 *   - the socket gateway's ticket audience (every connected user, per event),
 *   - the dashboard workload list (up to 100 users),
 *   - three scheduler jobs,
 *   - the monthly attendance report as HR Attendance analytics builds it
 *     (once per month in range, up to 12, photos never used).
 * These tests pin that none of those queries reads photoUrl or the password hash.
 */
import 'reflect-metadata';
import { Prisma } from '@prisma/client';
import { USER_ROW_EXCLUDED, USER_ROW_SELECT, USER_ROW_WITH_ROLE_AND_DEPARTMENT } from '../../src/common/prisma/user-row-select';
import { JwtStrategy } from '../../src/modules/core/auth/strategies/jwt.strategy';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { EventsGateway } from '../../src/modules/platform/gateway/events.gateway';
import { DashboardService } from '../../src/modules/platform/dashboard/dashboard.service';
import {
  MonthlyAttendanceReportService,
  reportUserSelect,
} from '../../src/modules/platform/attendance/console/export/monthly-attendance-report.service';
import { SchedulerService } from '../../src/modules/platform/scheduler/scheduler.service';

const noPhotoOrPassword = (select: any) => {
  expect(select).toBeDefined();
  expect(select).not.toHaveProperty('photoUrl');
  expect(select).not.toHaveProperty('password');
};

describe('USER_ROW_SELECT', () => {
  it('is every User column except the photo and the password hash', () => {
    const expected = Object.values(Prisma.UserScalarFieldEnum).filter((c) => !(USER_ROW_EXCLUDED as readonly string[]).includes(c));
    expect(Object.keys(USER_ROW_SELECT).sort()).toEqual([...expected].sort());
    noPhotoOrPassword(USER_ROW_SELECT);
  });

  it('adds role and department for guards', () => {
    expect(USER_ROW_WITH_ROLE_AND_DEPARTMENT).toMatchObject({ role: true, department: true });
    expect(USER_ROW_WITH_ROLE_AND_DEPARTMENT).not.toHaveProperty('include');
  });
});

describe('JwtStrategy.validate', () => {
  it('loads the user without the photo or password hash, and still returns the guard fields', async () => {
    const row = { id: 'u1', email: 'p@integration.invalid', isActive: true, isSystemAccount: false, accessEndsAt: null, sessionsRevokedAt: null, role: { name: 'EMPLOYEE' }, department: null };
    const prisma: any = { user: { findUnique: jest.fn().mockResolvedValue(row) }, appSetting: { findUnique: jest.fn() } };
    const strategy = new JwtStrategy({ get: () => 'test-only-secret' } as any, prisma);
    const out: any = await strategy.validate({ headers: {} }, { sub: 'u1', email: row.email, iat: 1 });
    const args = prisma.user.findUnique.mock.calls[0][0];
    expect(args.include).toBeUndefined();
    noPhotoOrPassword(args.select);
    expect(args.select).toMatchObject({ role: true, department: true, isHR: true, departmentId: true });
    expect(out).toMatchObject({ id: 'u1', role: { name: 'EMPLOYEE' }, viewDepartmentId: null });
  });
});

describe('AccessPolicyService.hydrateUser', () => {
  it('loads the user without the photo or password hash', async () => {
    const prisma: any = { user: { findUnique: jest.fn().mockResolvedValue({ id: 'u1' }) } };
    const policy = new AccessPolicyService(prisma);
    await policy.hydrateUser('u1');
    const args = prisma.user.findUnique.mock.calls[0][0];
    expect(args.include).toBeUndefined();
    noPhotoOrPassword(args.select);
    expect(args.select).toMatchObject({ role: true, department: true });
  });
});

describe('EventsGateway ticket audience', () => {
  it('loads connected users without the photo or password hash', async () => {
    const prisma: any = { user: { findMany: jest.fn().mockResolvedValue([{ id: 'u1' }]) } };
    const ticketAccess: any = { canViewTicket: jest.fn().mockResolvedValue(true) };
    const gateway = new EventsGateway({} as any, {} as any, prisma, ticketAccess);
    (gateway as any).server = { sockets: { sockets: new Map([['s1', { data: { userId: 'u1' } }]]) } };
    const audience = await (gateway as any).ticketAudience('t1');
    expect(audience).toEqual(['u1']);
    const args = prisma.user.findMany.mock.calls[0][0];
    expect(args.include).toBeUndefined();
    noPhotoOrPassword(args.select);
    expect(args.select).toMatchObject({ role: true, department: true });
  });
});

describe('DashboardService.getWorkloadByUser', () => {
  it('reads only the columns the workload rows return', async () => {
    const prisma: any = {
      user: { findMany: jest.fn().mockResolvedValue([{ id: 'u1', name: 'Test Person', role: { name: 'EMPLOYEE' }, department: { name: 'Ops' } }]) },
      ticket: { findMany: jest.fn().mockResolvedValue([{ assignedToId: 'u1', status: 'IN_PROGRESS', priority: 'URGENT' }]) },
    };
    const ticketAccess: any = { visibleUserIdsForWorkload: jest.fn().mockResolvedValue(null), buildTicketWhereForUser: jest.fn().mockResolvedValue({}) };
    const service = new DashboardService(prisma, ticketAccess, {} as any, {} as any, {} as any, {} as any, {} as any);
    const rows = await service.getWorkloadByUser({ id: 'admin' });
    const args = prisma.user.findMany.mock.calls[0][0];
    expect(args.include).toBeUndefined();
    expect(args.select).toEqual({ id: true, name: true, role: { select: { name: true } }, department: { select: { name: true } } });
    expect(rows).toEqual([{ id: 'u1', name: 'Test Person', role: 'EMPLOYEE', department: 'Ops', totalAssigned: 1, urgent: 1, high: 0, inProgress: 1 }]);
  });
});

describe('Monthly attendance report people', () => {
  it('selects the photo only when the report is shown with photos', () => {
    expect(reportUserSelect(true)).toHaveProperty('photoUrl', true);
    noPhotoOrPassword(reportUserSelect(false));
    expect(reportUserSelect(false)).toMatchObject({ id: true, name: true, avatar: true, department: { select: { name: true } } });
  });

  it('HR Attendance analytics builds its per-month reports without photos', async () => {
    const service = new MonthlyAttendanceReportService({} as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    jest.spyOn(service, 'resolveMonth').mockReturnValue('2026-11');
    const gather = jest.spyOn(service as any, 'gather').mockResolvedValue({ report: { dailyRows: [] } });
    await service.buildForPopulation('2026-11', ['u1'], 'COMPANY');
    expect(gather).toHaveBeenCalledWith('2026-11', { userIds: ['u1'], isHr: true, eligible: true }, {}, { photos: false });
  });
});

describe('SchedulerService jobs that walk users', () => {
  const tvaAt = (hhmm: string) => ({
    now: () => new Date(`2026-12-07T${hhmm}:00.000Z`),
    companyTimezone: () => 'UTC',
    companyDateOnly: () => new Date('2026-12-07T00:00:00.000Z'),
  });
  const make = (prisma: any, tva: any) => {
    const service = Object.create(SchedulerService.prototype);
    Object.assign(service, {
      prisma, tva,
      settingsService: { getWorkdayPolicy: jest.fn().mockResolvedValue({ autoClose: true }) },
      notificationEventService: { sendNotification: jest.fn() },
      logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
    });
    return service;
  };

  it('auto-close reads open sessions without the user photo or password hash', async () => {
    const prisma: any = { workSession: { findMany: jest.fn().mockResolvedValue([]) } };
    await make(prisma, tvaAt('12:00')).autoCloseMidnightSessions();
    const args = prisma.workSession.findMany.mock.calls[0][0];
    const user = args.include.user;
    expect(user.include).toBeUndefined();
    noPhotoOrPassword(user.select);
    expect(user.select).toMatchObject({ role: true });
  });

  it.each([
    ['workdayEndReminder', '19:00'],
    ['autoLogoutInactive', '12:00'],
  ])('%s reads users without the photo or password hash', async (method, at) => {
    const prisma: any = { user: { findMany: jest.fn().mockResolvedValue([]) } };
    const service = make(prisma, tvaAt(at));
    if (typeof service[method] !== 'function') throw new Error(`SchedulerService.${method} not found`);
    await service[method]();
    expect(prisma.user.findMany).toHaveBeenCalled();
    noPhotoOrPassword(prisma.user.findMany.mock.calls[0][0].select);
  });
});
