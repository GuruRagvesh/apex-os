import { readFileSync } from 'fs';
import { join } from 'path';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { LeadsService } from '../../src/modules/business/sales-crm/leads.service';
import { LeadOwnershipRecorder } from '../../src/modules/business/sales-crm/leads/lead-ownership.recorder';
import { leadPolicy, owner } from '../helpers/sales-crm-wp09-fixtures';

const body = { company: 'Acme', poc: 'Asha', email: 'asha@acme.test', phone: '+91 90000 00001' } as any;

function build(prismaOver: Record<string, any> = {}) {
  const prisma: any = {
    salesCrmIdempotencyKey: { findUnique: jest.fn(async () => null) },
    leadActivity: { findFirst: jest.fn(async () => null) },
    lead: { findUnique: jest.fn(), findFirst: jest.fn(async () => null) },
    salesCrmLeadPhone: { findFirst: jest.fn(async () => null) },
    $transaction: jest.fn(async () => { throw new Error('transaction must not start'); }),
    ...prismaOver,
  };
  const idempotency = new SalesCrmIdempotencyService(prisma);
  const service = new LeadsService(prisma, {} as any, new AccessPolicyService(prisma), { log: jest.fn() } as any, leadPolicy(), {} as any, new LeadOwnershipRecorder(), { assertEligible: jest.fn() } as any, idempotency);
  return { prisma, service, idempotency };
}

describe('POST /sales-crm/leads: X-Idempotency-Key (unit)', () => {
  it.each(['short', 'has spaces in it', 'x'.repeat(201), 'bad/chars/here', 'semi;colon-key'])('rejects the malformed key %j with 400 before touching the database', async (key) => {
    const { service, prisma } = build();
    await expect(service.create(body, owner(), key)).rejects.toMatchObject({ status: 400 });
    expect(prisma.salesCrmIdempotencyKey.findUnique).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('a blank header is the same as no header: no key lookup at all', async () => {
    const { service, prisma } = build();
    await expect(service.create(body, owner(), '   ')).rejects.toThrow();
    expect(prisma.salesCrmIdempotencyKey.findUnique).not.toHaveBeenCalled();
  });

  it('a key claimed for different work is 409 SALES_CRM_IDEMPOTENCY_CONFLICT without creating anything', async () => {
    const { service, prisma } = build();
    prisma.salesCrmIdempotencyKey.findUnique.mockResolvedValue({ key: 'k', scope: 'lead-create', responseHash: 'a-different-fingerprint' });
    await expect(service.create(body, owner(), 'key-conflict-001')).rejects.toMatchObject({ status: 409, response: { code: 'SALES_CRM_IDEMPOTENCY_CONFLICT' } });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('a key from another scope is a conflict too', async () => {
    const { service, prisma, idempotency } = build();
    prisma.salesCrmIdempotencyKey.findUnique.mockResolvedValue({ key: 'k', scope: 'call-log', responseHash: idempotency.fingerprint({ actorId: 'u1', dto: body }) });
    await expect(service.create(body, owner(), 'key-conflict-002')).rejects.toMatchObject({ status: 409 });
  });

  it('the key is namespaced by the person and the scope', async () => {
    const { service, prisma } = build();
    await service.create(body, owner('u7'), 'key-namespace-01').catch(() => undefined);
    expect(prisma.salesCrmIdempotencyKey.findUnique).toHaveBeenCalledWith({ where: { key: 'lead-create:u7:key-namespace-01' } });
  });
});

describe('the create route forwards the header', () => {
  it('reads x-idempotency-key and passes it to the service', () => {
    const controller = readFileSync(join(__dirname, '../../src/modules/business/sales-crm/leads.controller.ts'), 'utf8');
    expect(controller).toMatch(/create\(@Body\(\) dto: CreateLeadDto, @CurrentUser\(\) user: any, @Headers\('x-idempotency-key'\) idempotencyKey\?: string\)/);
    expect(controller).toContain('this.leadsService.create(dto, user, idempotencyKey)');
  });
});
