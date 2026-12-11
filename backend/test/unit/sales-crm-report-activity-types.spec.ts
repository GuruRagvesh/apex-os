import { STANDARD_ACTIVITY_TYPES, standardActivityType } from '../../src/modules/business/sales-crm/dashboard/lead-reports-rules';

/** The report filters offer only the standard activity types (owner 2026-12-09): free-text names saved as types are not filters. */
describe('standard activity types for report filters', () => {
  it('maps saved spellings to the standard label', () => {
    expect(standardActivityType('call')).toBe('Call');
    expect(standardActivityType(' Follow up ')).toBe('Follow-up');
    expect(standardActivityType('teams_call')).toBe('Teams Call');
  });
  it('drops free-text names and empty values', () => {
    for (const junk of ['random', 'Retry', 'New org details and old org reference', 'She has changed role', '', null, undefined]) expect(standardActivityType(junk)).toBeNull();
  });
  it('offers every type a person can pick in Add Activity, and Meeting and Proposal among them', () => {
    expect(STANDARD_ACTIVITY_TYPES).toEqual(expect.arrayContaining(['Call', 'Email', 'Meeting', 'Proposal', 'Follow-up', 'WhatsApp']));
  });
});
