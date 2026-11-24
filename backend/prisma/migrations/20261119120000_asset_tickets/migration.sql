-- Asset tickets: an asset request is raised as a Help ticket to HR, HR decides
-- (accept, partially accept or reject), then sends the matching asset form.
-- Additive only: new nullable columns, one index and one setting. No data is changed.

ALTER TABLE "asset_requests" ADD COLUMN IF NOT EXISTS "ticketId" TEXT;
ALTER TABLE "asset_requests" ADD COLUMN IF NOT EXISTS "returnReason" TEXT;
ALTER TABLE "asset_requests" ADD COLUMN IF NOT EXISTS "lastWorkingDay" DATE;
ALTER TABLE "asset_requests" ADD COLUMN IF NOT EXISTS "decision" TEXT;
ALTER TABLE "asset_requests" ADD COLUMN IF NOT EXISTS "decisionNote" TEXT;
ALTER TABLE "asset_requests" ADD COLUMN IF NOT EXISTS "decidedById" TEXT;
ALTER TABLE "asset_requests" ADD COLUMN IF NOT EXISTS "decidedByName" TEXT;
ALTER TABLE "asset_requests" ADD COLUMN IF NOT EXISTS "decidedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "asset_requests_ticketId_key" ON "asset_requests"("ticketId");

ALTER TABLE "asset_forms" ADD COLUMN IF NOT EXISTS "assetRequestId" TEXT;
CREATE INDEX IF NOT EXISTS "asset_forms_assetRequestId_idx" ON "asset_forms"("assetRequestId");

-- Who receives asset tickets: Shubham's HR/admin login (not his manager login).
INSERT INTO "app_settings" ("id", "key", "value", "updatedAt")
VALUES ('asset-ticket-handlers', 'assets.ticketHandlers', '{"emails":["hr@technoedgels.com"]}'::jsonb, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
