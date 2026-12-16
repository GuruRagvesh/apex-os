-- People: probation and contract/internship end dates, entered by HR per person
-- (owner decision, 9 Dec 2026). No automatic default: NULL means "Not recorded".
--
-- Additive only: two nullable columns. No existing column, table or row changes.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "probationEndsOn" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "contractEndsOn" TIMESTAMP(3);
