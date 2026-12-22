import { ForbiddenException, GoneException, NotFoundException } from '@nestjs/common';
import { ReportSharesService } from '../../src/modules/business/sales-crm/dashboard/report-shares.service';

function setup(entitlement: any = { hasWorkspaceAccess: true, actions: ['crm.workspace.open', 'dashboard.analytics.view', 'dashboard.reports.view', 'dashboard.export'] }, sharer: any = { id: 'u1', name: 'Asha', isActive: true }) {
  const store = new Map<string, any>();
  const prisma: any = {
    appSetting: {
      create: jest.fn(async ({ data }) => { store.set(data.key, { ...data }); return data; }),
      findUnique: jest.fn(async ({ where }) => store.get(where.key) ?? null),
      findMany: jest.fn(async () => [...store.values()]),
      update: jest.fn(async ({ where, data }) => { store.set(where.key, { ...store.get(where.key), ...data }); }),
    },
    user: { findUnique: jest.fn(async () => sharer) },
  };
  const authz: any = { snapshot: jest.fn(async () => entitlement) };
  return { service: new ReportSharesService(prisma, authz), store };
}
const now = new Date('2026-12-22T06:00:00Z');

describe('Sales CRM report share links', () => {
  it('stores only a hash of the token, and opens the link as the sharer with read-only actions', async () => {
    const { service, store } = setup();
    const made = await service.create({ id: 'u1' }, { slug: 'activity', title: 'Activity Report', expiresInDays: 7 }, now);
    expect(JSON.stringify([...store.entries()])).not.toContain(made.token);
    expect(made.expiresAt).toBe('2026-12-29T06:00:00.000Z');
    const opened = await service.open(made.token, now);
    expect(opened.share.slug).toBe('activity');
    expect(opened.sharedBy).toBe('Asha');
    expect(opened.user.salesCrmEntitlement.actions).not.toContain('dashboard.export');
  });

  it('refuses an unknown report, and a link that expired, was turned off, or whose sharer lost report access', async () => {
    const { service } = setup();
    await expect(service.create({ id: 'u1' }, { slug: 'payroll' }, now)).rejects.toBeInstanceOf(NotFoundException);
    const made = await service.create({ id: 'u1' }, { slug: 'activity', expiresInDays: 1 }, now);
    await expect(service.open(made.token, new Date('2026-12-23T06:00:01Z'))).rejects.toBeInstanceOf(GoneException);
    await expect(service.revoke({ id: 'someone-else' }, made.id, now)).rejects.toBeInstanceOf(NotFoundException);
    await service.revoke({ id: 'u1' }, made.id, now);
    await expect(service.open(made.token, now)).rejects.toBeInstanceOf(GoneException);
    await expect(service.open('not-a-real-token-at-all', now)).rejects.toBeInstanceOf(NotFoundException);

    const lost = setup({ hasWorkspaceAccess: true, actions: ['crm.workspace.open'] });
    const other = await lost.service.create({ id: 'u1' }, { slug: 'activity' }, now);
    await expect(lost.service.open(other.token, now)).rejects.toBeInstanceOf(ForbiddenException);
    const left = setup(undefined, { id: 'u1', name: 'Asha', isActive: false });
    const third = await left.service.create({ id: 'u1' }, { slug: 'activity' }, now);
    await expect(left.service.open(third.token, now)).rejects.toBeInstanceOf(GoneException);
  });
});
