import { BadRequestException } from '@nestjs/common';
import { FollowupsService } from '../../src/modules/business/sales-crm/followups/followups.service';
import { OwnershipTransferService } from '../../src/modules/business/sales-crm/ownership/ownership-transfer.service';
import { leadPolicy, leadRow } from './sales-crm-wp09-fixtures';

/**
 * Builders for the WP-11 service specs. `$queryRaw` is a tagged template, so the
 * mock reads the SQL text to decide which locked row to answer with.
 */
export interface LockRows {
  lead?: { id: string; ownerId: string | null; deletedAt: Date | null } | null;
  followup?: { id: string; leadId: string; status: string } | null;
  request?: { id: string; leadId: string; status: string } | null;
}

export function lockingTx(rows: LockRows, order: string[] = []) {
  return jest.fn(async (strings: TemplateStringsArray) => {
    const sql = strings.join('?');
    if (sql.includes('"sales_leads"')) { order.push('lock:lead'); return rows.lead ? [rows.lead] : []; }
    if (sql.includes('"sales_followups"')) { order.push('lock:followup'); return rows.followup ? [rows.followup] : []; }
    if (sql.includes('"sales_crm_ownership_transfer_requests"')) { order.push('lock:request'); return rows.request ? [rows.request] : []; }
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
  const service = new FollowupsService(prisma, access, leadPolicy(), lifecycle, events, eventLogger);
  return { service, prisma, tx, access, lifecycle, events, eventLogger, order, lead, existing, locks };
}

export function requestRow(over: Record<string, any> = {}) {
  return {
    id: 'r1', leadId: 'l1', requestedById: 'u1', fromOwnerId: 'u1', toOwnerId: 'u2', reason: 'Moving accounts', status: 'PENDING', crossDepartment: false, completedAt: null,
    approvals: [{ id: 'ap1', requestId: 'r1', approverId: 'mgr1', departmentId: 'd1', decision: 'PENDING', comment: null }], ...over,
  };
}

export function buildOwnership(opts: {
  lead?: any; locks?: LockRows; seen?: any; inside?: any; approvers?: any[]; resolveError?: Error; target?: any; pending?: any; toOwner?: any; moveCount?: number; remaining?: number; eligible?: boolean | (() => boolean);
} = {}) {
  const order: string[] = [];
  const lead = opts.lead ?? leadRow({ owner: { id: 'u1', departmentId: 'd1' } });
  const locks: LockRows = {
    lead: { id: 'l1', ownerId: 'u1', deletedAt: null }, request: { id: 'r1', leadId: 'l1', status: 'PENDING' }, ...opts.locks,
  };
  const seen = opts.seen === undefined ? requestRow() : opts.seen;
  const inside = opts.inside ?? seen;
  const tx: any = {
    $queryRaw: lockingTx(locks, order),
    user: { findUnique: jest.fn(async () => opts.toOwner === undefined ? { id: 'u2', isActive: true, departmentId: 'd1' } : opts.toOwner) },
    lead: {
      findUniqueOrThrow: jest.fn(async () => ({ company: 'Acme', leadStage: 'Created' })),
      updateMany: jest.fn(async () => { order.push('lead.updateMany'); return { count: opts.moveCount ?? 1 }; }),
    },
    leadActivity: { create: jest.fn(async () => { order.push('activity'); return { id: 'a1' }; }) },
    salesCrmOwnershipTransferRequest: {
      findFirst: jest.fn(async () => opts.pending ?? null),
      create: jest.fn(async ({ data }: any) => { order.push('request.create'); return { id: 'r-new', status: 'PENDING', ...data, approvals: (data.approvals?.create ?? []).map((a: any, i: number) => ({ id: `ap${i}`, decision: 'PENDING', ...a })) }; }),
      findUniqueOrThrow: jest.fn(async (args: any) => (args.include?.lead ? { ...inside, status: 'DONE', lead: { id: 'l1', company: 'Acme', leadStage: 'Created', deletedAt: null } } : inside)),
      updateMany: jest.fn(async () => { order.push('request.close'); return { count: 1 }; }),
    },
    salesCrmOwnershipTransferApproval: {
      updateMany: jest.fn(async ({ where }: any) => { order.push('approval.updateMany'); return { count: where.id.in.length }; }),
      count: jest.fn(async () => opts.remaining ?? 0),
    },
  };
  const prisma: any = {
    user: { findUnique: jest.fn(async () => opts.target === undefined ? { id: 'u2', isActive: true, departmentId: 'd1' } : opts.target) },
    salesCrmOwnershipTransferRequest: { findFirst: jest.fn(async () => seen), findMany: jest.fn(async () => (seen ? [seen] : [])) },
    $transaction: jest.fn(async (cb: any) => { order.push('tx:begin'); const out = await cb(tx); order.push('tx:commit'); return out; }),
  };
  const access: any = { findAccessibleLead: jest.fn(async () => lead) };
  const resolver: any = {
    resolve: jest.fn(async (ids: string[]) => { if (opts.resolveError) throw opts.resolveError; return opts.approvers ?? ids.map((departmentId, i) => ({ departmentId, approverId: `mgr${i + 1}` })); }),
  };
  const recorder: any = { record: jest.fn(async () => { order.push('recorder'); }) };
  const events: any = {
    record: jest.fn(async (_tx: any, input: any) => { order.push(`event:${input.eventType}`); return []; }),
    deliverAfterCommit: jest.fn(),
  };
  const eventLogger: any = { log: jest.fn(async () => undefined) };
  const eligibility: any = {
    isEligible: jest.fn(async () => (typeof opts.eligible === 'function' ? opts.eligible() : opts.eligible ?? true)),
    assertEligible: jest.fn(async () => {
      const ok = typeof opts.eligible === 'function' ? opts.eligible() : opts.eligible ?? true;
      if (!ok) throw new BadRequestException({ code: 'SALES_CRM_OWNER_NOT_ELIGIBLE', message: 'New owner must be an active user with Sales CRM access to view and update leads' });
    }),
  };
  const service = new OwnershipTransferService(prisma, access, leadPolicy(), resolver, recorder, events, eventLogger, eligibility);
  return { service, prisma, tx, access, resolver, recorder, events, eventLogger, eligibility, order, lead, seen };
}
