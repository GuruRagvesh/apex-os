import { ConflictException } from '@nestjs/common';
import { lockTransfer, moveWhenBothSigned, Transfer } from './asset-transfer';

const TRANSFER: Transfer = { requestId: 'r1', requestCode: 'TKT-1', giverId: 'giver', giverName: 'Sana Test', colleagueId: 'taker', colleagueName: 'Ravi Test', assetId: 'a1', assetCode: 'L-1', moved: false };
const ACTOR = { id: 'giver', name: 'Sana Test' };
const DAY = new Date('2026-12-29T00:00:00Z');
const given = { purpose: 'HANDOVER', items: [{ id: 'i1', assetId: 'a1', allocationId: 'al-1', employeeCondition: 'Fair', chargerIncluded: false }] };
const taken = { purpose: 'ASSIGN', recipientDepartment: 'Ops', recipientManager: 'Mira Test', enteredManager: null, acknowledgedAt: DAY, items: [{ id: 'i2', assetId: 'a1' }] };
const tx = (forms: any[], open: any = { id: 'al-1', remarks: null, accessories: { bag: true }, asset: { status: 'ALLOCATED' } }) => ({
  assetForm: { findMany: jest.fn().mockResolvedValue(forms) },
  assetAllocation: { findFirst: jest.fn().mockResolvedValue(open), updateMany: jest.fn().mockResolvedValue({ count: 1 }), create: jest.fn().mockResolvedValue({ id: 'al-2' }) },
  companyAsset: { update: jest.fn() }, assetAuditEvent: { create: jest.fn() }, assetFormItem: { update: jest.fn() },
  assetRequest: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
});

describe('Give to a colleague: the item moves when both have signed', () => {
  it.each([['only the giver', [given]], ['only the colleague', [taken]]])('%s signed: nothing moves', async (_who, forms) => {
    const db = tx(forms);
    await expect(moveWhenBothSigned(db, TRANSFER, ACTOR, new Date(), DAY)).resolves.toBe(false);
    expect(db.assetAllocation.updateMany).not.toHaveBeenCalled();
    expect(db.assetAllocation.create).not.toHaveBeenCalled();
  });

  it('both signed: closes the giver, opens the colleague with the condition the giver wrote, and ends the request', async () => {
    const db = tx([given, taken]);
    await expect(moveWhenBothSigned(db, TRANSFER, ACTOR, new Date(), DAY)).resolves.toBe(true);
    expect(db.assetAllocation.updateMany).toHaveBeenCalledWith({ where: { id: 'al-1', returned: false }, data: expect.objectContaining({ returned: true, conditionAtReturn: 'Fair', remarks: 'Given to Ravi Test via TKT-1' }) });
    expect(db.assetAllocation.create.mock.calls[0][0].data).toMatchObject({ assetId: 'a1', employeeId: 'taker', employeeName: 'Ravi Test', conditionAtIssue: 'Fair', branch: 'Ops', hodManagerName: 'Mira Test', accessories: { bag: true, charger: false } });
    expect(db.assetFormItem.update).toHaveBeenCalledWith({ where: { id: 'i2' }, data: { active: false, outcome: 'ASSIGNED', allocationId: 'al-2' } });
    expect(db.assetAuditEvent.create.mock.calls[0][0].data).toMatchObject({ action: 'TRANSFERRED', before: { holder: 'Sana Test' }, after: { holder: 'Ravi Test' } });
    expect(db.assetRequest.updateMany).toHaveBeenCalledWith({ where: { id: 'r1', handedOverAt: null }, data: expect.objectContaining({ handedOverById: 'giver' }) });
  });

  it('refuses when the item is no longer with the giver, or the request is closed', async () => {
    await expect(moveWhenBothSigned(tx([given, taken], { id: 'al-9', asset: { status: 'ALLOCATED' } }), TRANSFER, ACTOR, new Date(), DAY)).rejects.toThrow(/no longer with Sana Test/);
    const closed = tx([]);
    closed.assetRequest.updateMany.mockResolvedValue({ count: 0 });
    await expect(lockTransfer(closed, TRANSFER, new Date())).rejects.toBeInstanceOf(ConflictException);
  });
});
