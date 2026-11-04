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
