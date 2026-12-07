-- WP-03 audit repair reversal: restores the audit user identity check exactly
-- as Schema A created it.
-- DISPOSABLE LOCAL OR INTEGRATION DATABASES ONLY.
-- Staging and production recovery must restore the verified pre-migration dump
-- unless a separately reviewed change plan explicitly approves this script.
-- It fails if audit rows without any user identity exist, which is the defect
-- this repair removes.

BEGIN;

ALTER TABLE "sales_crm_legacy_audit_logs"
  ADD CONSTRAINT "sales_crm_legacy_audit_logs_user_identity_check"
    CHECK ("userId" IS NOT NULL OR "legacyUserId" IS NOT NULL);

DELETE FROM "_prisma_migrations"
WHERE migration_name = '20261104093000_sales_crm_schema_a_audit_user_identity_check';

COMMIT;
