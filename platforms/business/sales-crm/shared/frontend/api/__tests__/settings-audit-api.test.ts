import { salesCrmAuditApi, salesCrmSettingsApi, SALES_CRM_AUDIT_HIDDEN, SALES_CRM_SETTINGS_ERRORS } from '@apex/sales-crm-shared/api';

const mockGet = jest.fn();
const mockPut = jest.fn();
const mockPost = jest.fn();
jest.mock('@apex/shared-auth', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    put: (...args: unknown[]) => mockPut(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
  unwrap: (value: unknown) => value,
}));
beforeEach(() => {
  mockGet.mockReset().mockResolvedValue({});
  mockPut.mockReset().mockResolvedValue({});
  mockPost.mockReset().mockResolvedValue({});
});

const last = (mock: jest.Mock) => mock.mock.calls[mock.mock.calls.length - 1];

describe('WP-18 settings API', () => {
  it('reads and saves the configuration with the expected version and reason', async () => {
    await salesCrmSettingsApi.configuration();
    expect(last(mockGet)).toEqual(['/sales-crm/settings/configuration', { signal: undefined }]);
    await salesCrmSettingsApi.saveConfiguration({ expectedVersion: 3, reason: 'Tighten SLA', config: { sla_follow_up: 12 } });
    expect(last(mockPut)).toEqual(['/sales-crm/settings/configuration', { expectedVersion: 3, reason: 'Tighten SLA', config: { sla_follow_up: 12 } }]);
  });

  it('pages versions, reads one and restores with an X-Idempotency-Key', async () => {
    await salesCrmSettingsApi.configurationVersions();
    expect(last(mockGet)).toEqual(['/sales-crm/settings/configuration/versions', { params: {}, signal: undefined }]);
    await salesCrmSettingsApi.configurationVersions({ cursor: 7, limit: 20 });
    expect(last(mockGet)[1].params).toEqual({ cursor: 7, limit: 20 });
    await salesCrmSettingsApi.configurationVersion(4);
    expect(last(mockGet)[0]).toBe('/sales-crm/settings/configuration/versions/4');
    await salesCrmSettingsApi.restoreConfiguration(2, { expectedVersion: 5, reason: 'Back to v2' }, 'restore-0001');
    expect(last(mockPost)).toEqual(['/sales-crm/settings/configuration/versions/2/restore', { expectedVersion: 5, reason: 'Back to v2' }, { headers: { 'X-Idempotency-Key': 'restore-0001' } }]);
    await salesCrmSettingsApi.restoreConfiguration(2, { expectedVersion: 5, reason: 'Back' });
    expect(last(mockPost)[2]).toBeUndefined();
  });

  it('reads, saves and pages the company profile', async () => {
    await salesCrmSettingsApi.companyProfile();
    expect(last(mockGet)[0]).toBe('/sales-crm/settings/company-profile');
    const values = { companyName: 'Acme', companyAddress: 'Pune', timezone: 'Asia/Kolkata', currency: 'INR', contactDetails: 'hello@acme.test' };
    await salesCrmSettingsApi.saveCompanyProfile({ ...values, expectedUpdatedAt: null, reason: 'Set up' });
    expect(last(mockPut)).toEqual(['/sales-crm/settings/company-profile', { ...values, expectedUpdatedAt: null, reason: 'Set up' }]);
    await salesCrmSettingsApi.companyProfileVersions({ limit: 10 });
    expect(last(mockGet)).toEqual(['/sales-crm/settings/company-profile/versions', { params: { limit: 10 }, signal: undefined }]);
  });

  it('lists templates with only the set filters', async () => {
    await salesCrmSettingsApi.templates({ channel: 'email', search: '  ', status: undefined, page: 2 });
    expect(last(mockGet)).toEqual(['/sales-crm/settings/templates', { params: { channel: 'email', page: 2 }, signal: undefined }]);
    await salesCrmSettingsApi.templateCatalog();
    expect(last(mockGet)[0]).toBe('/sales-crm/settings/templates/catalog');
  });

  it('creates, updates, changes status, reads revisions and previews templates; ids are encoded', async () => {
    const input = { name: 'Intro', channel: 'email' as const, category: 'intro', subject: 'Hi', body: 'Dear {{contact_person}}' };
    await salesCrmSettingsApi.createTemplate(input, 'tpl-create-0001');
    expect(last(mockPost)).toEqual(['/sales-crm/settings/templates', input, { headers: { 'X-Idempotency-Key': 'tpl-create-0001' } }]);
    await salesCrmSettingsApi.updateTemplate('tpl_1', { ...input, expectedRevision: 2 });
    expect(last(mockPut)).toEqual(['/sales-crm/settings/templates/tpl_1', { ...input, expectedRevision: 2 }]);
    await salesCrmSettingsApi.setTemplateStatus('tpl_1', { status: 'active', expectedRevision: 3 });
    expect(last(mockPost)).toEqual(['/sales-crm/settings/templates/tpl_1/status', { status: 'active', expectedRevision: 3 }]);
    await salesCrmSettingsApi.templateVersions('tpl_1', { cursor: 9 });
    expect(last(mockGet)).toEqual(['/sales-crm/settings/templates/tpl_1/versions', { params: { cursor: 9 }, signal: undefined }]);
    await salesCrmSettingsApi.template('a/b');
    expect(last(mockGet)[0]).toBe('/sales-crm/settings/templates/a%2Fb');
    await salesCrmSettingsApi.previewTemplate({ channel: 'whatsapp', body: 'Hi {{lead_name}}' });
    expect(last(mockPost)).toEqual(['/sales-crm/settings/templates/preview', { channel: 'whatsapp', body: 'Hi {{lead_name}}' }]);
  });

  it('there is no delete call and no send call', () => {
    expect(Object.keys(salesCrmSettingsApi).some((name) => /delete|remove|send/i.test(name))).toBe(false);
  });

  it('exposes the server error codes the screens react to', () => {
    expect(SALES_CRM_SETTINGS_ERRORS.STALE).toBe('SALES_CRM_SETTINGS_STALE');
    expect(SALES_CRM_SETTINGS_ERRORS.TEMPLATE_NAME_TAKEN).toBe('SALES_CRM_TEMPLATE_NAME_TAKEN');
  });
});

describe('WP-18 audit API', () => {
  it('sends only the set filters and leaves out the default source', async () => {
    await salesCrmAuditApi.list();
    expect(last(mockGet)).toEqual(['/sales-crm/audit', { params: {}, signal: undefined }]);
    await salesCrmAuditApi.list({ source: 'all', actorId: '', action: 'crm.lead.created', from: '2026-11-01T00:00:00.000Z', cursor: 'abc', limit: 50 });
    expect(last(mockGet)[1].params).toEqual({ action: 'crm.lead.created', from: '2026-11-01T00:00:00.000Z', cursor: 'abc', limit: 50 });
    await salesCrmAuditApi.list({ source: 'legacy' });
    expect(last(mockGet)[1].params).toEqual({ source: 'legacy' });
  });

  it('reads filter options and one record, encoding the record id', async () => {
    await salesCrmAuditApi.filterOptions();
    expect(last(mockGet)[0]).toBe('/sales-crm/audit/filter-options');
    await salesCrmAuditApi.detail('apex.abc');
    expect(last(mockGet)[0]).toBe('/sales-crm/audit/records/apex.abc');
    await salesCrmAuditApi.detail('apex/../x');
    expect(last(mockGet)[0]).toBe('/sales-crm/audit/records/apex%2F..%2Fx');
  });

  it('is read-only (no export, no write) and names the hidden marker', () => {
    expect(Object.keys(salesCrmAuditApi).sort()).toEqual(['detail', 'filterOptions', 'list']);
    expect(mockPost).not.toHaveBeenCalled();
    expect(SALES_CRM_AUDIT_HIDDEN).toBe('[HIDDEN]');
  });
});
