import { Prisma } from '@prisma/client';

/**
 * Recalculates Lead.nextFollowUpAt from the earliest remaining Pending
 * follow-up that has a due instant; null when none remains. Must run inside
 * the transaction that created, completed or removed a follow-up.
 * Ported from the standalone CRM (backend/src/leads/followup-recalculate.ts);
 * rows that predate WP-05 have a null dueAt and are ignored.
 */
export async function recalculateNextFollowUpAt(tx: Prisma.TransactionClient, leadId: string): Promise<Date | null> {
  const next = await tx.followUp.findFirst({
    where: { leadId, status: 'Pending', dueAt: { not: null } },
    orderBy: { dueAt: 'asc' },
    select: { dueAt: true },
  });
  const nextDate = next?.dueAt ?? null;
  await tx.lead.update({ where: { id: leadId }, data: { nextFollowUpAt: nextDate } });
  return nextDate;
}
