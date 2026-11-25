import { readFileSync } from 'fs';
import { NotFoundException } from '@nestjs/common';
import { LeadsService } from '../../src/modules/business/sales-crm/leads.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { LeadOwnershipRecorder } from '../../src/modules/business/sales-crm/leads/lead-ownership.recorder';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { leadPolicy } from '../helpers/sales-crm-wp09-fixtures';

function build(over: { findLead?: () => Promise<any>; withCreation?: boolean } = {}) {
  const order: string[] = [];
  const prisma: any = { requirement: { create: jest.fn(), findUnique: jest.fn(async () => { order.push('read'); return { id: 'r1', owner: { id: 'u1', name: 'Omar' } }; }) } };
  const access: any = { findAccessibleLead: jest.fn(async () => { order.push('lead'); return over.findLead ? over.findLead() : { id: 'l1', company: 'Acme', ownerId: 'u1', clientId: 'c1' }; }) };
  const eventLogger: any = { log: jest.fn(async () => undefined) };
  const creation: any = { createForLead: jest.fn(async () => { order.push('create'); return { id: 'r1' }; }) };
  const postCommit: any = { afterCreate: jest.fn(async () => { order.push('matching'); }) };
  const service = new LeadsService(prisma, access, new AccessPolicyService(prisma), eventLogger, leadPolicy(), {} as any, new LeadOwnershipRecorder(), { assertEligible: jest.fn() } as any, new SalesCrmIdempotencyService(prisma), over.withCreation === false ? undefined : creation, over.withCreation === false ? undefined : postCommit);
  return { service, prisma, access, eventLogger, creation, postCommit, order };
}

const user = { id: 'u1' };

describe('WP-12 LeadsService.addRequirement is the canonical creation path', () => {
  it('resolves the writable lead first, delegates to the creation service, then runs matching and returns the requirement with its owner', async () => {
    const ctx = build();
    const result = await ctx.service.addRequirement('l1', { title: 'T', creationRequestId: 'create-12345678' } as any, user);
    expect(ctx.order).toEqual(['lead', 'create', 'matching', 'read']);
    expect(ctx.access.findAccessibleLead).toHaveBeenCalledWith('l1', user);
    expect(ctx.creation.createForLead).toHaveBeenCalledWith({ id: 'l1', company: 'Acme', ownerId: 'u1', clientId: 'c1' }, { title: 'T', creationRequestId: 'create-12345678' }, user);
    expect(ctx.postCommit.afterCreate).toHaveBeenCalledWith('r1', user);
    expect(result).toMatchObject({ id: 'r1', owner: { id: 'u1' } });
  });

  it('writes nothing itself: no direct requirement insert and no legacy operational event (the canonical audit row is the record)', async () => {
    const ctx = build();
    await ctx.service.addRequirement('l1', { title: 'T' } as any, user);
    expect(ctx.prisma.requirement.create).not.toHaveBeenCalled();
    expect(ctx.eventLogger.log).not.toHaveBeenCalled();
  });

  it('an inaccessible or archived lead never reaches creation', async () => {
    const ctx = build({ findLead: async () => { throw new NotFoundException('Lead not found'); } });
    await expect(ctx.service.addRequirement('l9', { title: 'T' } as any, user)).rejects.toBeInstanceOf(NotFoundException);
    expect(ctx.creation.createForLead).not.toHaveBeenCalled();
    expect(ctx.postCommit.afterCreate).not.toHaveBeenCalled();
  });

  it('a creation failure (validation, conflicting replay) propagates and runs no matching', async () => {
    const ctx = build();
    ctx.creation.createForLead.mockRejectedValueOnce(Object.assign(new Error('conflict'), { status: 409 }));
    await expect(ctx.service.addRequirement('l1', { title: 'T' } as any, user)).rejects.toMatchObject({ status: 409 });
    expect(ctx.postCommit.afterCreate).not.toHaveBeenCalled();
  });

  it('without the creation service wired it fails closed instead of writing around it', async () => {
    const ctx = build({ withCreation: false });
    await expect(ctx.service.addRequirement('l1', { title: 'T' } as any, user)).rejects.toThrow('not available');
    expect(ctx.prisma.requirement.create).not.toHaveBeenCalled();
  });

  it('the source file keeps no second creation implementation', () => {
    const source: string = readFileSync(require.resolve('../../src/modules/business/sales-crm/leads.service'), 'utf8');
    expect(source).not.toMatch(/requirement\.create\(/);
    expect(source).not.toMatch(/LEAD_REQUIREMENT_ADDED/);
  });
});
