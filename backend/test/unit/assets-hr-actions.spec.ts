/**
 * Owner's decision (5 Dec 2026, Assets proposal question 7): HR-flag users, not
 * only admins, may see the stock and issue, return and repair. Everyone else is
 * refused. Rentals, Mobile & SIM and the activity log stay admin-only.
 */
import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AssetsController } from '../../src/modules/operations/assets/assets.controller';
import { RolesGuard } from '../../src/shared/guards/roles.guard';

const person = (role: string, isHR = false) => ({ id: `${role}-${isHR}`, name: 'Test Person', isActive: true, isHR, role: { name: role } });
const ADMIN = person('ADMIN');
const HR = person('EMPLOYEE', true);
const EMPLOYEE = person('EMPLOYEE');
const MANAGER = person('MANAGER');

function controller() {
  const assets: any = {
    assertCanRegister: jest.fn(async (u: any, doing: string) => {
      if (!(u.isHR || ['ADMIN', 'SUPER_ADMIN'].includes(u.role.name))) throw new ForbiddenException(`Only HR and admins can ${doing}.`);
      return { ...u };
    }),
    overview: jest.fn(async () => ({ ok: true })),
    createAllocation: jest.fn(async () => ({ id: 'a1' })),
    returnAllocation: jest.fn(async () => ({ id: 'a1' })),
    createRepair: jest.fn(async () => ({ id: 'r1' })),
    updateRepair: jest.fn(async () => ({ id: 'r1' })),
  };
  return { c: new AssetsController(assets, {} as any, {} as any), assets };
}

const guardAllows = (method: keyof AssetsController, user: any) => {
  const ctx: any = { getHandler: () => (AssetsController.prototype as any)[method], getClass: () => AssetsController, switchToHttp: () => ({ getRequest: () => ({ user }) }) };
  return new RolesGuard(new Reflector()).canActivate(ctx);
};

describe('Inventory actions for HR (question 7)', () => {
  it('the role guard lets every signed-in role reach these handlers; the HR-or-admin check decides', () => {
    for (const m of ['overview', 'allocate', 'returnAsset', 'createRepair', 'updateRepair'] as const) {
      for (const u of [ADMIN, HR, EMPLOYEE, MANAGER]) expect(guardAllows(m, u)).toBe(true);
    }
  });

  it('other Inventory handlers stay admin-only at the guard', () => {
    for (const m of ['updateRental', 'updateMobile', 'createRecharge', 'updateRequest'] as const) {
      expect(guardAllows(m, HR)).toBe(false);
      expect(guardAllows(m, ADMIN)).toBe(true);
    }
  });

  it('HR may issue, return and repair; each call goes to the audited service as the checked actor', async () => {
    const { c, assets } = controller();
    await c.allocate(HR, { assetId: 'x' });
    await c.returnAsset(HR, 'a1', {});
    await c.createRepair(HR, {});
    await c.updateRepair(HR, 'r1', {});
    expect(assets.createAllocation).toHaveBeenCalledWith(expect.objectContaining({ id: HR.id }), { assetId: 'x' });
    expect(assets.returnAllocation).toHaveBeenCalled();
    expect(assets.createRepair).toHaveBeenCalled();
    expect(assets.updateRepair).toHaveBeenCalled();
  });

  it('employees and managers without the HR flag get 403', async () => {
    const { c, assets } = controller();
    for (const u of [EMPLOYEE, MANAGER]) {
      await expect(c.allocate(u, {})).rejects.toBeInstanceOf(ForbiddenException);
      await expect(c.returnAsset(u, 'a1', {})).rejects.toBeInstanceOf(ForbiddenException);
      await expect(c.createRepair(u, {})).rejects.toBeInstanceOf(ForbiddenException);
      await expect(c.overview(u, 'registry')).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(assets.createAllocation).not.toHaveBeenCalled();
  });

  it('HR sees the stock sections only; rentals, Mobile & SIM and activity stay admin-only', async () => {
    const { c } = controller();
    for (const s of [undefined, 'registry', 'allocations', 'allocation-history', 'repairs', 'requests']) await expect(c.overview(HR, s)).resolves.toEqual({ ok: true });
    for (const s of ['rentals', 'mobile', 'activity']) {
      await expect(c.overview(HR, s)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(c.overview(ADMIN, s)).resolves.toEqual({ ok: true });
    }
  });
});
