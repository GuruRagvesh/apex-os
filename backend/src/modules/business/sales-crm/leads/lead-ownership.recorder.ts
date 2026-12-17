import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { crmDisplayName } from '../common/sales-crm-person';

export interface OwnerChangeRecord {
  leadId: string;
  fromOwnerId: string | null;
  toOwnerId: string;
  actorId: string;
  reason: string;
  stage: string;
  transferRequestId?: string | null;
  occurredAt?: Date;
}

/**
 * Writes the durable trail of an owner change inside the caller's transaction:
 * the ownership history row, the former owner's read-only access grant and the
 * "Owner Changed" activity. Used by the direct owner change and bulk
 * reassignment routes now (D09-9) and by the approval workflow in WP-11.
 * The activity's remark names both people (owner 2026-12-17): "Lead transferred from A to B". The reason stays in the history row.
 * Ported from the standalone CRM's changeOwner / OwnershipTransferService.complete.
 */
@Injectable()
export class LeadOwnershipRecorder {
  async record(tx: Prisma.TransactionClient, change: OwnerChangeRecord): Promise<void> {
    const at = change.occurredAt ?? new Date();
    const reason = change.reason.trim().slice(0, 1000) || 'Owner changed';
    await tx.salesCrmLeadOwnershipHistory.create({
      data: {
        leadId: change.leadId,
        previousOwnerId: change.fromOwnerId ?? undefined,
        newOwnerId: change.toOwnerId,
        changedById: change.actorId,
        transferRequestId: change.transferRequestId ?? undefined,
        reason,
        changedAt: at,
      },
    });
    if (change.fromOwnerId && change.fromOwnerId !== change.toOwnerId) {
      await tx.salesCrmLeadAccessGrant.upsert({
        where: { leadId_userId_accessType: { leadId: change.leadId, userId: change.fromOwnerId, accessType: 'FORMER_OWNER' } },
        update: { revokedAt: null, grantedById: change.actorId },
        create: { leadId: change.leadId, userId: change.fromOwnerId, accessType: 'FORMER_OWNER', grantedById: change.actorId },
      });
    }
    const people = await tx.user.findMany({
      where: { id: { in: [change.fromOwnerId, change.toOwnerId].filter((id): id is string => Boolean(id)) } },
      select: { id: true, name: true, salesCrmMember: { select: { displayName: true } } }, // the name the CRM shows for them
    });
    const nameOf = (id: string | null) => {
      if (!id) return 'no owner';
      const person = people.find((row) => row.id === id);
      return (person && (crmDisplayName(person) ?? person.name)) || 'a former user';
    };
    await tx.leadActivity.create({
      data: {
        leadId: change.leadId,
        activityType: 'Owner Changed',
        comment: `Lead transferred from ${nameOf(change.fromOwnerId)} to ${nameOf(change.toOwnerId)}`,
        stage: change.stage,
        // Read back by the reports (parseOwnerChangeMessage): keep the ids and this wording.
        message: `Owner changed from ${change.fromOwnerId ?? 'unassigned'} to ${change.toOwnerId}`,
        createdById: change.actorId,
        occurredAt: at,
      },
    });
  }
}
