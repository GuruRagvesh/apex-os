import { ForbiddenException } from '@nestjs/common';
import { TeamInsightsService } from '../../src/modules/platform/dashboard/team-insights.service';

/**
 * Home calendar: a leader opening a team member's day sees that person's punch
 * photos, within the same scope as the calendar itself, and nobody else's.
 */
const tva: any = { companyDateOnly: jest.fn((d: Date) => d), companyToday: jest.fn(() => '2026-12-18') };
const access: any = { roleName: jest.fn((user: any) => user.role.name) };
const timing: any = {};

function setup(scopeUserIds: string[], rows: any[]) {
  const prisma: any = {
    attendancePunchEvidence: { findMany: jest.fn(async () => rows) },
  };
  const hierarchyScope: any = { visibleUserIds: jest.fn(async () => ({ role: 'MANAGER', departmentId: null, userIds: scopeUserIds })) };
  const storage: any = {
    signedUrl: jest.fn((key: string) => {
      if (key.startsWith('cloudinary:')) throw new Error('not configured');
      return `https://signed.example/${key}`;
    }),
  };
  const service = new TeamInsightsService(prisma, access, timing, tva, undefined, undefined, undefined, hierarchyScope, storage);
  return { service, prisma, storage };
}

const manager = { id: 'mgr', role: { name: 'MANAGER' } };
const at = (iso: string) => new Date(iso);

describe('TeamInsightsService.personPunchPhotos', () => {
  it('returns the first punch-in and last punch-out photo of a team member', async () => {
    const { service, prisma } = setup(['emp'], [
      { id: 'a', type: 'PUNCH_IN', serverOccurredAt: at('2026-12-17T04:30:00Z'), photoObjectKey: 'local-private:in1', photoAsset: { capturedAsShown: false } },
      { id: 'b', type: 'PUNCH_OUT', serverOccurredAt: at('2026-12-17T08:00:00Z'), photoObjectKey: 'local-private:out1' },
      { id: 'c', type: 'PUNCH_IN', serverOccurredAt: at('2026-12-17T09:00:00Z'), photoObjectKey: 'local-private:in2' },
      { id: 'd', type: 'PUNCH_OUT', serverOccurredAt: at('2026-12-17T13:30:00Z'), photoObjectKey: 'local-private:out2', photoAsset: { capturedAsShown: true } },
    ]);
    const result = await service.personPunchPhotos(manager, 'emp', '2026-12-17');
    expect(prisma.attendancePunchEvidence.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ userId: 'emp' }) }));
    expect(result.punchIn).toEqual({ at: at('2026-12-17T04:30:00Z'), photo: 'AVAILABLE', url: 'https://signed.example/local-private:in1', mirror: true });
    expect(result.punchOut).toEqual({ at: at('2026-12-17T13:30:00Z'), photo: 'AVAILABLE', url: 'https://signed.example/local-private:out2', mirror: false });
  });

  it('flips photos saved before captures were stored as shown; never newer ones (owner, 18 Dec 2026)', async () => {
    // The punch-in above (capturedAsShown false) came back mirror: true and the punch-out (true) mirror: false.
    const { service, prisma } = setup(['emp'], []);
    await service.personPunchPhotos(manager, 'emp', '2026-12-17');
    expect(prisma.attendancePunchEvidence.findMany.mock.calls[0][0].select.photoAsset).toEqual({ select: { capturedAsShown: true, displayObjectKey: true } });
  });

  it('refuses a person outside the leader\'s scope and reads nothing', async () => {
    const { service, prisma } = setup(['emp'], []);
    await expect(service.personPunchPhotos(manager, 'someone-else', '2026-12-17')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.attendancePunchEvidence.findMany).not.toHaveBeenCalled();
  });

  it('refuses employees, who have no team view', async () => {
    const { service } = setup(['emp'], []);
    await expect(service.personPunchPhotos({ id: 'x', role: { name: 'EMPLOYEE' } }, 'emp', '2026-12-17')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('says when no photo was taken, or when the store cannot be reached', async () => {
    const { service } = setup(['emp'], [
      { id: 'a', type: 'PUNCH_IN', serverOccurredAt: at('2026-12-17T04:30:00Z'), photoObjectKey: null },
      { id: 'b', type: 'PUNCH_OUT', serverOccurredAt: at('2026-12-17T13:30:00Z'), photoObjectKey: 'cloudinary:authenticated:image:x:jpg' },
    ]);
    const result = await service.personPunchPhotos(manager, 'emp', '2026-12-17');
    expect(result.punchIn).toMatchObject({ photo: 'NONE', url: null });
    expect(result.punchOut).toMatchObject({ photo: 'UNAVAILABLE', url: null });
  });

  it('returns null for a punch that did not happen', async () => {
    const { service } = setup(['emp'], [
      { id: 'a', type: 'PUNCH_IN', serverOccurredAt: at('2026-12-17T04:30:00Z'), photoObjectKey: null },
    ]);
    const result = await service.personPunchPhotos(manager, 'emp', '2026-12-17');
    expect(result.punchOut).toBeNull();
  });

  it('rejects a malformed date', async () => {
    const { service } = setup(['emp'], []);
    await expect(service.personPunchPhotos(manager, 'emp', '17-12-2026')).rejects.toThrow('yyyy-MM-dd');
  });
});
