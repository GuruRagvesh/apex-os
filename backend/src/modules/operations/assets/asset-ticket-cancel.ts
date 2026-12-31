import { ConflictException } from '@nestjs/common';
import { AssetTicketItem, AssetTicketKind, closeLeft, KIND_OF_REQUEST_TYPE, PICKS_HELD } from './asset-ticket-rules';
import { loadIssueNeeds } from './asset-ticket-picks';

/**
 * HR ends a request that cannot go on, at any time until it is finished (owner, 30 Dec 2026): the employee does not have the asset, it is also on
 * another ticket, they never collected it, or it is not needed any more. Forms that are not finished are
 * cancelled and what they held is released; a finished form and what it moved stay as they are.
 */
type FormRow = { id: string; purpose: string; status: string; formCode?: string };
type Who = { id: string; name: string };

/**
 * ALL: nothing was finished, so the whole request is cancelled. REST: part of it was given or returned, so only
 * the rest ends. null: HR cannot use it now (`why` says so).
 */
export function hrCancelScope(
  kind: AssetTicketKind | undefined,
  request: { status: string; decision?: string | null; managerDecision?: string | null; cancelledAt?: Date | null; readyAt?: Date | null; handedOverAt?: Date | null },
  forms: Array<FormRow & { items?: Array<{ outcome: string | null }> }>,
): { scope: 'ALL' | 'REST' | null; why: string | null } {
  const no = (why: string) => ({ scope: null, why });
  if (!kind || request.cancelledAt || CLOSED.includes(request.status) || request.decision === 'REJECTED' || request.managerDecision === 'REJECTED') return no('This request is already closed. Refresh to see it.');
  if (!request.decision) return { scope: 'ALL', why: null };
  if (request.handedOverAt && kind === 'TRANSFER') return no('It was already handed over.');
  // Its two forms end together (closeTransfer): "Close without giving it".
  if (kind === 'TRANSFER' && !request.readyAt) return no('Use Close without giving it for this request.');
  return { scope: forms.some((form) => form.status === 'COMPLETED' || (form.status !== 'CANCELLED' && form.items?.some((item) => item.outcome === 'ASSIGNED'))) ? 'REST' : 'ALL', why: null };
}

/** Cancels the request's unfinished forms and puts back what they held. Call inside a transaction. */
export async function releaseForms(tx: any, requestId: string, actor: Who, now: Date, reason: string): Promise<string[]> {
  const forms: any[] = await tx.assetForm.findMany({ where: { assetRequestId: requestId, status: { notIn: ['COMPLETED', 'CANCELLED'] } }, include: { items: true } });
  for (const form of forms) {
    // Signed, and some of it is with the employee already: that form stays as the record, only the rest of it ends.
    const partly = form.status === 'SUBMITTED' && form.purpose === 'ASSIGN' && form.items.some((item: any) => item.outcome === 'ASSIGNED');
    const claimed = await tx.assetForm.updateMany({
      where: { id: form.id, status: form.status },
      data: partly ? { status: 'COMPLETED', verifiedAt: now, verifiedById: actor.id, verifiedByName: actor.name, adminRemark: reason.slice(0, 500) } : { status: 'CANCELLED', cancelledAt: now, cancelledById: actor.id, cancelledByName: actor.name, cancelReason: reason.slice(0, 300) },
    });
    if (!claimed.count) throw new ConflictException(`Form ${form.formCode} just changed. Refresh and check it.`);
    for (const item of form.items) {
      if (partly && item.outcome === 'ASSIGNED') continue;
      await tx.assetFormItem.update({ where: { id: item.id }, data: { active: false, outcome: partly ? 'REJECTED' : 'CANCELLED' } });
      if (!item.assetId || !item.active) continue;
      // Only the state this form put it in: anything recorded since then stays.
      const held = form.purpose === 'ASSIGN' ? 'RESERVED' : 'RETURN_PENDING';
      const before = item.priorAssetStatus && item.priorAssetStatus !== held ? item.priorAssetStatus : form.purpose === 'ASSIGN' ? 'AVAILABLE' : 'ALLOCATED';
      await tx.companyAsset.updateMany({ where: { id: item.assetId, status: held }, data: { status: before } });
      if (form.purpose === 'HANDOVER' && item.allocationId) {
        await tx.assetAllocation.updateMany({ where: { id: item.allocationId, returned: false, workflowStatus: 'RETURN_PENDING' }, data: { workflowStatus: 'ACTIVE_ASSIGNMENT', returnRequestedAt: null } });
      }
    }
    await tx.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType: 'ASSET_FORM', entityId: form.id, action: partly ? 'REVIEWED' : 'CANCELLED', metadata: { reason } } });
  }
  return forms.map((form) => form.formCode);
}

/** Part of it is finished: the items as they end. What was not given is refused; an old item not back stays with the employee. */
export async function endRest(tx: any, request: any, note: string, now: Date, byName: string): Promise<{ items: AssetTicketItem[]; closed: AssetTicketItem[]; kept: string[] }> {
  const kind = KIND_OF_REQUEST_TYPE[request.requestType];
  const asked = ((request.requestedItems ?? []) as AssetTicketItem[]).map((item): AssetTicketItem =>
    item.extra && (item.given === undefined || item.given === null) ? { ...item, given: false, decisionNote: note, closedAt: now.toISOString(), closedByName: byName } : item);
  if (kind !== 'NEW' && kind !== 'REPLACE') return { items: asked, closed: [], kept: [] };
  const next = closeLeft(asked, asked.filter((item) => item.given === true), await loadIssueNeeds(tx, request), note, now, byName);
  if (kind === 'NEW') return { ...next, kept: [] };
  const ids = asked.map((item) => item.assetId).filter((id): id is string => Boolean(id));
  const open: Array<{ assetId: string }> = await tx.assetAllocation.findMany({ where: { assetId: { in: ids }, returned: false, OR: [{ employeeId: request.employeeId }, { userId: request.employeeId }] }, select: { assetId: true } });
  const held = new Set(open.map((row) => row.assetId));
  return {
    items: next.items.map((item) => (item.given === true ? { ...item, old: 'SETTLED' } : item)), closed: next.closed,
    kept: next.items.filter((item) => item.given === true && item.old !== 'SETTLED' && held.has(item.assetId ?? '')).map((item) => item.assetCode ?? 'the old item'),
  };
}

/** Why a ticket waits: its asset is on an earlier open ticket, or on an open form that is not this ticket's. */
export interface Hold { assetCode: string; ticketId: string | null; ticketCode: string | null; formCode: string | null }
export const holdText = (hold: Hold) => `${hold.assetCode} is on ${hold.ticketCode ?? `open form ${hold.formCode}`}. This ticket can go on when that one is finished or cancelled.`;

const CLOSED = ['COMPLETED', 'CLOSED', 'REJECTED', 'CANCELLED', 'FULFILLED'];
/** The assets a request is still dealing with, and since when (an asset picked later counts from then). */
const claims = (request: any) => ((request.requestedItems ?? []) as AssetTicketItem[])
  .filter((item) => item.assetId && item.given !== false && item.old !== 'SETTLED' && item.old !== 'GIVEN_BACK')
  .map((item) => ({ assetId: item.assetId!, code: item.assetCode ?? 'This asset', since: new Date(item.changedAt ?? request.createdAt).getTime() }));

/**
 * One asset, one ticket at a time (owner, 30 Dec 2026). Of several open tickets with the same asset, the one whose
 * form holds it goes first, otherwise the earliest whose employee still has it; the others are on hold until it is finished or cancelled.
 * Worked out each time, so a ticket opens up again by itself. A lost item never waits: HR has to know at once.
 * `clashes` lists every other open ticket or form with the asset, also for the ticket that goes first.
 */
export async function loadHolds(db: any, requests: any[]): Promise<Map<string, { hold: Hold | null; clashes: Hold[] }>> {
  const out = new Map<string, { hold: Hold | null; clashes: Hold[] }>();
  const open = requests.filter((request) => PICKS_HELD.includes(KIND_OF_REQUEST_TYPE[request.requestType]) && !request.cancelledAt && !CLOSED.includes(request.status) && request.decision !== 'REJECTED' && request.managerDecision !== 'REJECTED');
  const ids = [...new Set(open.flatMap((request) => claims(request).map((claim) => claim.assetId)))];
  if (!ids.length) return out;
  const [others, lines, allocations] = await Promise.all([
    db.assetRequest.findMany({
      where: { ticketId: { not: null }, cancelledAt: null, status: { notIn: CLOSED }, OR: ids.map((assetId) => ({ requestedItems: { array_contains: [{ assetId }] } })) },
      select: { id: true, requestCode: true, ticketId: true, createdAt: true, requestedItems: true, employeeId: true, employeeName: true },
    }),
    db.assetFormItem.findMany({
      where: { assetId: { in: ids }, OR: [{ active: true }, { form: { purpose: 'HANDOVER', status: 'COMPLETED', assetRequestId: { not: null } } }] },
      select: { assetId: true, active: true, form: { select: { formCode: true, assetRequestId: true } } },
    }),
    db.assetAllocation.findMany({ where: { assetId: { in: ids }, returned: false }, select: { assetId: true, employeeId: true, userId: true, employeeName: true } }),
  ]);
  // Already handed back on that ticket: it has nothing to do with the asset any more.
  const back = new Set(lines.filter((line: any) => !line.active).map((line: any) => `${line.form.assetRequestId}|${line.assetId}`));
  const holder = new Map<string, any>(lines.filter((line: any) => line.active).map((line: any) => [line.assetId, line.form]));
  // A ticket left over after its asset went elsewhere holds nobody up. Older assignments carry only the name.
  const plain = (value: unknown) => String(value ?? '').trim().toLowerCase();
  const hasIt = (other: any, assetId: string) => allocations.some((row: any) => row.assetId === assetId
    && (Boolean(other.employeeId) && [row.employeeId, row.userId].includes(other.employeeId) || (Boolean(plain(other.employeeName)) && plain(row.employeeName) === plain(other.employeeName))));
  for (const request of open) {
    let hold: Hold | null = null;
    const clashes: Hold[] = [];
    const waits = KIND_OF_REQUEST_TYPE[request.requestType] !== 'LOST';
    for (const mine of claims(request)) {
      if (back.has(`${request.id}|${mine.assetId}`)) continue;
      const form = holder.get(mine.assetId);
      const first = form?.assetRequestId === request.id;
      let shown = false;
      for (const other of others) {
        const theirs = other.id !== request.id && !back.has(`${other.id}|${mine.assetId}`) && claims(other).find((claim) => claim.assetId === mine.assetId);
        if (!theirs) continue;
        const holds = form?.assetRequestId === other.id;
        shown = shown || holds;
        const clash = { assetCode: mine.code, ticketId: other.ticketId, ticketCode: other.requestCode, formCode: holds ? form.formCode : null };
        clashes.push(clash);
        const ahead = holds || (!first && hasIt(other, mine.assetId) && (theirs.since < mine.since || (theirs.since === mine.since && other.id < request.id)));
        if (waits && ahead && (!hold || holds)) hold = clash;
      }
      if (form && !first && !shown) {
        const clash = { assetCode: mine.code, ticketId: null, ticketCode: null, formCode: form.formCode };
        clashes.push(clash);
        if (waits) hold = hold ?? clash;
      }
    }
    out.set(request.id, { hold, clashes });
  }
  return out;
}

/** Stops an action on a ticket that is on hold. */
export async function assertNotOnHold(db: any, request: any) {
  const hold = (await loadHolds(db, [request])).get(request.id)?.hold;
  if (hold) throw new ConflictException(holdText(hold));
}
