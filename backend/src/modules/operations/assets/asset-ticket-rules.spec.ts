import { BadRequestException } from '@nestjs/common';
import { ASSET_TICKET_KINDS, assetTicketStages, describeItem, extraWaiting, formPurposesFor, handsOver, hasManagerStep, issueNeeds, KIND_LABEL, KIND_OF_REQUEST_TYPE, managerWaiting, NO_MANAGER_REMARK, planAssetTicket, planDecision, planManagerDecision, REQUEST_TYPE_OF } from './asset-ticket-rules';

const TYPES = ['Laptop', 'Mouse', 'Monitor'];
const HELD = [
  { id: 'a1', assetCode: 'L-36', assetType: 'Laptop', brandModel: 'Lenovo' },
  { id: 'a2', assetCode: 'M-04', assetType: 'Mouse', brandModel: 'HP' },
];
const TODAY = new Date('2026-11-18T10:00:00.000Z');
const plan = (body: any) => planAssetTicket(body, TYPES, HELD, TODAY);
const fails = (fn: () => unknown, message: RegExp) => {
  expect(fn).toThrow(BadRequestException);
  expect(fn).toThrow(message);
};

describe('planAssetTicket', () => {
  it('requires a title typed by the person', () => {
    fails(() => plan({ kind: 'NEW', items: [{ assetType: 'Laptop' }] }), /Title is required/);
  });

  it('accepts only the six kinds', () => {
    fails(() => plan({ kind: 'BORROW', title: 'Lend it', items: [{ assetId: 'a1' }] }), /Repair or damage/);
  });

  it('repair or damage: held assets, each with what is wrong, stored as ASSET_REPAIR', () => {
    const result = plan({ kind: 'repair', title: 'Fix it', items: [{ assetId: 'a1', problem: ' Battery — drains fast ' }] });
    expect(result.kind).toBe('REPAIR');
    expect(REQUEST_TYPE_OF.REPAIR).toBe('ASSET_REPAIR');
    expect(KIND_OF_REQUEST_TYPE.ASSET_REPAIR).toBe('REPAIR');
    expect(result.items).toEqual([{ assetId: 'a1', assetCode: 'L-36', assetType: 'Laptop', brandModel: 'Lenovo', problem: 'Battery — drains fast' }]);
    fails(() => plan({ kind: 'REPAIR', title: 'Fix it', items: [{ assetId: 'a1' }] }), /Say what is wrong with L-36/);
    fails(() => plan({ kind: 'REPAIR', title: 'Fix it', items: [{ assetId: 'zz', problem: 'x' }] }), /assigned to you now/);
  });

  it('needed by: optional on new and replace, a real date, not in the past; ignored elsewhere', () => {
    expect(plan({ kind: 'NEW', title: 'Kit', items: [{ assetType: 'Laptop' }] }).neededBy).toBeNull();
    expect(plan({ kind: 'NEW', title: 'Kit', items: [{ assetType: 'Laptop' }], neededBy: '2026-11-25' }).neededBy?.toISOString()).toBe('2026-11-25T00:00:00.000Z');
    expect(plan({ kind: 'REPLACE', title: 'Swap', items: [{ assetId: 'a1', problem: 'slow' }], neededBy: '2026-11-18' }).neededBy?.toISOString()).toBe('2026-11-18T00:00:00.000Z');
    fails(() => plan({ kind: 'NEW', title: 'Kit', items: [{ assetType: 'Laptop' }], neededBy: '2026-11-17' }), /Needed by cannot be in the past/);
    fails(() => plan({ kind: 'NEW', title: 'Kit', items: [{ assetType: 'Laptop' }], neededBy: '25/11/2026' }), /Needed by/);
    expect(plan({ kind: 'RETURN', title: 'Back', returnReason: 'NOT_NEEDED', items: [{ assetId: 'a1', condition: 'GOOD' }], neededBy: '2026-11-25' }).neededBy).toBeNull();
  });

  it('give to a colleague: one item the person holds, and the colleague', () => {
    const result = plan({ kind: 'transfer', title: 'Give laptop', description: 'Why: Changing teams', items: [{ assetId: 'a1' }], transferToUserId: ' u-9 ' });
    expect(result.kind).toBe('TRANSFER');
    expect(result.items).toEqual([{ assetId: 'a1', assetCode: 'L-36', assetType: 'Laptop', brandModel: 'Lenovo' }]);
    expect(result.transferToUserId).toBe('u-9');
    expect(result.lostOn).toBeNull();
    fails(() => plan({ kind: 'TRANSFER', title: 'x', items: [{ assetId: 'a1' }] }), /Choose the colleague/);
    fails(() => plan({ kind: 'TRANSFER', title: 'x', items: [{ assetId: 'a1' }, { assetId: 'a2' }], transferToUserId: 'u-9' }), /one item at a time/);
    fails(() => plan({ kind: 'TRANSFER', title: 'x', items: [{ assetId: 'not-mine' }], transferToUserId: 'u-9' }), /assigned to you now/);
  });

  it('lost or stolen: one held item, when it was last seen (not after the company date) and where', () => {
    const lost = (body: any, companyToday = '2026-11-18') => planAssetTicket({ kind: 'LOST', title: 'Lost phone', items: [{ assetId: 'a2' }], ...body }, TYPES, HELD, TODAY, companyToday);
    const result = lost({ lostOn: '2026-11-17', lostPlace: '  Client office ' });
    expect(result.kind).toBe('LOST');
    expect(result.lostOn?.toISOString()).toBe('2026-11-17T00:00:00.000Z');
    expect(result.lostPlace).toBe('Client office');
    expect(result.transferToUserId).toBeNull();
    expect(lost({ lostOn: '2026-11-18' }).lostPlace).toBeNull();
    fails(() => lost({}), /When did you last see it/);
    fails(() => lost({ lostOn: '17/11/2026' }), /When did you last see it/);
    fails(() => lost({ lostOn: '2026-11-19' }), /cannot be in the future/);
    // The company date decides "today", not the UTC date.
    expect(lost({ lostOn: '2026-11-19' }, '2026-11-19').lostOn?.toISOString()).toBe('2026-11-19T00:00:00.000Z');
    fails(() => lost({ lostOn: '2026-11-17', lostPlace: 'x'.repeat(501) }), /at most 500/);
  });

  it('new asset: several types with a quantity each, matched to known types', () => {
    const result = plan({ kind: 'new', title: 'Joining kit', items: [{ assetType: 'laptop' }, { assetType: 'Mouse', quantity: 2, note: ' wireless ' }] });
    expect(result.items).toEqual([{ assetType: 'Laptop', quantity: 1, note: null }, { assetType: 'Mouse', quantity: 2, note: 'wireless' }]);
    expect(result.description).toBeNull();
    expect(result.priority).toBe('MEDIUM');
  });

  it('new asset: rejects unknown types, repeats and odd quantities', () => {
    fails(() => plan({ kind: 'NEW', title: 'x', items: [{ assetType: 'Spaceship' }] }), /list of asset types/);
    fails(() => plan({ kind: 'NEW', title: 'x', items: [{ assetType: 'Mouse' }, { assetType: 'mouse' }] }), /listed twice/);
    fails(() => plan({ kind: 'NEW', title: 'x', items: [{ assetType: 'Mouse', quantity: 0 }] }), /Quantity/);
  });

  it('return: only assets the person holds, each with good or damaged', () => {
    fails(() => plan({ kind: 'RETURN', title: 'x', returnReason: 'NOT_NEEDED', items: [{ assetId: 'zz', condition: 'GOOD' }] }), /assigned to you now/);
    fails(() => plan({ kind: 'RETURN', title: 'x', returnReason: 'NOT_NEEDED', items: [{ assetId: 'a1' }] }), /good condition or damaged/);
    const result = plan({ kind: 'RETURN', title: 'Returning', returnReason: 'vendor', items: [{ assetId: 'a1', condition: 'damaged', note: 'cracked hinge' }] });
    expect(result.items[0]).toEqual({ assetId: 'a1', assetCode: 'L-36', assetType: 'Laptop', brandModel: 'Lenovo', condition: 'DAMAGED', note: 'cracked hinge' });
    expect(result.returnReason).toBe('VENDOR');
    expect(result.lastWorkingDay).toBeNull();
  });

  it('return because of leaving needs a last working day that is not in the past', () => {
    const base = { kind: 'RETURN', title: 'Leaving', returnReason: 'LEAVING', items: [{ assetId: 'a1', condition: 'GOOD' }] };
    fails(() => plan(base), /last working day/);
    fails(() => plan({ ...base, lastWorkingDay: '2026-11-17' }), /cannot be in the past/);
    expect(plan({ ...base, lastWorkingDay: '2026-11-18' }).lastWorkingDay?.toISOString()).toBe('2026-11-18T00:00:00.000Z');
  });

  it('return needs a reason; there is no "moving to another person"', () => {
    fails(() => plan({ kind: 'RETURN', title: 'x', items: [{ assetId: 'a1', condition: 'GOOD' }] }), /why you are returning/);
    fails(() => plan({ kind: 'RETURN', title: 'x', returnReason: 'TRANSFER', items: [{ assetId: 'a1', condition: 'GOOD' }] }), /why you are returning/);
  });

  it('replace: held assets, each with what is wrong', () => {
    fails(() => plan({ kind: 'REPLACE', title: 'x', items: [{ assetId: 'a2' }] }), /what is wrong with M-04/);
    const result = plan({ kind: 'REPLACE', title: 'Mouse broken', items: [{ assetId: 'a2', problem: 'Left click dead' }] });
    expect(result.items[0]).toMatchObject({ assetCode: 'M-04', problem: 'Left click dead' });
  });
});

describe('planDecision', () => {
  it('approve gives everything and needs no reason', () => {
    expect(planDecision({ decision: 'ACCEPTED' }, 2)).toEqual({ decision: 'ACCEPTED', given: [true, true], note: null });
  });

  it('reject needs a reason from the list; the note is optional except for Other', () => {
    expect(() => planDecision({ decision: 'REJECTED' }, 2)).toThrow(/Choose a reason/);
    expect(planDecision({ decision: 'REJECTED', reason: 'NOT_IN_STOCK' }, 2)).toEqual({ decision: 'REJECTED', given: [false, false], note: 'Not in stock' });
    expect(planDecision({ decision: 'REJECTED', reason: 'not_eligible', note: 'Interns get a desktop' }, 1).note).toBe('Not eligible: Interns get a desktop');
    expect(() => planDecision({ decision: 'REJECTED', reason: 'OTHER' }, 1)).toThrow(/note for "Other"/);
    expect(planDecision({ decision: 'REJECTED', reason: 'OTHER', note: 'Budget freeze' }, 1).note).toBe('Budget freeze');
  });

  it('partial: two or more items, some ticked, with a reason', () => {
    expect(planDecision({ decision: 'PARTIAL', given: [true, false], reason: 'NOT_IN_STOCK', note: 'Monitor' }, 2)).toEqual({ decision: 'PARTIAL', given: [true, false], note: 'Not in stock: Monitor' });
    expect(() => planDecision({ decision: 'PARTIAL', given: [true, false] }, 2)).toThrow(/Choose a reason/);
    expect(() => planDecision({ decision: 'PARTIAL', given: [true, true], reason: 'NOT_IN_STOCK' }, 2)).toThrow(/Use Approve/);
    expect(() => planDecision({ decision: 'PARTIAL', given: [false, false], reason: 'NOT_IN_STOCK' }, 2)).toThrow(/Use Reject/);
    expect(() => planDecision({ decision: 'PARTIAL', given: [true], reason: 'NOT_IN_STOCK' }, 2)).toThrow(/Tick the items/);
    expect(() => planDecision({ decision: 'PARTIAL', given: [true], reason: 'NOT_IN_STOCK' }, 1)).toThrow(/at least two items/);
  });
});

describe('assetTicketStages', () => {
  const at = (iso: string) => new Date(iso);
  const request = (over: any = {}) => ({ createdAt: at('2026-11-19T05:00:00Z'), decision: null, decidedAt: null, ...over });
  const form = (over: any = {}) => ({ purpose: 'ASSIGN', status: 'SENT', sentAt: at('2026-11-19T07:00:00Z'), submittedAt: null, verifiedAt: null, ...over });
  const states = (result: ReturnType<typeof assetTicketStages>) => result.stages.map((stage) => `${stage.label}:${stage.state}`);

  it('a new request waits for HR', () => {
    const result = assetTicketStages('NEW', request(), []);
    expect(states(result)).toEqual(['Requested:done', 'Approved:current', 'Form sent:todo', 'Form filled:todo', 'Completed:todo']);
    expect(result.stages[1].hint).toBe('Waiting for HR');
    expect(result.completed).toBe(false);
  });

  it('moves by itself as HR approves, sends the form, and the employee fills it', () => {
    const approved = request({ decision: 'ACCEPTED', decidedAt: at('2026-11-19T06:00:00Z') });
    expect(states(assetTicketStages('NEW', approved, []))).toEqual(['Requested:done', 'Approved:done', 'Form sent:current', 'Form filled:todo', 'Completed:todo']);
    expect(states(assetTicketStages('NEW', approved, [form()]))).toEqual(['Requested:done', 'Approved:done', 'Form sent:done', 'Form filled:current', 'Completed:todo']);
    expect(states(assetTicketStages('NEW', approved, [form({ status: 'SUBMITTED', submittedAt: at('2026-11-19T08:00:00Z') })])))
      .toEqual(['Requested:done', 'Approved:done', 'Form sent:done', 'Form filled:done', 'Completed:current']);
    const done = assetTicketStages('NEW', approved, [form({ status: 'COMPLETED', submittedAt: at('2026-11-19T08:00:00Z'), verifiedAt: at('2026-11-19T09:00:00Z') })]);
    expect(done.completed).toBe(true);
    expect(done.completedAt?.toISOString()).toBe('2026-11-19T09:00:00.000Z');
  });

  it('with two forms, it completes only when both are done', () => {
    const approved = request({ decision: 'ACCEPTED', decidedAt: at('2026-11-19T06:00:00Z') });
    const laptop = form({ status: 'SENT', sentAt: at('2026-11-19T07:00:00Z') });
    const phone = form({ status: 'COMPLETED', sentAt: at('2026-11-19T07:30:00Z'), submittedAt: at('2026-11-19T08:00:00Z'), verifiedAt: at('2026-11-19T08:10:00Z') });
    const waiting = assetTicketStages('NEW', approved, [laptop, phone]);
    expect(states(waiting)).toEqual(['Requested:done', 'Approved:done', 'Form sent:done', 'Form filled:current', 'Completed:todo']);
    expect(waiting.completed).toBe(false);
    const both = assetTicketStages('NEW', approved, [{ ...laptop, status: 'COMPLETED', submittedAt: at('2026-11-19T09:00:00Z'), verifiedAt: at('2026-11-19T09:30:00Z') }, phone]);
    expect(both.completed).toBe(true);
    expect(both.completedAt?.toISOString()).toBe('2026-11-19T09:30:00.000Z');
  });

  it('a cancelled form does not count', () => {
    const approved = request({ decision: 'ACCEPTED', decidedAt: at('2026-11-19T06:00:00Z') });
    expect(states(assetTicketStages('NEW', approved, [form({ status: 'CANCELLED' })]))[2]).toBe('Form sent:current');
  });

  it('a rejection ends at Rejected', () => {
    const result = assetTicketStages('RETURN', request({ decision: 'REJECTED', decidedAt: at('2026-11-19T06:00:00Z') }), []);
    expect(states(result)).toEqual(['Requested:done', 'Rejected:rejected']);
    expect(result.completed).toBe(true);
  });

  it('a cancelled request ends at Cancelled', () => {
    const result = assetTicketStages('NEW', request({ cancelledAt: at('2026-11-19T06:00:00Z') }), []);
    expect(states(result)).toEqual(['Requested:done', 'Cancelled:rejected']);
    expect(result.completed).toBe(true);
    expect(result.completedAt?.toISOString()).toBe('2026-11-19T06:00:00.000Z');
  });

  it('give to a colleague: approved, ready to collect, handed over (done)', () => {
    const approved = request({ decision: 'ACCEPTED', decidedAt: at('2026-11-19T06:00:00Z') });
    expect(states(assetTicketStages('TRANSFER', request(), []))).toEqual(['Requested:done', 'Approved:current', 'Ready to collect:todo', 'Handed over:todo']);
    expect(states(assetTicketStages('TRANSFER', approved, []))).toEqual(['Requested:done', 'Approved:done', 'Ready to collect:current', 'Handed over:todo']);
    const ready = { ...approved, readyAt: at('2026-11-19T07:00:00Z') };
    expect(states(assetTicketStages('TRANSFER', ready, []))).toEqual(['Requested:done', 'Approved:done', 'Ready to collect:done', 'Handed over:current']);
    const done = assetTicketStages('TRANSFER', { ...ready, handedOverAt: at('2026-11-19T08:00:00Z') }, []);
    expect(done.completed).toBe(true);
    expect(done.completedAt?.toISOString()).toBe('2026-11-19T08:00:00.000Z');
  });

  it('lost or stolen completes at approval', () => {
    const waiting = assetTicketStages('LOST', request(), []);
    expect(states(waiting)).toEqual(['Requested:done', 'Approved:current']);
    expect(waiting.completed).toBe(false);
    const approved = assetTicketStages('LOST', request({ decision: 'ACCEPTED', decidedAt: at('2026-11-19T06:00:00Z') }), []);
    expect(approved.completed).toBe(true);
    expect(approved.completedAt?.toISOString()).toBe('2026-11-19T06:00:00.000Z');
  });

  it('repair or damage completes at HR approval (HR then logs the repair), never with forms', () => {
    const waiting = assetTicketStages('REPAIR', request(), []);
    expect(states(waiting)).toEqual(['Requested:done', 'Approved:current']);
    const approved = assetTicketStages('REPAIR', request({ decision: 'ACCEPTED', decidedAt: at('2026-11-19T06:00:00Z') }), []);
    expect(approved.completed).toBe(true);
  });

  it('new and replace show Ready to collect / Handed over once recorded, without holding up completion', () => {
    const approved = request({ decision: 'ACCEPTED', decidedAt: at('2026-11-19T06:00:00Z') });
    expect(states(assetTicketStages('NEW', approved, []))).not.toContain('Ready to collect:todo');
    const marked = { ...approved, readyAt: at('2026-11-19T06:30:00Z'), handedOverAt: at('2026-11-19T07:30:00Z') };
    expect(states(assetTicketStages('NEW', marked, []))).toEqual(['Requested:done', 'Approved:done', 'Ready to collect:done', 'Form sent:current', 'Form filled:todo', 'Handed over:done', 'Completed:todo']);
    const done = assetTicketStages('NEW', marked, [form({ status: 'COMPLETED', submittedAt: at('2026-11-19T08:00:00Z'), verifiedAt: at('2026-11-19T09:00:00Z') })]);
    expect(done.completed).toBe(true);
    expect(done.completedAt?.toISOString()).toBe('2026-11-19T09:00:00.000Z');
  });

  it('return and replace use their own stage names', () => {
    const approved = request({ decision: 'PARTIAL', decidedAt: at('2026-11-19T06:00:00Z') });
    expect(assetTicketStages('RETURN', approved, []).stages.map((stage) => stage.label)).toEqual(['Requested', 'Partly approved', 'Handover form sent', 'Handed over', 'Checked in']);
    expect(assetTicketStages('REPLACE', approved, []).stages.map((stage) => stage.label)).toEqual(['Requested', 'Partly approved', 'New asset issued', 'Old asset handed over', 'Completed']);
  });

  it('replace completes only when the new asset is issued and the old one checked in', () => {
    const approved = request({ decision: 'ACCEPTED', decidedAt: at('2026-11-19T06:00:00Z') });
    const issued = form({ status: 'COMPLETED', submittedAt: at('2026-11-19T08:00:00Z'), verifiedAt: at('2026-11-19T08:30:00Z') });
    const handedOver = form({ purpose: 'HANDOVER', status: 'SUBMITTED', submittedAt: at('2026-11-19T09:00:00Z') });
    expect(states(assetTicketStages('REPLACE', approved, [issued, handedOver]))).toEqual(['Requested:done', 'Approved:done', 'New asset issued:done', 'Old asset handed over:done', 'Completed:current']);
    expect(assetTicketStages('REPLACE', approved, [issued, { ...handedOver, status: 'COMPLETED', verifiedAt: at('2026-11-19T10:00:00Z') }]).completed).toBe(true);
  });
});

describe('describeItem and formPurposesFor', () => {
  it('writes one readable line per item', () => {
    expect(describeItem('NEW', { assetType: 'Mouse', quantity: 2, note: 'wireless' })).toBe('Mouse x2 (wireless)');
    expect(describeItem('RETURN', { assetType: 'Laptop', assetCode: 'L-36', brandModel: 'Lenovo', condition: 'DAMAGED', note: 'hinge' })).toBe('L-36 Laptop, Lenovo: Damaged (hinge)');
    expect(describeItem('REPLACE', { assetType: 'Mouse', assetCode: 'M-04', brandModel: null, problem: 'dead' })).toBe('M-04 Mouse: dead');
    expect(describeItem('TRANSFER', { assetType: 'Laptop', assetCode: 'L-36', brandModel: 'Lenovo' })).toBe('L-36 Laptop, Lenovo');
    expect(describeItem('LOST', { assetType: 'Mouse', assetCode: 'M-04', brandModel: null })).toBe('M-04 Mouse');
    expect(describeItem('REPAIR', { assetType: 'Mouse', assetCode: 'M-04', brandModel: null, problem: 'Keys stuck' })).toBe('M-04 Mouse: Keys stuck');
    expect(KIND_LABEL.REPAIR).toBe('Repair or damage');
  });

  it('new issues, return takes back, replace does both', () => {
    expect(formPurposesFor('NEW')).toEqual(['ASSIGN']);
    expect(formPurposesFor('RETURN')).toEqual(['HANDOVER']);
    expect(formPurposesFor('REPLACE')).toEqual(['ASSIGN', 'HANDOVER']);
    // A transfer moves the item on Handed over; lost or stolen is only marked missing: no forms.
    expect(formPurposesFor('TRANSFER')).toEqual([]);
    expect(formPurposesFor('LOST')).toEqual([]);
    expect(formPurposesFor('REPAIR')).toEqual([]);
  });

  it('kinds that hand something over', () => {
    expect((['NEW', 'RETURN', 'REPLACE', 'TRANSFER', 'LOST', 'REPAIR'] as const).filter((kind) => handsOver(kind))).toEqual(['NEW', 'REPLACE', 'TRANSFER']);
  });
});

describe('issueNeeds: what HR still has to pick', () => {
  it('counts approved quantities per type, minus what is already on forms', () => {
    const items = [
      { assetType: 'Laptop', quantity: 1, given: true },
      { assetType: 'Mouse', quantity: 2, given: true },
      { assetType: 'Monitor', quantity: 1, given: false },
      { assetType: 'mouse', quantity: 1, given: true, extra: true },
    ];
    const needs = issueNeeds('NEW', items, new Map([['MOUSE', 1]]));
    expect(needs).toEqual([
      { key: 'LAPTOP', label: 'Laptop', approved: 1, picked: 0, remaining: 1 },
      { key: 'MOUSE', label: 'Mouse', approved: 3, picked: 1, remaining: 2 },
    ]);
  });

  it('replace needs one of each approved type; return needs nothing', () => {
    const items = [{ assetType: 'Laptop', assetCode: 'L-1', given: true }, { assetType: 'Laptop', assetCode: 'L-2', given: true }];
    expect(issueNeeds('REPLACE', items, new Map())).toEqual([{ key: 'LAPTOP', label: 'Laptop', approved: 2, picked: 0, remaining: 2 }]);
    expect(issueNeeds('RETURN', items, new Map())).toEqual([]);
    expect(issueNeeds('TRANSFER', items, new Map())).toEqual([]);
    expect(issueNeeds('LOST', items, new Map())).toEqual([]);
  });

  it('an undecided extra request is not picked yet', () => {
    expect(issueNeeds('NEW', [{ assetType: 'Mouse', quantity: 1, extra: true }], new Map())).toEqual([]);
  });
});

describe('extraWaiting: an extra asset keeps the ticket open', () => {
  const sent = (iso: string, status = 'COMPLETED') => ({ purpose: 'ASSIGN', status, sentAt: new Date(iso) });
  const approved = { assetType: 'Laptop', given: true };

  it('while HR has not decided it', () => {
    expect(extraWaiting([approved, { assetType: 'Mouse', extra: true }], [sent('2026-11-20T05:00:00Z')])).toBe(true);
  });

  it('after HR approves it, until a form is sent for it', () => {
    const extra = { assetType: 'Mouse', extra: true, given: true, decidedAt: '2026-11-20T06:00:00Z' };
    expect(extraWaiting([approved, extra], [sent('2026-11-20T05:00:00Z')])).toBe(true);
    expect(extraWaiting([approved, extra], [sent('2026-11-20T05:00:00Z'), sent('2026-11-20T07:00:00Z', 'SENT')])).toBe(false);
    expect(extraWaiting([approved, extra], [sent('2026-11-20T05:00:00Z'), sent('2026-11-20T07:00:00Z', 'CANCELLED')])).toBe(true);
  });

  it('not when HR rejected it, or when there is none', () => {
    expect(extraWaiting([approved, { assetType: 'Mouse', extra: true, given: false, decidedAt: '2026-11-20T06:00:00Z' }], [])).toBe(false);
    expect(extraWaiting([approved], [])).toBe(false);
  });

  it('holds the Completed step open with a hint', () => {
    const request = { createdAt: new Date('2026-11-20T04:00:00Z'), decision: 'ACCEPTED', decidedAt: new Date('2026-11-20T04:30:00Z') };
    const done = { purpose: 'ASSIGN', status: 'COMPLETED', sentAt: new Date('2026-11-20T05:00:00Z'), submittedAt: new Date('2026-11-20T05:30:00Z'), verifiedAt: null };
    expect(assetTicketStages('NEW', request, [done]).completed).toBe(true);
    const held = assetTicketStages('NEW', request, [done], true);
    expect(held.completed).toBe(false);
    expect(held.stages[held.stages.length - 1]).toMatchObject({ key: 'COMPLETED', state: 'current', hint: 'Extra asset request with HR' });
  });
});

describe('manager step (Block 7 item 8)', () => {
  const at = (iso: string) => new Date(iso);
  const base = { createdAt: at('2026-12-08T05:00:00Z'), decision: null, decidedAt: null };
  const states = (result: ReturnType<typeof assetTicketStages>) => result.stages.map((stage) => `${stage.label}:${stage.state}`);

  it('New item, Replacement and Give to a colleague have the manager step; Return, Repair and Lost are HR only', () => {
    expect(ASSET_TICKET_KINDS.filter(hasManagerStep)).toEqual(['NEW', 'REPLACE', 'TRANSFER']);
  });

  it('waiting for the manager: HR approval is not reached yet', () => {
    const result = assetTicketStages('NEW', { ...base, managerId: 'm-1', managerName: 'Mira Testname', managerDecision: null }, []);
    expect(states(result)).toEqual(['Requested:done', 'Manager approval:current', 'HR approved:todo', 'Form sent:todo', 'Form filled:todo', 'Completed:todo']);
    expect(result.stages[1].hint).toBe('Waiting for Mira Testname');
    expect(managerWaiting('NEW', { managerId: 'm-1', managerDecision: null, cancelledAt: null })).toBe(true);
  });

  it('manager approved: who, when and the note; then HR', () => {
    const result = assetTicketStages('TRANSFER', { ...base, managerId: 'm-1', managerName: 'Mira Testname', managerDecision: 'APPROVED', managerDecidedAt: at('2026-12-08T06:00:00Z'), managerNote: 'Fine by me' }, []);
    expect(states(result).slice(0, 3)).toEqual(['Requested:done', 'Manager approved:done', 'HR approved:current']);
    expect(result.stages[1]).toMatchObject({ by: 'Mira Testname', note: 'Fine by me' });
    expect(result.stages[1].at?.toISOString()).toBe('2026-12-08T06:00:00.000Z');
    expect(result.stages[2].hint).toBe('Waiting for HR');
    expect(managerWaiting('TRANSFER', { managerId: 'm-1', managerDecision: 'APPROVED', cancelledAt: null })).toBe(false);
  });

  it('manager rejected: ends there as not approved, with the note', () => {
    const result = assetTicketStages('REPLACE', { ...base, managerId: 'm-1', managerName: 'Mira Testname', managerDecision: 'REJECTED', managerDecidedAt: at('2026-12-08T06:00:00Z'), managerNote: 'Use the spare one' }, []);
    expect(states(result)).toEqual(['Requested:done', 'Not approved by manager:rejected']);
    expect(result.stages[1].note).toBe('Use the spare one');
    expect(result.completed).toBe(true);
  });

  it('no manager found: the stage says so and HR is next', () => {
    const result = assetTicketStages('NEW', { ...base, managerId: null, managerRemark: NO_MANAGER_REMARK }, []);
    expect(states(result).slice(0, 3)).toEqual(['Requested:done', 'No manager, sent to HR:done', 'HR approved:current']);
  });

  it('requests from before the manager step (no managerId, no remark) stay HR only', () => {
    const result = assetTicketStages('NEW', { ...base, managerId: null }, []);
    expect(states(result).slice(0, 2)).toEqual(['Requested:done', 'Approved:current']);
    expect(managerWaiting('NEW', { managerId: null, managerDecision: null, cancelledAt: null })).toBe(false);
  });

  it('HR-only kinds never show a manager stage, even with a stray managerId', () => {
    expect(states(assetTicketStages('RETURN', { ...base, managerId: 'm-1' }, [])).slice(0, 2)).toEqual(['Requested:done', 'Approved:current']);
    expect(managerWaiting('RETURN', { managerId: 'm-1', managerDecision: null, cancelledAt: null })).toBe(false);
  });

  it('cancelled while waiting for the manager stops at Cancelled', () => {
    const result = assetTicketStages('NEW', { ...base, managerId: 'm-1', managerDecision: null, cancelledAt: at('2026-12-08T07:00:00Z') }, []);
    expect(states(result)).toEqual(['Requested:done', 'Cancelled:rejected']);
    expect(managerWaiting('NEW', { managerId: 'm-1', managerDecision: null, cancelledAt: at('2026-12-08T07:00:00Z') })).toBe(false);
  });
});

describe('planManagerDecision', () => {
  it('APPROVED or REJECTED, with an optional note of at most 1000 characters', () => {
    expect(planManagerDecision({ decision: 'approved', note: '  ok  ' })).toEqual({ decision: 'APPROVED', note: 'ok' });
    expect(planManagerDecision({ decision: 'REJECTED' })).toEqual({ decision: 'REJECTED', note: null });
    fails(() => planManagerDecision({ decision: 'ACCEPTED' }), /Approve or Not approve/);
    fails(() => planManagerDecision({ decision: 'APPROVED', note: 'x'.repeat(1001) }), /1000/);
  });
});
