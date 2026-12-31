import { assetTicketHistory, HistoryInput } from './asset-ticket-history';

const at = (time: string) => new Date(`2026-12-29T${time}Z`);
const input = (over: Omit<Partial<HistoryInput>, 'request'> & { request?: any } = {}): HistoryInput => ({
  kind: 'NEW', items: [{ assetType: 'hdmi cable', quantity: 1, given: true }], forms: [], audit: [], completedAt: null, names: new Map([['hr-1', 'Hema Testname']]), ...over,
  request: { createdAt: at('11:01:00'), employeeId: 'emp-1', employeeName: 'Asha Testname', decision: 'ACCEPTED', decidedAt: at('11:04:00'), decidedByName: 'Hema Testname', ...over.request },
});
const lines = (value: HistoryInput) => assetTicketHistory(value).reverse().map((event) => `${event.by ?? '-'}: ${event.text}${event.note ? ` [${event.note}]` : ''}`);

describe('assetTicketHistory', () => {
  it('another asset picked after HR approved: what was asked first, both approvals and the change', () => {
    const usb = { assetId: 'a', assetCode: 'OTH-05', assetType: 'USB' }; const mouse = { assetId: 'b', assetCode: 'M-05', assetType: 'MOUSE' };
    expect(lines(input({
      kind: 'TRANSFER', colleagueName: 'Ravi Testname', items: [{ ...mouse, given: true, changedAt: '2026-12-29T11:06:00Z', changedFrom: { assetCode: 'OTH-05', assetType: 'USB' } }],
      request: { decidedAt: at('11:08:00') },
      audit: [{ id: 'e1', entityId: 'r1', action: 'ASSET_CHANGED', actorName: 'Asha Testname', createdAt: at('11:06:00'), before: { items: [{ ...usb, given: true }], decision: 'ACCEPTED', decidedByName: 'Hema Testname', decidedAt: '2026-12-29T11:04:00Z', decisionNote: null }, after: { swaps: [{ from: usb, to: mouse }] } }],
    }))).toEqual([
      'Asha Testname: Asked to give OTH-05 Usb to Ravi Testname',
      'Hema Testname: Approved OTH-05 Usb',
      'Asha Testname: Changed the asset: OTH-05 Usb to M-05 Mouse [HR approves it again]',
      'Hema Testname: Approved M-05 Mouse',
    ]);
  });


  it('a new asset request with items asked for later, two forms and an item left out', () => {
    const items = [
      { assetType: 'hdmi cable', quantity: 1, given: true },
      { assetType: 'Keyboard', quantity: 1, extra: true, note: 'broken', given: true, requestedAt: '2026-12-29T11:06:00Z', decidedAt: '2026-12-29T11:07:00Z', decidedByName: 'Hema Testname' },
      { assetType: 'HARD DRIVE', quantity: 1, extra: true, given: false, requestedAt: '2026-12-29T11:14:00Z', decidedAt: '2026-12-29T11:15:00Z', decisionNote: 'Not in stock' },
    ];
    const forms = [{ id: 'f1', formCode: 'AF-1', purpose: 'ASSIGN', shown: true }];
    const audit = [
      { id: 'e1', entityId: 'f1', action: 'SENT', actorName: 'Hema Testname', createdAt: at('11:16:00'), after: { picked: ['OTH-07'], later: ['KEYBOARD'] } },
      { id: 'e2', entityId: 'f1', action: 'SUBMITTED', actorName: 'Asha Testname', createdAt: at('11:20:00') },
    ];
    expect(lines(input({ items, forms, audit, completedAt: at('11:20:00') }))).toEqual([
      'Asha Testname: Requested Hdmi cable',
      'Hema Testname: Approved Hdmi cable',
      'Asha Testname: Asked for one more item: Keyboard [broken]',
      'Hema Testname: Approved Keyboard',
      'Asha Testname: Asked for one more item: Hard drive',
      'HR: Rejected Hard drive [Not in stock]',
      'Hema Testname: Sent the issuance form AF-1 [With OTH-07. Without Keyboard (none spare)]',
      'Asha Testname: Filled in the issuance form AF-1',
      '-: Request completed',
    ]);
    // Someone who may see the ticket but not the form: no form number, no asset IDs.
    expect(lines(input({ items, forms: [{ ...forms[0], shown: false }], audit }))).toContain('Hema Testname: Sent the issuance form [Without Keyboard (none spare)]');
  });

  it('part of an approved item closed later was still approved first', () => {
    const closed = { given: false, decisionNote: 'Not in stock', closedAt: '2026-12-29T12:00:00.000Z', closedByName: 'Hema Testname' };
    expect(lines(input({ items: [{ assetType: 'Laptop', quantity: 1, given: true }, { assetType: 'Laptop', quantity: 1, ...closed }] }))).toEqual([
      'Asha Testname: Requested Laptop ×2', 'Hema Testname: Approved Laptop ×2', 'Hema Testname: Closed the request without Laptop [Not in stock]',
    ]);
  });

  it('partly approved, rejected, and decided by a manager first', () => {
    expect(lines(input({ items: [{ assetType: 'Laptop', given: true }, { assetType: 'Mouse', given: false }], request: { decision: 'PARTIAL', decisionNote: 'Already has one' } }))).toEqual([
      'Asha Testname: Requested Laptop, Mouse', 'Hema Testname: Approved Laptop', 'Hema Testname: Rejected Mouse [Already has one]',
    ]);
    expect(lines(input({ request: { decision: 'REJECTED', decisionNote: 'Not eligible', managerDecision: 'APPROVED', managerName: 'Mira Testname', managerDecidedAt: at('11:02:00') } }))).toEqual([
      'Asha Testname: Requested Hdmi cable', 'Mira Testname: Approved it as the manager', 'Hema Testname: Rejected the request [Not eligible]',
    ]);
  });

  it('a manager step answered by someone else names who did it', () => {
    const audit = [{ id: 'm1', entityId: 'rq-1', action: 'MANAGER_APPROVED', actorName: 'Hema Testname', createdAt: at('11:02:00'), metadata: { onBehalfOfManagerId: 'm-1', reason: 'On leave' } }];
    expect(lines(input({ audit, request: { managerDecision: 'APPROVED', managerName: 'Mira Testname', managerNote: 'long', managerDecidedAt: at('11:02:00') } }))[1]).toBe('Hema Testname: Approved it on behalf of Mira Testname [On leave]');
  });

  it('office supplies: ready, collected by the employee, damage reported', () => {
    const request = { readyAt: at('12:00:00'), readyById: 'hr-1', handedOverAt: at('12:30:00'), handedOverById: 'emp-1' };
    const audit = [{ id: 'p1', entityId: 'rq-1', action: 'PHOTO_ADDED', actorName: 'Asha Testname', createdAt: at('13:00:00'), metadata: { damage: 'Torn' } }];
    expect(lines(input({ kind: 'SUPPLY', items: [{ assetType: 'Notebook', quantity: 3, given: true }], request, audit, completedAt: at('12:30:00') }))).toEqual([
      'Asha Testname: Requested Notebook ×3', 'Hema Testname: Approved Notebook ×3', 'Hema Testname: Marked it ready to collect', 'Asha Testname: Collected it', '-: Request completed', 'Asha Testname: Reported damage, with a photo [Torn]',
    ]);
  });

  it('office supplies: not received, handed over again, then confirmed or closed by itself', () => {
    const request = { readyAt: at('12:00:00'), readyById: 'hr-1', handedOverAt: at('13:00:00'), handedOverById: 'hr-1' };
    const missed = { id: 'n1', entityId: 'rq-1', action: 'SUPPLY_NOT_RECEIVED', actorName: 'Asha Testname', createdAt: at('12:40:00'), metadata: { handedOverAt: at('12:30:00').toISOString(), handedOverBy: 'Hema Testname' } };
    const end = (action: string, actorName: string | null) => lines(input({ kind: 'SUPPLY', request, audit: [missed, { id: 'n2', entityId: 'rq-1', action, actorName, createdAt: at('14:00:00') }], completedAt: at('14:00:00') })).slice(2);
    const before = ['Hema Testname: Marked it ready to collect', 'Hema Testname: Handed it over', 'Asha Testname: Said they did not receive it [Back to Ready to collect]', 'Hema Testname: Handed it over'];
    expect(end('SUPPLY_RECEIVED', 'Asha Testname')).toEqual([...before, 'Asha Testname: Confirmed they received it', '-: Request completed']);
    expect(end('SUPPLY_AUTO_CLOSED', null)).toEqual([...before, '-: Not confirmed by the employee, closed automatically', '-: Request completed']);
  });

  it('give to a colleague and a cancelled return name the exact asset', () => {
    const items = [{ assetType: 'LAPTOP', assetCode: 'L-36', given: true }];
    expect(lines(input({ kind: 'TRANSFER', items, colleagueName: 'Ravi Testname', request: { handedOverAt: at('12:00:00'), handedOverById: 'hr-1' } })).slice(-1)).toEqual(['Hema Testname: Handed it over to Ravi Testname']);
    expect(lines(input({ kind: 'TRANSFER', items, colleagueName: 'Ravi Testname', forms: [{ id: 'f9', formCode: 'AF-9', purpose: 'ASSIGN', shown: true }], request: { handedOverAt: at('12:00:00'), handedOverById: 'emp-1' } })).join()).toContain('is now with Ravi Testname');
    expect(lines(input({ kind: 'RETURN', items, request: { decision: null, decidedAt: null, cancelledAt: at('11:10:00'), cancelReason: 'Still need it' } }))).toEqual(['Asha Testname: Asked to return L-36 Laptop', 'Asha Testname: Cancelled the request [Still need it]']);
  });
});
