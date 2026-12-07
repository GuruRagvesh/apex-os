-- WP-06 / Schema D: requirements, sourcing, deals, notifications, imports and exports.
--
-- Expand stage only. Existing Apex rows in sales_requirements and sales_deals
-- are kept as they are:
--   * Requirement.leadId becomes optional and ON DELETE SET NULL (direct
--     pipeline requirements; deleting a lead keeps its requirements);
--   * new NOT NULL columns get defaults (origin LEGACY, sourcingState
--     DRAFT_AWAITING_CONFIRMATION, deal status Active, value_next 0) so the
--     existing Apex create paths keep working;
--   * sales_deals.value_next is the Decimal(15,2) expansion of the Float
--     value. It is backfilled here; the Float value stays authoritative until
--     WP-14 resyncs, dual-writes and switches reads, and WP-23 contracts it;
--   * user links follow the identity rule: an "Apex FK OR legacy id" CHECK
--     only where the source identity is required and the FK is RESTRICT,
--     never on an optional or SET NULL link;
--   * historical CRM notifications get their own table and are never
--     delivered; nothing here writes to Apex notifications.
--
-- No source CRM data is migrated, and no import, export or notification row is created.

-- ── 0. Pre-checks: abort before any change if an existing row would break a
--       constraint added below. Nothing is modified on failure.
DO $$
DECLARE
  bad_req_status int; bad_req_priority int; orphan_req_lead int;
  bad_deal_stage int; bad_deal_payment int; bad_deal_value int; orphan_deal int;
  import_rows int;
BEGIN
  SELECT count(*) INTO bad_req_status FROM "sales_requirements"
    WHERE "status" NOT IN ('Requirement Received', 'New Requirement', 'In Discussion', 'Fulfillment', 'Proposal', 'Deal',
      'Pending', 'Under Review', 'Approved', 'Scheduled', 'In Progress', 'Completed', 'On Hold', 'Cancelled');
  SELECT count(*) INTO bad_req_priority FROM "sales_requirements" WHERE "priority" NOT IN ('High', 'Medium', 'Low');
  SELECT count(*) INTO orphan_req_lead FROM "sales_requirements" r
    WHERE r."leadId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "sales_leads" l WHERE l."id" = r."leadId");
  SELECT count(*) INTO bad_deal_stage FROM "sales_deals"
    WHERE "stage" NOT IN ('Proposal Sent', 'Negotiation', 'Confirmed', 'Payment Pending', 'Won', 'Lost', 'Closed', 'Cancelled');
  SELECT count(*) INTO bad_deal_payment FROM "sales_deals"
    WHERE "paymentStatus" IS NOT NULL AND "paymentStatus" NOT IN ('Pending', 'Partial', 'Paid');
  -- Negative, NaN, +/-Infinity, or too large for Decimal(15,2) (|value| >= 10^13).
  SELECT count(*) INTO bad_deal_value FROM "sales_deals"
    WHERE "value" < 0 OR "value" = 'NaN'::float8 OR "value" IN ('Infinity'::float8, '-Infinity'::float8)
       OR abs("value") >= 1e13;
  SELECT count(*) INTO orphan_deal FROM "sales_deals" d
    WHERE NOT EXISTS (SELECT 1 FROM "sales_leads" l WHERE l."id" = d."leadId")
       OR (d."requirementId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "sales_requirements" r WHERE r."id" = d."requirementId"));
  -- sales_crm_import_rows gets a required FK to the new batch table: no row can have a batch yet.
  SELECT count(*) INTO import_rows FROM "sales_crm_import_rows";
  IF bad_req_status + bad_req_priority + orphan_req_lead + bad_deal_stage + bad_deal_payment + bad_deal_value + orphan_deal + import_rows > 0 THEN
    RAISE EXCEPTION 'WP-06 pre-check failed: requirement status %, requirement priority %, requirement with missing lead %, deal stage %, deal payment status %, deal value (negative/NaN/Infinity/overflow) %, deal with missing lead or requirement %, import rows without a batch %. No change was made; review these rows first.',
      bad_req_status, bad_req_priority, orphan_req_lead, bad_deal_stage, bad_deal_payment, bad_deal_value, orphan_deal, import_rows;
  END IF;
END $$;

-- ── 1. Schema changes (generated with prisma migrate diff from the WP-05 datamodel, reviewed) ──

-- CreateEnum
CREATE TYPE "SalesCrmRequirementOrigin" AS ENUM ('LEGACY', 'SOURCING', 'SOURCING_TRANSFER', 'DIRECT_PIPELINE', 'LEAD');

-- CreateEnum
CREATE TYPE "SalesCrmRequirementTrainerStatus" AS ENUM ('SELECTED', 'REVIEWING', 'APPROVED', 'REJECTED', 'WAITING');

-- CreateEnum
CREATE TYPE "SalesCrmDocumentStatus" AS ENUM ('PENDING', 'UPLOADED', 'VERIFIED', 'REJECTED');

-- DropForeignKey
ALTER TABLE "sales_requirements" DROP CONSTRAINT "sales_requirements_leadId_fkey";

-- AlterTable
ALTER TABLE "sales_requirements" ADD COLUMN     "batchSize" INTEGER,
ADD COLUMN     "category" VARCHAR(100),
ADD COLUMN     "clientId" TEXT,
ADD COLUMN     "code" VARCHAR(30),
ADD COLUMN     "commercialValue" DECIMAL(15,2),
ADD COLUMN     "costMode" VARCHAR(20),
ADD COLUMN     "costPerUnit" DECIMAL(15,2),
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "creationRequestId" VARCHAR(100),
ADD COLUMN     "customTrainingCategory" VARCHAR(100),
ADD COLUMN     "dataSource" VARCHAR(150),
ADD COLUMN     "deliveryMode" VARCHAR(30),
ADD COLUMN     "legacyCreatedById" TEXT,
ADD COLUMN     "legacyId" TEXT,
ADD COLUMN     "legacyOwnerId" TEXT,
ADD COLUMN     "legacySourcingConfirmedById" TEXT,
ADD COLUMN     "legacySourcingLeadId" TEXT,
ADD COLUMN     "legacyTransferredById" TEXT,
ADD COLUMN     "location" VARCHAR(250),
ADD COLUMN     "migrationBatchId" TEXT,
ADD COLUMN     "numberOfBatches" INTEGER,
ADD COLUMN     "origin" "SalesCrmRequirementOrigin" NOT NULL DEFAULT 'LEGACY',
ADD COLUMN     "pocId" TEXT,
ADD COLUMN     "requirementBudget" DECIMAL(15,2),
ADD COLUMN     "sourcingConfirmedAt" TIMESTAMPTZ,
ADD COLUMN     "sourcingConfirmedById" TEXT,
ADD COLUMN     "sourcingLeadId" TEXT,
ADD COLUMN     "sourcingState" VARCHAR(50) NOT NULL DEFAULT 'DRAFT_AWAITING_CONFIRMATION',
ADD COLUMN     "technologyOrTopic" VARCHAR(1000),
ADD COLUMN     "trainerBudget" DECIMAL(15,2),
ADD COLUMN     "trainingDuration" DECIMAL(10,2),
ADD COLUMN     "trainingEndDate" DATE,
ADD COLUMN     "trainingStartDate" DATE,
ADD COLUMN     "transferIdempotencyKey" VARCHAR(100),
ADD COLUMN     "transferredAt" TIMESTAMPTZ,
ADD COLUMN     "transferredById" TEXT,
ALTER COLUMN "leadId" DROP NOT NULL,
ALTER COLUMN "status" SET DEFAULT 'Requirement Received';

-- AlterTable
ALTER TABLE "sales_deals" ADD COLUMN     "legacyId" TEXT,
ADD COLUMN     "legacyWonById" TEXT,
ADD COLUMN     "lostAt" TIMESTAMPTZ,
ADD COLUMN     "migrationBatchId" TEXT,
ADD COLUMN     "status" VARCHAR(20) NOT NULL DEFAULT 'Active',
ADD COLUMN     "value_next" DECIMAL(15,2) NOT NULL DEFAULT 0,
ADD COLUMN     "wonAt" TIMESTAMPTZ,
ADD COLUMN     "wonByDepartmentId" TEXT,
ADD COLUMN     "wonById" TEXT,
ADD COLUMN     "wonByTeamId" TEXT;

-- CreateTable
CREATE TABLE "sales_crm_requirement_trainers" (
    "id" TEXT NOT NULL,
    "requirementId" TEXT NOT NULL,
    "trainerId" TEXT NOT NULL,
    "status" "SalesCrmRequirementTrainerStatus" NOT NULL DEFAULT 'SELECTED',
    "proposedRate" DECIMAL(15,2),
    "approvedRate" DECIMAL(15,2),
    "rateSubmittedAt" TIMESTAMPTZ,
    "rateSource" VARCHAR(50),
    "rejectionReason" VARCHAR(1000),
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "legacyReviewedById" TEXT,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_requirement_trainers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_requirement_activities" (
    "id" TEXT NOT NULL,
    "requirementId" TEXT NOT NULL,
    "activityType" VARCHAR(100) NOT NULL,
    "comment" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdById" TEXT,
    "occurredAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legacyCreatedById" TEXT,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_requirement_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_requirement_notes" (
    "id" TEXT NOT NULL,
    "requirementId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "category" VARCHAR(100),
    "isPinned" BOOLEAN NOT NULL DEFAULT false,
    "visibility" VARCHAR(30) NOT NULL DEFAULT 'OWNER',
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "legacyCreatedById" TEXT,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_requirement_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_requirement_trainer_matches" (
    "id" TEXT NOT NULL,
    "requirementId" TEXT NOT NULL,
    "trainerId" TEXT NOT NULL,
    "matchScore" DOUBLE PRECISION NOT NULL,
    "matchPercent" INTEGER NOT NULL,
    "matchedTechnologies" TEXT[],
    "missingTechnologies" TEXT[],
    "rating" DOUBLE PRECISION,
    "experienceYears" INTEGER,
    "previouslyEmpaneledForClient" BOOLEAN NOT NULL DEFAULT false,
    "rank" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_requirement_trainer_matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_requirement_ownership_histories" (
    "id" TEXT NOT NULL,
    "requirementId" TEXT NOT NULL,
    "previousOwnerId" TEXT,
    "newOwnerId" TEXT,
    "changedById" TEXT,
    "reason" VARCHAR(1000),
    "changedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legacyPreviousOwnerId" TEXT,
    "legacyNewOwnerId" TEXT,
    "legacyChangedById" TEXT,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_requirement_ownership_histories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_requirement_documents" (
    "id" TEXT NOT NULL,
    "requirementId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "category" VARCHAR(100) NOT NULL,
    "status" "SalesCrmDocumentStatus" NOT NULL DEFAULT 'UPLOADED',
    "version" INTEGER NOT NULL DEFAULT 1,
    "verifiedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_requirement_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_trainer_documents" (
    "id" TEXT NOT NULL,
    "trainerId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "category" VARCHAR(100) NOT NULL,
    "status" "SalesCrmDocumentStatus" NOT NULL DEFAULT 'UPLOADED',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_trainer_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_import_batches" (
    "id" TEXT NOT NULL,
    "collection" VARCHAR(50) NOT NULL,
    "source" VARCHAR(20),
    "dryRun" BOOLEAN NOT NULL DEFAULT false,
    "fileId" TEXT,
    "fileName" VARCHAR(255) NOT NULL,
    "rowsTotal" INTEGER NOT NULL,
    "rowsSucceeded" INTEGER NOT NULL,
    "rowsFailed" INTEGER NOT NULL,
    "status" VARCHAR(30) NOT NULL,
    "errors" JSONB NOT NULL DEFAULT '[]',
    "importedById" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legacyImportedById" TEXT,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_import_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_export_logs" (
    "id" TEXT NOT NULL,
    "collection" VARCHAR(50) NOT NULL,
    "format" VARCHAR(20) NOT NULL DEFAULT 'csv',
    "fileName" VARCHAR(255),
    "filters" JSONB,
    "rowCount" INTEGER NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legacyCreatedById" TEXT,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_export_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_notifications" (
    "id" TEXT NOT NULL,
    "sourceEventId" TEXT,
    "actorId" TEXT,
    "targetUserId" TEXT NOT NULL,
    "eventType" VARCHAR(100) NOT NULL,
    "entityType" VARCHAR(100) NOT NULL,
    "entityId" VARCHAR(100) NOT NULL,
    "leadId" TEXT,
    "requirementId" TEXT,
    "followupId" TEXT,
    "actionUrl" TEXT,
    "title" VARCHAR(250) NOT NULL,
    "message" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "readAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legacyActorId" TEXT,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_requirement_trainers_legacyId_key" ON "sales_crm_requirement_trainers"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_requirement_trainers_trainerId_status_idx" ON "sales_crm_requirement_trainers"("trainerId", "status");

-- CreateIndex
CREATE INDEX "sales_crm_requirement_trainers_requirementId_status_idx" ON "sales_crm_requirement_trainers"("requirementId", "status");

-- CreateIndex
CREATE INDEX "sales_crm_requirement_trainers_migrationBatchId_idx" ON "sales_crm_requirement_trainers"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_requirement_trainers_requirementId_trainerId_key" ON "sales_crm_requirement_trainers"("requirementId", "trainerId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_requirement_activities_legacyId_key" ON "sales_crm_requirement_activities"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_requirement_activities_requirementId_occurredAt_idx" ON "sales_crm_requirement_activities"("requirementId", "occurredAt");

-- CreateIndex
CREATE INDEX "sales_crm_requirement_activities_createdById_occurredAt_idx" ON "sales_crm_requirement_activities"("createdById", "occurredAt");

-- CreateIndex
CREATE INDEX "sales_crm_requirement_activities_migrationBatchId_idx" ON "sales_crm_requirement_activities"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_requirement_notes_legacyId_key" ON "sales_crm_requirement_notes"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_requirement_notes_requirementId_createdAt_idx" ON "sales_crm_requirement_notes"("requirementId", "createdAt");

-- CreateIndex
CREATE INDEX "sales_crm_requirement_notes_migrationBatchId_idx" ON "sales_crm_requirement_notes"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_requirement_trainer_matches_legacyId_key" ON "sales_crm_requirement_trainer_matches"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_requirement_trainer_matches_requirementId_rank_idx" ON "sales_crm_requirement_trainer_matches"("requirementId", "rank");

-- CreateIndex
CREATE INDEX "sales_crm_requirement_trainer_matches_migrationBatchId_idx" ON "sales_crm_requirement_trainer_matches"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_requirement_trainer_matches_requirementId_trainer_key" ON "sales_crm_requirement_trainer_matches"("requirementId", "trainerId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_requirement_ownership_histories_legacyId_key" ON "sales_crm_requirement_ownership_histories"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_requirement_ownership_histories_requirementId_cha_idx" ON "sales_crm_requirement_ownership_histories"("requirementId", "changedAt");

-- CreateIndex
CREATE INDEX "sales_crm_requirement_ownership_histories_migrationBatchId_idx" ON "sales_crm_requirement_ownership_histories"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_requirement_documents_legacyId_key" ON "sales_crm_requirement_documents"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_requirement_documents_requirementId_status_idx" ON "sales_crm_requirement_documents"("requirementId", "status");

-- CreateIndex
CREATE INDEX "sales_crm_requirement_documents_fileId_idx" ON "sales_crm_requirement_documents"("fileId");

-- CreateIndex
CREATE INDEX "sales_crm_requirement_documents_migrationBatchId_idx" ON "sales_crm_requirement_documents"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_requirement_documents_requirementId_category_vers_key" ON "sales_crm_requirement_documents"("requirementId", "category", "version");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_trainer_documents_legacyId_key" ON "sales_crm_trainer_documents"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_trainer_documents_trainerId_status_idx" ON "sales_crm_trainer_documents"("trainerId", "status");

-- CreateIndex
CREATE INDEX "sales_crm_trainer_documents_fileId_idx" ON "sales_crm_trainer_documents"("fileId");

-- CreateIndex
CREATE INDEX "sales_crm_trainer_documents_migrationBatchId_idx" ON "sales_crm_trainer_documents"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_trainer_documents_trainerId_category_version_key" ON "sales_crm_trainer_documents"("trainerId", "category", "version");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_import_batches_fileId_key" ON "sales_crm_import_batches"("fileId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_import_batches_legacyId_key" ON "sales_crm_import_batches"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_import_batches_collection_createdAt_idx" ON "sales_crm_import_batches"("collection", "createdAt");

-- CreateIndex
CREATE INDEX "sales_crm_import_batches_importedById_idx" ON "sales_crm_import_batches"("importedById");

-- CreateIndex
CREATE INDEX "sales_crm_import_batches_migrationBatchId_idx" ON "sales_crm_import_batches"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_export_logs_legacyId_key" ON "sales_crm_export_logs"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_export_logs_collection_createdAt_idx" ON "sales_crm_export_logs"("collection", "createdAt");

-- CreateIndex
CREATE INDEX "sales_crm_export_logs_migrationBatchId_idx" ON "sales_crm_export_logs"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_notifications_legacyId_key" ON "sales_crm_notifications"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_notifications_targetUserId_readAt_createdAt_idx" ON "sales_crm_notifications"("targetUserId", "readAt", "createdAt");

-- CreateIndex
CREATE INDEX "sales_crm_notifications_eventType_entityId_idx" ON "sales_crm_notifications"("eventType", "entityId");

-- CreateIndex
CREATE INDEX "sales_crm_notifications_requirementId_createdAt_idx" ON "sales_crm_notifications"("requirementId", "createdAt");

-- CreateIndex
CREATE INDEX "sales_crm_notifications_leadId_createdAt_idx" ON "sales_crm_notifications"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "sales_crm_notifications_followupId_createdAt_idx" ON "sales_crm_notifications"("followupId", "createdAt");

-- CreateIndex
CREATE INDEX "sales_crm_notifications_migrationBatchId_idx" ON "sales_crm_notifications"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_notifications_sourceEventId_targetUserId_key" ON "sales_crm_notifications"("sourceEventId", "targetUserId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_requirements_code_key" ON "sales_requirements"("code");

-- CreateIndex
CREATE UNIQUE INDEX "sales_requirements_creationRequestId_key" ON "sales_requirements"("creationRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_requirements_transferIdempotencyKey_key" ON "sales_requirements"("transferIdempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "sales_requirements_legacyId_key" ON "sales_requirements"("legacyId");

-- CreateIndex
CREATE INDEX "sales_requirements_leadId_status_idx" ON "sales_requirements"("leadId", "status");

-- CreateIndex
CREATE INDEX "sales_requirements_clientId_status_idx" ON "sales_requirements"("clientId", "status");

-- CreateIndex
CREATE INDEX "sales_requirements_pocId_idx" ON "sales_requirements"("pocId");

-- CreateIndex
CREATE INDEX "sales_requirements_ownerId_status_idx" ON "sales_requirements"("ownerId", "status");

-- CreateIndex
CREATE INDEX "sales_requirements_origin_status_idx" ON "sales_requirements"("origin", "status");

-- CreateIndex
CREATE INDEX "sales_requirements_createdById_createdAt_idx" ON "sales_requirements"("createdById", "createdAt");

-- CreateIndex
CREATE INDEX "sales_requirements_sourcingState_idx" ON "sales_requirements"("sourcingState");

-- CreateIndex
CREATE INDEX "sales_requirements_sourcingLeadId_idx" ON "sales_requirements"("sourcingLeadId");

-- CreateIndex
CREATE INDEX "sales_requirements_migrationBatchId_idx" ON "sales_requirements"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_deals_legacyId_key" ON "sales_deals"("legacyId");

-- CreateIndex
CREATE INDEX "sales_deals_leadId_stage_idx" ON "sales_deals"("leadId", "stage");

-- CreateIndex
CREATE INDEX "sales_deals_stage_wonAt_idx" ON "sales_deals"("stage", "wonAt");

-- CreateIndex
CREATE INDEX "sales_deals_wonById_wonAt_idx" ON "sales_deals"("wonById", "wonAt");

-- CreateIndex
CREATE INDEX "sales_deals_status_expectedCloseAt_idx" ON "sales_deals"("status", "expectedCloseAt");

-- CreateIndex
CREATE INDEX "sales_deals_migrationBatchId_idx" ON "sales_deals"("migrationBatchId");

-- AddForeignKey
ALTER TABLE "sales_requirements" ADD CONSTRAINT "sales_requirements_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "sales_leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_requirements" ADD CONSTRAINT "sales_requirements_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "sales_crm_clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_requirements" ADD CONSTRAINT "sales_requirements_pocId_fkey" FOREIGN KEY ("pocId") REFERENCES "sales_crm_contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_requirements" ADD CONSTRAINT "sales_requirements_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_requirements" ADD CONSTRAINT "sales_requirements_transferredById_fkey" FOREIGN KEY ("transferredById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_requirements" ADD CONSTRAINT "sales_requirements_sourcingConfirmedById_fkey" FOREIGN KEY ("sourcingConfirmedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_requirements" ADD CONSTRAINT "sales_requirements_sourcingLeadId_fkey" FOREIGN KEY ("sourcingLeadId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_requirements" ADD CONSTRAINT "sales_requirements_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_deals" ADD CONSTRAINT "sales_deals_wonById_fkey" FOREIGN KEY ("wonById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_deals" ADD CONSTRAINT "sales_deals_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_trainers" ADD CONSTRAINT "sales_crm_requirement_trainers_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "sales_requirements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_trainers" ADD CONSTRAINT "sales_crm_requirement_trainers_trainerId_fkey" FOREIGN KEY ("trainerId") REFERENCES "sales_crm_trainers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_trainers" ADD CONSTRAINT "sales_crm_requirement_trainers_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_trainers" ADD CONSTRAINT "sales_crm_requirement_trainers_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_activities" ADD CONSTRAINT "sales_crm_requirement_activities_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "sales_requirements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_activities" ADD CONSTRAINT "sales_crm_requirement_activities_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_activities" ADD CONSTRAINT "sales_crm_requirement_activities_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_notes" ADD CONSTRAINT "sales_crm_requirement_notes_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "sales_requirements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_notes" ADD CONSTRAINT "sales_crm_requirement_notes_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_notes" ADD CONSTRAINT "sales_crm_requirement_notes_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_trainer_matches" ADD CONSTRAINT "sales_crm_requirement_trainer_matches_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "sales_requirements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_trainer_matches" ADD CONSTRAINT "sales_crm_requirement_trainer_matches_trainerId_fkey" FOREIGN KEY ("trainerId") REFERENCES "sales_crm_trainers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_trainer_matches" ADD CONSTRAINT "sales_crm_requirement_trainer_matches_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_ownership_histories" ADD CONSTRAINT "sales_crm_requirement_ownership_histories_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "sales_requirements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_ownership_histories" ADD CONSTRAINT "sales_crm_requirement_ownership_histories_previousOwnerId_fkey" FOREIGN KEY ("previousOwnerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_ownership_histories" ADD CONSTRAINT "sales_crm_requirement_ownership_histories_newOwnerId_fkey" FOREIGN KEY ("newOwnerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_ownership_histories" ADD CONSTRAINT "sales_crm_requirement_ownership_histories_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_ownership_histories" ADD CONSTRAINT "sales_crm_requirement_ownership_histories_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_documents" ADD CONSTRAINT "sales_crm_requirement_documents_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "sales_requirements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_documents" ADD CONSTRAINT "sales_crm_requirement_documents_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "sales_crm_files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_requirement_documents" ADD CONSTRAINT "sales_crm_requirement_documents_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_trainer_documents" ADD CONSTRAINT "sales_crm_trainer_documents_trainerId_fkey" FOREIGN KEY ("trainerId") REFERENCES "sales_crm_trainers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_trainer_documents" ADD CONSTRAINT "sales_crm_trainer_documents_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "sales_crm_files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_trainer_documents" ADD CONSTRAINT "sales_crm_trainer_documents_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_import_batches" ADD CONSTRAINT "sales_crm_import_batches_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "sales_crm_files"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_import_batches" ADD CONSTRAINT "sales_crm_import_batches_importedById_fkey" FOREIGN KEY ("importedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_import_batches" ADD CONSTRAINT "sales_crm_import_batches_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_export_logs" ADD CONSTRAINT "sales_crm_export_logs_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_export_logs" ADD CONSTRAINT "sales_crm_export_logs_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_notifications" ADD CONSTRAINT "sales_crm_notifications_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_notifications" ADD CONSTRAINT "sales_crm_notifications_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_notifications" ADD CONSTRAINT "sales_crm_notifications_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_import_rows" ADD CONSTRAINT "sales_crm_import_rows_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "sales_crm_import_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ── 2. Expand-stage backfill: Deal value_next ──────────────────────────────
-- Float value stays unchanged. value_next = round(value, 2). Rows whose Float
-- value has more precision than two decimals are reported, not changed further.
UPDATE "sales_deals" SET "value_next" = round("value"::numeric, 2);

DO $$
DECLARE lossy int; sample text;
BEGIN
  SELECT count(*), string_agg("id", ', ' ORDER BY "id") FILTER (WHERE rn <= 20)
    INTO lossy, sample
    FROM (SELECT "id", row_number() OVER (ORDER BY "id") rn FROM "sales_deals"
          WHERE abs("value" - "value_next"::float8) > 0.001) x;
  IF lossy > 0 THEN
    RAISE WARNING 'WP-06 deal value report: % deal(s) have a Float value with more than two decimals; value kept unchanged, value_next rounded to 2 decimals. First ids: %', lossy, sample;
  END IF;
END $$;

-- ── 3. Constraints Prisma cannot express ────────────────────────────────────

-- Requirement: source vocabularies and ranges (source migrations 20260714090000,
-- 20260824190000, 20260919063133) plus the approved WP-06 range checks.
ALTER TABLE "sales_requirements"
  ADD CONSTRAINT "sales_requirements_status_check" CHECK ("status" IN (
    'Requirement Received', 'New Requirement', 'In Discussion', 'Fulfillment', 'Proposal', 'Deal',
    'Pending', 'Under Review', 'Approved', 'Scheduled', 'In Progress', 'Completed', 'On Hold', 'Cancelled')),
  ADD CONSTRAINT "sales_requirements_priority_check" CHECK ("priority" IN ('High', 'Medium', 'Low')),
  ADD CONSTRAINT "sales_requirements_batchSize_check" CHECK ("batchSize" IS NULL OR "batchSize" > 0),
  ADD CONSTRAINT "sales_requirements_numberOfBatches_check" CHECK ("numberOfBatches" IS NULL OR "numberOfBatches" > 0),
  ADD CONSTRAINT "sales_requirements_commercialValue_check" CHECK ("commercialValue" IS NULL OR "commercialValue" >= 0),
  ADD CONSTRAINT "sales_requirements_requirementBudget_check" CHECK ("requirementBudget" IS NULL OR "requirementBudget" >= 0),
  ADD CONSTRAINT "sales_requirements_trainerBudget_check" CHECK ("trainerBudget" IS NULL OR "trainerBudget" >= 0),
  ADD CONSTRAINT "sales_requirements_costPerUnit_check" CHECK ("costPerUnit" IS NULL OR "costPerUnit" >= 0),
  ADD CONSTRAINT "sales_requirements_trainingDuration_check" CHECK ("trainingDuration" IS NULL OR "trainingDuration" >= 0),
  ADD CONSTRAINT "sales_requirements_training_dates_check"
    CHECK ("trainingStartDate" IS NULL OR "trainingEndDate" IS NULL OR "trainingEndDate" >= "trainingStartDate");

-- Deal: source vocabularies (source migration 20260714090000) on the existing
-- Apex stage column, and non-negative amounts on both value columns.
ALTER TABLE "sales_deals"
  ADD CONSTRAINT "sales_deals_stage_check" CHECK ("stage" IN (
    'Proposal Sent', 'Negotiation', 'Confirmed', 'Payment Pending', 'Won', 'Lost', 'Closed', 'Cancelled')),
  ADD CONSTRAINT "sales_deals_paymentStatus_check" CHECK ("paymentStatus" IS NULL OR "paymentStatus" IN ('Pending', 'Partial', 'Paid')),
  ADD CONSTRAINT "sales_deals_status_check" CHECK ("status" IN ('Active', 'Closed')),
  ADD CONSTRAINT "sales_deals_value_check" CHECK ("value" >= 0),
  ADD CONSTRAINT "sales_deals_value_next_check" CHECK ("value_next" >= 0);

ALTER TABLE "sales_crm_requirement_trainers"
  ADD CONSTRAINT "sales_crm_requirement_trainers_proposedRate_check" CHECK ("proposedRate" IS NULL OR "proposedRate" >= 0),
  ADD CONSTRAINT "sales_crm_requirement_trainers_approvedRate_check" CHECK ("approvedRate" IS NULL OR "approvedRate" >= 0);

-- Required source creators (RESTRICT FKs): an Apex user or legacy evidence.
ALTER TABLE "sales_crm_requirement_activities"
  ADD CONSTRAINT "sales_crm_requirement_activities_creator_identity_check"
    CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL);
ALTER TABLE "sales_crm_requirement_notes"
  ADD CONSTRAINT "sales_crm_requirement_notes_creator_identity_check"
    CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL);

-- Derived matches (approved WP-06 range checks; no rating check, the source
-- may read rating from free-form trainer data).
ALTER TABLE "sales_crm_requirement_trainer_matches"
  ADD CONSTRAINT "sales_crm_requirement_trainer_matches_matchPercent_check" CHECK ("matchPercent" BETWEEN 0 AND 100),
  ADD CONSTRAINT "sales_crm_requirement_trainer_matches_rank_check" CHECK ("rank" >= 1),
  ADD CONSTRAINT "sales_crm_requirement_trainer_matches_matchScore_check" CHECK ("matchScore" >= 0),
  ADD CONSTRAINT "sales_crm_requirement_trainer_matches_experienceYears_check" CHECK ("experienceYears" IS NULL OR "experienceYears" >= 0);

-- Ownership history: the new owner and the actor are required in the source
-- (RESTRICT); the previous owner is optional and SET NULL, so it has no check.
ALTER TABLE "sales_crm_requirement_ownership_histories"
  ADD CONSTRAINT "sales_crm_requirement_ownership_histories_new_owner_identity_check"
    CHECK ("newOwnerId" IS NOT NULL OR "legacyNewOwnerId" IS NOT NULL),
  ADD CONSTRAINT "sales_crm_requirement_ownership_histories_changer_identity_check"
    CHECK ("changedById" IS NOT NULL OR "legacyChangedById" IS NOT NULL);

ALTER TABLE "sales_crm_requirement_documents"
  ADD CONSTRAINT "sales_crm_requirement_documents_version_check" CHECK ("version" >= 1);
ALTER TABLE "sales_crm_trainer_documents"
  ADD CONSTRAINT "sales_crm_trainer_documents_version_check" CHECK ("version" >= 1);

-- Import batches: lifecycle UPLOADED -> VALIDATED -> APPLYING -> COMPLETED |
-- PARTIAL | FAILED. Counters are never negative; once finished, every row is
-- either a success or a failure (the source rule rows_total = succeeded + failed).
ALTER TABLE "sales_crm_import_batches"
  ADD CONSTRAINT "sales_crm_import_batches_status_check"
    CHECK ("status" IN ('UPLOADED', 'VALIDATED', 'APPLYING', 'COMPLETED', 'PARTIAL', 'FAILED')),
  ADD CONSTRAINT "sales_crm_import_batches_source_check"
    CHECK ("source" IS NULL OR "source" IN ('LEAD_CSV', 'MASTER_CSV', 'MASTER_XLSX', 'MIGRATION')),
  ADD CONSTRAINT "sales_crm_import_batches_counts_check"
    CHECK ("rowsTotal" >= 0 AND "rowsSucceeded" >= 0 AND "rowsFailed" >= 0),
  ADD CONSTRAINT "sales_crm_import_batches_finished_counts_check"
    CHECK ("status" NOT IN ('COMPLETED', 'PARTIAL', 'FAILED') OR "rowsTotal" = "rowsSucceeded" + "rowsFailed"),
  ADD CONSTRAINT "sales_crm_import_batches_importer_identity_check"
    CHECK ("importedById" IS NOT NULL OR "legacyImportedById" IS NOT NULL);

ALTER TABLE "sales_crm_export_logs"
  ADD CONSTRAINT "sales_crm_export_logs_rowCount_check" CHECK ("rowCount" >= 0),
  ADD CONSTRAINT "sales_crm_export_logs_creator_identity_check"
    CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL);
