import { Prisma } from '@prisma/client';

/**
 * Transaction-scoped row locks for the WP-11 workflows. Every helper must run
 * inside `prisma.$transaction`: the lock is held until that transaction ends,
 * so a competing transaction waits and then reads the committed result.
 *
 * Lock order used by WP-11 (never reversed, so no deadlock cycle):
 *   lead -> follow-up            (follow-up routes)
 *   lead                         (ownership request creation)
 *   ownership request -> lead    (ownership decision)
 * Request creation only inserts a new request row, it never locks an existing one.
 */

export interface LockedLead {
  id: string;
  ownerId: string | null;
  deletedAt: Date | null;
}

/** Locks the lead row (FOR UPDATE) and returns its current owner and archive state, or null when missing. */
export async function lockLead(tx: Prisma.TransactionClient, leadId: string): Promise<LockedLead | null> {
  const rows = await tx.$queryRaw<LockedLead[]>`SELECT id, "ownerId", "deletedAt" FROM "sales_leads" WHERE id = ${leadId} FOR UPDATE`;
  return rows[0] ?? null;
}

export interface LockedFollowup {
  id: string;
  leadId: string;
  status: string;
}

/** Locks a follow-up row (FOR UPDATE) and returns its current lead and status, or null when missing. */
export async function lockFollowup(tx: Prisma.TransactionClient, followupId: string): Promise<LockedFollowup | null> {
  const rows = await tx.$queryRaw<LockedFollowup[]>`SELECT id, "leadId", status FROM "sales_followups" WHERE id = ${followupId} FOR UPDATE`;
  return rows[0] ?? null;
}

export interface LockedOwnershipRequest {
  id: string;
  leadId: string;
  status: string;
}

/** Locks an ownership request (FOR UPDATE) and returns its current lead and status, or null when missing. */
export async function lockOwnershipRequest(tx: Prisma.TransactionClient, requestId: string): Promise<LockedOwnershipRequest | null> {
  const rows = await tx.$queryRaw<LockedOwnershipRequest[]>`SELECT id, "leadId", status::text AS status FROM "sales_crm_ownership_transfer_requests" WHERE id = ${requestId} FOR UPDATE`;
  return rows[0] ?? null;
}
