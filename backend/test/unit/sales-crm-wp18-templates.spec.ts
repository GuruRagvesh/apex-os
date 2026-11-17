import 'reflect-metadata';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { TEMPLATE_ACTIONS, TemplatesService } from '../../src/modules/business/sales-crm/templates/templates.service';
import { createSettingsFake } from '../helpers/sales-crm-wp18-fixtures';

async function rejection(promise: Promise<unknown>): Promise<{ status: number; body: any }> {
  try {
    await promise;
  } catch (error: any) {
    return { status: error.getStatus(), body: error.getResponse() };
  }
  throw new Error('expected a rejection');
}

const intro = { name: 'Intro', channel: 'email', category: 'intro', subject: 'Hello {{contact_person}}', body: 'Dear {{contact_person}}, welcome.' };

describe('WP-18 templates service', () => {
  function setup() {
    const fake = createSettingsFake();
    const service = new TemplatesService(fake.db, fake.audit as any, new SalesCrmIdempotencyService(fake.db), fake.events as any);
    return { fake, service };
  }
  const docRow = (fake: ReturnType<typeof createSettingsFake>) => fake.configs.find((row) => row.key === 'communication-templates');
  const snapshotRows = (fake: ReturnType<typeof createSettingsFake>) => fake.configs.filter((row) => row.key.startsWith('communication-templates@v'));

  it('starts empty (D11: no seeds)', async () => {
    const { service } = setup();
    expect(await service.list({ page: 1, pageSize: 25 } as any)).toEqual({ items: [], total: 0, page: 1, pageSize: 25 });
  });

  it('creates an inactive revision-1 template with a snapshot and one audit row, in one transaction under the locks', async () => {
    const { fake, service } = setup();
    const created: any = await service.create(intro as any, 'admin');
    expect(created).toEqual(expect.objectContaining({ name: 'Intro', channel: 'email', status: 'inactive', revision: 1, placeholders: ['contact_person'], createdBy: { id: 'admin', name: 'Asha Admin' } }));
    expect(created.id).toMatch(/^tpl_[a-f0-9]{32}$/);
    expect(docRow(fake)!.version).toBe(1);
    expect(snapshotRows(fake).map((r) => [r.key, r.config.changeType, r.config.templateId])).toEqual([['communication-templates@v000001', 'create', created.id]]);
    expect(fake.auditRows).toEqual([expect.objectContaining({ action: TEMPLATE_ACTIONS.created, entityType: 'sales_crm.communication_template', entityId: created.id, before: null })]);
    expect(fake.locks.slice(0, 2)).toEqual(['advisory:sales-crm-settings:communication-templates', 'row:communication-templates']);
    expect(fake.events.deliverAfterCommit).toHaveBeenCalledWith([]);
  });

  it('names are unique per channel, case-insensitively; the same name on another channel is fine', async () => {
    const { fake, service } = setup();
    await service.create(intro as any, 'admin');
    const failure = await rejection(service.create({ ...intro, name: 'INTRO' } as any, 'admin'));
    expect(failure).toEqual({ status: 409, body: expect.objectContaining({ code: 'SALES_CRM_TEMPLATE_NAME_TAKEN' }) });
    await service.create({ ...intro, channel: 'teams', category: 'internal_note' } as any, 'admin');
    expect(readTemplates(fake)).toHaveLength(2);
  });

  it('content is validated before the transaction', async () => {
    const { fake, service } = setup();
    expect((await rejection(service.create({ ...intro, body: '<b>x</b>' } as any, 'admin'))).body.code).toBe('SALES_CRM_TEMPLATE_CONTENT_REJECTED');
    expect((await rejection(service.create({ ...intro, body: '{{nope}}' } as any, 'admin'))).body).toEqual(expect.objectContaining({ code: 'SALES_CRM_TEMPLATE_PLACEHOLDER_UNKNOWN', keys: ['nope'] }));
    expect(fake.db.$transaction).not.toHaveBeenCalled();
  });

  it('a create retried with the same idempotency key returns the first template and writes once', async () => {
    const { fake, service } = setup();
    const first: any = await service.create(intro as any, 'admin', 'tpl-create-0001');
    const again: any = await service.create(intro as any, 'admin', 'tpl-create-0001');
    expect(again.id).toBe(first.id);
    expect(readTemplates(fake)).toHaveLength(1);
    expect((await rejection(service.create({ ...intro, name: 'Other' } as any, 'admin', 'tpl-create-0001'))).body.code).toBe('SALES_CRM_IDEMPOTENCY_CONFLICT');
  });

  it('refuses a 201st template', async () => {
    const { fake, service } = setup();
    fake.configs.push({ id: 'doc', key: 'communication-templates', version: 7, config: { templates: Array.from({ length: 200 }, (_, i) => ({ id: `t${i}`, name: `T${i}`, channel: 'email', category: 'intro', subject: '', body: 'x', status: 'inactive', revision: 1, createdAt: '', createdById: 'admin', updatedAt: '', updatedById: 'admin' })) }, updatedById: null, createdAt: new Date(), updatedAt: new Date() });
    expect((await rejection(service.create(intro as any, 'admin'))).body.code).toBe('SALES_CRM_SETTINGS_INVALID');
  });

  it('update needs the current revision, bumps it, audits only the changed fields and snapshots the template', async () => {
    const { fake, service } = setup();
    const created: any = await service.create(intro as any, 'admin');
    const updated: any = await service.update(created.id, { ...intro, body: 'Hi {{contact_person}}.', expectedRevision: 1, reason: 'Shorter' } as any, 'manager');
    expect(updated).toEqual(expect.objectContaining({ revision: 2, body: 'Hi {{contact_person}}.', updatedBy: { id: 'manager', name: 'Manoj Manager' } }));
    expect(fake.auditRows[1]).toEqual(expect.objectContaining({ action: TEMPLATE_ACTIONS.updated, before: { body: 'Dear {{contact_person}}, welcome.' }, after: { body: 'Hi {{contact_person}}.' }, metadata: expect.objectContaining({ reason: 'Shorter', revision: 2 }) }));
    expect(snapshotRows(fake).map((r) => r.config.snapshot.revision)).toEqual([1, 2]);
    const stale = await rejection(service.update(created.id, { ...intro, body: 'Late', expectedRevision: 1 } as any, 'admin'));
    expect(stale).toEqual({ status: 409, body: expect.objectContaining({ code: 'SALES_CRM_SETTINGS_STALE', currentRevision: 2 }) });
  });

  it('an identical update writes nothing and keeps the revision', async () => {
    const { fake, service } = setup();
    const created: any = await service.create(intro as any, 'admin');
    const same: any = await service.update(created.id, { ...intro, subject: ' Hello {{contact_person}} ', expectedRevision: 1 } as any, 'admin');
    expect(same.revision).toBe(1);
    expect(snapshotRows(fake)).toHaveLength(1);
    expect(fake.auditRows).toHaveLength(1);
  });

  it('updating one template does not invalidate another template\'s revision', async () => {
    const { service } = setup();
    const a: any = await service.create(intro as any, 'admin');
    const b: any = await service.create({ ...intro, name: 'Follow up', category: 'follow_up' } as any, 'admin');
    await service.update(a.id, { ...intro, body: 'Changed A', expectedRevision: 1 } as any, 'admin');
    const updatedB: any = await service.update(b.id, { ...intro, name: 'Follow up', category: 'follow_up', body: 'Changed B', expectedRevision: 1 } as any, 'manager');
    expect(updatedB.revision).toBe(2);
  });

  it('an unknown template id is 404 SALES_CRM_TEMPLATE_NOT_FOUND on every route', async () => {
    const { service } = setup();
    for (const call of [service.get('missing'), service.update('missing', { ...intro, expectedRevision: 1 } as any, 'admin'), service.setStatus('missing', { status: 'active', expectedRevision: 1 } as any, 'admin'), service.versions('missing', { limit: 20 } as any), service.preview({ templateId: 'missing' } as any)]) {
      expect(await rejection(call)).toEqual({ status: 404, body: expect.objectContaining({ code: 'SALES_CRM_TEMPLATE_NOT_FOUND' }) });
    }
  });

  it('activates and deactivates with a revision check; repeating the current status is a no-op', async () => {
    const { fake, service } = setup();
    const created: any = await service.create(intro as any, 'admin');
    const active: any = await service.setStatus(created.id, { status: 'active', expectedRevision: 1 } as any, 'admin');
    expect(active).toEqual(expect.objectContaining({ status: 'active', revision: 2 }));
    const again: any = await service.setStatus(created.id, { status: 'active', expectedRevision: 1 } as any, 'admin');
    expect(again.revision).toBe(2);
    expect((await rejection(service.setStatus(created.id, { status: 'inactive', expectedRevision: 1 } as any, 'admin'))).body.code).toBe('SALES_CRM_SETTINGS_STALE');
    await service.setStatus(created.id, { status: 'inactive', expectedRevision: 2, reason: 'Paused' } as any, 'admin');
    expect(fake.auditRows.map((r) => r.action)).toEqual([TEMPLATE_ACTIONS.created, TEMPLATE_ACTIONS.activated, TEMPLATE_ACTIONS.deactivated]);
    expect(snapshotRows(fake).map((r) => r.config.changeType)).toEqual(['create', 'status', 'status']);
  });

  it('lists with filters, search and paging, without bodies', async () => {
    const { service } = setup();
    const a: any = await service.create(intro as any, 'admin');
    await service.create({ name: 'Ping', channel: 'whatsapp', category: 'quick_follow_up', body: 'Hi {{contact_person}}' } as any, 'admin');
    await service.setStatus(a.id, { status: 'active', expectedRevision: 1 } as any, 'admin');
    const all = await service.list({ page: 1, pageSize: 25 } as any);
    expect(all.total).toBe(2);
    expect(all.items[0]).not.toHaveProperty('body');
    expect((await service.list({ channel: 'whatsapp', page: 1, pageSize: 25 } as any)).items.map((i) => i.name)).toEqual(['Ping']);
    expect((await service.list({ status: 'active', page: 1, pageSize: 25 } as any)).items.map((i) => i.name)).toEqual(['Intro']);
    expect((await service.list({ search: 'pin', page: 1, pageSize: 25 } as any)).items.map((i) => i.name)).toEqual(['Ping']);
    const paged = await service.list({ page: 2, pageSize: 1 } as any);
    expect(paged).toEqual(expect.objectContaining({ total: 2, page: 2, pageSize: 1 }));
    expect(paged.items).toHaveLength(1);
  });

  it('lists one template\'s revisions newest first with an opaque cursor', async () => {
    const { service } = setup();
    const a: any = await service.create(intro as any, 'admin');
    await service.create({ ...intro, name: 'Other' } as any, 'admin');
    await service.update(a.id, { ...intro, body: 'Second', expectedRevision: 1, reason: 'Edit' } as any, 'manager');
    await service.setStatus(a.id, { status: 'active', expectedRevision: 2 } as any, 'admin');
    const first = await service.versions(a.id, { limit: 2 } as any);
    expect(first.items.map((i) => [i.revision, i.changeType, i.status])).toEqual([[3, 'status', 'active'], [2, 'update', 'inactive']]);
    expect(first.items[1]).toEqual(expect.objectContaining({ body: 'Second', reason: 'Edit', changedBy: { id: 'manager', name: 'Manoj Manager' } }));
    const second = await service.versions(a.id, { limit: 2, cursor: first.nextCursor } as any);
    expect(second.items.map((i) => i.revision)).toEqual([1]);
    expect(second.nextCursor).toBeNull();
  });

  it('previews a saved template or a draft with sample data only, and writes nothing', async () => {
    const { fake, service } = setup();
    const a: any = await service.create(intro as any, 'admin');
    const before = fake.configs.length;
    expect(await service.preview({ templateId: a.id } as any)).toEqual({ subject: 'Hello Priya Sample', body: 'Dear Priya Sample, welcome.', placeholdersUsed: ['contact_person'] });
    expect(await service.preview({ channel: 'whatsapp', body: 'Deal {{deal_value}} for {{lead_name}}' } as any)).toEqual({ subject: '', body: 'Deal ₹1,50,000 for Sample Lead Pvt Ltd', placeholdersUsed: ['deal_value', 'lead_name'] });
    expect(fake.configs.length).toBe(before);
    expect((await rejection(service.preview({ channel: 'email', body: '{{nope}}' } as any))).body.code).toBe('SALES_CRM_TEMPLATE_PLACEHOLDER_UNKNOWN');
    expect((await rejection(service.preview({ templateId: a.id, body: 'x' } as any))).body.code).toBe('SALES_CRM_SETTINGS_INVALID');
    expect((await rejection(service.preview({ channel: 'email' } as any))).body.code).toBe('SALES_CRM_SETTINGS_INVALID');
  });

  it('a failed audit write rolls back the template, the snapshot and the document', async () => {
    const { fake, service } = setup();
    fake.audit.record.mockRejectedValueOnce(new Error('audit down'));
    await expect(service.create(intro as any, 'admin')).rejects.toThrow('audit down');
    expect(fake.configs).toHaveLength(0);
  });

  it('no template code can reach an outbound channel (no email, HTTP, WhatsApp or Teams import)', () => {
    const dir = join(__dirname, '../../src/modules/business/sales-crm/templates');
    const files = [...readdirSync(dir).filter((f) => f.endsWith('.ts')).map((f) => join(dir, f)), ...readdirSync(join(dir, 'dto')).map((f) => join(dir, 'dto', f))];
    const source = files.map((file) => readFileSync(file, 'utf8')).join('\n');
    expect(source).not.toMatch(/from ['"][^'"]*(platform\/email|mailer|nodemailer|axios|node-fetch|whatsapp|teams|notification|realtime|gateway)[^'"]*['"]/i);
    expect(source).not.toMatch(/\bfetch\(|https?\.request|sendMail/);
  });
});

function readTemplates(fake: ReturnType<typeof createSettingsFake>) {
  return fake.configs.find((row) => row.key === 'communication-templates')?.config.templates ?? [];
}
