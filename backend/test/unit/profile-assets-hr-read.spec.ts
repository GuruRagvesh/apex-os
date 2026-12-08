import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AssetsService } from '../../src/modules/operations/assets/assets.service';
import { AssetTicketsService } from '../../src/modules/operations/assets/asset-tickets.service';
import { UsersService } from '../../src/modules/core/users/users.service';

/**
 * Profile → Assets tab (decision 9, 27 Nov): HR (the isHR flag, read from the
 * database) may read a person's assigned assets, past assets and asset requests.
 * Admin and Super Admin keep access; the person sees their own; nobody else.
 */
describe('profile assets: who may read a person\'s assets', () => {
  const build = (dbUser: any) => {
    const prisma: any = {
      user: {
        findUnique: jest.fn(async ({ where }: any) => (where.id === 'target' ? { id: 'target', employeeId: null, name: 'Asha Rao', email: 'a@x.test' } : dbUser)),
        findMany: jest.fn(async () => []),
      },
      assetAllocation: { findMany: jest.fn(async () => []) },
      assetRequest: { findMany: jest.fn(async () => []) },
    };
    return { prisma, assets: new AssetsService(prisma, {} as any) }; // the company-date service (#288) is not used by these reads
  };

  it('lets HR (isHR flag on a non-admin role) read allocations and history', async () => {
    const { assets } = build({ isActive: true, isHR: true });
    const hr = { id: 'hr-1', role: { name: 'EMPLOYEE' } };
    await expect(assets.listUserAllocations(hr, 'target')).resolves.toEqual([]);
    await expect(assets.listUserAssetHistory(hr, 'target')).resolves.toEqual([]);
  });

  it('keeps Admin and Super Admin without a database lookup, and the person on their own profile', async () => {
    const { assets, prisma } = build(null);
    await expect(assets.assertCanReadPersonAssets({ id: 'sa', role: { name: 'SUPER_ADMIN' } }, 'target', 'no')).resolves.toBeUndefined();
    await expect(assets.assertCanReadPersonAssets({ id: 'ad', role: 'ADMIN' }, 'target', 'no')).resolves.toBeUndefined();
    await expect(assets.assertCanReadPersonAssets({ id: 'target', role: { name: 'EMPLOYEE' } }, 'target', 'no')).resolves.toBeUndefined();
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('refuses a colleague without HR, and an inactive HR account', async () => {
    const plain = build({ isActive: true, isHR: false }).assets;
    await expect(plain.listUserAllocations({ id: 'emp-2', role: { name: 'MANAGER' } }, 'target')).rejects.toBeInstanceOf(ForbiddenException);
    const inactive = build({ isActive: false, isHR: true }).assets;
    await expect(inactive.listUserAssetHistory({ id: 'hr-2', role: { name: 'EMPLOYEE' } }, 'target')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets HR read the person\'s asset requests (Requested assets)', async () => {
    const { prisma, assets } = build({ isActive: true, isHR: true });
    const service = new AssetTicketsService(prisma, {} as any, assets, {} as any, {} as any);
    await expect(service.forUser({ id: 'hr-1', role: { name: 'EMPLOYEE' } }, 'target')).resolves.toEqual([]);
    const refused = new AssetTicketsService(prisma, {} as any, build({ isActive: true, isHR: false }).assets, {} as any, {} as any);
    await expect(refused.forUser({ id: 'emp-2', role: { name: 'EMPLOYEE' } }, 'target')).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('admin password reset', () => {
  const build = () => {
    const prisma: any = { user: { findUnique: jest.fn(async () => ({ isSystemAccount: false })), update: jest.fn(async () => ({})) }, userInvitation: { updateMany: jest.fn(async () => ({ count: 0 })) } };
    prisma.$transaction = jest.fn(async (fn: any) => fn(prisma)); // the reset is saved in one transaction
    return { prisma, service: new UsersService(prisma, {} as any, {} as any, {} as any, {} as any) };
  };

  it('refuses a password outside 8–128 characters before touching the account', async () => {
    const { prisma, service } = build();
    await expect(service.resetPassword('u1', 'short')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.resetPassword('u1', undefined as any)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.resetPassword('u1', 'x'.repeat(129))).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('saves the new password and ends earlier sessions', async () => {
    const { prisma, service } = build();
    await expect(service.resetPassword('u1', 'a-good-password')).resolves.toEqual({ message: 'Password reset successfully' });
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'u1' },
      data: expect.objectContaining({ sessionsRevokedAt: expect.any(Date) }),
    }));
  });
});
