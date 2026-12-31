import { holdText, hrCancelScope, loadHolds } from './asset-ticket-cancel';
import { assetTicketStages } from './asset-ticket-rules';

const at = (day: number) => new Date(`2026-12-${String(day).padStart(2, '0')}T05:00:00Z`);
const ticket = (id: string, day: number, over: any = {}) => ({
  id, requestCode: `TKT-${id}`, ticketId: `t-${id}`, requestType: 'ASSET_RETURN', status: 'SUBMITTED', decision: null, cancelledAt: null, createdAt: at(day), employeeId: 'emp-1', employeeName: 'Asha',
  requestedItems: [{ assetId: 'a-1', assetCode: 'OTH-05', assetType: 'USB' }], ...over,
});
/** A stand-in for the database: every open ticket, and the form lines. */
const db = (requests: any[], lines: any[] = [], holder = 'emp-1') => ({
  assetAllocation: { findMany: jest.fn().mockResolvedValue([{ assetId: 'a-1', employeeId: holder, userId: null, employeeName: holder }]) },
  assetRequest: { findMany: jest.fn().mockResolvedValue(requests) }, assetFormItem: { findMany: jest.fn().mockResolvedValue(lines) },
});
const holdOf = async (request: any, requests: any[], lines: any[] = []) => (await loadHolds(db(requests, lines), [request])).get(request.id);

describe('loadHolds: one asset, one ticket at a time', () => {
  it('the later ticket waits for the earlier one, which goes on and is told about the other', async () => {
    const [first, second] = [ticket('1', 1), ticket('2', 2, { requestType: 'GIVE_TO_COLLEAGUE' })];
    const later = await holdOf(second, [first, second]);
    expect(later!.hold).toMatchObject({ ticketCode: 'TKT-1' });
    expect(holdText(later!.hold!)).toBe('OTH-05 is on TKT-1. This ticket can go on when that one is finished or cancelled.');
    const earlier = await holdOf(first, [first, second]);
    expect(earlier!.hold).toBeNull();
    expect(earlier!.clashes).toHaveLength(1);
  });

  it('opens up again once the earlier one is out of the way', async () => {
    const second = ticket('2', 2);
    expect((await holdOf(second, [second]))!.hold).toBeNull();
    // Handed back on the earlier replacement, which still waits for its new item.
    const lines = [{ assetId: 'a-1', active: false, form: { formCode: 'AF-1', assetRequestId: '1' } }];
    expect((await holdOf(second, [ticket('1', 1), second], lines))!.hold).toBeNull();
    expect((await holdOf(second, [ticket('1', 1, { requestedItems: [{ assetId: 'a-1', given: false }] }), second]))!.hold).toBeNull();
  });

  it('a ticket left over after the asset went to someone else holds nobody up', async () => {
    const theirs = ticket('2', 2, { employeeId: 'emp-2', employeeName: 'Ravi' });
    expect((await loadHolds(db([ticket('1', 1), theirs], [], 'emp-2'), [theirs])).get('2')).toMatchObject({ hold: null, clashes: [{ ticketCode: 'TKT-1' }] });
  });

  it('the ticket whose form holds the asset goes first, whatever its age', async () => {
    const [first, second] = [ticket('1', 1), ticket('2', 2)];
    const lines = [{ assetId: 'a-1', active: true, form: { formCode: 'AF-2', assetRequestId: '2' } }];
    expect((await holdOf(second, [first, second], lines))!.hold).toBeNull();
    expect((await holdOf(first, [first, second], lines))!.hold).toMatchObject({ ticketCode: 'TKT-2', formCode: 'AF-2' });
  });

  it('a form without a ticket holds it too; an asset picked later counts from then; a lost item never waits', async () => {
    const mine = ticket('1', 1);
    const lines = [{ assetId: 'a-1', active: true, form: { formCode: 'AF-9', assetRequestId: null } }];
    expect(holdText((await holdOf(mine, [mine], lines))!.hold!)).toContain('open form AF-9');
    const changed = ticket('1', 1, { requestedItems: [{ assetId: 'a-1', assetCode: 'OTH-05', changedAt: at(5).toISOString() }] });
    expect((await holdOf(changed, [changed, ticket('2', 2)]))!.hold).toMatchObject({ ticketCode: 'TKT-2' });
    const lost = ticket('3', 3, { requestType: 'LOST_OR_STOLEN' });
    expect((await holdOf(lost, [mine, lost]))!).toMatchObject({ hold: null, clashes: [{ ticketCode: 'TKT-1' }] });
  });

  it('a new asset request names no asset, so nothing is looked up', async () => {
    const fake = db([]);
    expect((await loadHolds(fake, [ticket('1', 1, { requestType: 'ASSET_REQUEST', requestedItems: [{ assetType: 'Laptop' }] })])).size).toBe(0);
    expect(fake.assetRequest.findMany).not.toHaveBeenCalled();
  });
});

describe('hrCancelScope: HR may cancel until it is finished', () => {
  const live = { status: 'ACCEPTED', decision: 'ACCEPTED' };
  const form = (purpose: string, status: string, outcomes: Array<string | null> = []) => ({ id: purpose, purpose, status, items: outcomes.map((outcome) => ({ outcome })) });
  it('all of it before anything is finished, the rest afterwards', () => {
    expect(hrCancelScope('RETURN', { status: 'SUBMITTED', decision: null }, []).scope).toBe('ALL');
    expect(hrCancelScope('RETURN', live, [form('HANDOVER', 'SUBMITTED', ['PENDING_REVIEW'])]).scope).toBe('ALL');
    expect(hrCancelScope('SUPPLY', { ...live, readyAt: at(1) }, []).scope).toBe('ALL');
    expect(hrCancelScope('REPLACE', live, [form('ASSIGN', 'COMPLETED'), form('HANDOVER', 'SENT')]).scope).toBe('REST');
    expect(hrCancelScope('NEW', live, [form('ASSIGN', 'SUBMITTED', ['ASSIGNED', 'PENDING_REVIEW'])]).scope).toBe('REST');
    expect(hrCancelScope('NEW', live, [form('ASSIGN', 'SUBMITTED', ['PENDING_REVIEW'])]).scope).toBe('ALL');
  });
  it('not once it is closed, and two transfer forms end their own way', () => {
    for (const request of [{ ...live, status: 'COMPLETED' }, { ...live, cancelledAt: at(1) }, { status: 'REJECTED', decision: 'REJECTED' }, { status: 'REJECTED', decision: null, managerDecision: 'REJECTED' }]) expect(hrCancelScope('RETURN', request, []).scope).toBeNull();
    expect(hrCancelScope('SUPPLY', { ...live, handedOverAt: at(1) }, []).scope).toBe('ALL'); // still waiting for the employee
    expect(hrCancelScope('TRANSFER', live, []).why).toContain('Close without giving it');
    expect(hrCancelScope('TRANSFER', { status: 'SUBMITTED', decision: null }, []).scope).toBe('ALL');
  });
  it('the progress ends at Cancelled', () => {
    const { stages, completed } = assetTicketStages('RETURN', { createdAt: at(1), decision: 'ACCEPTED', decidedAt: at(2), cancelledAt: at(3), status: 'CANCELLED' }, []);
    expect(stages.map((stage) => stage.label)).toEqual(['Requested', 'Approved', 'Cancelled']);
    expect(completed).toBe(true);
  });
});
