import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { HomeCarouselService } from '../../src/modules/platform/dashboard/home-carousel.service';

const prisma: any = {
  appSetting: { findUnique: jest.fn(), upsert: jest.fn() },
  dailyAttendance: { findMany: jest.fn() },
  department: { count: jest.fn() },
  ticket: { findMany: jest.fn() },
  user: { findMany: jest.fn() },
};
const access: any = {
  isAdmin: jest.fn((user) => user.role.name === 'ADMIN'),
  roleName: jest.fn((user) => user.role.name),
};
const ticketAccess: any = {
  visibleUserIdsForWorkload: jest.fn(),
  buildTicketWhereForUser: jest.fn(),
};
const tva: any = {
  now: () => new Date('2026-10-15T05:00:00Z'),
  companyToday: () => '2026-10-15',
  companyInstantAt: (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00.000Z`),
};
const notifications: any = { sendNotification: jest.fn() };
const make = () => new HomeCarouselService(prisma, access, ticketAccess, tva, notifications);
const employee = { id: 'u1', role: { name: 'EMPLOYEE' }, departmentId: 'd1' };
const admin = { id: 'admin', role: { name: 'ADMIN' }, departmentId: 'd2' };
const notice = (audience: string, targetIds: string[], priority = 'IMPORTANT') => ({
  id: `${audience}-${priority}`, title: 'Notice', body: 'Details', priority, audience, targetIds,
  startsAt: '2026-10-15T00:00:00Z', endsAt: '2026-10-16T00:00:00Z', active: true,
});

describe('HomeCarouselService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.appSetting.findUnique.mockResolvedValue({ value: [] });
    prisma.dailyAttendance.findMany.mockResolvedValue([]);
    prisma.ticket.findMany.mockResolvedValue([]);
    prisma.user.findMany.mockResolvedValue([]);
    prisma.appSetting.upsert.mockResolvedValue({});
    ticketAccess.visibleUserIdsForWorkload.mockResolvedValue(['u1']);
    ticketAccess.buildTicketWhereForUser.mockResolvedValue({ assignedToId: 'u1' });
  });

  it('returns only role and department targeted notices for the signed-in user', async () => {
    prisma.appSetting.findUnique.mockResolvedValue({ value: [
      notice('COMPANY', []), notice('ROLE', ['MANAGER']), notice('ROLE', ['EMPLOYEE']),
      notice('DEPARTMENT', ['d2']), notice('DEPARTMENT', ['d1'], 'CRITICAL'),
    ] });
    const result = await make().getCarousel(employee);
    expect(result.announcement?.audience).toBe('COMPANY');
    expect(result.criticalAnnouncements.map((item) => item.audience)).toEqual(['DEPARTMENT']);
    const spotlightQuery = prisma.dailyAttendance.findMany.mock.calls
      .find(([query]: any[]) => query.where.evaluationState === 'FINALIZED')?.[0];
    expect(spotlightQuery.where.user.id.in).toEqual(['u1']);
  });

  it('uses finalized scheduled days and excludes leave, off-days and unresolved evidence', async () => {
    prisma.dailyAttendance.findMany.mockResolvedValue([
      { userId: 'u1', user: { name: 'One' }, status: 'PRESENT', attendancePolicyId: 'p1', exceptionFlags: [] },
      { userId: 'u1', user: { name: 'One' }, status: 'LATE', attendancePolicyId: 'p1', exceptionFlags: [] },
      { userId: 'u1', user: { name: 'One' }, status: 'LEAVE', attendancePolicyId: 'p1', exceptionFlags: [] },
      { userId: 'u1', user: { name: 'One' }, status: 'PRESENT', attendancePolicyId: 'p1', exceptionFlags: ['GEO'] },
      { userId: 'u2', user: { name: 'Two' }, status: 'PRESENT', attendancePolicyId: 'p2', exceptionFlags: [] },
    ]);
    const result = await make().getCarousel(employee);
    expect(result.spotlight.leaders).toEqual([{ id: 'u1', name: 'One', onTime: 1, eligible: 2, rate: 50 }]);
    expect(prisma.dailyAttendance.findMany.mock.calls.some(([query]: any[]) => query.where.evaluationState === 'FINALIZED')).toBe(true);
  });

  it('returns company-wide weekly achievements and people reminders instead of raw ticket events', async () => {
    prisma.ticket.findMany.mockResolvedValue([
      { id: 't1', assignedToId: 'u1', assignedTo: { name: 'One' } },
      { id: 't2', assignedToId: 'u1', assignedTo: { name: 'One' } },
    ]);
    prisma.dailyAttendance.findMany.mockImplementation(({ where }: any) => where.evaluationState
      ? Promise.resolve([])
      : Promise.resolve([{ userId: 'u2', workedMinutes: 525, user: { name: 'Two' } }]));
    prisma.user.findMany.mockResolvedValue([
      { id: 'u3', name: 'Three', dateOfBirth: new Date('1994-10-15T00:00:00Z'), joiningDate: new Date('2021-10-15T00:00:00Z') },
    ]);

    const result = await make().getCarousel(employee);

    expect(result.recognition).toEqual([]);
    expect(result.companyUpdates).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'TICKET_LEADER', title: expect.stringContaining('One') }),
      expect.objectContaining({ kind: 'HOURS_LEADER', title: expect.stringContaining('Two') }),
      expect.objectContaining({ kind: 'BIRTHDAY', title: expect.stringContaining('Three') }),
      expect.objectContaining({ kind: 'WORK_ANNIVERSARY', title: expect.stringContaining('Three') }),
    ]));
    expect(result.companyUpdates.some((item) => item.title.includes('t1') || item.title.includes('t2'))).toBe(false);
  });

  it('allows only announcement-author roles and rejects malformed target and dates', async () => {
    await expect(make().publishAnnouncements(employee, [])).rejects.toBeInstanceOf(ForbiddenException);
    await expect(make().publishAnnouncements(admin, [{ ...notice('ROLE', ['UNKNOWN']), endsAt: '2026-10-11' }]))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.appSetting.upsert).not.toHaveBeenCalled();
  });

  it('publishes a manager announcement for exactly 24 hours and keeps it for history', async () => {
    const manager = { id: 'm1', name: 'Manager One', role: { name: 'MANAGER' }, departmentId: 'd1' };
    prisma.user.findMany.mockResolvedValue([{ id: 'u1' }]);
    const result = await make().createAnnouncement(manager, {
      title: 'Town hall', body: 'Please join the town hall.', priority: 'IMPORTANT', audience: 'COMPANY', targetIds: [],
    });
    expect(result.startsAt).toBe('2026-10-15T05:00:00.000Z');
    expect(result.endsAt).toBe('2026-10-16T05:00:00.000Z');
    expect(prisma.appSetting.upsert.mock.calls[0][0].create.value[0]).toMatchObject({ id: result.id, active: true });
    expect(notifications.sendNotification).toHaveBeenCalledWith('u1', 'announcement', expect.objectContaining({ entityId: result.id }));
  });
});
