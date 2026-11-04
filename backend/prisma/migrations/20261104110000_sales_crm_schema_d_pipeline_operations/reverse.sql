-- WP-06 / Schema D reversal.
-- DISPOSABLE LOCAL OR INTEGRATION DATABASES ONLY.
-- Never run this against staging or production without explicit, separately
-- reviewed approval: the recovery path there is the verified pre-WP-06
-- pg_dump. This script returns sales_requirements, sales_deals and
-- sales_crm_import_rows to the exact WP-05 state and drops everything WP-06
-- added. The Float sales_deals.value is never touched.

BEGIN;

-- Restoring leadId NOT NULL would fail half-way if a requirement without a
-- lead exists (only possible after this migration). Stop first, with a reason.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "sales_requirements" WHERE "leadId" IS NULL) THEN
    RAISE EXCEPTION 'WP-06 reverse refused: % requirement(s) have no lead; restore the pre-WP-06 dump instead.',
      (SELECT count(*) FROM "sales_requirements" WHERE "leadId" IS NULL);
  END IF;
END $$;

-- New tables (dependants first). Import rows are detached, not dropped.
DROP TABLE IF EXISTS "sales_crm_notifications";
DROP TABLE IF EXISTS "sales_crm_export_logs";
ALTER TABLE "sales_crm_import_rows" DROP CONSTRAINT IF EXISTS "sales_crm_import_rows_batchId_fkey";
DROP TABLE IF EXISTS "sales_crm_import_batches";
DROP TABLE IF EXISTS "sales_crm_trainer_documents";
DROP TABLE IF EXISTS "sales_crm_requirement_documents";
DROP TABLE IF EXISTS "sales_crm_requirement_ownership_histories";
DROP TABLE IF EXISTS "sales_crm_requirement_trainer_matches";
DROP TABLE IF EXISTS "sales_crm_requirement_notes";
DROP TABLE IF EXISTS "sales_crm_requirement_activities";
DROP TABLE IF EXISTS "sales_crm_requirement_trainers";

-- sales_deals: constraints, indexes and the WP-06 columns (value_next included).
ALTER TABLE "sales_deals"
  DROP CONSTRAINT IF EXISTS "sales_deals_stage_check",
  DROP CONSTRAINT IF EXISTS "sales_deals_paymentStatus_check",
  DROP CONSTRAINT IF EXISTS "sales_deals_status_check",
  DROP CONSTRAINT IF EXISTS "sales_deals_value_check",
  DROP CONSTRAINT IF EXISTS "sales_deals_value_next_check",
  DROP CONSTRAINT IF EXISTS "sales_deals_wonById_fkey",
  DROP CONSTRAINT IF EXISTS "sales_deals_migrationBatchId_fkey";
DROP INDEX IF EXISTS "sales_deals_legacyId_key";
DROP INDEX IF EXISTS "sales_deals_leadId_stage_idx";
DROP INDEX IF EXISTS "sales_deals_stage_wonAt_idx";
DROP INDEX IF EXISTS "sales_deals_wonById_wonAt_idx";
DROP INDEX IF EXISTS "sales_deals_status_expectedCloseAt_idx";
DROP INDEX IF EXISTS "sales_deals_migrationBatchId_idx";
ALTER TABLE "sales_deals"
  DROP COLUMN IF EXISTS "value_next",
  DROP COLUMN IF EXISTS "status",
  DROP COLUMN IF EXISTS "wonAt",
  DROP COLUMN IF EXISTS "wonById",
  DROP COLUMN IF EXISTS "wonByDepartmentId",
  DROP COLUMN IF EXISTS "wonByTeamId",
  DROP COLUMN IF EXISTS "lostAt",
  DROP COLUMN IF EXISTS "legacyWonById",
  DROP COLUMN IF EXISTS "legacyId",
  DROP COLUMN IF EXISTS "migrationBatchId";

-- sales_requirements: constraints, indexes, columns, then the WP-05 leadId rule.
ALTER TABLE "sales_requirements"
  DROP CONSTRAINT IF EXISTS "sales_requirements_status_check",
  DROP CONSTRAINT IF EXISTS "sales_requirements_priority_check",
  DROP CONSTRAINT IF EXISTS "sales_requirements_batchSize_check",
  DROP CONSTRAINT IF EXISTS "sales_requirements_numberOfBatches_check",
  DROP CONSTRAINT IF EXISTS "sales_requirements_commercialValue_check",
  DROP CONSTRAINT IF EXISTS "sales_requirements_requirementBudget_check",
  DROP CONSTRAINT IF EXISTS "sales_requirements_trainerBudget_check",
  DROP CONSTRAINT IF EXISTS "sales_requirements_costPerUnit_check",
  DROP CONSTRAINT IF EXISTS "sales_requirements_trainingDuration_check",
  DROP CONSTRAINT IF EXISTS "sales_requirements_training_dates_check",
  DROP CONSTRAINT IF EXISTS "sales_requirements_clientId_fkey",
  DROP CONSTRAINT IF EXISTS "sales_requirements_pocId_fkey",
  DROP CONSTRAINT IF EXISTS "sales_requirements_createdById_fkey",
  DROP CONSTRAINT IF EXISTS "sales_requirements_transferredById_fkey",
  DROP CONSTRAINT IF EXISTS "sales_requirements_sourcingConfirmedById_fkey",
  DROP CONSTRAINT IF EXISTS "sales_requirements_sourcingLeadId_fkey",
  DROP CONSTRAINT IF EXISTS "sales_requirements_migrationBatchId_fkey",
  DROP CONSTRAINT IF EXISTS "sales_requirements_leadId_fkey";
DROP INDEX IF EXISTS "sales_requirements_code_key";
DROP INDEX IF EXISTS "sales_requirements_creationRequestId_key";
DROP INDEX IF EXISTS "sales_requirements_transferIdempotencyKey_key";
DROP INDEX IF EXISTS "sales_requirements_legacyId_key";
DROP INDEX IF EXISTS "sales_requirements_leadId_status_idx";
DROP INDEX IF EXISTS "sales_requirements_clientId_status_idx";
DROP INDEX IF EXISTS "sales_requirements_pocId_idx";
DROP INDEX IF EXISTS "sales_requirements_ownerId_status_idx";
DROP INDEX IF EXISTS "sales_requirements_origin_status_idx";
DROP INDEX IF EXISTS "sales_requirements_createdById_createdAt_idx";
DROP INDEX IF EXISTS "sales_requirements_sourcingState_idx";
DROP INDEX IF EXISTS "sales_requirements_sourcingLeadId_idx";
DROP INDEX IF EXISTS "sales_requirements_migrationBatchId_idx";
ALTER TABLE "sales_requirements"
  DROP COLUMN IF EXISTS "code",
  DROP COLUMN IF EXISTS "clientId",
  DROP COLUMN IF EXISTS "pocId",
  DROP COLUMN IF EXISTS "origin",
  DROP COLUMN IF EXISTS "creationRequestId",
  DROP COLUMN IF EXISTS "category",
  DROP COLUMN IF EXISTS "technologyOrTopic",
  DROP COLUMN IF EXISTS "deliveryMode",
  DROP COLUMN IF EXISTS "location",
  DROP COLUMN IF EXISTS "batchSize",
  DROP COLUMN IF EXISTS "commercialValue",
  DROP COLUMN IF EXISTS "requirementBudget",
  DROP COLUMN IF EXISTS "trainerBudget",
  DROP COLUMN IF EXISTS "sourcingState",
  DROP COLUMN IF EXISTS "sourcingConfirmedAt",
  DROP COLUMN IF EXISTS "sourcingConfirmedById",
  DROP COLUMN IF EXISTS "sourcingLeadId",
  DROP COLUMN IF EXISTS "dataSource",
  DROP COLUMN IF EXISTS "trainingStartDate",
  DROP COLUMN IF EXISTS "trainingEndDate",
  DROP COLUMN IF EXISTS "numberOfBatches",
  DROP COLUMN IF EXISTS "costMode",
  DROP COLUMN IF EXISTS "costPerUnit",
  DROP COLUMN IF EXISTS "trainingDuration",
  DROP COLUMN IF EXISTS "customTrainingCategory",
  DROP COLUMN IF EXISTS "transferredAt",
  DROP COLUMN IF EXISTS "transferredById",
  DROP COLUMN IF EXISTS "transferIdempotencyKey",
  DROP COLUMN IF EXISTS "createdById",
  DROP COLUMN IF EXISTS "legacyOwnerId",
  DROP COLUMN IF EXISTS "legacyCreatedById",
  DROP COLUMN IF EXISTS "legacyTransferredById",
  DROP COLUMN IF EXISTS "legacySourcingConfirmedById",
  DROP COLUMN IF EXISTS "legacySourcingLeadId",
  DROP COLUMN IF EXISTS "legacyId",
  DROP COLUMN IF EXISTS "migrationBatchId";
ALTER TABLE "sales_requirements"
  ALTER COLUMN "leadId" SET NOT NULL,
  ALTER COLUMN "status" SET DEFAULT 'New Requirement';
ALTER TABLE "sales_requirements" ADD CONSTRAINT "sales_requirements_leadId_fkey"
  FOREIGN KEY ("leadId") REFERENCES "sales_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DROP TYPE IF EXISTS "SalesCrmDocumentStatus";
DROP TYPE IF EXISTS "SalesCrmRequirementTrainerStatus";
DROP TYPE IF EXISTS "SalesCrmRequirementOrigin";

DELETE FROM "_prisma_migrations"
WHERE migration_name = '20261104110000_sales_crm_schema_d_pipeline_operations';

COMMIT;
