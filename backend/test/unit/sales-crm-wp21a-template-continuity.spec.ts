import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  SOURCE_TEMPLATE_BOOTSTRAP_RECORDS,
  SOURCE_TEMPLATE_BOOTSTRAP_VERSION,
  validatedSourceTemplateBootstrapRecords,
} from '../../src/modules/business/sales-crm/templates/template-continuity';

describe('WP-21A Slice 6 template continuity manifest', () => {
  it('preserves the exact six committed defaults with stable ids and two records per channel', () => {
    const records = validatedSourceTemplateBootstrapRecords();
    expect(records.map(({ id, name, channel, category }) => ({ id, name, channel, category }))).toEqual([
      { id: 'tpl-seed-teams-1', name: 'Lead Handoff', channel: 'teams', category: 'lead_handoff' },
      { id: 'tpl-seed-teams-2', name: 'Payment Escalation', channel: 'teams', category: 'payment_escalation' },
      { id: 'tpl-seed-email-1', name: 'Follow-up Reminder', channel: 'email', category: 'follow_up' },
      { id: 'tpl-seed-email-2', name: 'Proposal Submission', channel: 'email', category: 'proposal' },
      { id: 'tpl-seed-wa-1', name: 'Quick Follow-up', channel: 'whatsapp', category: 'quick_follow_up' },
      { id: 'tpl-seed-wa-2', name: 'Payment Reminder', channel: 'whatsapp', category: 'payment_reminder' },
    ]);
    expect(records.every((record) => record.sourceVersion === SOURCE_TEMPLATE_BOOTSTRAP_VERSION && record.status === 'active')).toBe(true);
    expect(records.reduce<Record<string, number>>((counts, record) => ({ ...counts, [record.channel]: (counts[record.channel] ?? 0) + 1 }), {})).toEqual({ teams: 2, email: 2, whatsapp: 2 });
    expect(records.every((record) => !('roleAccess' in record) && !('departmentAccess' in record) && !('teamAccess' in record))).toBe(true);
  });

  it('passes the same server validation as API-created templates and keeps the source content byte-stable', () => {
    const records = validatedSourceTemplateBootstrapRecords();
    expect(records).toHaveLength(SOURCE_TEMPLATE_BOOTSTRAP_RECORDS.length);
    expect(new Set(records.map((record) => record.id)).size).toBe(records.length);
    expect(new Set(records.map((record) => `${record.channel}:${record.name.toLocaleLowerCase('en')}`)).size).toBe(records.length);
    const canonical = SOURCE_TEMPLATE_BOOTSTRAP_RECORDS.map(({ id, name, channel, category, subject, body, status }) => ({ id, name, channel, category, subject, body, status }));
    expect(createHash('sha256').update(JSON.stringify(canonical)).digest('hex')).toBe('8f761211ff38c9e1b36ed1f6652fcead5c6632ae65a885cbdf3da65137d9a0a4');
  });

  it('returns fresh validated records and contains no application or provider behaviour', () => {
    const first = validatedSourceTemplateBootstrapRecords();
    first[0].name = 'Changed by a caller';
    expect(validatedSourceTemplateBootstrapRecords()[0].name).toBe('Lead Handoff');

    const source = readFileSync(resolve(__dirname, '../../src/modules/business/sales-crm/templates/template-continuity.ts'), 'utf8');
    expect(source).not.toMatch(/Prisma|SalesCrmConfiguration|writeCurrentDocument|insertSnapshot|fetch\(|axios|sendMail|webhook|process\.env/);
  });
});
