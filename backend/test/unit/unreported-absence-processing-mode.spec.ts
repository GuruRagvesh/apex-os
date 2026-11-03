import { UnreportedAbsenceService } from '../../src/modules/platform/attendance/absence/unreported-absence.service';

// The daily three-day LWP run writes official attendance, so it must follow the
// same processing-mode gate as the 02:00 finalize: OFFICIAL only.
describe('UnreportedAbsenceService.runDaily processing-mode gate', () => {
  const build = (mode: string) => {
    const prisma = { user: { findMany: jest.fn().mockResolvedValue([{ id: 'u1' }, { id: 'u2' }]) } };
    const processing = { mode: jest.fn().mockResolvedValue({ mode }) };
    const service = new UnreportedAbsenceService(prisma as any, {} as any, {} as any, {} as any, {} as any, {} as any, processing as any);
    const apply = jest.spyOn(service, 'applyForUser').mockResolvedValue({
      userId: 'x', applied: ['2026-10-01'], skippedSettled: [], alreadyDecided: 0, calendarUnresolved: false,
    });
    return { service, prisma, apply };
  };

  it.each(['DISABLED', 'SHADOW', 'CONFIGURATION_ERROR'])('writes nothing in %s mode', async (mode) => {
    const { service, prisma, apply } = build(mode);
    await expect(service.runDaily()).resolves.toEqual({ users: 0, applied: 0, skipped: mode });
    expect(prisma.user.findMany).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });

  it('decides every active employee in OFFICIAL mode', async () => {
    const { service, apply } = build('OFFICIAL');
    await expect(service.runDaily()).resolves.toEqual({ users: 2, applied: 2 });
    expect(apply).toHaveBeenCalledTimes(2);
  });
});
