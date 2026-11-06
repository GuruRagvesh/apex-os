import { ForbiddenException } from '@nestjs/common';
import { assertSuperAdminBoundary } from '../../src/common/services/super-admin-boundary';
import { UsersService } from '../../src/modules/core/users/users.service';

// Only a Super Admin may grant the Super Admin role or change a Super Admin
// account. An ADMIN must not be able to promote anyone (themselves included)
// or reset the Super Admin's password.

const ROLE_NAMES: Record<string, string> = { 'role-sa': 'SUPER_ADMIN', 'role-admin': 'ADMIN', 'role-emp': 'EMPLOYEE' };
const USER_ROLES: Record<string, string> = { sa: 'SUPER_ADMIN', admin: 'ADMIN', emp: 'EMPLOYEE' };

function db() {
  return {
    role: { findUnique: jest.fn(async ({ where }: any) => (ROLE_NAMES[where.id] ? { name: ROLE_NAMES[where.id] } : null)) },
    user: {
      findUnique: jest.fn(async ({ where }: any) => (USER_ROLES[where.id] ? { role: { name: USER_ROLES[where.id] }, isSystemAccount: false } : null)),
      update: jest.fn(async () => ({})),
    },
  };
}

describe('assertSuperAdminBoundary', () => {
  it('stops an Admin granting the Super Admin role, including to themselves', async () => {
    await expect(assertSuperAdminBoundary(db(), 'admin', { grantRoleId: 'role-sa', targetUserId: 'admin' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(assertSuperAdminBoundary(db(), 'admin', { grantRoleId: 'role-sa', targetUserId: 'emp' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('stops an Admin changing a Super Admin account', async () => {
    await expect(assertSuperAdminBoundary(db(), 'admin', { targetUserId: 'sa' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(assertSuperAdminBoundary(db(), { id: 'admin', role: { name: 'ADMIN' } }, { targetUserId: 'sa' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses when the actor is unknown', async () => {
    await expect(assertSuperAdminBoundary(db(), undefined, { grantRoleId: 'role-sa' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets a Super Admin do both, and an Admin manage everyone else', async () => {
    await expect(assertSuperAdminBoundary(db(), 'sa', { grantRoleId: 'role-sa', targetUserId: 'emp' })).resolves.toBeUndefined();
    await expect(assertSuperAdminBoundary(db(), 'admin', { grantRoleId: 'role-emp', targetUserId: 'emp' })).resolves.toBeUndefined();
    await expect(assertSuperAdminBoundary(db(), 'admin', { targetUserId: 'emp' })).resolves.toBeUndefined();
  });
});

describe('UsersService routes use the boundary', () => {
  const service = (prisma: any) => new UsersService(prisma, {} as any, { log: jest.fn(async () => undefined) } as any, {} as any, {} as any);

  it('an Admin cannot reset the Super Admin password', async () => {
    const prisma = db();
    await expect(service(prisma).resetPassword('sa', 'a-long-new-password', 'admin')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('a password reset must be 8-128 characters', async () => {
    await expect(service(db()).resetPassword('emp', 'x', 'admin')).rejects.toThrow('Password must be between 8 and 128 characters');
  });

  it('an Admin cannot promote themselves through the edit route', async () => {
    const prisma = db();
    await expect(service(prisma).update('admin', { roleId: 'role-sa' }, 'admin')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
});
