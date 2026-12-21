import { BadRequestException, ConflictException, PayloadTooLargeException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationType } from '@prisma/client';
import { SalesCrmAuditService } from '../../src/modules/business/sales-crm/common/sales-crm-audit.service';
import { SalesCrmEventsService } from '../../src/modules/business/sales-crm/common/sales-crm-events.service';
import { SalesCrmFileService } from '../../src/modules/business/sales-crm/common/sales-crm-file.service';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { SALES_CRM_LIFECYCLE_EVENTS } from '../../src/modules/business/sales-crm/common/sales-crm-lifecycle-events';
import { SalesCrmNotificationService } from '../../src/modules/business/sales-crm/common/sales-crm-notification.service';
import { SalesCrmRealtimeService } from '../../src/modules/business/sales-crm/common/sales-crm-realtime.service';
import { SalesCrmRecipientResolverService } from '../../src/modules/business/sales-crm/common/sales-crm-recipient-resolver.service';
import { UploadsService } from '../../src/modules/platform/uploads/uploads.service';

const notificationInput = (over: Record<string, unknown> = {}) => ({
  sourceEventId: 'event-1', actorId: 'actor-1', targetUserId: 'user-1',
  eventType: 'lead.created', entityType: 'lead', entityId: 'lead-1',
  leadId: 'lead-1', title: 'Lead created', message: 'A lead was created.', ...over,
});

describe('WP-07 Sales CRM common services', () => {
  describe('audit', () => {
    it('requires an Apex actor and redacts secrets recursively', async () => {
      const create = jest.fn().mockResolvedValue({ id: 'audit-1' });
      const service = new SalesCrmAuditService({ activityLog: { create } } as any);
      await expect(service.record({ actorId: '', action: 'x', entityType: 'sales_crm.lead' })).rejects.toBeInstanceOf(BadRequestException);
      await service.record({ actorId: 'u1', action: 'crm.lead.updated', entityType: 'sales_crm.lead', before: { password: 'plain' }, metadata: { nested: { apiKey: 'secret', safe: 1 } } });
      const details = create.mock.calls[0][0].data.details;
      expect(details.before.password).toBe('[REDACTED]');
      expect(details.metadata.nested.apiKey).toBe('[REDACTED]');
      expect(details.metadata.nested.safe).toBe(1);
    });
  });

  describe('idempotency', () => {
    it('canonicalizes objects and accepts an exact replay', async () => {
      const rows = new Map<string, any>();
      const db = { salesCrmIdempotencyKey: {
        findUnique: jest.fn(({ where }: any) => rows.get(where.key) ?? null),
        create: jest.fn(({ data }: any) => { rows.set(data.key, data); return data; }),
      } };
      const service = new SalesCrmIdempotencyService(db as any);
      expect(service.fingerprint({ b: 2, a: 1 })).toBe(service.fingerprint({ a: 1, b: 2 }));
      await expect(service.claim('stage', 'k1', { a: 1 })).resolves.toMatchObject({ replay: false });
      await expect(service.claim('stage', 'k1', { a: 1 })).resolves.toMatchObject({ replay: true });
      await expect(service.claim('stage', 'k1', { a: 2 })).rejects.toBeInstanceOf(ConflictException);
    });

    it('handles a concurrent unique-key race as a replay', async () => {
      const fingerprint = new SalesCrmIdempotencyService({} as any).fingerprint({ a: 1 });
      let reads = 0;
      const db = { salesCrmIdempotencyKey: {
        findUnique: jest.fn(() => (++reads === 1 ? null : { key: 'k', scope: 's', responseHash: fingerprint })),
        create: jest.fn(() => { throw { code: 'P2002' }; }),
      } };
      await expect(new SalesCrmIdempotencyService(db as any).claim('s', 'k', { a: 1 })).resolves.toMatchObject({ replay: true });
    });
  });

  describe('notifications and realtime', () => {
    it('writes history only to the CRM table and never delivers', async () => {
      const tx = { salesCrmNotification: { create: jest.fn().mockResolvedValue({ id: 'history-1' }) }, notification: { create: jest.fn() } };
      const realtime = { deliver: jest.fn() };
      const service = new SalesCrmNotificationService(realtime as any);
      await service.persistHistorical(tx as any, { ...notificationInput({ sourceEventId: null }), legacyId: 'legacy-1', migrationBatchId: 'batch-1' } as any);
      expect(tx.salesCrmNotification.create).toHaveBeenCalledTimes(1);
      expect(tx.notification.create).not.toHaveBeenCalled();
      expect(realtime.deliver).not.toHaveBeenCalled();
    });

    it('writes both durable rows in the transaction and emits only after explicit post-commit delivery', async () => {
      const tx = {
        salesCrmNotification: { upsert: jest.fn().mockResolvedValue({ id: 'crm-1' }) },
        notification: { upsert: jest.fn().mockResolvedValue({ id: 'n1', title: 'Lead created', message: 'A lead was created.', type: NotificationType.INFO, link: '/sales-crm/leads/lead-1', entityId: 'lead-1', entityType: 'sales_crm', dedupeKey: 'event-1' }) },
      };
      const realtime = { deliver: jest.fn() };
      const service = new SalesCrmNotificationService(realtime as any);
      const envelope = await service.persistNew(tx as any, notificationInput({ actionUrl: '/sales-crm/leads/lead-1' }) as any);
      expect(tx.salesCrmNotification.upsert).toHaveBeenCalledTimes(1);
      expect(tx.notification.upsert).toHaveBeenCalledTimes(1);
      // WP-20: the envelope carries ids and topics only; title/message stay in the durable rows.
      expect(envelope).toEqual({ userId: 'user-1', eventId: 'event-1', notificationId: 'n1', topics: ['leads', 'dashboard', 'analytics'], popup: false });
      expect(realtime.deliver).not.toHaveBeenCalled();
      service.deliverAfterCommit(envelope);
      expect(realtime.deliver).toHaveBeenCalledWith(envelope);
    });

    it('emits the WP-20 changed payload to the target user room through the dedicated CRM gateway helper', () => {
      const gateway = { emitSalesCrmChanged: jest.fn() };
      const service = new SalesCrmRealtimeService(gateway as any);
      service.deliver({ userId: 'u1', eventId: 'e', notificationId: 'n', topics: ['leads'], popup: true });
      expect(gateway.emitSalesCrmChanged).toHaveBeenCalledWith('u1', { v: 1, id: 'e', n: 'n', t: ['leads'], p: 1 });
    });
  });

  describe('recipient resolver and lifecycle service', () => {
    it('keeps only active CRM-entitled stakeholders plus the actor (19 Dec 2026: own bell copy), and has no broad fallback', async () => {
      const tx = {
        lead: { findUnique: jest.fn().mockResolvedValue({ ownerId: 'owner' }), count: jest.fn().mockResolvedValue(1) },
        user: { findMany: jest.fn(async ({ where }: any) => (where.id ? where.id.in.map((id: string) => ({ id })) : [{ id: 'admin' }])) },
      };
      const authorization = { snapshot: jest.fn(async (id: string) => ({ hasWorkspaceAccess: id !== 'blocked' })) };
      const resolver = new SalesCrmRecipientResolverService(authorization as any, { buildLeadWhereForUser: jest.fn(async () => ({})), buildRequirementWhere: jest.fn(async () => ({})) } as any);
      await expect(resolver.resolve(tx as any, { eventType: 'lead.created', actorId: 'actor', leadId: 'lead-1', explicitTargetUserIds: ['blocked'] })).resolves.toEqual(['owner', 'actor']);
      await expect(resolver.resolve({ lead: { findUnique: jest.fn().mockResolvedValue(null) }, user: { findMany: jest.fn() } } as any, { eventType: 'lead.created', actorId: 'actor', leadId: 'missing' })).resolves.toEqual([]);
    });

    it('ports the complete approved lifecycle catalogue and returns post-commit envelopes', async () => {
      // The 19 source codes plus lead.updated and lead.note_added notify; the other codes added in WP-09 are audit-only.
      const notifying = Object.values(SALES_CRM_LIFECYCLE_EVENTS).filter((config) => config.notifyAdmins || config.notifyStakeholders);
      expect(notifying).toHaveLength(22); // 18 Dec 2026: lead.updated and lead.note_added tell the owner, and lead.owner_changed also tells CRM administrators
      expect(Object.keys(SALES_CRM_LIFECYCLE_EVENTS)).toHaveLength(50); // was 53: the three ownership-approval events (lead.owner_transfer_requested, _partially_approved, _rejected) were removed with the approval flow; direct transfer keeps lead.owner_changed
      for (const removed of ['lead.owner_transfer_requested', 'lead.owner_transfer_partially_approved', 'lead.owner_transfer_rejected']) expect(Object.keys(SALES_CRM_LIFECYCLE_EVENTS)).not.toContain(removed);
      expect(Object.keys(SALES_CRM_LIFECYCLE_EVENTS)).toContain('lead.owner_changed');
      const audit = { record: jest.fn() };
      const recipients = { resolve: jest.fn().mockResolvedValue(['u1']), dashboardObservers: jest.fn().mockResolvedValue([]) };
      const notifications = { persistNewBatch: jest.fn().mockResolvedValue([{ userId: 'u1' }]), actorEcho: jest.fn((userId: string) => ({ userId, echo: true })), deliverAfterCommit: jest.fn() };
      const service = new SalesCrmEventsService(audit as any, recipients as any, notifications as any);
      const result = await service.record({} as any, { eventType: 'lead.created', aggregateId: 'l1', actorId: 'a1', leadId: 'l1' });
      expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ actorId: 'a1', action: 'crm.lead.created' }), expect.anything());
      // WP-20: one envelope per recipient plus one actor echo.
      expect(result).toEqual([{ userId: 'u1' }, { userId: 'a1', echo: true }]);
      expect(notifications.deliverAfterCommit).not.toHaveBeenCalled();
      service.deliverAfterCommit(result as any);
      expect(notifications.deliverAfterCommit).toHaveBeenCalledWith(result);
    });
  });

  describe('files', () => {
    const pdf = { originalname: '../proposal.pdf', mimetype: 'application/pdf', size: 3, buffer: Buffer.from('pdf') };

    it('validates, stores authenticated metadata, hashes content and sanitizes names', async () => {
      const prisma = { salesCrmFile: { create: jest.fn(({ data }: any) => ({ id: 'f1', ...data })) } };
      const uploads = { storeCrmFile: jest.fn().mockResolvedValue('cloudinary:authenticated:raw:key:pdf'), discardStoredFile: jest.fn() };
      const result: any = await new SalesCrmFileService(prisma as any, uploads as any).store('requirements', 'r1', pdf, 'u1');
      expect(uploads.storeCrmFile).toHaveBeenCalledWith('apex/sales-crm/requirements/r1', expect.objectContaining({ originalname: '._proposal.pdf' }));
      expect(result.checksumSha256).toHaveLength(64);
      expect(result.sizeBytes).toBe(BigInt(3));
    });

    it('rejects disallowed and oversized files and cleans storage when the row fails', async () => {
      const uploads = { storeCrmFile: jest.fn().mockResolvedValue('cloudinary:authenticated:raw:key:pdf'), discardStoredFile: jest.fn().mockResolvedValue(undefined) };
      const service = new SalesCrmFileService({ salesCrmFile: { create: jest.fn().mockRejectedValue(new Error('db')) } } as any, uploads as any);
      await expect(service.store('imports', 'b1', { ...pdf, mimetype: 'application/x-msdownload' }, 'u1')).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.store('imports', 'b1', { ...pdf, size: 6 * 1024 * 1024 }, 'u1')).rejects.toBeInstanceOf(PayloadTooLargeException);
      await expect(service.store('requirements', 'r1', pdf, 'u1')).rejects.toThrow('db');
      expect(uploads.discardStoredFile).toHaveBeenCalled();
    });

    it('fails closed when authenticated CRM storage is unavailable', async () => {
      const uploads = new UploadsService({} as any, new ConfigService({}));
      await expect(uploads.storeCrmFile('apex/sales-crm/requirements/r1', pdf)).rejects.toBeInstanceOf(ServiceUnavailableException);
    });
  });
});
