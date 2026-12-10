import { Prisma } from '@prisma/client';

/**
 * Last Activity is something that has happened: an activity dated later (the Date & time picker allows now or later)
 * counts as activity now, so Lead.lastActivityDate never shows a future date.
 */
export function lastActivityAt(occurredAt: Date, now: Date = new Date()): Date {
  return occurredAt.getTime() > now.getTime() ? now : occurredAt;
}

/**
 * Moves Lead.lastActivityDate forward only (never back), so parallel writes
 * cannot make it older, and never past now (see lastActivityAt). Ported from the
 * standalone CRM's recordActivityMonotonically.
 */
export async function recordActivityMonotonically(tx: Prisma.TransactionClient, leadId: string, occurredAt: Date): Promise<void> {
  const at = lastActivityAt(occurredAt);
  await tx.lead.updateMany({
    where: { id: leadId, OR: [{ lastActivityDate: null }, { lastActivityDate: { lt: at } }] },
    data: { lastActivityDate: at },
  });
}

/**
 * Recomputes Lead.lastActivityDate after an activity was edited or removed:
 * the newest remaining activity, or the lead's creation time when none is left.
 * Takes a row lock first so concurrent edits serialise.
 */
export async function recalculateLastActivityDate(tx: Prisma.TransactionClient, leadId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "sales_leads" WHERE id = ${leadId} FOR NO KEY UPDATE`;
  const newest = await tx.leadActivity.findFirst({ where: { leadId }, orderBy: { occurredAt: 'desc' }, select: { occurredAt: true } });
  if (newest) {
    await tx.lead.update({ where: { id: leadId }, data: { lastActivityDate: lastActivityAt(newest.occurredAt) } });
    return;
  }
  const lead = await tx.lead.findUnique({ where: { id: leadId }, select: { createdAt: true } });
  if (lead) await tx.lead.update({ where: { id: leadId }, data: { lastActivityDate: lead.createdAt } });
}
