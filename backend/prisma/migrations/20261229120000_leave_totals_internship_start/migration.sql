-- Leave balances table (owner decision, 29 Dec 2026).
-- "internshipStartedOn": the day someone started as an intern, entered by HR. NULL means "Not recorded".
-- "givenDays" / "usedDays": the leave given and used up to asOfDate, as HR's balance sheet says. NULL when the sheet does not say.
--
-- Additive only: three nullable columns. No existing column, table or row changes.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "internshipStartedOn" TIMESTAMP(3);
ALTER TABLE "employee_leave_balances" ADD COLUMN IF NOT EXISTS "givenDays" DECIMAL(6,2);
ALTER TABLE "employee_leave_balances" ADD COLUMN IF NOT EXISTS "usedDays" DECIMAL(6,2);
