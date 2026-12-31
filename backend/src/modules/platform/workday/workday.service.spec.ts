import { WorkdayService } from './workday.service';

describe('Workday team hierarchy visibility', () => {
  it('lists active team members even when the team lead has no work session', async () => {
    const prisma = {
      team: {
        findMany: jest.fn().mockResolvedValue([
          { members: [{ userId: 'employee-1' }, { userId: 'employee-2' }] },
        ]),
      },
      appSetting: { findUnique: jest.fn().mockResolvedValue(null) },
      user: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const tva = {
      companyDateOnly: jest.fn().mockReturnValue(new Date('2026-10-28T00:00:00.000Z')),
      now: jest.fn().mockReturnValue(new Date('2026-10-28T09:00:00.000Z')),
    };
    const service = new WorkdayService(
      prisma as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      tva as any,
      undefined,
    );

    await expect(service.getTeam({
      id: 'lead-1',
      role: { name: 'TEAM_LEAD' },
      departmentId: 'department-1',
    })).resolves.toEqual([]);

    expect(prisma.team.findMany).toHaveBeenCalledWith({
      where: { teamLeadId: 'lead-1', isActive: true },
      select: { members: { select: { userId: true } } },
    });
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        isActive: true,
        isSystemAccount: false,
        id: { in: ['employee-1', 'employee-2'] },
        // Downstream Team Leads stay visible; the member list bounds who.
        role: { name: { in: ['TEAM_LEAD', 'EMPLOYEE', 'INTERN'] } },
      }),
    }));
  });
});

describe('WorkdayService.startBreak: what an "Other" break is for', () => {
  const noteOf = async (dto: any) => {
    const create = jest.fn().mockRejectedValue(new Error('stop here'));
    const service: any = Object.create(WorkdayService.prototype);
    Object.assign(service, {
      tva: { now: () => new Date('2026-12-28T06:00:00Z') }, getTodayDate: () => new Date('2026-12-28'), isOpenSession: () => true, lockSessionStillIn: async () => undefined,
      prisma: { workSession: { findFirst: async () => ({ id: 's-1', status: 'WORKING', breakLogs: [] }) }, $transaction: (run: any) => run({ breakLog: { create } }) },
    });
    await expect(service.startBreak('u-1', dto)).rejects.toThrow('stop here');
    return create.mock.calls[0][0].data.note;
  };

  it('is saved with the break; other break types keep none', async () => {
    expect(await noteOf({ breakType: 'OTHER', note: ' Bank work ' })).toBe('Bank work');
    expect(await noteOf({ breakType: 'OTHER' })).toBeNull();
    expect(await noteOf({ breakType: 'TEA', note: 'x' })).toBeNull();
  });
});
