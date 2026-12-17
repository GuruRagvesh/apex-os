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

// Like the database: an asset may have only one open (not returned) assignment.
function writableDb(asset: any) {
  const rows = asset.allocations.map((a: any) => ({ ...a }));
  const db: any = fakeDb(asset);
  db.assetAuditEvent.create = jest.fn().mockResolvedValue({});
  db.companyAsset.update = jest.fn().mockResolvedValue({});
  db.assetAllocation.update = jest.fn(({ where, data }: any) => { Object.assign(rows.find((r: any) => r.id === where.id), data); return Promise.resolve({}); });
  db.assetAllocation.create = jest.fn(({ data }: any) => {
    if (!data.returned && rows.some((r: any) => r.assetId !== 'other' && !r.returned)) {
      return Promise.reject(Object.assign(new Error('Unique constraint failed on the fields: (`assetId`)'), { code: 'P2002' }));
    }
    const made = { id: `new${rows.length}`, ...data };
    rows.push(made);
    return Promise.resolve(made);
  });
  return { db, rows };
}

describe('a new holder on a re-import (11 Dec production 500)', () => {
  it('closes the old holder first, then adds the new one', async () => {
    const asset = {
      id: 'a3', assetCode: 'L-07', status: 'ALLOCATED', vendorReturnDate: null, formItems: [],
      allocations: [{ id: 'x3', employeeName: 'Test One', employeeId: 'u1', fromDate: d('2026-01-10'), toDate: null, returned: false, workflowStatus: 'ACTIVE_ASSIGNMENT' }],
    };
    // The sheet no longer lists Test One; Test Two holds it now.
    const plan: AssetPlan = { code: 'L-07', status: 'ALLOCATED', holder: 'Test Two', vendorReturnDate: null, notes: [], rows: [row({ person: 'Test Two', from: d('2026-11-01') })] };
    const { db, rows } = writableDb(asset);

    const report = await mergeWorkbookPlans(db, [plan], { apply: true, actor: { id: 'p', name: 'Import' } });

    expect(rows.filter((r: any) => !r.returned).map((r: any) => r.employeeName)).toEqual(['Test Two']);
    expect(rows.find((r: any) => r.id === 'x3')).toEqual(expect.objectContaining({ returned: true }));
    expect(report.created).toBe(1);
  });

  it('flags it for HR instead of failing when someone kept from Apex still holds it', async () => {
    const asset = {
      id: 'a4', assetCode: 'L-08', status: 'ALLOCATED', vendorReturnDate: null, formItems: [],
      allocations: [{ id: 'x4', employeeName: 'Test One', employeeId: 'u1', fromDate: d('2026-01-10'), toDate: null, returned: false, workflowStatus: 'ACTIVE_ASSIGNMENT' }],
    };
    const plan: AssetPlan = { code: 'L-08', status: 'ALLOCATED', holder: 'Test Two', vendorReturnDate: null, notes: [], rows: [row({ person: 'Test Two', from: d('2026-11-01') })] };
    const { db, rows } = writableDb(asset);
    // x4 was assigned in Apex, so the sheet may not close it.
    db.assetAuditEvent.findMany = jest.fn().mockResolvedValue([{ entityId: 'x4' }]);

    const report = await mergeWorkbookPlans(db, [plan], { apply: true, actor: { id: 'p', name: 'Import' } });

    expect(rows.filter((r: any) => !r.returned).map((r: any) => r.employeeName)).toEqual(['Test One']);
    expect(report.items).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'CHECK', code: 'L-08', person: 'Test Two' })]));
  });
});

describe('the asset\'s own state from the sheet (16 Dec 2026)', () => {
  const asset = (status: string) => ({ id: 'a9', assetCode: 'L-09', status, vendorReturnDate: null, formItems: [], allocations: [] });
  const plan = (status: AssetPlan['status'], explicit: boolean): AssetPlan => ({ code: 'L-09', status, explicit, holder: null, vendorReturnDate: null, notes: [], rows: [] });
  const statusAfter = async (now: string, p: AssetPlan) => {
    const { db } = writableDb(asset(now));
    await mergeWorkbookPlans(db, [p], { apply: true, actor: { id: 'p', name: 'Import' } });
    return db.companyAsset.update.mock.calls[0]?.[0]?.data?.status ?? now;
  };

  it('sets In repair, Reserved and Scrapped from the sheet', async () => {
    for (const s of ['IN_REPAIR', 'RESERVED', 'SCRAPPED'] as const) expect(await statusAfter('AVAILABLE', plan(s, true))).toBe(s);
  });

  it('a repair set in Apex stays unless the sheet says Available in words', async () => {
    expect(await statusAfter('IN_REPAIR', plan('AVAILABLE', false))).toBe('IN_REPAIR');
    expect(await statusAfter('IN_REPAIR', plan('AVAILABLE', true))).toBe('AVAILABLE');
  });

  it('Reserved by a sheet can change on the next import; reserved by an open asset form cannot', async () => {
    expect(await statusAfter('RESERVED', plan('AVAILABLE', true))).toBe('AVAILABLE');
    const { db } = writableDb({ ...asset('RESERVED'), formItems: [{ id: 'f1' }] });
    const report = await mergeWorkbookPlans(db, [plan('AVAILABLE', true)], { apply: true, actor: { id: 'p', name: 'Import' } });
    expect(db.companyAsset.update).not.toHaveBeenCalled();
    expect(report.skippedAssets).toEqual(['L-09: on an open asset form']);
  });
});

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
