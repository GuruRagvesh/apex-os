import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { DEAL_PAYMENT_STATUSES, DEAL_STAGES } from '../../src/modules/business/sales-crm/deals/deal.constants';
import { LEAD_STAGES } from '../../src/modules/business/sales-crm/leads/lead.constants';
import { REQUIREMENT_STATUSES } from '../../src/modules/business/sales-crm/requirements/requirement.constants';
import {
  EDITABLE_CONFIG_KEYS,
  READ_ONLY_CONFIG_KEYS,
  defaultEditableConfig,
  readOnlyVocabularies,
} from '../../src/modules/business/sales-crm/settings/crm-configuration.defaults';
import {
  CONFIGURATION_MAX_BYTES,
  assertConfigurationSize,
  changedConfigurationKeys,
  configurationFromSnapshot,
  readStoredConfiguration,
  validateConfigurationPatch,
} from '../../src/modules/business/sales-crm/settings/crm-configuration.schema';
import { CONFIGURATION_RESTORED_ACTION, CONFIGURATION_UPDATED_ACTION, CrmConfigurationService } from '../../src/modules/business/sales-crm/settings/crm-configuration.service';
import { assertCurrentKey, isSnapshotKey, snapshotKey } from '../../src/modules/business/sales-crm/settings/settings-documents.repository';
import { createSettingsFake } from '../helpers/sales-crm-wp18-fixtures';

function errorBody(fn: () => unknown): any {
  try {
    fn();
  } catch (error: any) {
    return error.getResponse();
  }
  throw new Error('expected a throw');
}

async function rejection(promise: Promise<unknown>): Promise<{ status: number; body: any }> {
  try {
    await promise;
  } catch (error: any) {
    return { status: error.getStatus(), body: error.getResponse() };
  }
  throw new Error('expected a rejection');
}

/** The source defaults (Pre_Sales_CRM backend/src/settings/default-crm-config.ts), minus the retired role_permissions. */
const SOURCE_DEFAULTS = {
  sla_profile_sharing: 24,
  sla_req_response: 48,
  sla_follow_up: 24,
  sla_payment_follow_up: 72,
  sla_sourcing: 48,
  // Added by Apex for the client journey board (Phase 3); not in the source CRM.
  journey_stuck_days: { follow_up: 3, proposal: 7 },
  sla_rules: [],
  duplicate_rules: [
    { id: 'dr-1', collection: 'leads', fields: ['email'], action: 'reject' },
    { id: 'dr-2', collection: 'leads', fields: ['phone'], action: 'flag' },
  ],
  follow_up_rules: [],
  notification_rules: [],
  import_mappings: [],
  form_templates: [],
  proposal_templates: [],
  invoice_settings: { prefix: 'INV-', next_number: 1001, tax_rate: 18, currency: 'INR', payment_terms: 'Net 30' },
};

const slaRule = { id: 'sla-1', name: 'First response', entity: 'leads', start_condition: 'created', stop_condition: 'contacted', priority: 'High', response_time: 4, resolution_time: 24, business_hours: true, calendar_hours: false, escalation_rules: 'manager', warning_threshold: 75, breach_threshold: 100, notification_rules: 'owner' };

describe('WP-18 configuration: defaults parity', () => {
  it('ports the source defaults exactly, without role_permissions', () => {
    expect(defaultEditableConfig()).toEqual(SOURCE_DEFAULTS);
    expect(Object.keys(defaultEditableConfig())).not.toContain('role_permissions');
  });

  it('returns a fresh copy every time', () => {
    const first = defaultEditableConfig();
    (first.duplicate_rules as any[]).push({});
    expect(defaultEditableConfig().duplicate_rules).toHaveLength(2);
  });

  it('serves the read-only vocabularies from the Apex constants, service lines from master data', () => {
    const vocab = readOnlyVocabularies(['Cloud Services']);
    expect(vocab.lead_statuses).toEqual([...LEAD_STAGES]);
    expect(vocab.requirement_statuses).toEqual([...REQUIREMENT_STATUSES]);
    expect(vocab.deal_statuses).toEqual([...DEAL_STAGES]);
    expect(vocab.payment_statuses).toEqual([...DEAL_PAYMENT_STATUSES]);
    expect(vocab.pipeline_stages).toEqual(['New', 'Qualification', 'Proposal', 'Negotiation', 'Closed Won', 'Closed Lost']);
    expect(vocab.service_lines).toEqual(['Cloud Services']);
    expect(Object.keys(vocab).sort()).toEqual([...READ_ONLY_CONFIG_KEYS].sort());
  });

  it('every default passes its own validation', () => {
    expect(validateConfigurationPatch(defaultEditableConfig())).toEqual(SOURCE_DEFAULTS);
  });
});

describe('WP-18 configuration: per-key validation', () => {
  it.each(['sla_profile_sharing', 'sla_req_response', 'sla_follow_up', 'sla_payment_follow_up', 'sla_sourcing'])('%s is whole hours 1-720', (key) => {
    expect(validateConfigurationPatch({ [key]: 1 })).toEqual({ [key]: 1 });
    expect(validateConfigurationPatch({ [key]: 720 })).toEqual({ [key]: 720 });
    for (const bad of [0, 721, 1.5, '24', null, -1]) {
      const body = errorBody(() => validateConfigurationPatch({ [key]: bad }));
      expect(body.code).toBe('SALES_CRM_SETTINGS_INVALID');
      expect(body.errors[0].path).toBe(`config.${key}`);
    }
  });

  it('accepts a full SLA rule and trims its text', () => {
    expect(validateConfigurationPatch({ sla_rules: [{ ...slaRule, name: '  First response  ' }] })).toEqual({ sla_rules: [slaRule] });
  });

  it.each([
    ['a missing field', { sla_rules: [{ ...slaRule, priority: undefined }] }, 'config.sla_rules[0].priority'],
    ['an unknown field', { sla_rules: [{ ...slaRule, extra: 1 }] }, 'config.sla_rules[0].extra'],
    ['a bad priority', { sla_rules: [{ ...slaRule, priority: 'Urgent' }] }, 'config.sla_rules[0].priority'],
    ['an over-long string', { sla_rules: [{ ...slaRule, name: 'x'.repeat(201) }] }, 'config.sla_rules[0].name'],
    ['a newline in single-line text', { sla_rules: [{ ...slaRule, name: 'a\nb' }] }, 'config.sla_rules[0].name'],
    ['a control character', { sla_rules: [{ ...slaRule, name: 'a\u0007b' }] }, 'config.sla_rules[0].name'],
    ['a bad rule id', { sla_rules: [{ ...slaRule, id: 'has space' }] }, 'config.sla_rules[0].id'],
    ['duplicate rule ids', { sla_rules: [slaRule, slaRule] }, 'config.sla_rules'],
    ['too many SLA rules', { sla_rules: Array.from({ length: 101 }, (_, i) => ({ ...slaRule, id: `r${i}` })) }, 'config.sla_rules'],
    ['a merge duplicate rule (not supported in Apex)', { duplicate_rules: [{ id: 'd', collection: 'leads', fields: ['email'], action: 'merge' }] }, 'config.duplicate_rules[0].action'],
    ['a duplicate rule on an unknown collection', { duplicate_rules: [{ id: 'd', collection: 'users', fields: ['email'], action: 'flag' }] }, 'config.duplicate_rules[0].collection'],
    ['a duplicate rule on a non-allowlisted field', { duplicate_rules: [{ id: 'd', collection: 'leads', fields: ['password_hash'], action: 'flag' }] }, 'config.duplicate_rules[0].fields[0]'],
    ['a duplicate rule without fields', { duplicate_rules: [{ id: 'd', collection: 'leads', fields: [], action: 'flag' }] }, 'config.duplicate_rules[0].fields'],
    ['more than 20 duplicate rules', { duplicate_rules: Array.from({ length: 21 }, (_, i) => ({ id: `d${i}`, collection: 'leads', fields: ['email'], action: 'flag' })) }, 'config.duplicate_rules'],
    ['a follow-up interval above a year', { follow_up_rules: [{ id: 'f', name: 'n', trigger: 't', interval_days: 366, max_attempts: 1 }] }, 'config.follow_up_rules[0].interval_days'],
    ['a notification rule without an event', { notification_rules: [{ id: 'n', event: ' ', channels: [], recipients: [] }] }, 'config.notification_rules[0].event'],
    ['an import mapping field over 100', { import_mappings: [{ id: 'm', source_field: 'x'.repeat(101), target_field: 't', collection: 'leads' }] }, 'config.import_mappings[0].source_field'],
    ['more than 200 import mappings', { import_mappings: Array.from({ length: 201 }, (_, i) => ({ id: `m${i}`, source_field: 's', target_field: 't', collection: 'leads' })) }, 'config.import_mappings'],
    ['more than 50 form templates', { form_templates: Array.from({ length: 51 }, (_, i) => `t${i}`) }, 'config.form_templates'],
    ['an empty proposal template', { proposal_templates: [''] }, 'config.proposal_templates[0]'],
    ['an invoice prefix over 10', { invoice_settings: { ...SOURCE_DEFAULTS.invoice_settings, prefix: 'x'.repeat(11) } }, 'config.invoice_settings.prefix'],
    ['an invoice number of 0', { invoice_settings: { ...SOURCE_DEFAULTS.invoice_settings, next_number: 0 } }, 'config.invoice_settings.next_number'],
    ['a stuck limit of 0 days', { journey_stuck_days: { follow_up: 0, proposal: 7 } }, 'config.journey_stuck_days.follow_up'],
    ['a stuck limit missing', { journey_stuck_days: { follow_up: 3 } }, 'config.journey_stuck_days.proposal'],
    ['a tax rate above 100', { invoice_settings: { ...SOURCE_DEFAULTS.invoice_settings, tax_rate: 101 } }, 'config.invoice_settings.tax_rate'],
    ['a bad currency', { invoice_settings: { ...SOURCE_DEFAULTS.invoice_settings, currency: 'RUPEE' } }, 'config.invoice_settings.currency'],
    ['invoice settings missing a field', { invoice_settings: { prefix: 'INV-' } }, 'config.invoice_settings.next_number'],
    ['an unknown key', { theme: 'dark' }, 'config.theme'],
  ])('rejects %s', (_name, input, path) => {
    const body = errorBody(() => validateConfigurationPatch(input));
    expect(body.code).toBe('SALES_CRM_SETTINGS_INVALID');
    expect(body.errors.map((e: any) => e.path)).toEqual(expect.arrayContaining([path]));
  });

  it('upper-cases the invoice currency', () => {
    expect((validateConfigurationPatch({ invoice_settings: { ...SOURCE_DEFAULTS.invoice_settings, currency: 'usd' } }) as any).invoice_settings.currency).toBe('USD');
  });

  it.each([...READ_ONLY_CONFIG_KEYS, 'role_permissions'])('refuses the read-only or retired key %s', (key) => {
    const body = errorBody(() => validateConfigurationPatch({ sla_follow_up: 12, [key]: [] }));
    expect(body).toEqual(expect.objectContaining({ code: 'SALES_CRM_SETTINGS_READ_ONLY_KEY', keys: [key] }));
  });

  it.each([
    ['apiKey', { notification_rules: [{ id: 'n', event: 'e', channels: [], recipients: [], apiKey: 'x' }] }],
    ['password', { invoice_settings: { ...SOURCE_DEFAULTS.invoice_settings, password: 'x' } }],
    ['smtp_token (deep)', { sla_rules: [{ ...slaRule, smtp_token: 'x' }] }],
  ])('refuses a nested credential key (%s)', (_name, input) => {
    const body = errorBody(() => validateConfigurationPatch(input));
    expect(body.code).toBe('SALES_CRM_SETTINGS_INVALID');
    expect(body.errors[0].message).toMatch(/credentials/);
  });

  it('refuses a non-object or empty config', () => {
    expect(errorBody(() => validateConfigurationPatch([])).code).toBe('SALES_CRM_SETTINGS_INVALID');
    expect(errorBody(() => validateConfigurationPatch({})).code).toBe('SALES_CRM_SETTINGS_INVALID');
    expect(errorBody(() => validateConfigurationPatch(null)).code).toBe('SALES_CRM_SETTINGS_INVALID');
  });

  it('caps the whole document at 256 KB', () => {
    const config = defaultEditableConfig();
    expect(() => assertConfigurationSize(config)).not.toThrow();
    (config as any).form_templates = ['x'.repeat(CONFIGURATION_MAX_BYTES)];
    expect(errorBody(() => assertConfigurationSize(config)).code).toBe('SALES_CRM_SETTINGS_INVALID');
  });
});

describe('WP-18 configuration: stored rows and snapshots', () => {
  it('fills defaults for a missing row and ignores read-only and retired keys of a migrated source row', () => {
    expect(readStoredConfiguration(undefined)).toEqual({ config: SOURCE_DEFAULTS, defaultedKeys: [] });
    const migrated = { ...SOURCE_DEFAULTS, sla_follow_up: 12, lead_statuses: ['X'], role_permissions: { ADMIN: {} } };
    const read = readStoredConfiguration(migrated);
    expect(read.config.sla_follow_up).toBe(12);
    expect(read.config).not.toHaveProperty('lead_statuses');
    expect(read.config).not.toHaveProperty('role_permissions');
  });

  it('shows the default for an invalid stored value and says which key', () => {
    const read = readStoredConfiguration({ sla_follow_up: 'soon', invoice_settings: { prefix: 'A', next_number: 1, tax_rate: 5, currency: 'INR', payment_terms: '', api_key: 'x' } });
    expect(read.config.sla_follow_up).toBe(24);
    expect(read.config.invoice_settings).toEqual(SOURCE_DEFAULTS.invoice_settings);
    expect(read.defaultedKeys).toEqual(['sla_follow_up', 'invoice_settings']);
  });

  it('restoring a snapshot drops keys that are now read-only or retired and lists them', () => {
    const restored = configurationFromSnapshot({ ...SOURCE_DEFAULTS, sla_sourcing: 10, service_lines: ['x'], role_permissions: {} });
    expect(restored.config.sla_sourcing).toBe(10);
    expect(restored.droppedKeys.sort()).toEqual(['role_permissions', 'service_lines']);
  });

  it('lists only the keys whose values changed, independent of key order', () => {
    const before = defaultEditableConfig();
    const after = { ...before, invoice_settings: { payment_terms: 'Net 30', currency: 'INR', tax_rate: 18, next_number: 1001, prefix: 'INV-' }, sla_sourcing: 50 };
    expect(changedConfigurationKeys(before, after)).toEqual(['sla_sourcing']);
  });

  it('builds zero-padded snapshot keys and never accepts a snapshot key as a current document', () => {
    expect(snapshotKey('default', 1)).toBe('default@v000001');
    expect(snapshotKey('company-profile', 123456)).toBe('company-profile@v123456');
    expect(snapshotKey('communication-templates', 1).length).toBeLessThanOrEqual(50);
    expect(isSnapshotKey('default@v000001')).toBe(true);
    expect(isSnapshotKey('default')).toBe(false);
    expect(() => assertCurrentKey('default@v000001')).toThrow();
    expect(() => snapshotKey('default', 0)).toThrow();
    expect(() => snapshotKey('default', 1_000_000)).toThrow();
  });

  it('has no code path that updates or deletes a settings row other than the version-checked current write (immutability)', () => {
    const dir = join(__dirname, '../../src/modules/business/sales-crm/settings');
    const sources = ['settings-documents.repository.ts', 'crm-configuration.service.ts', 'company-profile.service.ts'].map((file) => readFileSync(join(dir, file), 'utf8')).join('\n');
    const configurationWrites = sources.match(/salesCrmConfiguration\.(update|updateMany|upsert|delete|deleteMany)\b/g) ?? [];
    expect(configurationWrites).toEqual(['salesCrmConfiguration.updateMany']);
    expect(sources).not.toMatch(/\$executeRaw[^`]*`[^`]*(UPDATE|DELETE)/i);
  });
});

describe('WP-18 configuration service', () => {
  function setup() {
    const fake = createSettingsFake();
    const idempotency = new SalesCrmIdempotencyService(fake.db);
    const service = new CrmConfigurationService(fake.db, fake.audit as any, idempotency, fake.events as any);
    return { fake, service };
  }

  it('GET with no row returns version 0, the defaults and the read-only vocabularies', async () => {
    const { service } = setup();
    const result = await service.get();
    expect(result).toEqual(expect.objectContaining({ key: 'default', version: 0, updatedAt: null, updatedBy: null, editable: SOURCE_DEFAULTS, defaultedKeys: [] }));
    expect(result.readOnly.service_lines).toEqual(['Cloud Services', 'Cybersecurity']);
    expect(result).not.toHaveProperty('editable.role_permissions');
  });

  it('the first save needs expectedVersion 0 and creates version 1, its snapshot and one audit row in one transaction', async () => {
    const { fake, service } = setup();
    const result = await service.update({ expectedVersion: 0, reason: 'Initial SLA', config: { sla_follow_up: 12 } } as any, 'admin');
    expect(result.version).toBe(1);
    expect(result.editable.sla_follow_up).toBe(12);
    expect(result.updatedBy).toEqual({ id: 'admin', name: 'Asha Admin' });
    expect(fake.configs.map((row) => row.key)).toEqual(['default', 'default@v000001']);
    const snapshot = fake.configs[1];
    expect(snapshot.version).toBe(1);
    expect(snapshot.updatedById).toBe('admin');
    expect(snapshot.config).toEqual(expect.objectContaining({ kind: 'snapshot', documentKey: 'default', changeType: 'create', reason: 'Initial SLA' }));
    expect(snapshot.config.snapshot.sla_follow_up).toBe(12);
    expect(fake.auditRows).toEqual([
      expect.objectContaining({ actorId: 'admin', action: CONFIGURATION_UPDATED_ACTION, entityType: 'sales_crm.settings', entityId: 'default', before: { sla_follow_up: 24 }, after: { sla_follow_up: 12 }, metadata: { reason: 'Initial SLA', changedKeys: ['sla_follow_up'], version: 1 } }),
    ]);
    expect(fake.db.$transaction).toHaveBeenCalledTimes(1);
    expect(fake.events.deliverAfterCommit).not.toHaveBeenCalled();
  });

  it('takes the settings advisory lock before the row lock', async () => {
    const { fake, service } = setup();
    await service.update({ expectedVersion: 0, reason: 'Initial', config: { sla_follow_up: 12 } } as any, 'admin');
    expect(fake.locks.slice(0, 2)).toEqual(['advisory:sales-crm-settings:default', 'row:default']);
  });

  it('a stale expectedVersion is 409 with the current version and writes nothing', async () => {
    const { fake, service } = setup();
    await service.update({ expectedVersion: 0, reason: 'Initial', config: { sla_follow_up: 12 } } as any, 'admin');
    const before = fake.configs.length;
    const failure = await rejection(service.update({ expectedVersion: 0, reason: 'Again', config: { sla_follow_up: 10 } } as any, 'manager'));
    expect(failure.status).toBe(409);
    expect(failure.body).toEqual(expect.objectContaining({ code: 'SALES_CRM_SETTINGS_STALE', currentVersion: 1 }));
    expect(fake.configs).toHaveLength(before);
    expect(fake.auditRows).toHaveLength(1);
  });

  it('a retried identical save after success gets 409 whose currentVersion is its own new version', async () => {
    const { service } = setup();
    const body = { expectedVersion: 0, reason: 'Initial', config: { sla_follow_up: 12 } } as any;
    const first = await service.update(body, 'admin');
    const retry = await rejection(service.update(body, 'admin'));
    expect(retry.body.currentVersion).toBe(first.version);
  });

  it('a no-op save returns the current version without writing a version, snapshot or audit row', async () => {
    const { fake, service } = setup();
    await service.update({ expectedVersion: 0, reason: 'Initial', config: { sla_follow_up: 12 } } as any, 'admin');
    const result = await service.update({ expectedVersion: 1, reason: 'Nothing', config: { sla_follow_up: 12 } } as any, 'admin');
    expect(result.version).toBe(1);
    expect(fake.configs).toHaveLength(2);
    expect(fake.auditRows).toHaveLength(1);
  });

  it('a save on the defaults with no row and no change writes nothing', async () => {
    const { fake, service } = setup();
    const result = await service.update({ expectedVersion: 0, reason: 'Nothing', config: { sla_follow_up: 24 } } as any, 'admin');
    expect(result.version).toBe(0);
    expect(fake.configs).toHaveLength(0);
  });

  it('a later save stores only the editable keys, numbers the snapshot, and the audit lists only the changed keys', async () => {
    const { fake, service } = setup();
    fake.configs.push({ id: 'legacy', key: 'default', config: { ...SOURCE_DEFAULTS, lead_statuses: ['Old'], role_permissions: { ADMIN: {} } }, version: 4, updatedById: null, createdAt: new Date(), updatedAt: new Date() });
    const result = await service.update({ expectedVersion: 4, reason: 'Tighten SLA', config: { sla_sourcing: 24, form_templates: ['Intake'] } } as any, 'admin');
    expect(result.version).toBe(5);
    const current = fake.configs.find((row) => row.key === 'default')!;
    expect(Object.keys(current.config).sort()).toEqual([...EDITABLE_CONFIG_KEYS].sort());
    expect(fake.configs.find((row) => row.key === 'default@v000005')).toBeDefined();
    expect(fake.auditRows[0].metadata.changedKeys).toEqual(['sla_sourcing', 'form_templates']);
  });

  it('refuses a missing or too-short reason with SALES_CRM_REASON_REQUIRED before any database work', async () => {
    const { fake, service } = setup();
    for (const reason of [undefined, '', ' a ']) {
      const failure = await rejection(service.update({ expectedVersion: 0, reason, config: { sla_follow_up: 12 } } as any, 'admin'));
      expect(failure.body.code).toBe('SALES_CRM_REASON_REQUIRED');
    }
    expect(fake.db.$transaction).not.toHaveBeenCalled();
  });

  it('validation failures happen before the transaction', async () => {
    const { fake, service } = setup();
    const failure = await rejection(service.update({ expectedVersion: 0, reason: 'Bad', config: { lead_statuses: [] } } as any, 'admin'));
    expect(failure.body.code).toBe('SALES_CRM_SETTINGS_READ_ONLY_KEY');
    expect(fake.db.$transaction).not.toHaveBeenCalled();
  });

  it('lists versions newest first with a keyset cursor', async () => {
    const { service } = setup();
    let version = 0;
    for (const hours of [10, 11, 12]) version = (await service.update({ expectedVersion: version, reason: `Set ${hours}`, config: { sla_follow_up: hours } } as any, 'admin')).version;
    const first = await service.versions({ limit: 2 } as any);
    expect(first.items.map((item) => item.version)).toEqual([3, 2]);
    expect(first.items[0]).toEqual(expect.objectContaining({ reason: 'Set 12', changeType: 'update', changedBy: { id: 'admin', name: 'Asha Admin' }, restoredFromVersion: null }));
    expect(first.nextCursor).toBe(2);
    const second = await service.versions({ limit: 2, cursor: 2 } as any);
    expect(second.items.map((item) => item.version)).toEqual([1]);
    expect(second.nextCursor).toBeNull();
  });

  it('reads one version, and a missing one is 404 SALES_CRM_VERSION_NOT_FOUND', async () => {
    const { service } = setup();
    await service.update({ expectedVersion: 0, reason: 'Initial', config: { sla_follow_up: 12 } } as any, 'admin');
    const one = await service.version(1);
    expect(one).toEqual(expect.objectContaining({ version: 1, reason: 'Initial', changeType: 'create' }));
    expect(one.snapshot.sla_follow_up).toBe(12);
    const failure = await rejection(service.version(2));
    expect(failure).toEqual({ status: 404, body: expect.objectContaining({ code: 'SALES_CRM_VERSION_NOT_FOUND' }) });
  });

  it('restore makes version N+1 equal to snapshot K, never edits K, and audits fromVersion/newVersion', async () => {
    const { fake, service } = setup();
    await service.update({ expectedVersion: 0, reason: 'Set v1', config: { sla_follow_up: 12 } } as any, 'admin');
    await service.update({ expectedVersion: 1, reason: 'Set v2', config: { sla_follow_up: 6 } } as any, 'admin');
    const k = JSON.stringify(fake.configs.find((row) => row.key === 'default@v000001'));
    const result = await service.restore(1, { expectedVersion: 2, reason: 'Back to v1' } as any, 'manager');
    expect(result.version).toBe(3);
    expect(result.editable.sla_follow_up).toBe(12);
    expect(result.droppedKeys).toEqual([]);
    expect(JSON.stringify(fake.configs.find((row) => row.key === 'default@v000001'))).toBe(k);
    expect(fake.configs.find((row) => row.key === 'default@v000003')!.config).toEqual(expect.objectContaining({ changeType: 'restore', restoredFromVersion: 1, reason: 'Back to v1' }));
    expect(fake.auditRows[2]).toEqual(expect.objectContaining({ action: CONFIGURATION_RESTORED_ACTION, metadata: expect.objectContaining({ fromVersion: 1, newVersion: 3, reason: 'Back to v1' }) }));
  });

  it('restore of a missing version is 404 and a stale restore is 409', async () => {
    const { service } = setup();
    await service.update({ expectedVersion: 0, reason: 'Set v1', config: { sla_follow_up: 12 } } as any, 'admin');
    expect((await rejection(service.restore(9, { expectedVersion: 1, reason: 'x x x' } as any, 'admin'))).status).toBe(404);
    expect((await rejection(service.restore(1, { expectedVersion: 0, reason: 'x x x' } as any, 'admin'))).body).toEqual(expect.objectContaining({ code: 'SALES_CRM_SETTINGS_STALE', currentVersion: 1 }));
  });

  it('a restore retried with the same idempotency key returns the first result and writes once', async () => {
    const { fake, service } = setup();
    await service.update({ expectedVersion: 0, reason: 'Set v1', config: { sla_follow_up: 12 } } as any, 'admin');
    await service.update({ expectedVersion: 1, reason: 'Set v2', config: { sla_follow_up: 6 } } as any, 'admin');
    const first = await service.restore(1, { expectedVersion: 2, reason: 'Back' } as any, 'admin', 'restore-key-0001');
    const again = await service.restore(1, { expectedVersion: 2, reason: 'Back' } as any, 'admin', 'restore-key-0001');
    expect(again.version).toBe(first.version);
    expect(again.editable).toEqual(first.editable);
    expect(fake.configs.filter((row) => row.key.startsWith('default@v'))).toHaveLength(3);
    const reused = await rejection(service.restore(2, { expectedVersion: 3, reason: 'Other' } as any, 'admin', 'restore-key-0001'));
    expect(reused.body.code).toBe('SALES_CRM_IDEMPOTENCY_CONFLICT');
  });
});
