/**
 * WP-18 slice 1: Sales CRM configuration and company profile against real PostgreSQL.
 *
 * What only a real server can prove: two transactions with the same expected version really contend, the settings
 * advisory lock really blocks a second writer until the first commits, and a failure really rolls back the current row,
 * the snapshot and the audit row together. Every count below is worked out from the calls made here.
 *
 * Nothing leaves the process: there are no outbound adapters in these services, and the events double records nothing.
 */
import { PrismaService } from '../../src/prisma/prisma.service';
import { SalesCrmAuditService } from '../../src/modules/business/sales-crm/common/sales-crm-audit.service';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { lockSettingsDocument, lockSettingsName } from '../../src/modules/business/sales-crm/common/sales-crm-row-locks';
import { CompanyProfileService } from '../../src/modules/business/sales-crm/settings/company-profile.service';
import { CrmConfigurationService } from '../../src/modules/business/sales-crm/settings/crm-configuration.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const ADMIN = 'u-s18-admin';
const MANAGER = 'u-s18-manager';
const profile = { companyName: 'TechnoEdge', companyAddress: '1 Main Road\nPune', timezone: 'Asia/Kolkata', currency: 'INR', contactDetails: 'hello@technoedge.test' };

async function outcome(p: Promise<unknown>): Promise<{ status: number; code?: string; value?: any }> {
  try {
    return { status: 200, value: await p };
  } catch (error: any) {
    if (typeof error?.getStatus !== 'function') throw error;
    return { status: error.getStatus(), code: error.getResponse()?.code };
  }
}

describe('S18 Sales CRM settings: versioning, locks and atomicity (PostgreSQL)', () => {
  // Two independent clients: two transactions on one connection cannot contend, so a race on one client proves nothing.
  let prismaA: PrismaService;
  let prismaB: PrismaService;
  let configA: CrmConfigurationService;
  let configB: CrmConfigurationService;
  let profileA: CompanyProfileService;
  let profileB: CompanyProfileService;
  const events = { deliverAfterCommit: jest.fn() };

  const build = (prisma: PrismaService) => new CrmConfigurationService(prisma, new SalesCrmAuditService(prisma), new SalesCrmIdempotencyService(prisma), events as any);

  beforeAll(async () => {
    assertIsolatedDatabase();
    prismaA = new PrismaService();
    prismaB = new PrismaService();
    await prismaA.$connect();
    await prismaB.$connect();
    await assertServerIdentity(prismaA as any);
    configA = build(prismaA);
    configB = build(prismaB);
    profileA = new CompanyProfileService(prismaA, new SalesCrmAuditService(prismaA));
    profileB = new CompanyProfileService(prismaB, new SalesCrmAuditService(prismaB));

    await prismaA.$executeRawUnsafe(`TRUNCATE TABLE sales_crm_configurations, sales_crm_company_profiles, sales_crm_idempotency_keys, activity_logs, users, roles RESTART IDENTITY CASCADE`);
    const role = await prismaA.role.create({ data: { id: 'r-s18-admin', name: 'ADMIN', level: 1 } as any });
    for (const id of [ADMIN, MANAGER]) {
      await prismaA.user.create({ data: { id, roleId: role.id, name: id, email: `${id}@integration.invalid`, password: 'x', currentStatus: 'OFFLINE' } as any });
    }
  });

  afterAll(async () => {
    await prismaA?.$disconnect();
    await prismaB?.$disconnect();
  });

  const countRows = async (sql: string) => Number((await prismaA.$queryRawUnsafe<Array<{ n: bigint }>>(sql))[0].n);
  const snapshots = (documentKey: string) => countRows(`SELECT count(*) AS n FROM sales_crm_configurations WHERE key LIKE '${documentKey}@v%'`);
  const audits = (action: string) => countRows(`SELECT count(*) AS n FROM activity_logs WHERE action = '${action}'`);

  it('eight simultaneous first saves: exactly one creates version 1, seven get 409 SALES_CRM_SETTINGS_STALE', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => outcome((i % 2 ? configB : configA).update({ expectedVersion: 0, reason: `Racer ${i}`, config: { sla_follow_up: 10 + i } } as any, i % 2 ? MANAGER : ADMIN))),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409 && r.code === 'SALES_CRM_SETTINGS_STALE')).toHaveLength(7);
    const current = await prismaA.salesCrmConfiguration.findUnique({ where: { key: 'default' } });
    expect(current?.version).toBe(1);
    expect(await snapshots('default')).toBe(1);
    expect(await audits('crm.settings.configuration_updated')).toBe(1);
    const winner = results.find((r) => r.status === 200)!.value;
    expect((current?.config as any).sla_follow_up).toBe(winner.editable.sla_follow_up);
  });

  it('two simultaneous updates from version 1 on two connections: one 200, one 409, one new snapshot and audit row', async () => {
    const [a, b] = await Promise.all([
      outcome(configA.update({ expectedVersion: 1, reason: 'From A', config: { sla_sourcing: 30 } } as any, ADMIN)),
      outcome(configB.update({ expectedVersion: 1, reason: 'From B', config: { sla_sourcing: 40 } } as any, MANAGER)),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect((await prismaA.salesCrmConfiguration.findUnique({ where: { key: 'default' } }))?.version).toBe(2);
    expect(await snapshots('default')).toBe(2);
    expect(await audits('crm.settings.configuration_updated')).toBe(2);
  });

  it('the settings advisory lock blocks a second writer until the first transaction commits', async () => {
    let released = 0;
    let writerDone = 0;
    let releaseHolder!: () => void;
    const holderReady = new Promise<void>((resolve) => {
      const held = prismaB.$transaction(async (tx) => {
        await lockSettingsName(tx, 'default');
        const row = await lockSettingsDocument(tx, 'default');
        expect(row?.version).toBe(2);
        resolve();
        await new Promise<void>((done) => { releaseHolder = done; });
        released = Date.now();
      }, { timeout: 30000 });
      void held;
    });
    await holderReady;
    const writer = configA.update({ expectedVersion: 2, reason: 'Waits for the lock', config: { sla_follow_up: 20 } } as any, ADMIN).then((r) => { writerDone = Date.now(); return r; });
    await new Promise((resolve) => setTimeout(resolve, 750));
    expect(writerDone).toBe(0);
    releaseHolder();
    const result = await writer;
    expect(result.version).toBe(3);
    expect(writerDone).toBeGreaterThanOrEqual(released);
  });

  it('a no-op save writes no version, snapshot or audit row', async () => {
    const before = { snaps: await snapshots('default'), audits: await audits('crm.settings.configuration_updated') };
    const result = await configA.update({ expectedVersion: 3, reason: 'Same value', config: { sla_follow_up: 20 } } as any, ADMIN);
    expect(result.version).toBe(3);
    expect(await snapshots('default')).toBe(before.snaps);
    expect(await audits('crm.settings.configuration_updated')).toBe(before.audits);
  });

  it('a failure after the write rolls back the current row, the snapshot and the audit row together', async () => {
    const failingAudit = { record: jest.fn(async () => { throw new Error('audit store unavailable'); }) };
    const broken = new CrmConfigurationService(prismaA, failingAudit as any, new SalesCrmIdempotencyService(prismaA), events as any);
    const before = { snaps: await snapshots('default'), audits: await audits('crm.settings.configuration_updated') };
    await expect(broken.update({ expectedVersion: 3, reason: 'Will roll back', config: { sla_follow_up: 99 } } as any, ADMIN)).rejects.toThrow('audit store unavailable');
    const current = await prismaA.salesCrmConfiguration.findUnique({ where: { key: 'default' } });
    expect(current?.version).toBe(3);
    expect((current?.config as any).sla_follow_up).toBe(20);
    expect(await snapshots('default')).toBe(before.snaps);
    expect(await audits('crm.settings.configuration_updated')).toBe(before.audits);
  });

  it('restore racing an update: exactly one wins; the restore makes N+1 and never edits snapshot K', async () => {
    const k = await prismaA.salesCrmConfiguration.findUnique({ where: { key: 'default@v000001' } });
    const [restore, update] = await Promise.all([
      outcome(configA.restore(1, { expectedVersion: 3, reason: 'Back to the first save' } as any, ADMIN, 's18-restore-0001')),
      outcome(configB.update({ expectedVersion: 3, reason: 'Concurrent edit', config: { sla_sourcing: 55 } } as any, MANAGER)),
    ]);
    expect([restore.status, update.status].sort()).toEqual([200, 409]);
    expect((await prismaA.salesCrmConfiguration.findUnique({ where: { key: 'default' } }))?.version).toBe(4);
    const kAfter = await prismaA.salesCrmConfiguration.findUnique({ where: { key: 'default@v000001' } });
    expect(kAfter).toEqual(k);
    if (restore.status === 200) {
      expect(restore.value.version).toBe(4);
      expect(await audits('crm.settings.configuration_restored')).toBe(1);
      // Replaying the same key returns the first result and writes nothing.
      const again = await configA.restore(1, { expectedVersion: 3, reason: 'Back to the first save' } as any, ADMIN, 's18-restore-0001');
      expect(again.version).toBe(4);
      expect(await snapshots('default')).toBe(4);
    }
  });

  it('snapshots survive removal of their author\'s ActivityLog rows (permanent-deletion simulation)', async () => {
    const before = await configA.versions({ limit: 50 } as any);
    await prismaA.activityLog.deleteMany({ where: { userId: { in: [ADMIN, MANAGER] } } });
    const after = await configA.versions({ limit: 50 } as any);
    expect(after.items).toEqual(before.items);
    expect(after.items.length).toBe(4);
  });

  it('company profile: eight simultaneous creates give one profile, one snapshot and one audit row', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => outcome((i % 2 ? profileB : profileA).update({ ...profile, companyName: `Racer ${i}`, expectedUpdatedAt: null, reason: 'Create race' } as any, ADMIN))),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409 && r.code === 'SALES_CRM_SETTINGS_STALE')).toHaveLength(7);
    expect(await prismaA.salesCrmCompanyProfile.count()).toBe(1);
    expect(await snapshots('company-profile')).toBe(1);
    expect(await audits('crm.settings.company_profile_updated')).toBe(1);
  });

  it('company profile: two updates with the same updatedAt on two connections give one 200 and one 409', async () => {
    const current: any = await profileA.get();
    const [a, b] = await Promise.all([
      outcome(profileA.update({ ...profile, currency: 'USD', expectedUpdatedAt: current.updatedAt, reason: 'From A' } as any, ADMIN)),
      outcome(profileB.update({ ...profile, currency: 'EUR', expectedUpdatedAt: current.updatedAt, reason: 'From B' } as any, MANAGER)),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(await snapshots('company-profile')).toBe(2);
    expect(await audits('crm.settings.company_profile_updated')).toBe(2);
    const versions = await profileA.versions({ limit: 20 } as any);
    expect(versions.items.map((item: any) => item.version)).toEqual([2, 1]);
  });

  it('the stored updatedAt round-trips through the API value, so the next save is not falsely stale', async () => {
    const current: any = await profileA.get();
    const next: any = await profileA.update({ ...profile, contactDetails: 'sales@technoedge.test', expectedUpdatedAt: current.updatedAt, reason: 'New contact' } as any, ADMIN);
    expect(next.contactDetails).toBe('sales@technoedge.test');
    expect(events.deliverAfterCommit).not.toHaveBeenCalledWith(expect.arrayContaining([expect.anything()]));
  });
});
