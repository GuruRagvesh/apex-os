-- Shared meeting notes (minutes) written on the meeting screen.
ALTER TABLE "meetings" ADD COLUMN IF NOT EXISTS "notes" TEXT;
