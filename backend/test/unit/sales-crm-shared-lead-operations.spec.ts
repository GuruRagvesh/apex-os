import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { SalesAccessService } from '../../src/common/services/sales-access.service';
import { LeadsService } from '../../src/modules/business/sales-crm/leads.service';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { LeadOwnershipRecorder } from '../../src/modules/business/sales-crm/leads/lead-ownership.recorder';
import { LeadActivityService } from '../../src/modules/business/sales-crm/leads/lead-activity.service';
import { LeadStageService } from '../../src/modules/business/sales-crm/leads/lead-stage.service';
import { toLeadView } from '../../src/modules/business/sales-crm/leads/lead-response.mapper';
import { FollowupLifecycleService } from '../../src/modules/business/sales-crm/followups/followup-lifecycle.service';
import { STAGE_FOLLOWUP_MAP, resolveFollowupType } from '../../src/modules/business/sales-crm/followups/stage-followup-mapping';
import { followupCategory } from '../../src/modules/business/sales-crm/dashboard/dashboard-overview';
import { admin, crmUser, leadPolicy, leadRow } from '../helpers/sales-crm-wp09-fixtures';
import { buildFollowups } from '../helpers/sales-crm-wp11-fixtures';

/**
 * Shared-lead operational access, stage scheduling and the filtered Leads KPI counts.
 *
 * A visible ordinary CRM worker may add an activity, a follow-up or a requirement, and complete a follow-up. Interns need the
 * matching explicit action. Stage change stays owner or Admin / Super Admin only, contact data stays redacted, and nothing here
 * widens canEdit / canMutate.
 */

const future = () => new Date(Date.now() + 86_400_000).toISOString();
const DEPT_D1 = { level: 'DEPARTMENT', departmentIds: ['d1'], teamIds: [] };
const ALL_OPS = ['leads.view', 'leads.activity.create', 'followups.manage', 'requirements.manage'];

/** An Employee in the lead's department (operational scope) who does not own the lead. */
const colleague = (actions: string[] = ALL_OPS, role = 'EMPLOYEE') => crmUser('priya', { role, actions, scope: DEPT_D1, departmentId: 'd1' });
/** An Employee outside the lead's department (OWN scope): sees the lead in the shared directory only. */
const outsider = (actions: string[] = ALL_OPS) => crmUser('ravi', { actions, scope: { level: 'OWN', departmentIds: [], teamIds: [] }, departmentId: 'd9' });
const superAdmin = () => crmUser('sa', { role: 'SUPER_ADMIN' });

// ── Activities ───────────────────────────────────────────────────────────────

function activityKit(leadOverrides: Record<string, any> = {}) {
  const lead = leadRow({ phones: [{ normalizedPhone: '+919000000002' }], ...leadOverrides });
  const tx: any = {
    lead: { updateMany: jest.fn(async () => ({ count: 1 })), update: jest.fn(async () => ({})), findUnique: jest.fn(async () => ({ createdAt: new Date('2026-01-01') })) },
    leadActivity: {
      create: jest.fn(async ({ data }: any) => ({ id: 'act1', createdBy: { id: data.createdById, name: 'X' }, ...data })),
      findFirst: jest.fn(async () => ({ occurredAt: new Date('2026-02-01') })),
    },
    followUp: {
      create: jest.fn(async ({ data }: any) => ({ id: 'fu1', ...data })),
      updateMany: jest.fn(async () => ({ count: 1 })),
      findUnique: jest.fn(async () => null),
      findFirst: jest.fn(async () => null),
    },
    $queryRaw: jest.fn(async () => []),
  };
  const prisma: any = { $transaction: jest.fn(async (callback: any) => callback(tx)) };
  const access: any = { findDirectoryLead: jest.fn(async () => lead), findAccessibleLead: jest.fn(async () => lead) };
  const events: any = { record: jest.fn(async () => [{ userId: 'n' }]), deliverAfterCommit: jest.fn() };
  const eventLogger: any = { log: jest.fn(async () => undefined) };
  return { lead, tx, prisma, access, events, service: new LeadActivityService(prisma, access, leadPolicy(), events, eventLogger) };
}

describe('shared-lead operations: activities', () => {
  it('lets an in-scope non-owner holding leads.activity.create add an ordinary activity without touching leadStage', async () => {
    const k = activityKit();
    await k.service.add('l1', { activityType: 'Call', comment: 'Discussed the batch dates' } as any, colleague());
    expect(k.access.findDirectoryLead).toHaveBeenCalledWith('l1', expect.anything(), expect.anything());
    expect(k.tx.leadActivity.create.mock.calls[0][0].data).toMatchObject({ leadId: 'l1', activityType: 'Call', stage: 'Created', createdById: 'priya' });
    expect(k.tx.leadActivity.create.mock.calls[0][0].data.newStage).toBeUndefined();
    // No compare-and-set on the stage: the only lead writes are the activity bookkeeping, never `leadStage`.
    for (const call of [...k.tx.lead.updateMany.mock.calls, ...k.tx.lead.update.mock.calls]) expect(call[0].data?.leadStage).toBeUndefined();
    expect(k.events.deliverAfterCommit).toHaveBeenCalled();
  });

  it('refuses a stage carried on a non-owner activity with 403 STAGE_CHANGE_FORBIDDEN before any transaction', async () => {
    const k = activityKit();
    let error: any;
    try { await k.service.add('l1', { activityType: 'Stage Change', comment: 'moving', stage: 'Level 2' } as any, colleague()); } catch (e) { error = e; }
    expect(error).toBeInstanceOf(ForbiddenException);
    expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_STAGE_CHANGE_FORBIDDEN' });
    expect(k.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('refuses a non-owner without leads.activity.create (403 SALES_CRM_ACTION_REQUIRED)', async () => {
    const k = activityKit();
    let error: any;
    try { await k.service.add('l1', { activityType: 'Call', comment: 'x' } as any, colleague(['leads.view', 'followups.manage'], 'INTERN')); } catch (e) { error = e; }
    expect(error).toBeInstanceOf(ForbiddenException);
    expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_ACTION_REQUIRED', actions: ['leads.activity.create'] });
    expect(k.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('needs followups.manage as well when the activity schedules a follow-up', async () => {
    const k = activityKit();
    await expect(k.service.add('l1', { activityType: 'Call', comment: 'x', followupDueAt: future(), followupType: 'Call' } as any, colleague(['leads.view', 'leads.activity.create'], 'INTERN')))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(k.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('keeps the owner and Admin stage path through an activity working', async () => {
    const owned = activityKit();
    await owned.service.add('l1', { activityType: 'Stage Change', comment: 'moved', stage: 'Cold' } as any, crmUser('u1'));
    expect(owned.tx.lead.updateMany).toHaveBeenCalledWith({ where: { id: 'l1', leadStage: 'Created', deletedAt: null }, data: { leadStage: 'Cold' } });
    const byAdmin = activityKit();
    await byAdmin.service.add('l1', { activityType: 'Stage Change', comment: 'moved', stage: 'Cold' } as any, admin());
    expect(byAdmin.tx.lead.updateMany).toHaveBeenCalled();
  });
});

// ── Follow-ups ───────────────────────────────────────────────────────────────

describe('shared-lead operations: follow-ups', () => {
  it('lets an in-scope non-owner holding followups.manage add a follow-up through the shared lifecycle', async () => {
    const ctx = buildFollowups();
    await ctx.service.create('l1', { type: 'Call', nextAction: 'Ring back', dueAt: future() } as any, colleague());
    expect(ctx.access.findDirectoryLead).toHaveBeenCalledWith('l1', expect.anything(), expect.anything());
    expect(ctx.lifecycle.processLifecycle).toHaveBeenCalledTimes(1);
    expect(ctx.events.deliverAfterCommit).toHaveBeenCalled();
  });

  it('lets an in-scope non-owner holding followups.manage complete a follow-up', async () => {
    const ctx = buildFollowups();
    await ctx.service.complete('l1', 'f1', { completionNote: 'Spoke to Asha' } as any, colleague());
    expect(ctx.lifecycle.processLifecycle.mock.calls[0][1]).toMatchObject({ completedFollowupId: 'f1', source: 'COMPLETION', activityType: 'Follow-up Done' });
  });

  it('refuses add and complete without followups.manage', async () => {
    const noAction = colleague(['leads.view', 'leads.activity.create'], 'INTERN');
    const add = buildFollowups();
    await expect(add.service.create('l1', { type: 'Call', dueAt: future() } as any, noAction)).rejects.toBeInstanceOf(ForbiddenException);
    const done = buildFollowups();
    await expect(done.service.complete('l1', 'f1', { completionNote: 'x' } as any, noAction)).rejects.toBeInstanceOf(ForbiddenException);
    expect(add.prisma.$transaction).not.toHaveBeenCalled();
    expect(done.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('completion through the real lifecycle sets Completed + completedAt, writes the activity and recalculates nextFollowUpAt', async () => {
    const tx: any = {
      followUp: {
        updateMany: jest.fn(async () => ({ count: 1 })),
        findUnique: jest.fn(async () => null),
        create: jest.fn(),
        findFirst: jest.fn(async () => ({ dueAt: new Date('2026-12-01T05:00:00Z') })),
      },
      leadActivity: { create: jest.fn(async ({ data }: any) => ({ id: 'act1', ...data })) },
      lead: { update: jest.fn(async () => ({})) },
    };
    const events: any = { record: jest.fn(async () => []) };
    const lifecycle = new FollowupLifecycleService(events);
    await lifecycle.processLifecycle(tx, { leadId: 'l1', actor: { id: 'priya' }, source: 'COMPLETION', completedFollowupId: 'f1', activityType: 'Follow-up Done', activityComment: 'done' } as any);
    expect(tx.followUp.updateMany).toHaveBeenCalledWith({ where: { id: 'f1', leadId: 'l1', status: 'Pending' }, data: { status: 'Completed', completedAt: expect.any(Date) } });
    expect(tx.leadActivity.create.mock.calls[0][0].data).toMatchObject({ activityType: 'Follow-up Done', createdById: 'priya' });
    expect(tx.lead.update).toHaveBeenCalledWith({ where: { id: 'l1' }, data: { nextFollowUpAt: new Date('2026-12-01T05:00:00Z') } });
    expect(tx.followUp.create).not.toHaveBeenCalled();
  });
});

// ── Stage change and scheduling ──────────────────────────────────────────────

function stageKit(overrides: { lead?: any; claimed?: any; lifecycleError?: Error } = {}) {
  const lead = overrides.lead ?? leadRow();
  const tx: any = { $executeRaw: jest.fn(async () => 0), lead: { updateMany: jest.fn(async () => ({ count: 1 })) } };
  const prisma: any = {
    salesCrmIdempotencyKey: { findUnique: jest.fn(async () => overrides.claimed ?? null) },
    $transaction: jest.fn(async (callback: any) => callback(tx)),
  };
  const access: any = { findAccessibleLead: jest.fn(async () => lead) };
  const lifecycle: any = {
    processLifecycle: jest.fn(async () => { if (overrides.lifecycleError) throw overrides.lifecycleError; return { activity: { id: 'a1' }, envelopes: [] }; }),
  };
  const events: any = { record: jest.fn(async () => []), deliverAfterCommit: jest.fn() };
  const real = new SalesCrmIdempotencyService({} as any);
  const idempotency: any = { fingerprint: (p: unknown) => real.fingerprint(p), claim: jest.fn(async () => ({ replay: false, fingerprint: 'f' })) };
  return { tx, prisma, access, lifecycle, events, idempotency, service: new LeadStageService(prisma, access, leadPolicy(), lifecycle, events, idempotency) };
}

const REQUEST_ID = '123e4567-e89b-42d3-a456-426614174000';

describe('stage change: owner or Admin / Super Admin only', () => {
  it.each([
    ['Employee', 'EMPLOYEE'],
    ['Team Lead', 'TEAM_LEAD'],
    ['Manager', 'MANAGER'],
  ])('refuses an in-scope %s who does not own the lead with 403, before any write', async (_label, role) => {
    const k = stageKit();
    let error: any;
    try { await k.service.changeStage('l1', { stage: 'Cold', comment: 'c', followupDueAt: future() } as any, colleague([...ALL_OPS, 'leads.update'], role)); } catch (e) { error = e; }
    expect(error).toBeInstanceOf(ForbiddenException);
    expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_STAGE_CHANGE_FORBIDDEN' });
    expect(k.prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([['owner', crmUser('u1')], ['Admin', admin()], ['Super Admin', superAdmin()]])('lets the %s change the stage', async (_label, user) => {
    const k = stageKit();
    await k.service.changeStage('l1', { stage: 'Cold', comment: 'c', followupDueAt: future() } as any, user as any);
    expect(k.tx.lead.updateMany).toHaveBeenCalled();
  });
});

describe('stage scheduling (backend classification)', () => {
  const SCHEDULED = [
    { stage: 'Cold', type: 'First Call', stageDetails: {} },
    { stage: 'Level 0', type: 'Retry', stageDetails: {} },
    { stage: 'Level 0(A)', type: 'Retry', stageDetails: {} },
    { stage: 'Level 1', type: 'Callback', stageDetails: {} },
    { stage: 'Level 1(A)', type: 'Callback', stageDetails: {} },
    { stage: 'Level 2', type: 'Follow-up', stageDetails: {} },
    { stage: 'Level 3', type: 'Meeting', stageDetails: {} },
    { stage: 'Hold', type: 'Follow-up', stageDetails: {} },
    { stage: 'Closed', type: 'Follow-up', stageDetails: { canRecontact: 'Yes' } },
  ];

  it('creates one classified pending action for every scheduled stage, with a derived idempotent creationRequestId', async () => {
    for (const { stage, type, stageDetails } of SCHEDULED) {
      const k = stageKit();
      await k.service.changeStage('l1', { stage, comment: 'c', followupDueAt: future(), stageDetails, stageChangeRequestId: REQUEST_ID } as any, crmUser('u1'));
      expect(k.lifecycle.processLifecycle).toHaveBeenCalledTimes(1);
      const [txArg, params] = k.lifecycle.processLifecycle.mock.calls[0];
      expect(txArg).toBe(k.tx);
      expect(params).toMatchObject({ type, source: 'STAGE_CHANGE', sourceStage: stage, dueAt: expect.any(Date) });
      expect(params.creationRequestId).toMatch(/^stage-followup-[0-9a-f]{40}$/);
    }
  });

  it('derives the same creationRequestId for a retried request, so the database unique key blocks a duplicate', async () => {
    const a = stageKit();
    const b = stageKit();
    await a.service.changeStage('l1', { stage: 'Level 3', comment: 'c', followupDueAt: future(), stageChangeRequestId: REQUEST_ID } as any, crmUser('u1'));
    await b.service.changeStage('l1', { stage: 'Level 3', comment: 'c', followupDueAt: future(), stageChangeRequestId: REQUEST_ID } as any, crmUser('u1'));
    expect(a.lifecycle.processLifecycle.mock.calls[0][1].creationRequestId).toBe(b.lifecycle.processLifecycle.mock.calls[0][1].creationRequestId);
  });

  it('replays an already-claimed stageChangeRequestId without a second transaction or follow-up', async () => {
    const real = new SalesCrmIdempotencyService({} as any);
    const dto = { stage: 'Level 3', comment: 'c', followupDueAt: future() };
    const claimed = { scope: 'stage-change', responseHash: real.fingerprint({ leadId: 'l1', actorId: 'u1', requestedChange: dto }) };
    const k = stageKit({ claimed });
    await k.service.changeStage('l1', { ...dto, stageChangeRequestId: REQUEST_ID } as any, crmUser('u1'));
    expect(k.prisma.$transaction).not.toHaveBeenCalled();
    expect(k.lifecycle.processLifecycle).not.toHaveBeenCalled();
  });

  it.each(['Created', 'Cold', 'Level 2', 'Level 3', 'Hold'])('requires the follow-up date for %s (400 STAGE_SCHEDULE_INVALID)', async (stage) => {
    const k = stageKit({ lead: leadRow({ leadStage: stage === 'Created' ? 'Cold' : 'Created' }) });
    let error: any;
    try { await k.service.changeStage('l1', { stage, comment: 'c' } as any, crmUser('u1')); } catch (e) { error = e; }
    expect(error).toBeInstanceOf(BadRequestException);
    expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_STAGE_SCHEDULE_INVALID' });
    expect(k.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('maps Created to a call-type follow-up', async () => {
    const k = stageKit({ lead: leadRow({ leadStage: 'Cold' }) });
    await k.service.changeStage('l1', { stage: 'Created', comment: 'c', followupDueAt: future() } as any, crmUser('u1'));
    expect(followupCategory(k.lifecycle.processLifecycle.mock.calls[0][1].type)).toBe('calls');
  });

  it.each(['Level 3(A)', 'Level 4', 'Level 4(A)', 'Level 4(B)', 'Level 5', 'Level 6', 'Invalid'])('creates no follow-up for %s and refuses a follow-up date', async (stage) => {
    const plain = stageKit();
    await plain.service.changeStage('l1', { stage, comment: 'c' } as any, crmUser('u1'));
    const params = plain.lifecycle.processLifecycle.mock.calls[0][1];
    expect(params.dueAt).toBeUndefined();
    expect(params.type).toBeUndefined();
    const dated = stageKit();
    let error: any;
    try { await dated.service.changeStage('l1', { stage, comment: 'c', followupDueAt: future() } as any, crmUser('u1')); } catch (e) { error = e; }
    expect(error).toBeInstanceOf(BadRequestException);
    expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_STAGE_SCHEDULE_INVALID' });
    expect(dated.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('Closed schedules a re-contact only when "Can Re-contact?" is Yes', async () => {
    const no = stageKit();
    await no.service.changeStage('l1', { stage: 'Closed', comment: 'c', stageDetails: { canRecontact: 'No' } } as any, crmUser('u1'));
    expect(no.lifecycle.processLifecycle.mock.calls[0][1].dueAt).toBeUndefined();
    const dated = stageKit();
    await expect(dated.service.changeStage('l1', { stage: 'Closed', comment: 'c', stageDetails: { canRecontact: 'No' }, followupDueAt: future() } as any, crmUser('u1')))
      .rejects.toBeInstanceOf(BadRequestException);
    const yesNoDate = stageKit();
    await expect(yesNoDate.service.changeStage('l1', { stage: 'Closed', comment: 'c', stageDetails: { canRecontact: 'Yes' } } as any, crmUser('u1')))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a client-chosen follow-up type that contradicts the stage', async () => {
    const k = stageKit();
    await expect(k.service.changeStage('l1', { stage: 'Level 3', comment: 'c', followupDueAt: future(), followupType: 'Call' } as any, crmUser('u1')))
      .rejects.toThrow('expected "Meeting"');
  });

  it('is atomic: a follow-up failure inside the transaction delivers nothing', async () => {
    const k = stageKit({ lifecycleError: new Error('insert failed') });
    await expect(k.service.changeStage('l1', { stage: 'Level 3', comment: 'c', followupDueAt: future() } as any, crmUser('u1'))).rejects.toThrow('insert failed');
    expect(k.events.deliverAfterCommit).not.toHaveBeenCalled();
  });

  it('classifies each generated follow-up into the Dashboard Action Board category', () => {
    const expected: Record<string, string> = {
      Created: 'calls', Cold: 'calls', 'Level 0': 'calls', 'Level 0(A)': 'calls', 'Level 1': 'calls', 'Level 1(A)': 'calls',
      'Level 2': 'followups', 'Level 3': 'meetings', Closed: 'followups', Hold: 'followups',
    };
    for (const stage of Object.keys(STAGE_FOLLOWUP_MAP)) expect([stage, followupCategory(resolveFollowupType(stage))]).toEqual([stage, expected[stage]]);
    expect(Object.keys(STAGE_FOLLOWUP_MAP).sort()).toEqual(Object.keys(expected).sort());
  });
});

// ── Directory, requirement, bulk and KPI (real SalesAccessService over an in-memory database) ──

function matches(row: any, where: any): boolean {
  if (!where || Object.keys(where).length === 0) return true;
  return Object.entries(where).every(([key, value]: [string, any]) => {
    if (key === 'AND') return value.every((c: any) => matches(row, c));
    if (key === 'OR') return value.some((c: any) => matches(row, c));
    const actual = row[key];
    if (value === null) return actual === null || actual === undefined;
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if ('some' in value) return (actual ?? []).some((child: any) => matches(child, value.some));
      return Object.entries(value).every(([op, operand]: [string, any]) => {
        switch (op) {
          case 'in': return operand.includes(actual);
          case 'notIn': return !operand.includes(actual);
          case 'not': return operand === null ? actual !== null && actual !== undefined : actual !== operand;
          case 'contains': return String(actual ?? '').toLowerCase().includes(String(operand).toLowerCase());
          case 'mode': return true;
          case 'gte': return actual != null && actual >= operand;
          case 'gt': return actual != null && actual > operand;
          case 'lte': return actual != null && actual <= operand;
          case 'lt': return actual != null && actual < operand;
          default: return false;
        }
      });
    }
    return actual === value;
  });
}

const PAST = new Date(Date.now() - 3 * 86_400_000);
const NEXT = new Date(Date.now() + 3 * 86_400_000);
function kpiLead(id: string, over: Record<string, any>) {
  return {
    id, ownerId: 'u1', departmentId: 'd1', company: `Co ${id}`, poc: 'P', email: `${id}@secret.test`, phone: `+91900000${id.padStart(4, '0')}`, alternatePhone: null,
    linkedin: null, leadStage: 'Created', leadSource: 'Web', priority: 'Medium', tags: null, tagsNext: [], deletedAt: null, accessGrants: [] as any[],
    createdAt: new Date('2026-11-10T06:00:00Z'), nextFollowUpAt: null, followups: [] as any[], owner: { id: 'u1', name: 'U1' }, ...over,
  };
}

/** Department d1: u1 and priya. Department d9: ravi. One archived lead. */
const KPI_ROWS = () => [
  kpiLead('1', { leadStage: 'Created', leadSource: 'Web' }),
  kpiLead('2', { leadStage: 'Level 3', leadSource: 'Referral', nextFollowUpAt: NEXT, followups: [{ status: 'Pending', dueAt: NEXT }] }),
  kpiLead('3', { leadStage: 'Closed', leadSource: 'Web', createdAt: new Date('2026-11-12T20:00:00Z') }), // 13 Nov in Kolkata
  kpiLead('4', { ownerId: 'priya', leadStage: 'Level 5', leadSource: 'Referral', followups: [{ status: 'Pending', dueAt: PAST }] }),
  kpiLead('5', { ownerId: 'priya', leadStage: 'Hold', leadSource: 'Web', followups: [{ status: 'Completed', dueAt: PAST }] }),
  kpiLead('6', { ownerId: 'ravi', departmentId: 'd9', leadStage: 'Level 2', leadSource: 'Web', nextFollowUpAt: NEXT }),
  kpiLead('7', { leadStage: 'Level 4', deletedAt: new Date() }),
];

function directory(rows: any[] = KPI_ROWS()) {
  const prisma: any = {
    lead: {
      findUnique: jest.fn(async ({ where }: any) => rows.find((r) => r.id === where.id) ?? null),
      count: jest.fn(async ({ where }: any) => rows.filter((r) => matches(r, where)).length),
      findMany: jest.fn(async ({ where, skip, take }: any) => {
        const found = rows.filter((r) => matches(r, where));
        return take === undefined ? found : found.slice(skip ?? 0, (skip ?? 0) + take);
      }),
    },
    requirement: { findUnique: jest.fn(async ({ where }: any) => ({ id: where.id, title: 'Java batch' })) },
    salesCrmLeadAccessGrant: { findMany: jest.fn(async () => []) },
    teamMember: { findMany: jest.fn(async () => []) },
    team: { findMany: jest.fn(async () => []) },
    user: { findMany: jest.fn(async () => []) },
    $transaction: jest.fn(async (cb: any) => cb(prisma)),
  };
  const accessPolicy = new AccessPolicyService(prisma);
  const access = new SalesAccessService(prisma, accessPolicy);
  const creation: any = { createForLead: jest.fn(async () => ({ id: 'req1' })) };
  const events: any = { record: jest.fn(async () => []), deliverAfterCommit: jest.fn() };
  const service = new LeadsService(
    prisma, access, accessPolicy, { log: jest.fn(async () => undefined) } as any, leadPolicy(), events, new LeadOwnershipRecorder(), { assertEligible: jest.fn() } as any,
    new SalesCrmIdempotencyService(prisma), creation, undefined, { create: jest.fn() } as any,
  );
  return { service, access, prisma, creation, rows };
}

describe('shared-lead capabilities and redaction', () => {
  it('gives an ordinary Employee the three narrow collaboration operations even with no function actions, never canEdit or stage change', async () => {
    const { service } = directory();
    const view: any = await service.findOne('1', colleague(['leads.view']));
    expect(view.access).toMatchObject({ canEdit: false, canChangeStage: false, canAddActivity: true, canManageFollowups: true, canAddRequirement: true, canViewContact: false });
  });

  it('recognizes the JWT-compatible string role shape for the narrow worker capability', () => {
    const employee = crmUser('u9', { role: 'EMPLOYEE', actions: ['leads.view'] }) as any;
    employee.role = 'EMPLOYEE';
    expect(leadPolicy().canPerformOperation(employee, 'addActivity')).toBe(true);
    expect(leadPolicy().canPerformOperation(employee, 'manageFollowups')).toBe(true);
    expect(leadPolicy().canPerformOperation(employee, 'addRequirement')).toBe(true);
  });

  it('keeps contact data out of the non-owner response (no email or phone in the JSON)', async () => {
    const { service } = directory();
    const view: any = await service.findOne('1', colleague());
    expect(view.email).toBeNull();
    expect(view.phone).toBeNull();
    const text = JSON.stringify(view);
    expect(text).not.toContain('1@secret.test');
    expect(text).not.toContain('+919000000001');
  });

  it('gives an entitled directory viewer only the three collaboration operations, never edit or stage rights', async () => {
    const { service } = directory();
    const view: any = await service.findOne('1', outsider());
    expect(view.access).toMatchObject({ canEdit: false, canChangeStage: false, canAddActivity: true, canManageFollowups: true, canAddRequirement: true });
  });

  it('keeps a former owner read-only for the lead while exposing only their entitled collaboration operations', () => {
    const lead = leadRow({ ownerId: 'u2', accessGrants: [{ userId: 'u1', revokedAt: null, expiresAt: null, leadId: 'l1' }] });
    const view: any = toLeadView(lead, crmUser('u1', { actions: ALL_OPS }), leadPolicy());
    expect(view.access.canAddActivity).toBe(true);
    expect(view.access).toMatchObject({ canEdit: false, canChangeStage: false, canManageFollowups: true, canAddRequirement: true, isFormerOwner: true });
  });

  it('keeps the owner\'s full capabilities', async () => {
    const { service } = directory();
    const view: any = await service.findOne('1', crmUser('u1', { actions: [...ALL_OPS, 'leads.update'], scope: DEPT_D1, departmentId: 'd1' }));
    expect(view.access).toMatchObject({ canEdit: true, canChangeStage: true, canAddActivity: true, canManageFollowups: true, canAddRequirement: true, canViewContact: true });
  });
});

describe('shared-lead operations: requirements and scope', () => {
  it('lets an in-scope non-owner holding requirements.manage add a requirement to the lead', async () => {
    const { service, creation } = directory();
    await service.addRequirement('1', { title: 'Java batch' } as any, colleague());
    expect(creation.createForLead).toHaveBeenCalledWith(expect.objectContaining({ id: '1', ownerId: 'u1' }), expect.anything(), expect.objectContaining({ id: 'priya' }));
  });

  it('refuses an Intern without requirements.manage', async () => {
    const { service, creation } = directory();
    await expect(service.addRequirement('1', { title: 'x' } as any, colleague(['leads.view', 'leads.activity.create'], 'INTERN'))).rejects.toBeInstanceOf(ForbiddenException);
    expect(creation.createForLead).not.toHaveBeenCalled();
  });

  it('allows the narrow requirement operation outside operational scope while scoped edit/read checks remain closed', async () => {
    const { service, access, creation } = directory();
    await expect(service.addRequirement('1', { title: 'x' } as any, outsider())).resolves.toBeDefined();
    await expect(access.findAccessibleLead('1', outsider(), undefined, 'write')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(access.findAccessibleLead('1', outsider(), undefined, 'read')).rejects.toBeInstanceOf(NotFoundException);
    expect(creation.createForLead).toHaveBeenCalledTimes(1);
  });

  it('refuses a bulk stage change by a Manager that touches leads they do not own', async () => {
    const { service, prisma } = directory();
    const manager = crmUser('mgr', { role: 'MANAGER', actions: ['leads.view', 'leads.update'], scope: DEPT_D1, departmentId: 'd1' });
    let error: any;
    try { await service.bulkUpdate({ leadIds: ['1', '2'], leadStage: 'Level 2' }, manager); } catch (e) { error = e; }
    expect(error).toBeInstanceOf(ForbiddenException);
    expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_STAGE_CHANGE_FORBIDDEN' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('Leads page KPI counts follow the table filters', () => {
  const viewer = () => crmUser('u1', { actions: ['leads.view'], scope: DEPT_D1, departmentId: 'd1' });
  const counts = (totalLeads: number, activeLeads: number, pendingFollowups: number, qualifiedLeads: number) => ({ totalLeads, activeLeads, pendingFollowups, qualifiedLeads });

  it('counts every active lead in the directory when no filter is set (archived excluded)', async () => {
    const { service } = directory();
    expect(await service.summary({} as any, viewer())).toEqual(counts(6, 4, 3, 2));
  });

  it('owner filter updates all four cards', async () => {
    const { service } = directory();
    expect(await service.summary({ ownerId: 'priya' } as any, viewer())).toEqual(counts(2, 1, 1, 1));
  });

  it('stage filter (single and funnel group) updates all four cards', async () => {
    const { service } = directory();
    expect(await service.summary({ leadStage: 'Level 3' } as any, viewer())).toEqual(counts(1, 1, 1, 1));
    expect(await service.summary({ leadStages: ['Closed', 'Hold'] } as any, viewer())).toEqual(counts(2, 0, 0, 0));
  });

  it('source filter updates all four cards', async () => {
    const { service } = directory();
    expect(await service.summary({ leadSource: 'Referral' } as any, viewer())).toEqual(counts(2, 2, 2, 2));
  });

  it('selected date filter counts one Asia/Kolkata calendar day', async () => {
    const { service } = directory();
    expect(await service.summary({ createdOn: '2026-11-13' } as any, viewer())).toEqual(counts(1, 0, 0, 0));
    expect(await service.summary({ createdOn: '2026-02-30' } as any, viewer())).toEqual(counts(0, 0, 0, 0));
  });

  it('overdue-only counts the caller\'s own leads with an overdue pending follow-up', async () => {
    const rows = KPI_ROWS();
    rows[0].followups = [{ status: 'Pending', dueAt: PAST }];
    const { service } = directory(rows);
    // Lead 4 (priya) is overdue too, but overdue-only means the caller's own work, as in the table.
    expect(await service.summary({ overdueOnly: true } as any, viewer())).toEqual(counts(1, 1, 1, 0));
    expect(await service.summary({ overdueOnly: true, leadSource: 'Referral' } as any, viewer())).toEqual(counts(0, 0, 0, 0));
  });

  it('combines owner, stage and source filters', async () => {
    const { service } = directory();
    expect(await service.summary({ ownerId: 'u1', leadSource: 'Web' } as any, viewer())).toEqual(counts(2, 1, 0, 0));
    expect(await service.summary({ ownerId: 'u1', leadSource: 'Referral', leadStage: 'Level 3' } as any, viewer())).toEqual(counts(1, 1, 1, 1));
  });

  it('shows 0 on every card for a zero-result filter, and the scoped totals again once cleared', async () => {
    const { service } = directory();
    expect(await service.summary({ ownerId: 'priya', leadStage: 'Created' } as any, viewer())).toEqual(counts(0, 0, 0, 0));
    expect(await service.summary({} as any, viewer())).toEqual(counts(6, 4, 3, 2));
  });

  it('the paged list returns the same stats for every page (never only the visible rows)', async () => {
    const { service } = directory();
    const first: any = await service.findAll({ page: 1, pageSize: 2 } as any, viewer());
    const second: any = await service.findAll({ page: 2, pageSize: 2 } as any, viewer());
    expect(first.items).toHaveLength(2);
    expect(first.stats).toEqual(counts(6, 4, 3, 2));
    expect(second.stats).toEqual(first.stats);
    expect(first.stats).toEqual(await service.summary({} as any, viewer()));
  });

  it('a direct API call cannot count outside the caller\'s authorized scope', async () => {
    const { service } = directory();
    // No leads.view: nothing, whatever the filters ask for.
    expect(await service.summary({ ownerId: 'priya' } as any, crmUser('u1', { actions: ['leads.create'] }))).toEqual(counts(0, 0, 0, 0));
    // No evaluated entitlement (the call did not pass the guard): fail closed.
    expect(await service.summary({} as any, { id: 'u1', role: { name: 'EMPLOYEE' } })).toEqual(counts(0, 0, 0, 0));
    // Archived leads never count, even when asked for by id.
    expect(await service.summary({ leadId: '7' } as any, viewer())).toEqual(counts(0, 0, 0, 0));
    // A forged entitlement for another user is ignored.
    const forged: any = crmUser('u1', { actions: ['leads.view'] });
    forged.salesCrmEntitlement.userId = 'someone-else';
    expect(await service.summary({} as any, forged)).toEqual(counts(0, 0, 0, 0));
  });
});
