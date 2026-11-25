-- Operational fields for Sales CRM membership. Additive and nullable/defaulted, so it is safe on a table that already holds rows
-- (existing rows get activatedAt = now and no removal data). Full change history stays in "sales_crm_access_audits".
-- Recovery: ALTER TABLE "sales_crm_members" DROP COLUMN "activatedAt", DROP COLUMN "removedAt", DROP COLUMN "removalReason";

ALTER TABLE "sales_crm_members"
  ADD COLUMN "activatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "removedAt" TIMESTAMP(3),
  ADD COLUMN "removalReason" TEXT;
