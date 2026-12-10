import { Prisma } from '@prisma/client';

/**
 * Moves Lead.lastActivityDate forward only (never back), so parallel writes
 * cannot make it older. Ported from the standalone CRM's
 * recordActivityMonotonically.
 */
export async function recordActivityMonotonically(tx: Prisma.TransactionClient, leadId: string, occurredAt: Date): Promise<void> {
  await tx.lead.updateMany({
    where: { id: leadId, OR: [{ lastActivityDate: null }, { lastActivityDate: { lt: occurredAt } }] },
    data: { lastActivityDate: occurredAt },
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
    await tx.lead.update({ where: { id: leadId }, data: { lastActivityDate: newest.occurredAt } });
    return;
  }
  const lead = await tx.lead.findUnique({ where: { id: leadId }, select: { createdAt: true } });
  if (lead) await tx.lead.update({ where: { id: leadId }, data: { lastActivityDate: lead.createdAt } });
}
