-- Automatic reminder emails for asset forms the employee has not filled in yet.
ALTER TABLE "asset_forms" ADD COLUMN IF NOT EXISTS "reminderCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "asset_forms" ADD COLUMN IF NOT EXISTS "lastReminderAt" TIMESTAMP(3);
