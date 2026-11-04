import { TicketStatus } from '@prisma/client';

/**
 * Ticket outcome contract for every KPI (docs/product/KPI_CONTRACT_TICKET_OUTCOMES.md).
 *
 * - Completed = DONE. DONE is reached only through review approval.
 * - Cancelled = CLOSED. Closing always stamps cancelledAt and the canonical
 *   timing service reports it as 'cancelled'. There is no CANCELLED status.
 * - Resolved / terminal = DONE or CLOSED: finished either way. Use it only for
 *   "no longer active" filters or a KPI explicitly labelled "resolved".
 *
 * Closing also stamps actualCompletedAt, so a timestamp alone never proves
 * completion: always filter on COMPLETED_TICKET_STATUSES too.
 */
export const COMPLETED_TICKET_STATUSES: TicketStatus[] = [TicketStatus.DONE];
export const CANCELLED_TICKET_STATUSES: TicketStatus[] = [TicketStatus.CLOSED];
export const RESOLVED_TICKET_STATUSES: TicketStatus[] = [TicketStatus.DONE, TicketStatus.CLOSED];

/** The stamps a completion time is read from (and, for history, status changes). */
export interface TicketCompletionStamps {
  status: TicketStatus | string;
  closedAt?: Date | null;
  resolvedAt?: Date | null;
  actualCompletedAt?: Date | null;
  history?: Array<{ field: string; newValue: string | null; changedAt: Date }>;
}

/**
 * When a ticket was completed, or null.
 *
 * Only DONE tickets have one (CLOSED is cancelled). Order: closedAt (set once
 * by the system at completion), resolvedAt (system, but rewritten on later
 * terminal saves), actualCompletedAt (also accepted from client input), then
 * the latest status change to DONE in loaded history. Reopening clears all
 * three stamps, so they always describe the latest completion. With none of
 * these the time is unknown: never guessed from updatedAt or createdAt.
 */
export function ticketCompletedAt(ticket: TicketCompletionStamps): Date | null {
  if (ticket.status !== TicketStatus.DONE) return null;
  const stamp = ticket.closedAt ?? ticket.resolvedAt ?? ticket.actualCompletedAt;
  if (stamp) return stamp;
  let latest: Date | null = null;
  for (const entry of ticket.history ?? []) {
    if (entry.field === 'status' && entry.newValue === TicketStatus.DONE && (!latest || entry.changedAt > latest)) {
      latest = entry.changedAt;
    }
  }
  return latest;
}

/**
 * Prisma filter for "completed within [start, end)", using the same stamp
 * order as ticketCompletedAt so a count and a per-ticket check agree. Tickets
 * known only from history are not found by it: their time is uncertain.
 */
export function completedWithinWhere(start: Date, end?: Date) {
  const range = end ? { gte: start, lt: end } : { gte: start };
  return {
    status: TicketStatus.DONE,
    OR: [
      { closedAt: range },
      { closedAt: null, resolvedAt: range },
      { closedAt: null, resolvedAt: null, actualCompletedAt: range },
    ],
  };
}

/** The `limit` most recently completed tickets, newest first, by ticketCompletedAt. */
export function newestCompleted<T extends TicketCompletionStamps>(tickets: T[], limit: number): Array<T & { completedAt: Date }> {
  return tickets
    .map((ticket) => ({ ...ticket, completedAt: ticketCompletedAt(ticket) }))
    .filter((ticket): ticket is T & { completedAt: Date } => ticket.completedAt !== null)
    .sort((a, b) => b.completedAt.getTime() - a.completedAt.getTime())
    .slice(0, limit);
}
