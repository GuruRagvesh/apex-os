import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PolicyCenterService } from '../../src/modules/platform/settings/policy-center.service';

describe('versioned ticket classification', () => {
  const admin = { id: 'admin-1', role: { name: 'ADMIN' } };
  const superAdmin = { id: 'super-1', role: { name: 'SUPER_ADMIN' } };
  const liveRows = [{ id: 'type-a', name: 'Request', departmentId: null, isGlobal: true, order: 0,
    subtypes: [{ id: 'sub-a', name: 'General', order: 0 }] }];
  const base = [{ id: 'type-a', name: 'Request', departmentId: null, isGlobal: true, order: 0,
    subtypes: [{ id: 'sub-a', name: 'General', order: 0 }] }];
  const config = () => ({ baseFingerprint: JSON.stringify(base), types: [
    { ...base[0], name: 'Service request', subtypes: [...base[0].subtypes, { id: null, name: 'New subtype', order: 1 }] },
    { id: null, name: 'New type', departmentId: null, isGlobal: true, order: 1, subtypes: [] },
  ] });
  const content = () => ({ body: 'Use the published ticket categories.', config: config() });
  const input = () => ({ domain: 'SYSTEM', title: 'Ticket classification', summary: 'Types by department', guidance: 'Review types', owner: 'Operations', content: content() });
  const today = () => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const value = (type: string) => parts.find((part) => part.type === type)?.value;
    return `${value('year')}-${value('month')}-${value('day')}`;
  };

  function harness(rows: any[] = liveRows) {
    const draft = { id: 'draft-1', policyKey: 'system-ticket-types', domain: 'SYSTEM', status: 'DRAFT', version: 1, ...input(), content: content() };
    const tx: any = {
      taskType: { findMany: jest.fn().mockResolvedValue(rows), create: jest.fn().mockResolvedValue({ id: 'type-new' }), update: jest.fn().mockResolvedValue({ id: 'type-a' }), delete: jest.fn() },
      taskSubtype: { create: jest.fn(), update: jest.fn(), delete: jest.fn() },
      ticket: { count: jest.fn().mockResolvedValue(0) }, department: { count: jest.fn() },
      policyDocumentRevision: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUniqueOrThrow: jest.fn().mockResolvedValue({ ...draft, status: 'PUBLISHED' }) },
    };
    const prisma: any = {
      taskType: { findMany: jest.fn().mockResolvedValue(rows) }, department: { count: jest.fn() },
      policyDocumentRevision: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockImplementation(async ({ data }) => ({ id: 'draft-1', status: 'DRAFT', ...data })) },
      $transaction: jest.fn().mockImplementation(async (callback) => callback(tx)),
    };
    const log = jest.fn();
    const service = new PolicyCenterService(prisma, { log } as any, {} as any, {} as any);
    return { service, prisma, tx, draft, log };
  }

  it('saves a draft without changing live types and publishes all edits atomically', async () => {
    const h = harness();
    await expect(h.service.saveDraft(admin, 'system-ticket-types', input())).rejects.toBeInstanceOf(ForbiddenException);
    const draft = await h.service.saveDraft(superAdmin, 'system-ticket-types', input());
    expect(draft.status).toBe('DRAFT');
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
    expect(h.tx.taskType.update).not.toHaveBeenCalled();
    h.prisma.policyDocumentRevision.findFirst.mockResolvedValue(h.draft);
    const published = await h.service.publishDraft(superAdmin, 'system-ticket-types', { effectiveFrom: today() });
    expect(published.status).toBe('PUBLISHED');
    expect(h.prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(h.tx.taskType.update).toHaveBeenCalledWith({ where: { id: 'type-a' }, data: { name: 'Service request', order: 0 } });
    expect(h.tx.taskType.create).toHaveBeenCalledTimes(1);
    expect(h.tx.taskSubtype.create).toHaveBeenCalledTimes(1);
    expect(h.tx.policyDocumentRevision.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'draft-1', status: 'DRAFT' } }));
    expect(h.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'POLICY_PUBLISHED' }));
  });

  it('rejects a stale baseline and refuses future activation for relational ticket IDs', async () => {
    const h = harness([{ ...liveRows[0], name: 'Changed elsewhere' }]);
    await expect(h.service.saveDraft(superAdmin, 'system-ticket-types', input())).rejects.toBeInstanceOf(BadRequestException);
    h.prisma.policyDocumentRevision.findFirst.mockResolvedValue(h.draft);
    const future = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    await expect(h.service.publishDraft(superAdmin, 'system-ticket-types', { effectiveFrom: future })).rejects.toThrow('today');
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('blocks deletion of a subtype already used by a ticket', async () => {
    const h = harness();
    h.draft.content.config.types[0].subtypes = [];
    h.prisma.policyDocumentRevision.findFirst.mockResolvedValue(h.draft);
    h.tx.ticket.count.mockResolvedValue(1);
    await expect(h.service.publishDraft(superAdmin, 'system-ticket-types', { effectiveFrom: today() })).rejects.toThrow('used by tickets');
    expect(h.tx.policyDocumentRevision.updateMany).not.toHaveBeenCalled();
  });
});
