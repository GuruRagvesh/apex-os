import { SettingsController } from '../../src/modules/platform/settings/settings.controller';

describe('policy-center authenticated identity', () => {
  it('scopes policy acknowledgements to the user ID returned by the JWT guard', async () => {
    const policyCenter = { getForUser: jest.fn(), acknowledge: jest.fn() };
    const controller = new SettingsController({} as any, {} as any, policyCenter as any);
    const request = { user: { id: 'employee-1', role: { name: 'EMPLOYEE' } } };

    await controller.getPolicyCenter(request);
    await controller.acknowledgePolicy(request, { version: 2 }, 'policy-01-01');

    expect(policyCenter.getForUser).toHaveBeenCalledWith('employee-1');
    expect(policyCenter.acknowledge).toHaveBeenCalledWith('employee-1', 'policy-01-01', 2);
  });
});
