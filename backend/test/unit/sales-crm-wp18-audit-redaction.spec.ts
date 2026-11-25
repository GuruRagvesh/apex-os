import 'reflect-metadata';
import { HIDDEN, REDACTED, redactAuditPayload, visibilityFromActions } from '../../src/modules/business/sales-crm/audit/audit-redaction';

const none = visibilityFromActions([]);
const all = visibilityFromActions(['leads.contact.view', 'deals.amount.view', 'requirements.budget.view', 'sourcing.trainer_budget.view']);

/** Wraps a value `depth` levels deep, alternating objects and arrays. */
function nest(value: Record<string, unknown>, depth: number): unknown {
  let current: unknown = value;
  for (let i = 1; i < depth; i += 1) current = i % 2 ? { level: [current] } : { level: current };
  return current;
}

describe('WP-18 audit redaction', () => {
  it('maps the four field-visibility actions', () => {
    expect(none).toEqual({ contact: false, money: false, budget: false, trainerBudget: false });
    expect(all).toEqual({ contact: true, money: true, budget: true, trainerBudget: true });
  });

  it.each([1, 2, 3, 4])('hides contact, money, budget and trainer-budget fields at depth %i without the actions', (depth) => {
    const payload = { email: 'a@b.test', phone: '1', alternatePhone: '2', whatsappNumber: '3', pocEmail: 'p@b.test', contactPersonPhone: '4', amount: 5, value: 6, valueNext: 7, dealValue: 8, revenue: 9, requirementBudget: 10, commercialValue: 11, costPerUnit: 12, budget: 13, trainerBudget: 14, name: 'Kept' };
    const out = JSON.stringify(redactAuditPayload(nest(payload, depth), none));
    for (const key of Object.keys(payload).filter((k) => k !== 'name')) expect(out).toContain(`"${key}":"${HIDDEN}"`);
    expect(out).toContain('"name":"Kept"');
  });

  it('shows each class only with its own action', () => {
    const payload = { email: 'a@b.test', amount: 5, requirementBudget: 10, trainerBudget: 14 };
    expect(redactAuditPayload(payload, visibilityFromActions(['leads.contact.view']))).toEqual({ email: 'a@b.test', amount: HIDDEN, requirementBudget: HIDDEN, trainerBudget: HIDDEN });
    expect(redactAuditPayload(payload, visibilityFromActions(['deals.amount.view']))).toEqual({ email: HIDDEN, amount: 5, requirementBudget: HIDDEN, trainerBudget: HIDDEN });
    expect(redactAuditPayload(payload, visibilityFromActions(['requirements.budget.view']))).toEqual({ email: HIDDEN, amount: HIDDEN, requirementBudget: 10, trainerBudget: HIDDEN });
    expect(redactAuditPayload(payload, visibilityFromActions(['sourcing.trainer_budget.view']))).toEqual({ email: HIDDEN, amount: HIDDEN, requirementBudget: HIDDEN, trainerBudget: 14 });
    expect(redactAuditPayload(payload, all)).toEqual(payload);
  });

  it('always redacts secrets, even with every action (admins included)', () => {
    const payload = { password: 'x', apiKey: 'k', api_key: 'k', accessToken: 't', authorization: 'Bearer', cookie: 'c', clientSecret: 's', credentials: { user: 'u' }, nested: [{ refreshToken: 'r' }] };
    expect(redactAuditPayload(payload, all)).toEqual({ password: REDACTED, apiKey: REDACTED, api_key: REDACTED, accessToken: REDACTED, authorization: REDACTED, cookie: REDACTED, clientSecret: REDACTED, credentials: REDACTED, nested: [{ refreshToken: REDACTED }] });
  });

  it('leaves null and missing values as they are (nothing to hide)', () => {
    expect(redactAuditPayload({ email: null, amount: undefined }, none)).toEqual({ email: null, amount: undefined });
  });

  it('passes scalars, null and arrays through and never mutates the input', () => {
    const input = { lead: { email: 'a@b.test' } };
    expect(redactAuditPayload(null, none)).toBeNull();
    expect(redactAuditPayload('text', none)).toBe('text');
    expect(redactAuditPayload([{ phone: '1' }], none)).toEqual([{ phone: HIDDEN }]);
    redactAuditPayload(input, none);
    expect(input.lead.email).toBe('a@b.test');
  });

  it('stops at a safe depth instead of recursing forever', () => {
    let deep: any = { leaf: 1 };
    for (let i = 0; i < 100; i += 1) deep = { child: deep };
    expect(JSON.stringify(redactAuditPayload(deep, none))).toContain(HIDDEN);
  });
});
