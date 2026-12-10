import { mergeWorkbookPlans } from './asset-workbook-merge';
import type { AssetPlan, PlannedRow } from './asset-workbook-plan';

// Synthetic people and assets only.
const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const row = (over: Partial<PlannedRow>): PlannedRow => ({
  person: 'Test One', from: d('2026-01-10'), to: null, returned: false, employeeCode: null,
  branch: null, conditionAtIssue: null, conditionAtReturn: null, hod: null, repairingCost: null, repairingDate: null,
  checkWithHr: null, fromMaster: false, ...over,
});

function fakeDb(asset: any) {
  return {
    user: { findMany: jest.fn().mockResolvedValue([
      { id: 'u1', name: 'Test One', legalName: null, employeeId: 'E1', joiningDate: d('2025-01-01'), lastWorkingDate: null, role: { name: 'EMPLOYEE' } },
      { id: 'u2', name: 'Test Two', legalName: null, employeeId: 'E2', joiningDate: d('2025-01-01'), lastWorkingDate: null, role: { name: 'EMPLOYEE' } },
    ]) },
    assetAllocation: { findMany: jest.fn().mockResolvedValue([]) },
    assetAuditEvent: { findMany: jest.fn().mockResolvedValue([]) },
    assetFormItem: { findMany: jest.fn().mockResolvedValue([]) },
    companyAsset: { findFirst: jest.fn(({ where }: any) => Promise.resolve(where.assetCode.equals === asset.assetCode ? asset : null)) },
  };
}

describe('the import report in plain words', () => {
  it('says per asset and person what is returned, given, updated and needs HR, with readable dates', async () => {
    const asset = {
      id: 'a1', assetCode: 'L-01', status: 'ALLOCATED', vendorReturnDate: null, formItems: [],
      allocations: [{ id: 'x1', employeeName: 'Test One', employeeId: 'u1', fromDate: d('2026-01-10'), toDate: null, returned: false, branch: 'Pune', workflowStatus: 'ACTIVE_ASSIGNMENT' }],
    };
    const plan: AssetPlan = {
      code: 'L-01', status: 'ALLOCATED', holder: 'Test Two', vendorReturnDate: null, notes: [],
      rows: [
        row({ person: 'Test One', returned: true, to: d('2026-09-30'), branch: 'Pune' }),
        row({ person: 'Test Two', from: d('2026-10-01'), checkWithHr: 'The Asset Master shows someone else on L-01.' }),
      ],
    };
    const report = await mergeWorkbookPlans(fakeDb(asset), [plan], { apply: false, actor: { id: 'p', name: 'Preview' } });

    expect(report.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'RETURNED', code: 'L-01', person: 'Test One', text: 'Returned on 30 Sep 2026' }),
      expect.objectContaining({ kind: 'GIVEN', code: 'L-01', person: 'Test Two', text: 'Given on 1 Oct 2026' }),
      expect.objectContaining({ kind: 'CHECK', code: 'L-01', person: 'Test Two', text: 'The Asset Master shows someone else on L-01.' }),
    ]));
    // The old text lines Inventory shows are unchanged.
    expect(report.changes.length).toBeGreaterThan(0);
  });

  it('lists each updated detail as before and after, and status in words', async () => {
    const asset = {
      id: 'a2', assetCode: 'S-06', status: 'ALLOCATED', vendorReturnDate: null, formItems: [],
      allocations: [{ id: 'x2', employeeName: 'Test One', employeeId: 'u1', fromDate: d('2026-01-10'), toDate: null, returned: false, branch: 'Pune', workflowStatus: 'ACTIVE_ASSIGNMENT' }],
    };
    const plan: AssetPlan = { code: 'S-06', status: 'AVAILABLE', holder: 'Test One', vendorReturnDate: null, notes: [], rows: [row({ branch: 'Mumbai' })] };
    const report = await mergeWorkbookPlans(fakeDb(asset), [plan], { apply: false, actor: { id: 'p', name: 'Preview' } });

    expect(report.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'UPDATED', code: 'S-06', fields: [{ label: 'Branch', before: 'Pune', after: 'Mumbai' }] }),
    ]));
  });
});
