-- Reminder emails to HR for asset tickets waiting for a decision (1 day old, then daily, at most 3).
-- Additive only: two new columns with safe defaults. No data is changed.
ALTER TABLE "asset_requests" ADD COLUMN IF NOT EXISTS "hrReminderCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "asset_requests" ADD COLUMN IF NOT EXISTS "hrLastReminderAt" TIMESTAMP(3);
