import { STAGE_ORDER, stageAt, stageCounts, stageRange, uniquePhoneKey } from '../../src/modules/business/sales-crm/dashboard/lead-reports-rules';

/** Lead Stage Change Report rules (owner 2026-12-09). */
describe('Lead Stage Change Report rules', () => {
  it('Stage From → To covers every stage between the lowest From and the highest To', () => {
    expect([...stageRange(['Cold'], ['Level 2'])!]).toEqual(['Cold', 'Level 0', 'Level 0(A)', 'Level 1', 'Level 1(A)', 'Level 2']);
    expect([...stageRange(['Level 1', 'Cold'], ['Level 0', 'Level 2'])!]).toEqual(['Cold', 'Level 0', 'Level 0(A)', 'Level 1', 'Level 1(A)', 'Level 2']);
    expect([...stageRange(undefined, ['Cold'])!]).toEqual(['Created', 'Cold']);
    expect([...stageRange(['Hold'], [])!]).toEqual(['Hold', 'Closed', 'Invalid']);
    expect(stageRange([], undefined)).toBeNull();
    expect(stageRange(['Level 3'], ['Cold'])!.size).toBe(0);
    expect(STAGE_ORDER.slice(-3)).toEqual(['Hold', 'Closed', 'Invalid']);
  });

  it("a lead's stage at a moment comes from its stage changes, else its current stage", () => {
    const moves = [
      { previousStage: 'Created', newStage: 'Cold', occurredAt: new Date('2026-12-01T10:00:00Z') },
      { previousStage: 'Cold', newStage: 'Level 1', occurredAt: new Date('2026-12-05T10:00:00Z') },
    ];
    expect(stageAt(moves, new Date('2026-11-30T00:00:00Z'), 'Level 1')).toBe('Created');
    expect(stageAt(moves, new Date('2026-12-03T00:00:00Z'), 'Level 1')).toBe('Cold');
    expect(stageAt(moves, new Date('2026-12-09T00:00:00Z'), 'Level 1')).toBe('Level 1');
    expect(stageAt([], new Date(), 'Hold')).toBe('Hold');
  });

  it('the Stages column lists only stages with changes, in the system order', () => {
    expect(stageCounts(new Map([['Level 1', 1], ['Cold', 2], ['Level 0', 0], ['Hold', 1]]))).toEqual([
      { stage: 'Cold', count: 2 }, { stage: 'Level 1', count: 1 }, { stage: 'Hold', count: 1 },
    ]);
  });

  it('a lead is unique by its phone number; a lead without one (a LinkedIn lead) has no key', () => {
    expect(uniquePhoneKey(['+91 98765 43210'])).toBe(uniquePhoneKey(['9876543210']));
    expect(uniquePhoneKey([null, '919876543210'])).toBe('9876543210');
    expect(uniquePhoneKey(['', null, undefined])).toBe('');
    expect(uniquePhoneKey(['n/a'])).toBe('');
  });
});
