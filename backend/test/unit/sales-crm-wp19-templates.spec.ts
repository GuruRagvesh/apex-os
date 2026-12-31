import { communicationsKit, composer, emailBody, storedTemplate, templateBody } from '../helpers/sales-crm-wp19-fixtures';
import { crmUser } from '../helpers/sales-crm-wp09-fixtures';
import { COMMUNICATION_AUDIT_METADATA_KEYS } from '../../src/modules/business/sales-crm/communications/communication.constants';

/** WP-19 slice 2: composer templates (R3), server preview (R4) and template dispatch (R5). */
const KEY = 'wp19-slice2-key-01';

async function failure(p: Promise<unknown>): Promise<{ status: number; code?: string; body: any }> {
  try { await p; } catch (error: any) {
    if (typeof error?.getStatus !== 'function') throw error;
    return { status: error.getStatus(), code: error.getResponse()?.code, body: error.getResponse() };
  }
  throw new Error('expected the call to fail');
}

const TEMPLATES = [
  storedTemplate(),
  storedTemplate({ id: 'tpl_email2', name: 'Proposal', category: 'proposal', subject: 'Proposal for {{company_name}}', body: 'Value {{deal_value}} for {{email}}.', revision: 4 }),
  storedTemplate({ id: 'tpl_email3', name: 'Old intro', status: 'inactive' }),
  storedTemplate({ id: 'tpl_wa1', name: 'Reminder', channel: 'whatsapp', category: 'meeting_reminder', subject: '', body: 'Join {{meeting_link}} at {{follow_up_date}}' }),
  storedTemplate({ id: 'tpl_teams1', name: 'Handoff', channel: 'teams', category: 'lead_handoff', subject: 'Handoff {{lead_name}}', body: 'Please take {{lead_name}} ({{lead_stage}}).' }),
];

describe('WP-19 R3 composer templates', () => {
  it('returns active templates of one channel only, sorted by name, without history, actors or timestamps', async () => {
    const k = communicationsKit({ templates: TEMPLATES });
    const { templates } = await k.service.listTemplates('email');
    expect(templates.map((t) => t.id)).toEqual(['tpl_email1', 'tpl_email2']);
    expect(Object.keys(templates[0]).sort()).toEqual(['body', 'category', 'channel', 'id', 'name', 'placeholders', 'revision', 'subject']);
    expect(templates[1].placeholders).toEqual([{ key: 'company_name', sensitivity: 'normal' }, { key: 'deal_value', sensitivity: 'money' }, { key: 'email', sensitivity: 'contact' }]);
    expect(JSON.stringify(templates)).not.toMatch(/createdById|updatedById|createdAt|updatedAt|"admin"|inactive|Old intro/);
  });

  it('filters by category and rejects a category from another channel; empty document gives an empty list', async () => {
    const k = communicationsKit({ templates: TEMPLATES });
    expect((await k.service.listTemplates('email', 'proposal')).templates.map((t) => t.id)).toEqual(['tpl_email2']);
    expect((await failure(k.service.listTemplates('email', 'lead_handoff'))).status).toBe(400);
    expect((await k.service.listTemplates('teams')).templates.map((t) => t.id)).toEqual(['tpl_teams1']);
    expect((await communicationsKit().service.listTemplates('email')).templates).toEqual([]);
  });
});

describe('WP-19 R4 preview', () => {
  it('renders a template once with the owner\'s real data and reports the template revision', async () => {
    const k = communicationsKit({ templates: TEMPLATES });
    const preview = await k.service.preview('l1', { channel: 'email', destinationRef: 'lead.email', templateId: 'tpl_email1', templateRevision: 1 }, composer());
    expect(preview).toMatchObject({ subject: 'Hello Asha', body: 'Dear Asha, about Acme.', hiddenPlaceholders: [], unavailablePlaceholders: [], template: { id: 'tpl_email1', revision: 1, stale: false, edited: false }, canDispatch: true });
    expect(k.activities).toHaveLength(0);
    expect(k.keys).toHaveLength(0);
    expect(k.access.findAccessibleLead).toHaveBeenCalledWith('l1', expect.anything(), expect.anything(), 'write');
  });

  it('D-19.10: hidden values render [Hidden], only keys are returned, and canDispatch is false', async () => {
    // An admin without deals.amount.view: may write the lead and see contact, but not money.
    const viewer = { ...crmUser('a1', { role: 'ADMIN', actions: ['leads.activity.create'] }) };
    const k = communicationsKit({ templates: TEMPLATES, deals: [{ status: 'Active', valueNext: 99000, paymentStatus: 'Paid' }] });
    const preview = await k.service.preview('l1', { channel: 'email', destinationRef: 'lead.email', templateId: 'tpl_email2', templateRevision: 4 }, viewer);
    expect(preview.body).toBe('Value [Hidden] for asha@acme.test.');
    expect(preview.hiddenPlaceholders).toEqual(['deal_value']);
    expect(preview.canDispatch).toBe(false);
    expect(JSON.stringify(preview)).not.toMatch(/99,000|99000/);
  });

  it('D-19.11: meeting_link previews as [Meeting Link Unavailable] and blocks dispatch', async () => {
    const k = communicationsKit({ templates: TEMPLATES });
    const preview = await k.service.preview('l1', { channel: 'whatsapp', destinationRef: 'lead.phones:ph1', templateId: 'tpl_wa1', templateRevision: 1 }, composer());
    expect(preview.body).toContain('[Meeting Link Unavailable]');
    expect(preview).toMatchObject({ subject: null, unavailablePlaceholders: ['meeting_link'], canDispatch: false });
    const refused = await failure(k.service.dispatch('l1', { channel: 'whatsapp', destinationRef: 'lead.phones:ph1', templateId: 'tpl_wa1', templateRevision: 1, confirm: true }, composer(), KEY));
    expect(refused).toMatchObject({ status: 400, code: 'SALES_CRM_COMMUNICATION_PLACEHOLDER_UNAVAILABLE', body: { keys: ['meeting_link'] } });
    expect(k.activities).toHaveLength(0);
    expect(k.activities.some((a) => String(a.message).includes('Meeting Link'))).toBe(false);
  });

  it('stale, inactive, missing and wrong-channel templates are controlled errors', async () => {
    const k = communicationsKit({ templates: TEMPLATES });
    expect(await failure(k.service.preview('l1', { channel: 'email', templateId: 'tpl_email2', templateRevision: 3 }, composer()))).toMatchObject({ status: 409, code: 'SALES_CRM_TEMPLATE_STALE', body: { currentRevision: 4 } });
    expect(await failure(k.service.preview('l1', { channel: 'email', templateId: 'tpl_email3', templateRevision: 1 }, composer()))).toMatchObject({ status: 409, code: 'SALES_CRM_TEMPLATE_INACTIVE' });
    expect(await failure(k.service.preview('l1', { channel: 'email', templateId: 'tpl_nope', templateRevision: 1 }, composer()))).toMatchObject({ status: 404, code: 'SALES_CRM_TEMPLATE_NOT_FOUND' });
    expect(await failure(k.service.preview('l1', { channel: 'email', templateId: 'tpl_teams1', templateRevision: 1 }, composer()))).toMatchObject({ status: 400, code: 'SALES_CRM_TEMPLATE_CHANNEL_MISMATCH' });
    expect((await failure(k.service.preview('l1', { channel: 'email', templateId: 'tpl_email1' }, composer()))).status).toBe(400);
  });

  it('single pass: a lead value containing {{email}} stays literal text and is not expanded', async () => {
    const k = communicationsKit({ templates: TEMPLATES, lead: { poc: '{{email}}' } });
    const preview = await k.service.preview('l1', { channel: 'email', templateId: 'tpl_email1', templateRevision: 1 }, composer());
    expect(preview.body).toBe('Dear {{email}}, about Acme.');
    expect(preview.body).not.toContain('asha@acme.test');
  });

  it('unknown and unbalanced placeholders in an edited template are rejected with keys only', async () => {
    const k = communicationsKit({ templates: TEMPLATES });
    expect(await failure(k.service.preview('l1', { channel: 'email', templateId: 'tpl_email1', templateRevision: 1, body: 'Hi {{secret_field}}' }, composer()))).toMatchObject({ code: 'SALES_CRM_TEMPLATE_PLACEHOLDER_UNKNOWN', body: { keys: ['secret_field'] } });
    expect((await failure(k.service.preview('l1', { channel: 'email', templateId: 'tpl_email1', templateRevision: 1, body: 'Hi {{email' }, composer()))).code).toBe('SALES_CRM_TEMPLATE_CONTENT_REJECTED');
  });

  it('rendered data is checked again: a lead value with markup is refused without echoing it', async () => {
    const k = communicationsKit({ templates: TEMPLATES, lead: { company: '<img src=x>' } });
    const refused = await failure(k.service.preview('l1', { channel: 'email', templateId: 'tpl_email1', templateRevision: 1 }, composer()));
    expect(refused.code).toBe('SALES_CRM_TEMPLATE_CONTENT_REJECTED');
    expect(JSON.stringify(refused.body)).not.toContain('<img');
  });

  it('preview needs the write relationship: a non-owner is refused before anything is rendered', async () => {
    const k = communicationsKit({ templates: TEMPLATES, lead: { ownerId: 'u2' } });
    expect((await failure(k.service.preview('l1', { channel: 'email', templateId: 'tpl_email1', templateRevision: 1 }, composer('u1')))).status).toBe(403);
    expect(k.prisma.salesCrmConfiguration.findUnique).not.toHaveBeenCalled();
  });

  it('manual text keeps the slice 1 rule: placeholders without a template are refused', async () => {
    const k = communicationsKit({ templates: TEMPLATES });
    expect(await failure(k.service.preview('l1', { channel: 'email', subject: 'Hi', body: 'Hi {{contact_person}}' }, composer()))).toMatchObject({ code: 'SALES_CRM_COMMUNICATION_PLACEHOLDER_UNRESOLVED', body: { keys: ['contact_person'] } });
    expect((await k.service.preview('l1', { channel: 'email', subject: 'Hi', body: 'Plain text' }, composer())).body).toBe('Plain text');
  });
});

describe('WP-19 R5 dispatch with templates', () => {
  it('stores the rendered text, template id, exact revision, category and placeholder keys; audit has keys only', async () => {
    const k = communicationsKit({ templates: TEMPLATES });
    const result = await k.service.dispatch('l1', templateBody(), composer(), KEY);
    expect(result.record).toMatchObject({ subject: 'Hello Asha', body: 'Dear Asha, about Acme.', template: { id: 'tpl_email1', revision: 1, edited: false, available: true } });
    expect(k.activities[0].stageDetails).toMatchObject({ templateId: 'tpl_email1', templateRevision: 1, templateCategory: 'intro', templateEdited: false, placeholdersUsed: ['contact_person', 'company_name'] });
    const event = k.audit.find((e) => e.eventType === 'lead.communication_logged');
    expect(Object.keys(event.metadata).sort()).toEqual([...COMMUNICATION_AUDIT_METADATA_KEYS].sort());
    expect(event.metadata).toMatchObject({ templateId: 'tpl_email1', templateRevision: 1, templateEdited: false, placeholderKeys: ['contact_person', 'company_name'] });
    expect(JSON.stringify(event.metadata)).not.toMatch(/Asha|Acme|Hello|Dear/);
  });

  it('the template is re-read inside the transaction with FOR SHARE, after the lead lock', async () => {
    const k = communicationsKit({ templates: TEMPLATES });
    await k.service.dispatch('l1', templateBody(), composer(), KEY);
    const sql = k.tx.$queryRaw.mock.calls.map((call: any) => call[0].join('?'));
    expect(sql[0]).toContain('sales_leads');
    expect(sql[0]).toContain('FOR UPDATE');
    expect(sql.find((s: string) => s.includes('sales_crm_configurations'))).toContain('FOR SHARE');
  });

  it('a template edited after preview (revision moved) is 409 stale inside the transaction; nothing is written', async () => {
    const k = communicationsKit({ templates: TEMPLATES });
    // The unlocked pre-check sees revision 1; the in-transaction read sees revision 2.
    k.tx.$queryRaw.mockImplementation(async (strings: TemplateStringsArray) => (strings.join('?').includes('sales_crm_configurations')
      ? [{ config: { templates: [storedTemplate({ revision: 2, body: 'Changed body' })] } }]
      : [{ id: 'l1', ownerId: 'u1', deletedAt: null }]));
    expect(await failure(k.service.dispatch('l1', templateBody(), composer(), KEY))).toMatchObject({ status: 409, code: 'SALES_CRM_TEMPLATE_STALE' });
    expect(k.activities).toHaveLength(0);
    expect(k.keys).toHaveLength(0);
    expect(k.audit).toHaveLength(0);
  });

  it('a template deactivated before dispatch is 409 inactive; nothing is written', async () => {
    const k = communicationsKit({ templates: TEMPLATES });
    k.tx.$queryRaw.mockImplementation(async (strings: TemplateStringsArray) => (strings.join('?').includes('sales_crm_configurations')
      ? [{ config: { templates: [storedTemplate({ status: 'inactive' })] } }]
      : [{ id: 'l1', ownerId: 'u1', deletedAt: null }]));
    expect(await failure(k.service.dispatch('l1', templateBody(), composer(), KEY))).toMatchObject({ status: 409, code: 'SALES_CRM_TEMPLATE_INACTIVE' });
    expect(k.activities).toHaveLength(0);
  });

  it('D-19.10 on dispatch: a hidden placeholder is 403 with keys only, nothing written', async () => {
    const viewer = crmUser('a1', { role: 'ADMIN', actions: ['leads.activity.create'] });
    const k = communicationsKit({ templates: TEMPLATES, deals: [{ status: 'Active', valueNext: 99000 }] });
    const refused = await failure(k.service.dispatch('l1', templateBody({ templateId: 'tpl_email2', templateRevision: 4 }), viewer, KEY));
    expect(refused).toMatchObject({ status: 403, code: 'SALES_CRM_COMMUNICATION_PLACEHOLDER_FORBIDDEN', body: { keys: ['deal_value'] } });
    expect(JSON.stringify(refused.body)).not.toMatch(/99/);
    expect(k.activities).toHaveLength(0);
  });

  it('placeholder permission is re-evaluated inside the transaction with the current entitlement', async () => {
    // The request user carries deals.amount.view, but the entitlement read inside the transaction does not (PRE_SALES).
    const k = communicationsKit({ templates: TEMPLATES, deals: [{ status: 'Active', valueNext: 5000 }], lead: { ownerId: 'other' }, lockedOwnerId: 'other' });
    const viewer = crmUser('a1', { role: 'ADMIN', actions: ['leads.activity.create', 'deals.amount.view'] });
    const refused = await failure(k.service.dispatch('l1', templateBody({ templateId: 'tpl_email2', templateRevision: 4 }), viewer, KEY));
    expect(refused).toMatchObject({ status: 403, code: 'SALES_CRM_COMMUNICATION_PLACEHOLDER_FORBIDDEN' });
    expect(k.prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(k.activities).toHaveLength(0);
  });

  it('an edited template records templateEdited and still renders the edit through authorisation', async () => {
    const k = communicationsKit({ templates: TEMPLATES });
    const result = await k.service.dispatch('l1', templateBody({ subject: 'Quick note for {{contact_person}}', body: 'Hi {{contact_person}}, edited.' }), composer(), KEY);
    expect(result.record).toMatchObject({ subject: 'Quick note for Asha', body: 'Hi Asha, edited.', template: { edited: true } });
  });

  it('exact replay with a template returns the same record; a different revision with the same key is 409', async () => {
    const k = communicationsKit({ templates: TEMPLATES });
    const first = await k.service.dispatch('l1', templateBody(), composer(), KEY);
    const again = await k.service.dispatch('l1', templateBody(), composer(), KEY);
    expect(again).toMatchObject({ idempotentReplay: true, record: { id: first.record.id, template: { id: 'tpl_email1', revision: 1 } } });
    expect(await failure(k.service.dispatch('l1', templateBody({ templateRevision: 2 }), composer(), KEY))).toMatchObject({ status: 409, code: 'SALES_CRM_IDEMPOTENCY_CONFLICT' });
    expect(await failure(k.service.dispatch('l1', templateBody({ body: 'Different' }), composer(), KEY))).toMatchObject({ status: 409, code: 'SALES_CRM_IDEMPOTENCY_CONFLICT' });
    expect(k.activities).toHaveLength(1);
  });

  it('history marks a record whose template no longer exists as unavailable', async () => {
    const k = communicationsKit({ templates: TEMPLATES });
    await k.service.dispatch('l1', templateBody(), composer(), KEY);
    k.templateDoc.config.templates = [];
    const page = await k.service.history('l1', composer(), {});
    expect(page.items[0].template).toMatchObject({ id: 'tpl_email1', revision: 1, available: false });
  });

  // Deal details need deal access.
  const SELLS = ['leads.view', 'leads.activity.create', 'deals.work'];
  const seller = crmUser('u1', { actions: SELLS });

  it('empty placeholders: preview shows the [Label] fallback with canDispatch false; dispatch is 400 with keys only and consumes nothing; a retry after the data exists succeeds', async () => {
    const empty = storedTemplate({ id: 'tpl_empty', name: 'Value', subject: 'Deal for {{company_name}}', body: 'Deal value: {{deal_value}} ({{payment_status}}).' });
    const deals: any[] = [];
    const k = communicationsKit({ templates: [empty], deals, entitlementActions: SELLS });
    const preview = await k.service.preview('l1', { channel: 'email', destinationRef: 'lead.email', templateId: 'tpl_empty', templateRevision: 1 }, seller);
    expect(preview).toMatchObject({ body: 'Deal value: [Deal Value] ([Payment Status]).', emptyPlaceholders: ['deal_value', 'payment_status'], hiddenPlaceholders: [], canDispatch: false });
    const body = templateBody({ templateId: 'tpl_empty', templateRevision: 1 });
    const refused = await failure(k.service.dispatch('l1', body, seller, KEY));
    expect(refused).toMatchObject({ status: 400, code: 'SALES_CRM_COMMUNICATION_PLACEHOLDER_EMPTY', body: { keys: ['deal_value', 'payment_status'] } });
    expect(Object.keys(refused.body).sort()).toEqual(['code', 'keys', 'message']);
    expect(k.activities).toHaveLength(0);
    expect(k.keys).toHaveLength(0);
    expect(k.audit).toHaveLength(0);
    expect(k.followups).toHaveLength(0);
    // The data is supplied on the lead; the same key now succeeds (it was never consumed).
    deals.push({ status: 'Active', valueNext: 120000, paymentStatus: 'Pending' });
    const retried = await k.service.dispatch('l1', body, seller, KEY);
    expect(retried).toMatchObject({ idempotentReplay: false, record: { body: 'Deal value: ₹1,20,000 (Pending).' } });
    expect(k.activities).toHaveLength(1);
  });

  it('empty placeholders are also re-checked inside the transaction', async () => {
    const empty = storedTemplate({ id: 'tpl_empty', name: 'Value', subject: 'Deal for {{company_name}}', body: 'Deal value: {{deal_value}}.' });
    const deals: any[] = [{ status: 'Active', valueNext: 1000, paymentStatus: 'Paid' }];
    const k = communicationsKit({ templates: [empty], deals, entitlementActions: SELLS });
    // The deal disappears between the unlocked pass and the transaction.
    k.tx.deal = { findFirst: jest.fn(async () => null) };
    expect(await failure(k.service.dispatch('l1', templateBody({ templateId: 'tpl_empty', templateRevision: 1 }), seller, KEY))).toMatchObject({ status: 400, code: 'SALES_CRM_COMMUNICATION_PLACEHOLDER_EMPTY', body: { keys: ['deal_value'] } });
    expect(k.prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(k.activities).toHaveLength(0);
    expect(k.keys).toHaveLength(0);
  });

  it('manual-text dispatch is unchanged from slice 1', async () => {
    const k = communicationsKit({ templates: TEMPLATES });
    const result = await k.service.dispatch('l1', emailBody(), composer(), KEY);
    expect(result.record).toMatchObject({ subject: 'Workshop dates', template: { id: null, revision: null, edited: false, available: false } });
    expect(k.activities[0].stageDetails).toMatchObject({ templateId: null, templateRevision: null, placeholdersUsed: [] });
  });
});
