import { FollowupsService } from '../../src/modules/business/sales-crm/followups/followups.service';
import { leadPolicy, leadRow } from './sales-crm-wp09-fixtures';

/**
 * Builders for the WP-11 service specs. `$queryRaw` is a tagged template, so the
 * mock reads the SQL text to decide which locked row to answer with.
 */
export interface LockRows {
  lead?: { id: string; ownerId: string | null; deletedAt: Date | null } | null;
  followup?: { id: string; leadId: string; status: string } | null;
}

export function lockingTx(rows: LockRows, order: string[] = []) {
  return jest.fn(async (strings: TemplateStringsArray) => {
    const sql = strings.join('?');
    if (sql.includes('"sales_leads"')) { order.push('lock:lead'); return rows.lead ? [rows.lead] : []; }
    if (sql.includes('"sales_followups"')) { order.push('lock:followup'); return rows.followup ? [rows.followup] : []; }
    return [];
  });
}

export function followupRow(over: Record<string, any> = {}) {
  return {
    id: 'f1', leadId: 'l1', type: 'Call', note: null, followupDate: '2026-11-05', followupTime: '10:30', status: 'Pending', createdById: 'u1',
    dueAt: new Date(Date.now() + 86_400_000), nextAction: 'Ring', completedAt: null, creationRequestId: null, createdBy: { id: 'u1', name: 'User u1' }, ...over,
  };
}

export function buildFollowups(opts: { lead?: any; locks?: LockRows; followup?: any; accessError?: Error } = {}) {
  const order: string[] = [];
  const lead = opts.lead ?? leadRow();
  const locks: LockRows = { lead: { id: 'l1', ownerId: lead.ownerId, deletedAt: null }, followup: { id: 'f1', leadId: 'l1', status: 'Pending' }, ...opts.locks };
  const existing = opts.followup ?? followupRow();
  const tx: any = {
    $queryRaw: lockingTx(locks, order),
    followUp: {
      findUniqueOrThrow: jest.fn(async () => existing),
      updateMany: jest.fn(async () => { order.push('followup.updateMany'); return { count: 1 }; }),
      deleteMany: jest.fn(async () => { order.push('followup.deleteMany'); return { count: 1 }; }),
      findFirst: jest.fn(async () => null),
    },
    leadActivity: {
      create: jest.fn(async ({ data }: any) => { order.push('activity'); return { id: 'a1', ...data }; }),
      findUniqueOrThrow: jest.fn(async () => ({ id: 'a1', activityType: 'Follow-up Done', comment: 'done', containsSensitiveData: false, createdBy: { id: 'u1', name: 'User u1' } })),
    },
    lead: { update: jest.fn(async () => { order.push('recalc'); return {}; }), updateMany: jest.fn(async () => ({ count: 1 })) },
  };
  const prisma: any = {
    followUp: { findMany: jest.fn(async () => [existing]), findUnique: jest.fn(async () => existing) },
    $transaction: jest.fn(async (cb: any) => { order.push('tx:begin'); const out = await cb(tx); order.push('tx:commit'); return out; }),
  };
  const access: any = {
    findDirectoryLead: jest.fn(async () => { if (opts.accessError) throw opts.accessError; return lead; }),
    findAccessibleLead: jest.fn(async () => { if (opts.accessError) throw opts.accessError; return lead; }),
  };
  const lifecycle: any = {
    processLifecycle: jest.fn(async (_tx: any, params: any) => { order.push(`lifecycle:${params.source}`); return { activity: { id: 'a1' }, createdFollowupId: params.dueAt ? 'f-new' : undefined, completedFollowupId: params.completedFollowupId, envelopes: [{ userId: 'n1' }] }; }),
  };
  const events: any = {
    record: jest.fn(async (_tx: any, input: any) => { order.push(`event:${input.eventType}`); return []; }),
    deliverAfterCommit: jest.fn(() => { order.push('deliver'); }),
  };
  const eventLogger: any = { log: jest.fn(async () => undefined) };
  const service = new FollowupsService(prisma, access, leadPolicy(), lifecycle, events, eventLogger, { removeStored: jest.fn(async () => undefined) } as any);
  return { service, prisma, tx, access, lifecycle, events, eventLogger, order, lead, existing, locks };
}
