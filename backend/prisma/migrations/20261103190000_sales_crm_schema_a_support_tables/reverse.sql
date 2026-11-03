-- WP-03 / Schema A reversal.
-- DISPOSABLE LOCAL OR INTEGRATION DATABASES ONLY.
-- Staging and production rollback must restore the verified pre-migration dump
-- unless a separately reviewed change plan explicitly approves this script.

BEGIN;

DROP TABLE IF EXISTS "sales_crm_import_rows" CASCADE;
DROP TABLE IF EXISTS "sales_crm_idempotency_keys" CASCADE;
DROP TABLE IF EXISTS "sales_crm_duplicate_candidates" CASCADE;
DROP TABLE IF EXISTS "sales_crm_migration_exceptions" CASCADE;
DROP TABLE IF EXISTS "sales_crm_legacy_audit_logs" CASCADE;
DROP TABLE IF EXISTS "sales_crm_legacy_archives" CASCADE;
DROP TABLE IF EXISTS "sales_crm_files" CASCADE;
DROP TABLE IF EXISTS "sales_crm_configurations" CASCADE;
DROP TABLE IF EXISTS "sales_crm_company_profiles" CASCADE;
DROP TABLE IF EXISTS "sales_crm_legacy_user_maps" CASCADE;
DROP TABLE IF EXISTS "sales_crm_legacy_department_maps" CASCADE;
DROP TABLE IF EXISTS "sales_crm_legacy_team_maps" CASCADE;
DROP TABLE IF EXISTS "sales_crm_migration_batches" CASCADE;

DROP TYPE IF EXISTS "SalesCrmImportRowStatus";
DROP TYPE IF EXISTS "SalesCrmFileStorageKind";
DROP TYPE IF EXISTS "SalesCrmMigrationExceptionType";
DROP TYPE IF EXISTS "SalesCrmMigrationBatchStatus";

DELETE FROM "_prisma_migrations"
WHERE migration_name = '20261103190000_sales_crm_schema_a_support_tables';

COMMIT;
