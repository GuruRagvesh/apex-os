import { FUNCTION_ACTIONS } from '../../src/modules/business/sales-crm/access/sales-crm-access.constants';
import { HIDDEN_VALUE, MEETING_LINK_UNAVAILABLE, formatDate } from '../../src/modules/business/sales-crm/communications/communication-render-context.service';
import { TEMPLATE_PLACEHOLDERS } from '../../src/modules/business/sales-crm/templates/template-catalog';
import { communicationsKit } from '../helpers/sales-crm-wp19-fixtures';
import { admin, crmUser } from '../helpers/sales-crm-wp09-fixtures';

/**
 * WP-19 slice 2 placeholder matrix (plan 8.2, D-19.10, D-19.11): every one of the 21 placeholders, per viewer type.
 * Raw values used here are fictitious and only ever compared, never printed.
 */
const ALL = TEMPLATE_PLACEHOLDERS.map((p) => p.key);
const LEAD = {
  id: 'l1', ownerId: 'u1', company: 'Acme Training', poc: 'Asha Rix', email: 'asha@acme.test', phone: '+91 90000 00001', alternatePhone: '+91 90000 00002',
  leadStage: 'Level 2', serviceInterest: 'Cloud', initialNotes: 'Initial note', nextFollowUpAt: new Date('2026-11-25T05:00:00Z'),
  phones: [{ id: 'ph1', type: 'WHATSAPP', normalizedPhone: '+919000000009' }], accessGrants: [],
};
const DEALS = [{ status: 'Active', value: 0, valueNext: 150000, paymentStatus: 'Pending' }];
const REQS = [{ title: 'Owner requirement', ownerId: 'u1' }];

function kit(extra: Record<string, any> = {}) {
  return communicationsKit({ lead: LEAD, deals: DEALS, requirements: REQS, notes: [{ body: 'Latest plain note' }], users: { u1: { name: 'Uma Owner', email: 'uma@apex.test' }, u7: { name: 'Vik Viewer', email: 'vik@apex.test' } }, ...extra });
}
const build = (k: ReturnType<typeof kit>, viewer: any, keys = ALL, more: Record<string, any> = {}) =>
  k.renderContext.build({ lead: { ...LEAD, ...more.lead }, viewer, channel: more.channel ?? 'email', destination: more.destination ?? null, followupDueAt: more.followupDueAt ?? null, keys, now: new Date('2026-11-18T06:00:00Z') });

describe('WP-19 render context: owner sees everything except the meeting link', () => {
  it('fills all 21 placeholders from Apex data; meeting_link is unavailable, nothing hidden', async () => {
    const ctx = await build(kit(), crmUser('u1', { actions: ['leads.activity.create', 'deals.work'] }));
    expect(ctx.hidden).toEqual([]);
    expect(ctx.unavailable).toEqual(['meeting_link']);
    expect(ctx.values).toMatchObject({
      lead_name: 'Acme Training', company_name: 'Acme Training', contact_person: 'Asha Rix', lead_owner: 'Uma Owner', owner_name: 'Uma Owner',
      email: 'asha@acme.test', phone: '+91 90000 00001', alternate_phone: '+91 90000 00002', whatsapp_number: '+919000000009', owner_email: 'uma@apex.test',
      latest_note: 'Latest plain note', requirement_title: 'Owner requirement', deal_value: '₹1,50,000', payment_status: 'Pending', lead_stage: 'Level 2',
      service_interest: 'Cloud', sender_name: 'Uma Owner', sender_email: 'uma@apex.test', meeting_link: MEETING_LINK_UNAVAILABLE,
    });
    expect(ctx.values.follow_up_date).toBe('25 Nov 2026');
    expect(ctx.values.current_date).toBe('18 Nov 2026');
    expect(Object.keys(ctx.values).sort()).toEqual([...ALL].sort());
  });

  it('only loads what the text uses', async () => {
    const k = kit();
    const ctx = await build(k, crmUser('u1'), ['company_name']);
    expect(ctx.values).toEqual({ company_name: 'Acme Training' });
    expect(k.prisma.deal.findFirst).not.toHaveBeenCalled();
    expect(k.prisma.requirement.findFirst).not.toHaveBeenCalled();
  });
});

describe('WP-19 render context: contact, money and scope visibility', () => {
  const CONTACT = ['email', 'phone', 'alternate_phone', 'whatsapp_number', 'owner_email'];

  it('a non-owner without contact visibility gets [Hidden] for every contact key and for deal details; raw values never appear', async () => {
    const viewer = crmUser('u7', { actions: ['leads.activity.create'] });
    const ctx = await build(kit(), viewer);
    expect(ctx.hidden).toEqual([...CONTACT, 'deal_value', 'payment_status'].sort((a, b) => ALL.indexOf(a) - ALL.indexOf(b)));
    for (const key of [...CONTACT, 'deal_value', 'payment_status']) expect(ctx.values[key]).toBe(HIDDEN_VALUE);
    expect(JSON.stringify(ctx)).not.toMatch(/asha@acme|90000|919000000009|uma@apex|1,50,000/);
    // sender_email is the viewer's own address (classified contact, but theirs).
    expect(ctx.values.sender_email).toBe('vik@apex.test');
  });

  it('leads.contact.view reveals contact keys only; deals.amount.view reveals money only', async () => {
    const contact = await build(kit(), crmUser('u7', { actions: ['leads.contact.view'] }));
    expect(contact.hidden).toEqual(['deal_value', 'payment_status']);
    expect(contact.values.email).toBe('asha@acme.test');
    const money = await build(kit(), crmUser('u7', { actions: ['deals.amount.view'] }));
    expect(money.hidden).toEqual(CONTACT);
    expect(money.values.deal_value).toBe('₹1,50,000');
  });

  it('a former owner with a live grant sees contact (existing rule) but not money', async () => {
    const ctx = await build(kit(), crmUser('u7'), ALL, { lead: { accessGrants: [{ userId: 'u7', revokedAt: null }] } });
    expect(ctx.hidden).toEqual(['deal_value', 'payment_status']);
  });

  it('admin sees contact; money follows deals.amount.view, not the role name', async () => {
    const withMoney = await build(kit(), { ...admin('a1'), salesCrmEntitlement: { actions: ['deals.amount.view'] } });
    expect(withMoney.hidden).toEqual([]);
    const withoutMoney = await build(kit(), { ...admin('a1'), salesCrmEntitlement: { actions: [] } });
    expect(withoutMoney.hidden).toEqual(['deal_value', 'payment_status']);
  });

  it('Pre-Sales gets neither the value nor the payment status, even on their own lead; deals.work alone gives the payment status', async () => {
    const preSales = await build(kit(), crmUser('u1', { actions: [...FUNCTION_ACTIONS.PRE_SALES] }));
    expect(preSales.hidden).toEqual(['deal_value', 'payment_status']);
    expect(JSON.stringify(preSales)).not.toMatch(/1,50,000|Pending/);
    const seller = await build(kit(), crmUser('u7', { actions: ['leads.contact.view', 'deals.work'] }));
    expect(seller.hidden).toEqual(['deal_value']);
    expect(seller.values.payment_status).toBe('Pending');
  });

  it('requirement_title is limited to the viewer\'s requirement scope; one outside it is absent, not "hidden"', async () => {
    const ctx = await build(kit(), crmUser('u7', { actions: ['leads.contact.view', 'deals.amount.view'] }), ['requirement_title']);
    expect(ctx.values.requirement_title).toBe('');
    expect(ctx.hidden).toEqual([]);
    expect(ctx.empty).toEqual(['requirement_title']);
  });

  it('latest_note skips notes the viewer would see redacted, then falls back to initial notes', async () => {
    const k = kit({ notes: [{ body: 'Call asha@acme.test tomorrow' }, { body: 'Older plain note' }] });
    expect((await build(k, crmUser('u1'), ['latest_note'])).values.latest_note).toBe('Call asha@acme.test tomorrow');
    expect((await build(k, crmUser('u7', { actions: ['leads.contact.view'] }), ['latest_note'])).values.latest_note).toBe('Older plain note');
    const none = kit({ notes: [], requirements: [] });
    expect((await build(none, crmUser('u1'), ['latest_note'])).values.latest_note).toBe('Initial note');
  });

  it('empty values are reported as empty (rendered later as the WP-18 [Label] fallback)', async () => {
    const k = kit({ deals: [], requirements: [] });
    const ctx = await build(k, crmUser('u1', { actions: ['deals.work'] }), ['deal_value', 'payment_status', 'service_interest'], { lead: { serviceInterest: null } });
    expect(ctx.empty).toEqual(['deal_value', 'payment_status', 'service_interest']);
  });

  it('whatsapp_number uses the WhatsApp phone entry, else the selected WhatsApp destination', async () => {
    const noEntry = { lead: { phones: [] }, channel: 'whatsapp', destination: { ref: 'lead.phone', class: 'lead_phone', label: '', value: '+91 90000 00001', masked: '******0001', valid: true } };
    expect((await build(kit(), crmUser('u1'), ['whatsapp_number'], noEntry)).values.whatsapp_number).toBe('+91 90000 00001');
  });

  it('follow_up_date prefers the follow-up in the request; dates are in the company time zone', async () => {
    const ctx = await build(kit(), crmUser('u1'), ['follow_up_date'], { followupDueAt: new Date('2026-12-01T20:00:00Z') });
    expect(ctx.values.follow_up_date).toBe('02 Dec 2026');
    expect(formatDate(null)).toBe('');
  });
});
