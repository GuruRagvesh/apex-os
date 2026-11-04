-- WP-05 / Schema C reversal.
-- DISPOSABLE LOCAL OR INTEGRATION DATABASES ONLY.
-- Never run this against staging or production without explicit, separately
-- reviewed approval: the recovery path there is the verified pre-WP-05
-- pg_dump. This script returns the three extended tables to the exact
-- WP-04 state and drops everything WP-05 added. Restoring NOT NULL fails on
-- purpose if migrated rows already rely on the nullable columns.

BEGIN;

-- New tables (dependants first).
DROP TABLE IF EXISTS "sales_crm_lead_ownership_histories" CASCADE;
DROP TABLE IF EXISTS "sales_crm_ownership_transfer_approvals" CASCADE;
DROP TABLE IF EXISTS "sales_crm_ownership_transfer_requests" CASCADE;
DROP TABLE IF EXISTS "sales_crm_lead_access_grants" CASCADE;
DROP TABLE IF EXISTS "sales_crm_lead_notes" CASCADE;
DROP TABLE IF EXISTS "sales_crm_lead_phones" CASCADE;
DROP TABLE IF EXISTS "sales_crm_lead_column_preferences" CASCADE;

DROP TYPE IF EXISTS "SalesCrmOwnershipApprovalDecision";
DROP TYPE IF EXISTS "SalesCrmOwnershipTransferStatus";
DROP TYPE IF EXISTS "SalesCrmLeadAccessType";

-- sales_followups
ALTER TABLE "sales_followups"
  DROP CONSTRAINT IF EXISTS "sales_followups_status_check",
  DROP CONSTRAINT IF EXISTS "sales_followups_creator_identity_check",
  DROP CONSTRAINT IF EXISTS "sales_followups_migrationBatchId_fkey";
DROP INDEX IF EXISTS "sales_followups_assignedDepartmentId_dueAt_idx";
DROP INDEX IF EXISTS "sales_followups_assignedTeamId_dueAt_idx";
DROP INDEX IF EXISTS "sales_followups_createdById_dueAt_idx";
DROP INDEX IF EXISTS "sales_followups_creationRequestId_key";
DROP INDEX IF EXISTS "sales_followups_leadId_dueAt_idx";
DROP INDEX IF EXISTS "sales_followups_legacyId_key";
DROP INDEX IF EXISTS "sales_followups_migrationBatchId_idx";
DROP INDEX IF EXISTS "sales_followups_status_dueAt_idx";
ALTER TABLE "sales_followups"
  DROP COLUMN IF EXISTS "assignedDepartmentId",
  DROP COLUMN IF EXISTS "assignedTeamId",
  DROP COLUMN IF EXISTS "completedAt",
  DROP COLUMN IF EXISTS "creationRequestId",
  DROP COLUMN IF EXISTS "dueAt",
  DROP COLUMN IF EXISTS "legacyCreatedById",
  DROP COLUMN IF EXISTS "legacyId",
  DROP COLUMN IF EXISTS "migrationBatchId",
  DROP COLUMN IF EXISTS "nextAction",
  ALTER COLUMN "createdById" SET NOT NULL;

-- sales_lead_activities
ALTER TABLE "sales_lead_activities"
  DROP CONSTRAINT IF EXISTS "sales_lead_activities_creator_identity_check",
  DROP CONSTRAINT IF EXISTS "sales_lead_activities_migrationBatchId_fkey";
DROP INDEX IF EXISTS "sales_lead_activities_actorDepartmentId_occurredAt_idx";
DROP INDEX IF EXISTS "sales_lead_activities_actorTeamId_occurredAt_idx";
DROP INDEX IF EXISTS "sales_lead_activities_createdById_occurredAt_idx";
DROP INDEX IF EXISTS "sales_lead_activities_leadId_occurredAt_idx";
DROP INDEX IF EXISTS "sales_lead_activities_legacyId_key";
DROP INDEX IF EXISTS "sales_lead_activities_migrationBatchId_idx";
ALTER TABLE "sales_lead_activities"
  DROP COLUMN IF EXISTS "actorDepartmentId",
  DROP COLUMN IF EXISTS "actorTeamId",
  DROP COLUMN IF EXISTS "containsSensitiveData",
  DROP COLUMN IF EXISTS "legacyCreatedById",
  DROP COLUMN IF EXISTS "legacyId",
  DROP COLUMN IF EXISTS "message",
  DROP COLUMN IF EXISTS "migrationBatchId",
  DROP COLUMN IF EXISTS "stage",
  DROP COLUMN IF EXISTS "stageDetails",
  ALTER COLUMN "createdById" SET NOT NULL;

-- sales_leads
ALTER TABLE "sales_leads"
  DROP CONSTRAINT IF EXISTS "sales_leads_leadStage_check",
  DROP CONSTRAINT IF EXISTS "sales_leads_priority_check",
  DROP CONSTRAINT IF EXISTS "sales_leads_score_check",
  DROP CONSTRAINT IF EXISTS "sales_leads_age_check",
  DROP CONSTRAINT IF EXISTS "sales_leads_entryType_check",
  DROP CONSTRAINT IF EXISTS "sales_leads_owner_identity_check",
  DROP CONSTRAINT IF EXISTS "sales_leads_createdById_fkey",
  DROP CONSTRAINT IF EXISTS "sales_leads_companyId_fkey",
  DROP CONSTRAINT IF EXISTS "sales_leads_migrationBatchId_fkey";
DROP INDEX IF EXISTS "sales_leads_email_lower_idx";
DROP INDEX IF EXISTS "sales_leads_companyId_idx";
DROP INDEX IF EXISTS "sales_leads_company_idx";
DROP INDEX IF EXISTS "sales_leads_createdById_createdAt_idx";
DROP INDEX IF EXISTS "sales_leads_deletedAt_idx";
DROP INDEX IF EXISTS "sales_leads_leadSource_idx";
DROP INDEX IF EXISTS "sales_leads_legacyId_key";
DROP INDEX IF EXISTS "sales_leads_migrationBatchId_idx";
DROP INDEX IF EXISTS "sales_leads_ownerId_createdAt_idx";
DROP INDEX IF EXISTS "sales_leads_priority_idx";
ALTER TABLE "sales_leads"
  DROP COLUMN IF EXISTS "branch",
  DROP COLUMN IF EXISTS "companyId",
  DROP COLUMN IF EXISTS "createdById",
  DROP COLUMN IF EXISTS "customerSegment",
  DROP COLUMN IF EXISTS "deletedAt",
  DROP COLUMN IF EXISTS "entryType",
  DROP COLUMN IF EXISTS "gender",
  DROP COLUMN IF EXISTS "groupOwner",
  DROP COLUMN IF EXISTS "incomeRange",
  DROP COLUMN IF EXISTS "legacyCreatedById",
  DROP COLUMN IF EXISTS "legacyId",
  DROP COLUMN IF EXISTS "legacyOwnerId",
  DROP COLUMN IF EXISTS "migrationBatchId",
  DROP COLUMN IF EXISTS "nextFollowUpAt",
  DROP COLUMN IF EXISTS "partnerName",
  DROP COLUMN IF EXISTS "qualificationResult",
  DROP COLUMN IF EXISTS "tags_next",
  DROP COLUMN IF EXISTS "technologies",
  ALTER COLUMN "ownerId" SET NOT NULL,
  ALTER COLUMN "phone" SET NOT NULL;

DELETE FROM "_prisma_migrations"
WHERE migration_name = '20261104100000_sales_crm_schema_c_leads';

COMMIT;
