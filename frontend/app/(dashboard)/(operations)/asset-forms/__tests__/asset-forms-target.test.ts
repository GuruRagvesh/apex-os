jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn() }, unwrap: (p: unknown) => p }));
import type { HrAccess } from '@/components/hr-management/hr-api';
import { assetFormsTarget } from '../asset-forms-target';

const ALL_ON: HrAccess = { visible: true, scope: 'COMPANY', tabs: { people: true, attendance: true, assets: true }, selfService: { myAssets: true }, retireOldPages: true, retireInventory: true };
const MAIN_ONLY: HrAccess = { ...ALL_ON, tabs: { people: true, attendance: true, assets: false }, retireInventory: false };
const OFF: HrAccess = { visible: false, scope: 'NONE', tabs: { people: false, attendance: false, assets: false }, selfService: { myAssets: false }, retireOldPages: false, retireInventory: false };

describe('the old /asset-forms address', () => {
  it.each(['EMPLOYEE', 'INTERN', 'TEAM_LEAD', 'MANAGER'])('%s goes to their own requests, or Tickets while Request to HR is off', (role) => {
    expect(assetFormsTarget(role, false, ALL_ON)).toBe('/my-assets?tab=requests');
    expect(assetFormsTarget(role, false, OFF)).toBe('/tickets');
    expect(assetFormsTarget(role, false, undefined)).toBe('/tickets');
  });
  it.each([['ADMIN', false], ['SUPER_ADMIN', false], ['EMPLOYEE', true]])('%s (HR flag %s) goes to the record of every form', (role, isHR) => {
    expect(assetFormsTarget(role, isHR, ALL_ON)).toBe('/analytics/hr/assets#requests');
    expect(assetFormsTarget(role, isHR, MAIN_ONLY)).toBe('/my-assets?tab=requests');
    expect(assetFormsTarget(role, isHR, OFF)).toBe('/tickets');
  });
});
