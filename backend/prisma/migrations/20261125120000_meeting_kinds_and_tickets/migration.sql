-- Quick and planned meetings, the planned-meeting reminder, and the meeting ticket.
ALTER TABLE "meetings" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'PLANNED';
ALTER TABLE "meetings" ADD COLUMN "reminderSentAt" TIMESTAMP(3);
ALTER TABLE "meetings" ADD COLUMN "ticketId" TEXT;

CREATE UNIQUE INDEX "meetings_ticketId_key" ON "meetings"("ticketId");
CREATE INDEX "meetings_status_kind_idx" ON "meetings"("status", "kind");

ALTER TABLE "meetings" ADD CONSTRAINT "meetings_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "tickets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
