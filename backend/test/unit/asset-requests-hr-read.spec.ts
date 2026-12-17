import { AssetRegistryController } from '../../src/modules/operations/assets/asset-registry.controller';

/**
 * Inventory → Requests for HR (owner, 2026-11-26): HR can read the list (and open the
 * ticket to decide); legacy Approve / Reject stay on the admin-only /assets routes.
 */
describe('asset requests for HR', () => {
  it('checks HR / admin access, then returns the requests section', async () => {
    const assets: any = {
      assertCanRegister: jest.fn(async (user: any) => ({ ...user, name: 'Shubham' })),
      overview: jest.fn(async () => ({ requests: [{ id: 'r-1' }] })),
    };
    const controller = new AssetRegistryController(assets, {} as any, {} as any);
    await expect(controller.requests({ id: 'hr-1' })).resolves.toEqual({ requests: [{ id: 'r-1' }] });
    expect(assets.assertCanRegister).toHaveBeenCalledWith({ id: 'hr-1' }, 'view asset requests');
    expect(assets.overview).toHaveBeenCalledWith('requests', { id: 'hr-1', name: 'Shubham' });
  });

  it('refuses someone who is neither HR nor an admin', async () => {
    const assets: any = {
      assertCanRegister: jest.fn(async () => { throw new Error('Only HR and admins can view asset requests.'); }),
      overview: jest.fn(),
    };
    const controller = new AssetRegistryController(assets, {} as any, {} as any);
    await expect(controller.requests({ id: 'emp-1' })).rejects.toThrow('Only HR and admins');
    expect(assets.overview).not.toHaveBeenCalled();
  });
});
