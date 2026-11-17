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

export interface LockedSettingsDocument {
  id: string;
  key: string;
  version: number;
}

/**
 * Locks a current settings document row in `sales_crm_configurations` (FOR UPDATE) and returns its version, or null
 * when the row does not exist yet. WP-18 always takes `lockSettingsName` for the same key first, so the
 * "no row yet" case is serialised too.
 *
 * Lock order used by WP-18 (never reversed): settings name (advisory) -> settings document row.
 */
export async function lockSettingsDocument(tx: Prisma.TransactionClient, key: string): Promise<LockedSettingsDocument | null> {
  const rows = await tx.$queryRaw<LockedSettingsDocument[]>`SELECT id, key, version FROM "sales_crm_configurations" WHERE key = ${key} FOR UPDATE`;
  return rows[0] ?? null;
}

/**
 * Transaction-scoped advisory lock on a settings document name (for example `default` or `company-profile`). It
 * serialises writers even before the document row exists, and covers snapshot numbering for that document.
 */
export async function lockSettingsName(tx: Prisma.TransactionClient, name: string): Promise<void> {
  // pg_advisory_xact_lock returns void, which $queryRaw cannot read; the lock is released at commit or rollback.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`sales-crm-settings:${name}`}, 0))`;
}
