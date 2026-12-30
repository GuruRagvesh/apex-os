-- Client chain, migration B (owner decision, 30 Dec 2026).
-- ticket_requests: what an assignee asks the team lead to decide: hand the ticket over (REASSIGN), cancel it (CANCEL),
-- or move the date of a late ticket (DUE_DATE).
-- tickets."firstDueDate": the first committed due date, written once and never moved, so on-time figures stay honest.
-- NULL means not recorded. Existing tickets are not backfilled: their first date is not known.
--
-- Additive only: one nullable column, one new table, two new enums. No existing column, table or row changes.

-- CreateEnum
CREATE TYPE "TicketRequestKind" AS ENUM ('REASSIGN', 'CANCEL', 'DUE_DATE');

-- CreateEnum
CREATE TYPE "TicketRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- AlterTable
ALTER TABLE "tickets" ADD COLUMN     "firstDueDate" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ticket_requests" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "kind" "TicketRequestKind" NOT NULL,
    "status" "TicketRequestStatus" NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "proposedAssigneeId" TEXT,
    "proposedDueDate" TIMESTAMP(3),
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ticket_requests_due_date_check" CHECK ("kind" <> 'DUE_DATE' OR "proposedDueDate" IS NOT NULL)
);

-- CreateIndex
CREATE INDEX "ticket_requests_ticketId_status_idx" ON "ticket_requests"("ticketId", "status");

-- CreateIndex
CREATE INDEX "ticket_requests_status_createdAt_idx" ON "ticket_requests"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ticket_requests_requestedById_idx" ON "ticket_requests"("requestedById");

-- One pending request of each kind per ticket. Partial, so Prisma cannot declare it.
CREATE UNIQUE INDEX "ticket_requests_one_pending_key" ON "ticket_requests"("ticketId", "kind") WHERE "status" = 'PENDING';

-- AddForeignKey
ALTER TABLE "ticket_requests" ADD CONSTRAINT "ticket_requests_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_requests" ADD CONSTRAINT "ticket_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_requests" ADD CONSTRAINT "ticket_requests_proposedAssigneeId_fkey" FOREIGN KEY ("proposedAssigneeId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_requests" ADD CONSTRAINT "ticket_requests_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
