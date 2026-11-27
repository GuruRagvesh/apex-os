import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { LeadsService } from '../../src/modules/business/sales-crm/leads.service';
import { LeadStageService } from '../../src/modules/business/sales-crm/leads/lead-stage.service';
import { LeadOwnershipRecorder } from '../../src/modules/business/sales-crm/leads/lead-ownership.recorder';
import { recordActivityMonotonically } from '../../src/modules/business/sales-crm/leads/lead-activity-clock';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { admin, crmUser, fakeLeadStore, leadPolicy, leadRow } from '../helpers/sales-crm-wp09-fixtures';

/**
 * Concurrency behaviour of the WP-09 write paths. The mock "database" here
 * evaluates compare-and-set `where` clauses and serialises transactions the way
 * a row lock does, so overlapping callers genuinely contend. These prove the
 * services issue the right guarded statements and react to a lost race; they
 * are not a substitute for the PostgreSQL-backed suites.
 */

describe('WP-09 concurrency', () => {
  describe('two stage changes on the same lead (D09-11)', () => {
    it('lets exactly one win; the other gets 409 SALES_CRM_STAGE_CONFLICT and writes no follow-up or event', async () => {
      const store = fakeLeadStore({ id: 'l1', leadStage: 'Created', deletedAt: null });
      const lead = leadRow();
      const tx: any = { lead: store.lead, $executeRaw: async () => 0 };
      const prisma: any = { salesCrmIdempotencyKey: { findUnique: jest.fn(async () => null) }, $transaction: jest.fn(async (cb: any) => cb(tx)) };
      const access: any = { findAccessibleLead: jest.fn(async () => lead) }; // both callers read stage "Created"
      const lifecycle: any = { processLifecycle: jest.fn(async () => ({ activity: { id: 'a' }, envelopes: [] })) };
      const events: any = { record: jest.fn(async () => []), deliverAfterCommit: jest.fn() };
      const idempotency: any = { fingerprint: jest.fn(), claim: jest.fn() };
      const service = new LeadStageService(prisma, access, leadPolicy(), lifecycle, events, idempotency);
      const owner = crmUser('u1');

      const results = await Promise.allSettled([
        service.changeStage('l1', { stage: 'Closed', expectedStage: 'Created', comment: 'first' }, owner),
        service.changeStage('l1', { stage: 'Invalid', expectedStage: 'Created', comment: 'second' }, owner),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(lost.reason.getStatus()).toBe(409);
      expect(lost.reason.getResponse()).toMatchObject({ code: 'SALES_CRM_STAGE_CONFLICT' });
      expect(['Closed', 'Invalid']).toContain(store.row.leadStage);
      expect(lifecycle.processLifecycle).toHaveBeenCalledTimes(1);
      expect(events.record).toHaveBeenCalledTimes(1);
    });
  });

  describe('two owner changes on the same lead', () => {
    it('lets one win and returns 409 to the other; history is written once', async () => {
      const store = fakeLeadStore({ id: 'l1', ownerId: 'u1', deletedAt: null });
      const lead = leadRow();
      const tx: any = { lead: store.lead, $executeRaw: async () => 0 };
      const prisma: any = {
        user: { findUnique: jest.fn(async ({ where }: any) => ({ id: where.id, isActive: true, departmentId: 'd2' })) },
        $transaction: jest.fn(async (cb: any) => cb(tx)),
        lead: { findUniqueOrThrow: jest.fn(async () => leadRow({ owner: { id: 'u2' } })) },
      };
      const access: any = { findAccessibleLead: jest.fn(async () => lead), assertCanChangeLeadOwner: jest.fn(async () => undefined), leadScopeFlags: jest.fn(async (ids: string[]) => ({ record: new Set(ids), write: new Set(ids) })) };
      const events: any = { record: jest.fn(async () => []), deliverAfterCommit: jest.fn() };
      const recorder = new LeadOwnershipRecorder();
      const record = jest.spyOn(recorder, 'record').mockResolvedValue(undefined);
      const service = new LeadsService(prisma, access, new AccessPolicyService(prisma), { log: jest.fn(async () => undefined) } as any, leadPolicy(), events, recorder, { assertEligible: jest.fn(async () => undefined) } as any, new SalesCrmIdempotencyService(prisma as any));

      const results = await Promise.allSettled([
        service.reassignOwner('l1', { ownerId: 'u2' }, admin()),
        service.reassignOwner('l1', { ownerId: 'u3' }, admin()),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason.getStatus()).toBe(409);
      expect(['u2', 'u3']).toContain(store.row.ownerId);
      expect(record).toHaveBeenCalledTimes(1);
    });
  });

  describe('duplicate candidate recording under contention (D09-3)', () => {
    it('five simultaneous creates with the same email leave one OPEN candidate that holds every id', async () => {
      const candidates: Array<{ id: string; entityType: string; matchKey: string; recordIds: string[]; status: string }> = [];
      // A transaction-scoped advisory lock serialises the writers of one match key.
      let chain: Promise<unknown> = Promise.resolve();
      const makeTx = (): any => ({
        $executeRaw: jest.fn(async () => 0),
        lead: { findMany: jest.fn(async () => []) },
        salesCrmDuplicateCandidate: {
          findFirst: jest.fn(async ({ where }: any) => candidates.find((c) => c.entityType === where.entityType && c.matchKey === where.matchKey && c.status === where.status) ?? null),
          create: jest.fn(async ({ data }: any) => { candidates.push({ id: `c${candidates.length + 1}`, ...data }); }),
          update: jest.fn(async ({ where, data }: any) => { Object.assign(candidates.find((c) => c.id === where.id)!, data); }),
        },
      });
      const service = new LeadsService({} as any, {} as any, new AccessPolicyService({} as any), {} as any, leadPolicy(), {} as any, new LeadOwnershipRecorder(), { assertEligible: jest.fn(async () => undefined) } as any, new SalesCrmIdempotencyService({} as any));
      const record = (leadId: string) => {
        const run = chain.then(() => (service as any).upsertCandidate(makeTx(), 'lead:email:a@b.test', [leadId, 'existing']));
        chain = run.catch(() => undefined);
        return run;
      };
      await Promise.all(['n1', 'n2', 'n3', 'n4', 'n5'].map(record));
      await record('n3'); // replaying one of them changes nothing
      expect(candidates).toHaveLength(1);
      expect(candidates[0].status).toBe('OPEN');
      expect([...candidates[0].recordIds].sort()).toEqual(['existing', 'n1', 'n2', 'n3', 'n4', 'n5']);
    });
  });

  describe('last-activity clock', () => {
    it('only ever moves forward: the update is guarded on the stored value being null or older', async () => {
      const updateMany = jest.fn(async () => ({ count: 1 }));
      const at = new Date('2026-11-05T10:00:00Z');
      await recordActivityMonotonically({ lead: { updateMany } } as any, 'l1', at);
      expect(updateMany).toHaveBeenCalledWith({ where: { id: 'l1', OR: [{ lastActivityDate: null }, { lastActivityDate: { lt: at } }] }, data: { lastActivityDate: at } });
    });
  });

  describe('idempotency keys are race safe', () => {
    it('a second claim of the same key and payload is a replay; a different payload is a conflict', async () => {
      const keys = new Map<string, any>();
      const prisma: any = {
        salesCrmIdempotencyKey: {
          findUnique: jest.fn(async ({ where }: any) => keys.get(where.key) ?? null),
          create: jest.fn(async ({ data }: any) => {
            if (keys.has(data.key)) throw Object.assign(new Error('unique'), { code: 'P2002' });
            keys.set(data.key, data);
          }),
        },
      };
      const idem = new SalesCrmIdempotencyService(prisma);
      const [a, b] = await Promise.all([idem.claim('stage-change', 'k1', { x: 1 }), idem.claim('stage-change', 'k1', { x: 1 })]);
      expect([a.replay, b.replay].sort()).toEqual([false, true]);
      await expect(idem.claim('stage-change', 'k1', { x: 2 })).rejects.toMatchObject({ response: { code: 'SALES_CRM_IDEMPOTENCY_CONFLICT' } });
    });
  });
});
