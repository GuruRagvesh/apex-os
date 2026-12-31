import { ConflictException } from '@nestjs/common';
import { AssetTicketItem, KIND_OF_REQUEST_TYPE } from './asset-ticket-rules';
import { hasLeftCompany } from './asset-states';

/**
 * Give to a colleague with two forms on one request (owner, 29 Dec 2026): the person giving fills in the
 * handover form, the person getting it fills in the issuance form. The item moves when both have signed,
 * whoever signs last. It never comes back to HR, so there is no check-in.
 */
export interface Transfer {
  requestId: string; requestCode: string;
  giverId: string; giverName: string; colleagueId: string; colleagueName: string;
  assetId: string; assetCode: string;
  moved: boolean;
}
type Who = { id: string; name: string };

/** The transfer behind a request; null for every other kind. */
export async function loadTransfer(db: any, requestId: string): Promise<Transfer | null> {
  const request = await db.assetRequest.findUnique({ where: { id: requestId } });
  if (!request || KIND_OF_REQUEST_TYPE[request.requestType] !== 'TRANSFER') return null;
  const item = ((request.requestedItems ?? []) as AssetTicketItem[])[0];
  const assetId = item?.assetId ?? request.linkedAssetId;
  if (!assetId || !request.transferToUserId || !request.employeeId) return null;
  const colleague = await db.user.findUnique({ where: { id: request.transferToUserId }, select: { name: true } });
  return {
    requestId: request.id, requestCode: request.requestCode, giverId: request.employeeId, giverName: String(request.employeeName ?? '').trim(),
    colleagueId: request.transferToUserId, colleagueName: colleague?.name?.trim() || 'the colleague',
    assetId, assetCode: item?.assetCode ?? 'The item', moved: Boolean(request.handedOverAt),
  };
}

/** One change at a time on a transfer: two people signing at the same moment must see each other's form. */
export async function lockTransfer(tx: any, transfer: Transfer, now: Date) {
  const locked = await tx.assetRequest.updateMany({ where: { id: transfer.requestId, status: { not: 'COMPLETED' }, decision: { not: null }, handedOverAt: null, cancelledAt: null }, data: { updatedAt: now } });
  if (!locked.count) throw new ConflictException('This request is already closed. Refresh to see it.');
}

/** Closes the giver's assignment, opens the colleague's and logs it. Call inside a transaction. */
export async function moveItem(tx: any, input: {
  transfer: Transfer; open: any; actor: Who; now: Date; day: Date; conditionAtReturn?: string | null; colleague: Record<string, unknown>;
}): Promise<{ id: string }> {
  const { transfer, open, actor, now, day } = input;
  const closed = await tx.assetAllocation.updateMany({
    where: { id: open.id, returned: false },
    data: {
      returned: true, toDate: day, workflowStatus: 'CLOSED', closedAt: now, closedById: actor.id, ...(input.conditionAtReturn && { conditionAtReturn: input.conditionAtReturn }),
      remarks: [open.remarks, `Given to ${transfer.colleagueName} via ${transfer.requestCode}`].filter(Boolean).join(' · '),
    },
  });
  if (!closed.count) throw new ConflictException(`${transfer.assetCode} is no longer with ${transfer.giverName || 'the employee'}, so it cannot be handed over.`);
  const created = await tx.assetAllocation.create({ data: {
    assetId: transfer.assetId, employeeId: transfer.colleagueId, employeeName: transfer.colleagueName, fromDate: day,
    conditionAtIssue: open.conditionAtIssue ?? null, accessories: open.accessories ?? undefined, workflowStatus: 'ACTIVE_ASSIGNMENT', createdById: actor.id,
    remarks: `Given by ${transfer.giverName} via ${transfer.requestCode}`, ...input.colleague,
  } });
  await tx.companyAsset.update({ where: { id: transfer.assetId }, data: { status: 'ALLOCATED' } });
  await tx.assetAuditEvent.create({ data: {
    actorId: actor.id, actorName: actor.name, entityType: 'ASSET', entityId: transfer.assetId, action: 'TRANSFERRED',
    before: { holder: transfer.giverName, allocationId: open.id }, after: { holder: transfer.colleagueName, allocationId: created.id },
    metadata: { requestId: transfer.requestId, requestCode: transfer.requestCode },
  } });
  return created;
}

/** Moves the item once both forms are signed (Completed); false while one is still missing. */
export async function moveWhenBothSigned(tx: any, transfer: Transfer, actor: Who, now: Date, day: Date): Promise<boolean> {
  const forms: any[] = await tx.assetForm.findMany({ where: { assetRequestId: transfer.requestId, status: 'COMPLETED' }, include: { items: true }, orderBy: { sentAt: 'desc' } });
  const given = forms.find((form) => form.purpose === 'HANDOVER');
  const taken = forms.find((form) => form.purpose === 'ASSIGN');
  if (!given || !taken) return false;
  const line = given.items.find((item: any) => item.assetId === transfer.assetId);
  const got = taken.items.find((item: any) => item.assetId === transfer.assetId);
  const open = await tx.assetAllocation.findFirst({ where: { assetId: transfer.assetId, returned: false }, include: { asset: { select: { status: true } } } });
  if (!line || !got || !open || open.id !== line.allocationId) throw new ConflictException(`${transfer.assetCode} is no longer with ${transfer.giverName}, so it cannot be handed over. Ask HR about it.`);
  if (hasLeftCompany(open.asset?.status)) throw new ConflictException(`${transfer.assetCode} has already left the company.`);
  const condition = line.employeeCondition ?? open.conditionAtIssue ?? null;
  const allocation = await moveItem(tx, {
    transfer, open, actor, now, day, conditionAtReturn: condition,
    colleague: {
      conditionAtIssue: condition, branch: taken.recipientDepartment, hodManagerName: taken.enteredManager ?? taken.recipientManager, acknowledgedAt: taken.acknowledgedAt,
      ...(line.chargerIncluded !== null && line.chargerIncluded !== undefined && { accessories: { ...(open.accessories ?? {}), charger: line.chargerIncluded } }),
    },
  });
  await tx.assetFormItem.update({ where: { id: line.id }, data: { outcome: 'RETURNED' } });
  await tx.assetFormItem.update({ where: { id: got.id }, data: { active: false, outcome: 'ASSIGNED', allocationId: allocation.id } });
  const saved = await tx.assetRequest.updateMany({ where: { id: transfer.requestId, handedOverAt: null }, data: { handedOverAt: now, handedOverById: actor.id } });
  if (!saved.count) throw new ConflictException('This item was already handed over. Refresh to see it.');
  return true;
}

/** Nothing is given: both forms end, signed or not, and the item stays with the giver. Returns who had one. */
export async function cancelTransferForms(tx: any, requestId: string, actor: Who, now: Date, reason: string): Promise<Array<{ id: string; recipientId: string }>> {
  const forms: any[] = await tx.assetForm.findMany({ where: { assetRequestId: requestId, status: { not: 'CANCELLED' } }, select: { id: true, recipientId: true } });
  for (const form of forms) {
    await tx.assetForm.update({ where: { id: form.id }, data: { status: 'CANCELLED', cancelledAt: now, cancelledById: actor.id, cancelledByName: actor.name, cancelReason: reason.slice(0, 300) } });
    await tx.assetFormItem.updateMany({ where: { formId: form.id, OR: [{ outcome: null }, { outcome: { not: 'REJECTED' } }] }, data: { active: false, outcome: 'CANCELLED' } });
    await tx.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType: 'ASSET_FORM', entityId: form.id, action: 'CANCELLED', metadata: { reason } } });
  }
  return forms;
}
