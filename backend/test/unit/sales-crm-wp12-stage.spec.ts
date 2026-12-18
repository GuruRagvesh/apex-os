import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { StageChangeDto } from '../../src/modules/business/sales-crm/leads/dto/stage-change.dto';
import { BadRequestException, ForbiddenException, NotImplementedException } from '@nestjs/common';
import { LeadStageService } from '../../src/modules/business/sales-crm/leads/lead-stage.service';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { crmUser, leadPolicy, leadRow } from '../helpers/sales-crm-wp09-fixtures';

const future = () => new Date(Date.now() + 86_400_000).toISOString();
const REQUEST_ID = '123e4567-e89b-42d3-a456-426614174000';

function build(opts: { withCreation?: boolean; creationFails?: boolean; claimReplay?: boolean; ownerEligible?: boolean; expectedStageStale?: boolean } = {}) {
  const order: string[] = [];
  const lead = leadRow({ leadStage: 'Level 2' });
  const tx: any = { $executeRaw: jest.fn(async () => 0), lead: { updateMany: jest.fn(async () => { order.push('lead.updateMany'); return { count: 1 }; }) } };
  const prisma: any = {
    salesCrmIdempotencyKey: { findUnique: jest.fn(async () => null) },
    $transaction: jest.fn(async (callback: any) => { order.push('tx:begin'); const result = await callback(tx); order.push('tx:commit'); return result; }),
  };
  const access: any = { findAccessibleLead: jest.fn(async () => lead) };
  const lifecycle: any = { processLifecycle: jest.fn(async () => { order.push('lifecycle'); return { activity: { id: 'a1' }, envelopes: [] }; }) };
  const events: any = { record: jest.fn(async () => { order.push('event'); return []; }), deliverAfterCommit: jest.fn(() => { order.push('deliver'); }) };
  const real = new SalesCrmIdempotencyService({} as any);
  const idempotency: any = { fingerprint: (p: unknown) => real.fingerprint(p), claim: jest.fn(async () => ({ replay: opts.claimReplay ?? false, fingerprint: 'f' })) };
  const creation: any = { createInTransaction: jest.fn(async () => { order.push('requirement.create'); if (opts.creationFails) throw new BadRequestException('sourcingLeadId must be an active user'); return { id: 'req1', envelopes: [{ n: 1 }] }; }) };
  const postCommit: any = { afterCreate: jest.fn(async () => { order.push('matching'); }) };
  const sourcingOwners: any = { assertEligible: jest.fn(async () => { order.push('owner.check'); if (opts.ownerEligible === false) throw new BadRequestException({ code: 'SALES_CRM_SOURCING_OWNER_NOT_ELIGIBLE', message: 'not eligible' }); }) };
  const service = new LeadStageService(prisma, access, leadPolicy(), lifecycle, events, idempotency, opts.withCreation === false ? undefined : creation, opts.withCreation === false ? undefined : postCommit, opts.ownerEligible === undefined ? undefined : sourcingOwners);
  return { service, prisma, tx, creation, postCommit, events, order, sourcingOwners };
}

const owner = (actions = ['requirements.manage']) => crmUser('u1', { actions });
// Level 3(A) and Level 4(A) schedule nothing (a scheduled date there is refused); Level 3 schedules its meeting.
const body = (over: Record<string, any> = {}) => ({ stage: 'Level 3(A)', comment: 'c', followupDueAt: over.stage === 'Level 3' ? future() : undefined, expectedStage: 'Level 2', stageChangeRequestId: REQUEST_ID, stageDetails: { requirementTitle: ' AWS training ', requirementDetails: '15 people', requirementPriority: 'High', fulfillmentOwner: 'src1' }, ...over }) as any;

describe('WP-12 stage capture: the backend path (the frontend control stays disabled until activation)', () => {
  it('creates the requirement inside the stage transaction after the stage events, then runs matching after commit and delivery', async () => {
    const ctx = build();
    await ctx.service.changeStage('l1', body(), owner());
    expect(ctx.order).toEqual(['tx:begin', 'lead.updateMany', 'lead.updateMany', 'lifecycle', 'event', 'requirement.create', 'tx:commit', 'deliver', 'matching']);
    const input = ctx.creation.createInTransaction.mock.calls[0][1];
    expect(input).toMatchObject({ origin: 'LEAD', lead: { id: 'l1' }, actor: expect.objectContaining({ id: 'u1' }) });
    expect(input.dto).toMatchObject({ title: 'AWS training', details: '15 people', priority: 'High', sourcingLeadId: 'src1' });
    expect(input.dto.creationRequestId).toMatch(/^stage-[0-9a-f]{40}$/);
    expect(ctx.postCommit.afterCreate).toHaveBeenCalledWith('req1', expect.objectContaining({ id: 'u1' }));
  });

  it('the request key for the requirement is derived from the stage key, so a replay can never create a second one', async () => {
    const first = build();
    const second = build();
    await first.service.changeStage('l1', body(), owner());
    await second.service.changeStage('l1', body(), owner());
    expect(first.creation.createInTransaction.mock.calls[0][1].dto.creationRequestId).toBe(second.creation.createInTransaction.mock.calls[0][1].dto.creationRequestId);
    const noKey = build();
    await noKey.service.changeStage('l1', body({ stageChangeRequestId: undefined }), owner());
    expect(noKey.creation.createInTransaction.mock.calls[0][1].dto.creationRequestId).toBeUndefined();
  });

  it('an idempotent replay creates nothing and runs no matching', async () => {
    const ctx = build({ claimReplay: true });
    await ctx.service.changeStage('l1', body(), owner());
    expect(ctx.creation.createInTransaction).not.toHaveBeenCalled();
    expect(ctx.postCommit.afterCreate).not.toHaveBeenCalled();
  });

  it('a creation failure rejects the whole change: nothing is delivered and matching never runs', async () => {
    const ctx = build({ creationFails: true });
    await expect(ctx.service.changeStage('l1', body(), owner())).rejects.toBeInstanceOf(BadRequestException);
    expect(ctx.events.deliverAfterCommit).not.toHaveBeenCalled();
    expect(ctx.postCommit.afterCreate).not.toHaveBeenCalled();
    expect(ctx.order).not.toContain('tx:commit'); // the transaction callback threw: it never committed
  });

  it('without requirements.manage it is 403 before any transaction; invalid input is 400 before any transaction', async () => {
    const ctx = build();
    await expect(ctx.service.changeStage('l1', body(), owner(['leads.update']))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(ctx.service.changeStage('l1', body({ stageDetails: { requirementTitle: 'x', requirementPriority: 'Urgent' } }), owner())).rejects.toBeInstanceOf(BadRequestException);
    await expect(ctx.service.changeStage('l1', body({ stageDetails: { requirementTitle: 'x'.repeat(251) } }), owner())).rejects.toBeInstanceOf(BadRequestException);
    await expect(ctx.service.changeStage('l1', body({ stageDetails: { requirementTitle: 'x', fulfillmentOwner: 'bad id!' } }), owner())).rejects.toBeInstanceOf(BadRequestException);
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    expect(ctx.creation.createInTransaction).not.toHaveBeenCalled();
  });

  it('only Level 3(A) and Level 4(A) with a non-blank title capture; every other case is an ordinary stage change', async () => {
    for (const change of [{ stage: 'Level 3' }, { stage: 'Level 3(A)', stageDetails: { requirementTitle: '   ' } }, { stage: 'Level 4(A)', stageDetails: {} }, { stage: 'Level 4(A)', stageDetails: undefined }]) {
      const ctx = build();
      await ctx.service.changeStage('l1', body(change), owner());
      expect(ctx.creation.createInTransaction).not.toHaveBeenCalled();
      expect(ctx.postCommit.afterCreate).not.toHaveBeenCalled();
    }
    const four = build();
    await four.service.changeStage('l1', body({ stage: 'Level 4(A)' }), owner());
    expect(four.creation.createInTransaction).toHaveBeenCalledTimes(1);
  });

  it('the fulfilment owner is checked before the transaction (only when one was chosen); an ineligible one writes nothing and is a controlled 400', async () => {
    const ok = build({ ownerEligible: true });
    await ok.service.changeStage('l1', body(), owner());
    expect(ok.order.indexOf('owner.check')).toBeLessThan(ok.order.indexOf('tx:begin'));
    expect(ok.sourcingOwners.assertEligible).toHaveBeenCalledWith('src1', expect.any(String));

    const bad = build({ ownerEligible: false });
    const error: any = await bad.service.changeStage('l1', body(), owner()).catch((e) => e);
    expect([error.getStatus(), error.getResponse().code]).toEqual([400, 'SALES_CRM_SOURCING_OWNER_NOT_ELIGIBLE']);
    expect(bad.prisma.$transaction).not.toHaveBeenCalled();
    expect(bad.creation.createInTransaction).not.toHaveBeenCalled();
    expect(bad.events.record).not.toHaveBeenCalled();
    expect(bad.order).not.toContain('lead.updateMany');

    const none = build({ ownerEligible: false });
    await none.service.changeStage('l1', body({ stageDetails: { requirementTitle: 'No owner chosen' } }), owner());
    expect(none.sourcingOwners.assertEligible).not.toHaveBeenCalled();
    const noCapture = build({ ownerEligible: false });
    await noCapture.service.changeStage('l1', body({ stage: 'Level 3', stageDetails: { fulfillmentOwner: 'src1' } }), owner());
    expect(noCapture.sourcingOwners.assertEligible).not.toHaveBeenCalled();
  });

  it('an exact replay is answered before the owner is re-checked, and a stale stage is 409 before it too', async () => {
    const replayed = build({ ownerEligible: false, claimReplay: true });
    replayed.prisma.salesCrmIdempotencyKey.findUnique.mockResolvedValue({ scope: 'stage-change', responseHash: 'f' });
    replayed.service['idempotency'].fingerprint = () => 'f';
    await replayed.service.changeStage('l1', body(), owner());
    expect(replayed.sourcingOwners.assertEligible).not.toHaveBeenCalled();
    const stale = build({ ownerEligible: false });
    const error: any = await stale.service.changeStage('l1', body({ expectedStage: 'Level 1' }), owner()).catch((e) => e);
    expect(error.getStatus()).toBe(409);
    expect(stale.sourcingOwners.assertEligible).not.toHaveBeenCalled();
  });

  it('keeps the safe 501 gate when the creation service is not wired, so capture is never silently dropped', async () => {
    const ctx = build({ withCreation: false });
    await expect(ctx.service.changeStage('l1', body(), owner())).rejects.toBeInstanceOf(NotImplementedException);
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe.each(['Level 3(A)', 'Level 4(A)', 'Level 6'])('%s: several full requirements in one stage change (owner 2026-12-17)', (stage) => {
  const many = (over: Record<string, any> = {}) => body({ stage, stageDetails: undefined, requirements: [{ title: 'AWS', clientId: 'c1', sourcingLeadId: 'src1' }, { title: 'Azure', clientId: 'c1', sourcingLeadId: 'src1' }], ...over });

  it('creates each one inside the same transaction under its own key, then matches each after commit', async () => {
    const ctx = build({ ownerEligible: true });
    await ctx.service.changeStage('l1', many(), owner());
    const inputs = ctx.creation.createInTransaction.mock.calls.map((call: any[]) => call[1]);
    expect(inputs.map((input: any) => input.dto.title)).toEqual(['AWS', 'Azure']);
    expect(inputs[0].lead).toHaveProperty('clientId');
    expect(new Set(inputs.map((input: any) => input.dto.creationRequestId)).size).toBe(2);
    expect(ctx.order.filter((step) => step === 'requirement.create')).toHaveLength(2);
    expect(ctx.order.lastIndexOf('requirement.create')).toBeLessThan(ctx.order.indexOf('tx:commit'));
    expect(ctx.postCommit.afterCreate).toHaveBeenCalledTimes(2);
    expect(ctx.sourcingOwners.assertEligible).toHaveBeenCalledTimes(1); // the same person is checked once
  });

  it('needs requirements.manage, and is refused on a stage that adds none, before anything is written', async () => {
    const ctx = build();
    await expect(ctx.service.changeStage('l1', many(), owner(['leads.update']))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(ctx.service.changeStage('l1', many({ stage: 'Level 4' }), owner())).rejects.toBeInstanceOf(BadRequestException);
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('validates each requirement and the number of them', async () => {
    const errors = async (requirements: unknown[]) => (await validate(plainToInstance(StageChangeDto, { stage, comment: 'c', requirements }))).length;
    expect(await errors([{ title: 'AWS' }])).toBe(0);
    expect(await errors([{ title: 'AWS' }, { title: ' ' }])).toBe(1);
    expect(await errors(Array.from({ length: 21 }, () => ({ title: 'AWS' })))).toBe(1);
  });
});
