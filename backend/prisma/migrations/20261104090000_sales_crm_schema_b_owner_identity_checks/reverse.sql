-- WP-04 repair reversal: restores the five owner identity checks exactly as
-- Schema B created them.
-- DISPOSABLE LOCAL OR INTEGRATION DATABASES ONLY.
-- Staging and production recovery must restore the verified pre-migration dump
-- unless a separately reviewed change plan explicitly approves this script.
-- It fails if ownerless rows exist, which is the defect this repair removes.

BEGIN;

ALTER TABLE "sales_crm_clients"
  ADD CONSTRAINT "sales_crm_clients_owner_identity_check"
    CHECK ("ownerId" IS NOT NULL OR "legacyOwnerId" IS NOT NULL);
ALTER TABLE "sales_crm_trainers"
  ADD CONSTRAINT "sales_crm_trainers_owner_identity_check"
    CHECK ("ownerId" IS NOT NULL OR "legacyOwnerId" IS NOT NULL);
ALTER TABLE "sales_crm_vendors"
  ADD CONSTRAINT "sales_crm_vendors_owner_identity_check"
    CHECK ("ownerId" IS NOT NULL OR "legacyOwnerId" IS NOT NULL);
ALTER TABLE "sales_crm_service_lines"
  ADD CONSTRAINT "sales_crm_service_lines_owner_identity_check"
    CHECK ("ownerId" IS NOT NULL OR "legacyOwnerId" IS NOT NULL);
ALTER TABLE "sales_crm_lead_master_records"
  ADD CONSTRAINT "sales_crm_lead_master_records_owner_identity_check"
    CHECK ("ownerId" IS NOT NULL OR "legacyOwnerId" IS NOT NULL);

DELETE FROM "_prisma_migrations"
WHERE migration_name = '20261104090000_sales_crm_schema_b_owner_identity_checks';

COMMIT;
