import 'reflect-metadata';
import { COMPANY_PROFILE_UPDATED_ACTION, CompanyProfileService, isIanaTimeZone } from '../../src/modules/business/sales-crm/settings/company-profile.service';
import { createSettingsFake } from '../helpers/sales-crm-wp18-fixtures';

async function rejection(promise: Promise<unknown>): Promise<{ status: number; body: any }> {
  try {
    await promise;
  } catch (error: any) {
    return { status: error.getStatus(), body: error.getResponse() };
  }
  throw new Error('expected a rejection');
}

const profile = { companyName: 'TechnoEdge', companyAddress: '1 Main Road\nPune', timezone: 'Asia/Kolkata', currency: 'INR', contactDetails: 'hello@technoedge.test' };

describe('WP-18 company profile service', () => {
  function setup() {
    const fake = createSettingsFake();
    return { fake, service: new CompanyProfileService(fake.db, fake.audit as any) };
  }

  it('GET with no row says the profile does not exist', async () => {
    expect(await setup().service.get()).toEqual({ exists: false });
  });

  it('creates the profile when expectedUpdatedAt is null, with snapshot 1 and one audit row', async () => {
    const { fake, service } = setup();
    const result: any = await service.update({ ...profile, expectedUpdatedAt: null, reason: 'Set up company' } as any, 'admin');
    expect(result).toEqual(expect.objectContaining({ exists: true, ...profile, updatedBy: { id: 'admin', name: 'Asha Admin' } }));
    expect(typeof result.updatedAt).toBe('string');
    expect(fake.configs.map((row) => row.key)).toEqual(['company-profile@v000001']);
    expect(fake.configs[0].config).toEqual(expect.objectContaining({ kind: 'snapshot', documentKey: 'company-profile', changeType: 'create', reason: 'Set up company', snapshot: profile }));
    expect(fake.auditRows).toEqual([
      expect.objectContaining({ actorId: 'admin', action: COMPANY_PROFILE_UPDATED_ACTION, entityType: 'sales_crm.settings', entityId: 'company-profile', before: null, after: profile, metadata: expect.objectContaining({ reason: 'Set up company', version: 1 }) }),
    ]);
    expect(fake.locks[0]).toBe('advisory:sales-crm-settings:company-profile');
  });

  it('a second create with expectedUpdatedAt null is 409 with the current updatedAt', async () => {
    const { fake, service } = setup();
    const created: any = await service.update({ ...profile, expectedUpdatedAt: null, reason: 'Set up' } as any, 'admin');
    const failure = await rejection(service.update({ ...profile, companyName: 'Other', expectedUpdatedAt: null, reason: 'Set up' } as any, 'manager'));
    expect(failure).toEqual({ status: 409, body: expect.objectContaining({ code: 'SALES_CRM_SETTINGS_STALE', currentUpdatedAt: created.updatedAt }) });
    expect(fake.profiles).toHaveLength(1);
    expect(fake.auditRows).toHaveLength(1);
  });

  it('an update with the read updatedAt succeeds, numbers the next snapshot and audits only the changed fields', async () => {
    const { fake, service } = setup();
    const created: any = await service.update({ ...profile, expectedUpdatedAt: null, reason: 'Set up' } as any, 'admin');
    const updated: any = await service.update({ ...profile, currency: 'USD', expectedUpdatedAt: created.updatedAt, reason: 'Billing in USD' } as any, 'manager');
    expect(updated.currency).toBe('USD');
    expect(updated.updatedAt).not.toBe(created.updatedAt);
    expect(fake.configs.map((row) => row.key)).toEqual(['company-profile@v000001', 'company-profile@v000002']);
    expect(fake.auditRows[1]).toEqual(expect.objectContaining({ before: { currency: 'INR' }, after: { currency: 'USD' }, metadata: { reason: 'Billing in USD', changedFields: ['currency'], version: 2 } }));
  });

  it('an old updatedAt is 409 and writes nothing', async () => {
    const { fake, service } = setup();
    const created: any = await service.update({ ...profile, expectedUpdatedAt: null, reason: 'Set up' } as any, 'admin');
    await service.update({ ...profile, currency: 'USD', expectedUpdatedAt: created.updatedAt, reason: 'First edit' } as any, 'admin');
    const failure = await rejection(service.update({ ...profile, currency: 'EUR', expectedUpdatedAt: created.updatedAt, reason: 'Late edit' } as any, 'manager'));
    expect(failure.body.code).toBe('SALES_CRM_SETTINGS_STALE');
    expect(fake.profiles[0].currency).toBe('USD');
    expect(fake.configs).toHaveLength(2);
  });

  it('an expectedUpdatedAt when no profile exists is 409 with currentUpdatedAt null', async () => {
    const failure = await rejection(setup().service.update({ ...profile, expectedUpdatedAt: '2026-11-17T08:00:00.000Z', reason: 'Edit' } as any, 'admin'));
    expect(failure.body).toEqual(expect.objectContaining({ code: 'SALES_CRM_SETTINGS_STALE', currentUpdatedAt: null }));
  });

  it('an identical save writes nothing and returns the current profile', async () => {
    const { fake, service } = setup();
    const created: any = await service.update({ ...profile, expectedUpdatedAt: null, reason: 'Set up' } as any, 'admin');
    const same: any = await service.update({ ...profile, expectedUpdatedAt: created.updatedAt, reason: 'No change' } as any, 'admin');
    expect(same.updatedAt).toBe(created.updatedAt);
    expect(fake.configs).toHaveLength(1);
    expect(fake.auditRows).toHaveLength(1);
  });

  it('refuses an unknown time zone with SALES_CRM_SETTINGS_INVALID and a missing reason with SALES_CRM_REASON_REQUIRED, before the transaction', async () => {
    const { fake, service } = setup();
    expect((await rejection(service.update({ ...profile, timezone: 'Mars/Olympus', expectedUpdatedAt: null, reason: 'Set up' } as any, 'admin'))).body).toEqual(expect.objectContaining({ code: 'SALES_CRM_SETTINGS_INVALID', errors: [{ path: 'timezone', message: 'must be an IANA time zone' }] }));
    expect((await rejection(service.update({ ...profile, expectedUpdatedAt: null } as any, 'admin'))).body.code).toBe('SALES_CRM_REASON_REQUIRED');
    expect(fake.db.$transaction).not.toHaveBeenCalled();
  });

  it('checks IANA zones with the runtime zone database', () => {
    expect(isIanaTimeZone('Asia/Kolkata')).toBe(true);
    expect(isIanaTimeZone('UTC')).toBe(true);
    expect(isIanaTimeZone('Not/AZone')).toBe(false);
  });

  it('lists profile versions newest first with their snapshots', async () => {
    const { service } = setup();
    const created: any = await service.update({ ...profile, expectedUpdatedAt: null, reason: 'Set up' } as any, 'admin');
    await service.update({ ...profile, currency: 'USD', expectedUpdatedAt: created.updatedAt, reason: 'Billing' } as any, 'manager');
    const page = await service.versions({ limit: 20 } as any);
    expect(page.items.map((item: any) => [item.version, item.changeType, item.snapshot.currency, item.changedBy.id])).toEqual([[2, 'update', 'USD', 'manager'], [1, 'create', 'INR', 'admin']]);
    expect(page.nextCursor).toBeNull();
  });
});
