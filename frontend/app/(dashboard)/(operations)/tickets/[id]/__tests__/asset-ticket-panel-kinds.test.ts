/**
 * The ticket page's asset panel and the two kinds from Block 7 item 3a: the items
 * heading is never blank, and each item line says what matters for its kind.
 * Synthetic data only.
 */
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() }, unwrap: (p: unknown) => p }));
jest.mock('../../../assets/new-asset-forms', () => ({ openNewAssetForms: jest.fn() }));
jest.mock('../../../assets/waiting-form-dialog', () => ({ OpenAssetForm: () => null }));

import { formPresetFor, itemDetail, itemsTitle, managerSummary, refusal } from '../asset-ticket-panel';

describe('what the form opens with', () => {
  const ticket = (over: any) => ({ id: 'rq-1', kind: 'RETURN', requester: { id: 'u-1', name: 'Asha Testname' }, decision: 'ACCEPTED', needs: [], items: [{ assetId: 'a-1', assetCode: 'M-05', given: true }, { assetId: 'a-2', assetCode: 'L-1', given: true }], ...over }) as any;
  it.each(['RETURN', 'REPAIR'])('%s: exactly the assets on the request', (kind) => {
    expect(formPresetFor(ticket({ kind }), ['HANDOVER'])).toEqual({ recipientId: 'u-1', recipientName: 'Asha Testname', purposes: ['HANDOVER'], scope: 'MULTIPLE', assetRequestId: 'rq-1', returns: [{ id: 'a-1', code: 'M-05' }, { id: 'a-2', code: 'L-1' }] });
  });
  it('partly approved: only what HR approved', () => {
    expect(formPresetFor(ticket({ decision: 'PARTIAL', items: [{ assetId: 'a-1', assetCode: 'M-05', given: true }, { assetId: 'a-2', assetCode: 'L-1', given: false }] }), ['HANDOVER'])).toMatchObject({ scope: 'SINGLE', returns: [{ id: 'a-1', code: 'M-05' }] });
  });
  it('replacement: the new types to issue and the old assets to take back', () => {
    expect(formPresetFor(ticket({ kind: 'REPLACE', needs: [{ key: 'MOUSE', label: 'Mouse', approved: 1, picked: 0, remaining: 1 }], items: [{ assetId: 'a-1', assetCode: 'M-05', given: true }] }), ['ASSIGN', 'HANDOVER'])).toMatchObject({ needs: [{ key: 'MOUSE', count: 1 }], returns: [{ id: 'a-1', code: 'M-05' }] });
  });
});

describe('asset ticket panel: headings and item lines per kind', () => {
  it('every kind has a heading, including the new ones; an unknown kind still gets one', () => {
    expect(['NEW', 'RETURN', 'REPLACE', 'TRANSFER', 'LOST'].map(itemsTitle)).toEqual(['Assets requested', 'Assets to return', 'Assets to replace', 'Asset to give', 'Asset lost or stolen']);
    expect(itemsTitle('SOMETHING_NEW')).toBe('Assets');
    expect(itemsTitle('REPAIR')).toBe('Assets to repair');
  });

  it('give to a colleague names who gets it, or "Not recorded"', () => {
    expect(itemDetail({ kind: 'TRANSFER', transferTo: { id: 'u-2', name: ' Asha Test ' } }, {})).toBe('To Asha Test');
    expect(itemDetail({ kind: 'TRANSFER', transferTo: null }, {})).toBe('To Not recorded');
  });

  it('lost or stolen shows when and where it was last seen', () => {
    expect(itemDetail({ kind: 'LOST', lostOn: '2026-12-07T00:00:00.000Z', lostPlace: 'Client office' }, {})).toBe('Last seen Mon, 7 Dec 2026, Client office');
    expect(itemDetail({ kind: 'LOST', lostOn: null, lostPlace: null }, {})).toBe('Last seen Not recorded');
  });

  it('return and replace keep their lines', () => {
    expect(itemDetail({ kind: 'RETURN' }, { condition: 'DAMAGED', note: 'Cracked lid' })).toBe('Damaged · Cracked lid');
    expect(itemDetail({ kind: 'REPLACE' }, { problem: 'Battery dead' })).toBe('Battery dead');
    expect(itemDetail({ kind: 'REPAIR' }, { problem: 'Screen — flickers' })).toBe('Screen — flickers');
  });
});

describe('asset ticket panel: the manager step (Block 7 item 8)', () => {
  it('says who decided, when and the note; waiting names the manager; no manager says so', () => {
    expect(managerSummary({ name: 'Mira Testname', decision: 'APPROVED', decidedAt: '2026-12-08T06:00:00.000Z', note: 'Fine by me', skipped: false })).toMatch(/^Manager approved · Mira Testname · .*8 Dec.* · Fine by me$/);
    expect(managerSummary({ name: 'Mira Testname', decision: 'REJECTED', decidedAt: '2026-12-08T06:00:00.000Z', note: null, skipped: false })).toMatch(/^Not approved by the manager · Mira Testname · /);
    expect(managerSummary({ name: null, decision: null, decidedAt: null, note: null, skipped: false })).toBe('Waiting for the manager (Not recorded)');
    expect(managerSummary({ name: 'Mira Testname', decision: null, decidedAt: null, note: null, skipped: true })).toBe('No manager, sent to HR');
    expect(managerSummary(null)).toBeNull();
  });
});

it('says in words what HR did not give, and why', () => {
  expect(refusal({ given: false, decisionNote: 'Not in stock' })).toBe('Rejected: Not in stock');
  expect(refusal({ given: false })).toBe('Rejected');
  expect(refusal({ given: false, decisionNote: 'Not in stock', closedAt: '2026-12-29T06:00:00Z' })).toBe('Not given: Not in stock');
  expect(refusal({ given: true })).toBeNull();
  expect(refusal({})).toBeNull();
});
