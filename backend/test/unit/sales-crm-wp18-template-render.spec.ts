import 'reflect-metadata';
import {
  CHANNEL_CATEGORY_OPTIONS,
  PLACEHOLDER_BY_KEY,
  SAMPLE_VALUES,
  TEMPLATE_CHANNELS,
  TEMPLATE_PLACEHOLDERS,
  templateCatalogue,
} from '../../src/modules/business/sales-crm/templates/template-catalog';
import { renderTemplate, scanPlaceholders } from '../../src/modules/business/sales-crm/templates/template-renderer';
import { validateTemplateContent } from '../../src/modules/business/sales-crm/templates/template-validation';

function errorBody(fn: () => unknown): any {
  try {
    fn();
  } catch (error: any) {
    return error.getResponse();
  }
  throw new Error('expected a throw');
}

/** Source TEMPLATE_VARIABLES (Pre_Sales_CRM frontend/src/types/communication.ts), minus `custom_field` (D9). */
const SOURCE_KEYS = [
  'lead_name', 'company_name', 'contact_person', 'lead_owner', 'email', 'phone', 'alternate_phone', 'whatsapp_number', 'latest_note', 'owner_name',
  'owner_email', 'requirement_title', 'deal_value', 'follow_up_date', 'meeting_link', 'payment_status', 'lead_stage', 'service_interest', 'sender_name',
  'sender_email', 'current_date',
];

/** The source renderer, verbatim in behaviour, for parity on known keys. */
function sourceRender(text: string, variables: Record<string, string>): string {
  let result = text;
  for (const v of TEMPLATE_PLACEHOLDERS) {
    const placeholder = `{{${v.key}}}`;
    if (result.includes(placeholder)) result = result.split(placeholder).join(variables[v.key] || `[${v.label}]`);
  }
  return result.replace(/\{\{(\w+)\}\}/g, (match, key) => variables[key] || match);
}

describe('WP-18 template catalogue', () => {
  it('keeps the 21 source placeholders in order and drops custom_field', () => {
    expect(TEMPLATE_PLACEHOLDERS.map((p) => p.key)).toEqual(SOURCE_KEYS);
    expect(PLACEHOLDER_BY_KEY.has('custom_field')).toBe(false);
  });

  it('tags contact and money placeholders for WP-19 redaction', () => {
    const tagged = (s: string) => TEMPLATE_PLACEHOLDERS.filter((p) => p.sensitivity === s).map((p) => p.key).sort();
    expect(tagged('contact')).toEqual(['alternate_phone', 'email', 'owner_email', 'phone', 'sender_email', 'whatsapp_number']);
    expect(tagged('money')).toEqual(['deal_value']);
  });

  it('keeps email, WhatsApp and Teams with the source category lists; call and location are dropped', () => {
    expect([...TEMPLATE_CHANNELS]).toEqual(['email', 'whatsapp', 'teams']);
    expect(CHANNEL_CATEGORY_OPTIONS.email).toEqual(['intro', 'follow_up', 'proposal', 'meeting_confirmation', 'payment_reminder', 'document_sharing', 'thank_you_email', 'custom']);
    expect(CHANNEL_CATEGORY_OPTIONS.whatsapp).toEqual(['quick_follow_up', 'meeting_reminder', 'proposal_reminder', 'payment_reminder', 'callback_request', 'document_reminder', 'thank_you_message', 'custom']);
    expect(CHANNEL_CATEGORY_OPTIONS.teams).toEqual(['lead_handoff', 'escalation', 'internal_note', 'manager_review', 'follow_up_assignment', 'sales_ops_handoff', 'payment_escalation', 'custom']);
  });

  it('the catalogue body lists channels, labelled categories, placeholders and limits, and no role access', () => {
    const catalogue = templateCatalogue();
    expect(catalogue.channels.map((c) => [c.key, c.hasSubject, c.bodyMax])).toEqual([['email', true, 5000], ['whatsapp', false, 4096], ['teams', true, 5000]]);
    expect(catalogue.channels[0].categories[0]).toEqual({ key: 'intro', label: 'Introduction' });
    expect(catalogue.placeholders).toHaveLength(21);
    expect(catalogue.limits).toEqual({ nameMax: 120, subjectMax: 250, placeholdersMax: 50, templatesMax: 200 });
    expect(JSON.stringify(catalogue)).not.toMatch(/roleAccess|ADMIN|MANAGER/);
  });

  it('has a fictitious sample value for every placeholder', () => {
    for (const key of SOURCE_KEYS) expect(SAMPLE_VALUES[key]).toBeTruthy();
    expect(Object.values(SAMPLE_VALUES).filter((v) => v.includes('@')).every((v) => v.endsWith('@example.com'))).toBe(true);
  });
});

describe('WP-18 template renderer', () => {
  it.each(SOURCE_KEYS)('matches the source renderer for {{%s}} with and without a value', (key) => {
    const text = `Hi {{${key}}}, again {{${key}}}.`;
    expect(renderTemplate(text, { [key]: 'VALUE' })).toBe(sourceRender(text, { [key]: 'VALUE' }));
    expect(renderTemplate(text, {})).toBe(sourceRender(text, {}));
  });

  it('accepts inner spaces', () => {
    expect(renderTemplate('Hi {{ contact_person }}!', { contact_person: 'Priya' })).toBe('Hi Priya!');
    expect(scanPlaceholders('{{  lead_name}} {{email }}').keys).toEqual(['lead_name', 'email']);
  });

  it('never expands a placeholder that appears inside a substituted value (no recursion)', () => {
    expect(renderTemplate('{{latest_note}}', { latest_note: '{{email}} {{custom}}', email: 'secret@example.com' })).toBe('{{email}} {{custom}}');
  });

  it('scans known, unknown and malformed keys, repeats once, in order', () => {
    const scan = scanPlaceholders('{{email}} {{nope}} {{email}}', '{{Lead-Name}} {{}} {{deal_value}}');
    expect(scan.keys).toEqual(['email', 'deal_value']);
    expect(scan.unknown).toEqual(['nope', 'Lead-Name', '']);
    expect(scan.occurrences).toBe(6);
    expect(scan.unbalanced).toBe(false);
  });

  it.each(['Hi {{email', 'Hi email}}', '{{a{b}}', 'x }} y {{'])('flags unbalanced braces in %p', (text) => {
    expect(scanPlaceholders(text).unbalanced).toBe(true);
  });

  it('leaves unknown keys untouched (the validator rejects them before rendering)', () => {
    expect(renderTemplate('{{unknown}}', {})).toBe('{{unknown}}');
  });
});

describe('WP-18 template validation', () => {
  const email = { name: ' Intro ', channel: 'email', category: 'intro', subject: ' Hello {{contact_person}} ', body: 'Dear {{contact_person}},\r\nWelcome.\n' };

  it('normalises a valid template and lists its placeholders', () => {
    expect(validateTemplateContent(email)).toEqual({ name: 'Intro', channel: 'email', category: 'intro', subject: 'Hello {{contact_person}}', body: 'Dear {{contact_person}},\nWelcome.', placeholders: ['contact_person'] });
  });

  it.each([
    ['an unknown channel', { ...email, channel: 'sms' }, 'SALES_CRM_SETTINGS_INVALID'],
    ['a dropped channel (call)', { ...email, channel: 'call' }, 'SALES_CRM_SETTINGS_INVALID'],
    ['a category of another channel', { ...email, category: 'lead_handoff' }, 'SALES_CRM_SETTINGS_INVALID'],
    ['an empty name', { ...email, name: '   ' }, 'SALES_CRM_SETTINGS_INVALID'],
    ['a name over 120', { ...email, name: 'x'.repeat(121) }, 'SALES_CRM_SETTINGS_INVALID'],
    ['a WhatsApp subject', { ...email, channel: 'whatsapp', category: 'quick_follow_up', subject: 'Hi' }, 'SALES_CRM_SETTINGS_INVALID'],
    ['a subject over 250', { ...email, subject: 'x'.repeat(251) }, 'SALES_CRM_SETTINGS_INVALID'],
    ['an empty body', { ...email, body: ' \n ' }, 'SALES_CRM_SETTINGS_INVALID'],
    ['an email body over 5000', { ...email, body: 'x'.repeat(5001) }, 'SALES_CRM_SETTINGS_INVALID'],
    ['a WhatsApp body over 4096', { ...email, channel: 'whatsapp', category: 'quick_follow_up', subject: '', body: 'x'.repeat(4097) }, 'SALES_CRM_SETTINGS_INVALID'],
    ['a script tag', { ...email, body: 'Hi <script>alert(1)</script>' }, 'SALES_CRM_TEMPLATE_CONTENT_REJECTED'],
    ['an iframe', { ...email, body: '<iframe src="x">' }, 'SALES_CRM_TEMPLATE_CONTENT_REJECTED'],
    ['any HTML tag', { ...email, body: 'Hi <b>there</b>' }, 'SALES_CRM_TEMPLATE_CONTENT_REJECTED'],
    ['an HTML comment', { ...email, body: 'Hi <!-- x -->' }, 'SALES_CRM_TEMPLATE_CONTENT_REJECTED'],
    ['a javascript: URL', { ...email, body: 'Open JavaScript :alert(1)'.replace(' :', ':') }, 'SALES_CRM_TEMPLATE_CONTENT_REJECTED'],
    ['a data: URL', { ...email, body: 'See data:text/html;base64,xx' }, 'SALES_CRM_TEMPLATE_CONTENT_REJECTED'],
    ['a tag in the subject', { ...email, subject: '<b>Hi</b>' }, 'SALES_CRM_TEMPLATE_CONTENT_REJECTED'],
    ['a tag in the name', { ...email, name: '<img>' }, 'SALES_CRM_TEMPLATE_CONTENT_REJECTED'],
    ['a NUL character', { ...email, body: 'a\u0000b' }, 'SALES_CRM_TEMPLATE_CONTENT_REJECTED'],
    ['a bell character', { ...email, body: 'a\u0007b' }, 'SALES_CRM_TEMPLATE_CONTENT_REJECTED'],
    ['a multi-line subject', { ...email, subject: 'a\nb' }, 'SALES_CRM_TEMPLATE_CONTENT_REJECTED'],
    ['unbalanced braces', { ...email, body: 'Hi {{contact_person' }, 'SALES_CRM_TEMPLATE_CONTENT_REJECTED'],
    ['more than 50 placeholders', { ...email, body: '{{email}} '.repeat(51) }, 'SALES_CRM_TEMPLATE_CONTENT_REJECTED'],
  ])('rejects %s', (_name, input, code) => {
    expect(errorBody(() => validateTemplateContent(input)).code).toBe(code);
  });

  it('allows plain-text comparisons like "< 5 days" and keeps tabs and newlines in the body', () => {
    expect(validateTemplateContent({ ...email, body: 'Reply in < 5 days.\n\tThanks' }).body).toBe('Reply in < 5 days.\n\tThanks');
  });

  it('lists every unknown placeholder, including custom_field', () => {
    expect(errorBody(() => validateTemplateContent({ ...email, subject: '{{custom_field}}', body: '{{nope}} {{email}}' }))).toEqual(expect.objectContaining({ code: 'SALES_CRM_TEMPLATE_PLACEHOLDER_UNKNOWN', keys: ['custom_field', 'nope'] }));
  });

  it('a preview draft needs no name or category', () => {
    expect(validateTemplateContent({ channel: 'teams', body: 'Handoff for {{lead_name}}' }, { forPreview: true }).placeholders).toEqual(['lead_name']);
  });
});
