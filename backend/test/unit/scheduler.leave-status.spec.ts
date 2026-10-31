import { ConfigService } from '@nestjs/config';
import { TVAService } from '../../src/common/services/tva.service';
import { SchedulerService } from '../../src/modules/platform/scheduler/scheduler.service';

// The leave form stores dates as UTC midnight (05:30 IST). The 00:01 IST job
// must still treat a leave starting today as covering today.

describe('SchedulerService.setLeaveStatuses', () => {
  const leaves = [
    { id: 'starts-today', userId: 'u1', status: 'APPROVED', startDate: new Date('2026-11-03T00:00:00.000Z'), endDate: new Date('2026-11-03T00:00:00.000Z') },
    { id: 'ended-yesterday', userId: 'u2', status: 'APPROVED', startDate: new Date('2026-11-02T00:00:00.000Z'), endDate: new Date('2026-11-02T00:00:00.000Z') },
    { id: 'starts-tomorrow', userId: 'u3', status: 'APPROVED', startDate: new Date('2026-11-04T00:00:00.000Z'), endDate: new Date('2026-11-05T00:00:00.000Z') },
  ];

  function rig() {
    const prisma: any = {
      // Applies the query's date window to the fixtures, so the test checks
      // which leaves match rather than the exact shape of the query.
      leaveRequest: {
        findMany: jest.fn(async ({ where }: any) => leaves.filter((l) =>
          l.status === where.status
          && l.startDate <= where.startDate.lte
          && l.endDate >= where.endDate.gte)),
      },
      workSession: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const attendanceAuthority: any = {
      createWorkSession: jest.fn().mockResolvedValue({}),
      updateWorkSession: jest.fn().mockResolvedValue({}),
      setUserStatus: jest.fn().mockResolvedValue({}),
      updateManyUserStatus: jest.fn().mockResolvedValue({}),
    };
    const tva = new TVAService({ get: () => undefined } as unknown as ConfigService);
    // 00:01 IST on 3 Nov 2026.
    jest.spyOn(tva, 'now').mockReturnValue(new Date('2026-11-02T18:31:00.000Z'));
    const scheduler = new SchedulerService(
      prisma, {} as any, {} as any, {} as any, {} as any, tva, attendanceAuthority, {} as any,
    );
    return { scheduler, attendanceAuthority };
  }

  it('marks a leave that starts today, and only leaves covering today', async () => {
    const { scheduler, attendanceAuthority } = rig();

    await scheduler.setLeaveStatuses();

    expect(attendanceAuthority.setUserStatus).toHaveBeenCalledTimes(1);
    expect(attendanceAuthority.setUserStatus).toHaveBeenCalledWith('u1', 'ON_LEAVE');
    expect(attendanceAuthority.createWorkSession).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'u1',
      date: new Date('2026-11-03T00:00:00.000Z'),
      status: 'ON_LEAVE',
      leaveId: 'starts-today',
    }));
  });
});
