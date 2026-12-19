import { readFileSync } from 'fs';
import { join } from 'path';
import { ACTIVITY_KINDS, OTHER_ACTIVITY_TYPES, REPORT_ACTIVITY_TYPES, activitySelection, stageReasonType, typeMatcher } from '../../src/modules/business/sales-crm/dashboard/lead-reports-rules';

/** Every report's Activity Type filter offers the Add Activity list (owner 2026-12-19). */
describe('Activity Type choices of the report filters', () => {
  it('are exactly the types of the Add Activity pop-up, in its order', () => {
    const modal = readFileSync(join(__dirname, '../../../platforms/business/sales-crm/leads/frontend/components/ActivityModal.tsx'), 'utf8');
    const list = /ADD_ACTIVITY_TYPES: readonly string\[\] = \[([\s\S]*?)\];/.exec(modal)![1];
    expect([...list.matchAll(/"([^"]+)"/g)].map((m) => m[1])).toEqual([...REPORT_ACTIVITY_TYPES]);
  });
  it('find records saved under an older name, and nothing else', () => {
    const pairs = [['Meeting', 'Meeting Set'], ['WhatsApp', 'SMS / WhatsApp'], ['Missed Call', 'Ringing / No Response'], ['Call Dropped', 'Disconnected'], ['LinkedIn Message', 'LinkedIn Text'], ['First Call', 'Call']];
    for (const [older, current] of pairs) {
      expect(typeMatcher([current])(older)).toBe(true);
      expect(REPORT_ACTIVITY_TYPES.filter((type) => typeMatcher([type])(older))).toEqual([current]);
    }
    for (const type of REPORT_ACTIVITY_TYPES) expect(REPORT_ACTIVITY_TYPES.filter((choice) => typeMatcher([choice])(type))).toEqual([type]);
    for (const other of ['Note', 'Retry', 'random', '', null]) expect(typeMatcher([...REPORT_ACTIVITY_TYPES])(other)).toBe(false);
  });
  it('"Other" holds only names that no current choice finds', () => {
    for (const other of OTHER_ACTIVITY_TYPES) expect(typeMatcher([...REPORT_ACTIVITY_TYPES])(other)).toBe(false);
  });
  it('current types and the previous names under "Other" work alone and together', () => {
    const all = [...REPORT_ACTIVITY_TYPES];
    const none = activitySelection(undefined, undefined);
    for (const kind of ACTIVITY_KINDS) expect(none.reads(kind) && none.counts(kind, null)).toBe(true);
    // Only previous names: each counts all of its kind, whatever the type.
    const stage = activitySelection(undefined, ['stage-change']);
    expect([stage.counts('stage-change', 'Closed → Irrelevant'), stage.counts('stage-change', null), stage.counts('activity', 'Call'), stage.reads('activity')]).toEqual([true, true, false, false]);
    // Only current types.
    const call = activitySelection(['Call'], undefined);
    expect([call.counts('activity', 'First Call'), call.counts('activity', 'Email'), call.counts('note', null), call.reads('note'), call.reads('stage-change')]).toEqual([true, false, false, false, false]);
    // Both: Call and every stage change.
    const both = activitySelection(['Call'], ['stage-change', 'note']);
    expect([both.counts('activity', 'Call'), both.counts('activity', 'Email'), both.counts('stage-change', 'Closed → Irrelevant'), both.counts('note', null)]).toEqual([true, false, true, true]);
    // Everything but Call: calls are out, every other activity stays.
    const notCall = activitySelection(all.filter((type) => type !== 'Call'), [...ACTIVITY_KINDS]);
    expect([notCall.counts('activity', 'Call'), notCall.counts('activity', 'Email'), notCall.counts('activity', 'Visit'), notCall.counts('stage-change', null), notCall.counts('lead-edited', null)]).toEqual([false, true, true, true, true]);
    const notAdded = activitySelection(['Requirement Received'], undefined);
    expect([notAdded.reads('requirement'), notAdded.counts('requirement', 'Requirement Received')]).toEqual([true, true]);
  });
  it('count a move to Closed or Hold under the reason picked, old and new wording', () => {
    expect(stageReasonType('Closed', { closureReason: 'Closed → No Response' })).toBe('Closed → No Response');
    expect(typeMatcher(['Closed → Not Interested'])(stageReasonType('Closed', { closureReason: 'Not interested' }))).toBe(true);
    expect(stageReasonType('Hold', { holdReason: 'Hold → Call in Future' })).toBe('Hold → Call in Future');
    for (const [stage, details] of [['Level 1', { closureReason: 'x' }], ['Closed', null], ['Closed', {}], ['Hold', { holdReason: ' ' }]] as const) expect(stageReasonType(stage, details)).toBeNull();
  });
});
