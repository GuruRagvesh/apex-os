-- CreateEnum
CREATE TYPE "SalesCrmMigrationBatchStatus" AS ENUM ('RUNNING', 'COMPLETED', 'FAILED', 'ROLLED_BACK');

-- CreateEnum
CREATE TYPE "SalesCrmMigrationExceptionType" AS ENUM ('UNMATCHED_USER', 'UNMATCHED_DEPARTMENT', 'UNMATCHED_TEAM', 'ORPHAN_REFERENCE', 'CHECK_VIOLATION', 'BROKEN_FILE_LINK', 'DUPLICATE_UNIQUE', 'OTHER');

-- CreateEnum
CREATE TYPE "SalesCrmFileStorageKind" AS ENUM ('CLOUDINARY_AUTHENTICATED', 'EXTERNAL_LINK', 'NONE');

-- CreateEnum
CREATE TYPE "SalesCrmImportRowStatus" AS ENUM ('CREATED', 'SKIPPED', 'FAILED', 'DUPLICATE');

-- CreateTable
CREATE TABLE "sales_crm_migration_batches" (
    "id" TEXT NOT NULL,
    "mode" VARCHAR(20) NOT NULL,
    "status" "SalesCrmMigrationBatchStatus" NOT NULL DEFAULT 'RUNNING',
    "sourceSnapshotLabel" VARCHAR(255) NOT NULL,
    "sourceManifest" JSONB NOT NULL,
    "startedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ,
    "operatorId" TEXT NOT NULL,
    "counts" JSONB,
    "checksums" JSONB,

    CONSTRAINT "sales_crm_migration_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_files" (
    "id" TEXT NOT NULL,
    "storageKind" "SalesCrmFileStorageKind" NOT NULL,
    "storageKey" VARCHAR(500) NOT NULL,
    "fileName" VARCHAR(255) NOT NULL,
    "mimeType" VARCHAR(150) NOT NULL,
    "sizeBytes" BIGINT NOT NULL,
    "url" VARCHAR(1000),
    "checksumSha256" VARCHAR(64),
    "uploadedById" TEXT,
    "legacyUploadedById" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_configurations" (
    "id" TEXT NOT NULL,
    "key" VARCHAR(50) NOT NULL DEFAULT 'default',
    "config" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedById" TEXT,
    "legacyUpdatedById" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_company_profiles" (
    "id" TEXT NOT NULL,
    "key" VARCHAR(50) NOT NULL DEFAULT 'default',
    "companyName" VARCHAR(250) NOT NULL,
    "companyAddress" TEXT NOT NULL,
    "timezone" VARCHAR(100) NOT NULL,
    "currency" VARCHAR(10) NOT NULL,
    "contactDetails" VARCHAR(500) NOT NULL,
    "updatedById" TEXT,
    "legacyUpdatedById" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_company_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_legacy_audit_logs" (
    "id" TEXT NOT NULL,
    "legacyId" TEXT NOT NULL,
    "userId" TEXT,
    "legacyUserId" TEXT,
    "action" VARCHAR(100) NOT NULL,
    "collection" VARCHAR(100) NOT NULL,
    "entityId" VARCHAR(100),
    "status" VARCHAR(20),
    "beforeJson" JSONB,
    "afterJson" JSONB,
    "metadata" JSONB,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "deduplicationKey" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL,
    "migrationBatchId" TEXT NOT NULL,

    CONSTRAINT "sales_crm_legacy_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_legacy_archives" (
    "id" TEXT NOT NULL,
    "sourceTable" VARCHAR(100) NOT NULL,
    "legacyId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "occurredAt" TIMESTAMPTZ,
    "migrationBatchId" TEXT NOT NULL,

    CONSTRAINT "sales_crm_legacy_archives_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_legacy_user_maps" (
    "id" TEXT NOT NULL,
    "legacyUserId" TEXT NOT NULL,
    "legacyEmail" TEXT,
    "legacyFullName" TEXT,
    "legacyRole" TEXT,
    "legacyDepartmentCode" TEXT,
    "apexUserId" TEXT,
    "matchMethod" VARCHAR(20) NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMPTZ,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sales_crm_legacy_user_maps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_legacy_department_maps" (
    "id" TEXT NOT NULL,
    "legacyDepartmentId" TEXT NOT NULL,
    "legacyCode" TEXT,
    "legacyName" TEXT NOT NULL,
    "apexDepartmentId" TEXT,
    "matchMethod" VARCHAR(20) NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMPTZ,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sales_crm_legacy_department_maps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_legacy_team_maps" (
    "id" TEXT NOT NULL,
    "legacyTeamId" TEXT NOT NULL,
    "legacyDepartmentId" TEXT NOT NULL,
    "legacyName" TEXT NOT NULL,
    "apexTeamId" TEXT,
    "matchMethod" VARCHAR(20) NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMPTZ,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sales_crm_legacy_team_maps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_migration_exceptions" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "type" "SalesCrmMigrationExceptionType" NOT NULL,
    "sourceTable" VARCHAR(100) NOT NULL,
    "legacyId" TEXT,
    "detail" JSONB NOT NULL,
    "resolution" TEXT,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_crm_migration_exceptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_duplicate_candidates" (
    "id" TEXT NOT NULL,
    "batchId" TEXT,
    "entityType" VARCHAR(30) NOT NULL,
    "matchKey" VARCHAR(500) NOT NULL,
    "recordIds" TEXT[],
    "status" VARCHAR(30) NOT NULL DEFAULT 'OPEN',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMPTZ,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sales_crm_duplicate_candidates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_import_rows" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "status" "SalesCrmImportRowStatus" NOT NULL,
    "message" TEXT,
    "createdRecordId" TEXT,
    "raw" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_crm_import_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_idempotency_keys" (
    "id" TEXT NOT NULL,
    "key" VARCHAR(255) NOT NULL,
    "scope" VARCHAR(100) NOT NULL,
    "responseHash" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_crm_idempotency_keys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sales_crm_migration_batches_operatorId_startedAt_idx" ON "sales_crm_migration_batches"("operatorId", "startedAt");

-- CreateIndex
CREATE INDEX "sales_crm_migration_batches_status_startedAt_idx" ON "sales_crm_migration_batches"("status", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_files_storageKey_key" ON "sales_crm_files"("storageKey");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_files_legacyId_key" ON "sales_crm_files"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_files_uploadedById_idx" ON "sales_crm_files"("uploadedById");

-- CreateIndex
CREATE INDEX "sales_crm_files_migrationBatchId_idx" ON "sales_crm_files"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_configurations_key_key" ON "sales_crm_configurations"("key");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_configurations_legacyId_key" ON "sales_crm_configurations"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_configurations_migrationBatchId_idx" ON "sales_crm_configurations"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_company_profiles_key_key" ON "sales_crm_company_profiles"("key");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_company_profiles_legacyId_key" ON "sales_crm_company_profiles"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_company_profiles_migrationBatchId_idx" ON "sales_crm_company_profiles"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_legacy_audit_logs_legacyId_key" ON "sales_crm_legacy_audit_logs"("legacyId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_legacy_audit_logs_deduplicationKey_key" ON "sales_crm_legacy_audit_logs"("deduplicationKey");

-- CreateIndex
CREATE INDEX "sales_crm_legacy_audit_logs_userId_createdAt_idx" ON "sales_crm_legacy_audit_logs"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "sales_crm_legacy_audit_logs_collection_entityId_idx" ON "sales_crm_legacy_audit_logs"("collection", "entityId");

-- CreateIndex
CREATE INDEX "sales_crm_legacy_audit_logs_createdAt_idx" ON "sales_crm_legacy_audit_logs"("createdAt");

-- CreateIndex
CREATE INDEX "sales_crm_legacy_audit_logs_action_status_idx" ON "sales_crm_legacy_audit_logs"("action", "status");

-- CreateIndex
CREATE INDEX "sales_crm_legacy_audit_logs_migrationBatchId_idx" ON "sales_crm_legacy_audit_logs"("migrationBatchId");

-- CreateIndex
CREATE INDEX "sales_crm_legacy_archives_migrationBatchId_idx" ON "sales_crm_legacy_archives"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_legacy_archives_sourceTable_legacyId_key" ON "sales_crm_legacy_archives"("sourceTable", "legacyId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_legacy_user_maps_legacyUserId_key" ON "sales_crm_legacy_user_maps"("legacyUserId");

-- CreateIndex
CREATE INDEX "sales_crm_legacy_user_maps_apexUserId_idx" ON "sales_crm_legacy_user_maps"("apexUserId");

-- CreateIndex
CREATE INDEX "sales_crm_legacy_user_maps_approvedById_idx" ON "sales_crm_legacy_user_maps"("approvedById");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_legacy_department_maps_legacyDepartmentId_key" ON "sales_crm_legacy_department_maps"("legacyDepartmentId");

-- CreateIndex
CREATE INDEX "sales_crm_legacy_department_maps_apexDepartmentId_idx" ON "sales_crm_legacy_department_maps"("apexDepartmentId");

-- CreateIndex
CREATE INDEX "sales_crm_legacy_department_maps_approvedById_idx" ON "sales_crm_legacy_department_maps"("approvedById");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_legacy_team_maps_legacyTeamId_key" ON "sales_crm_legacy_team_maps"("legacyTeamId");

-- CreateIndex
CREATE INDEX "sales_crm_legacy_team_maps_apexTeamId_idx" ON "sales_crm_legacy_team_maps"("apexTeamId");

-- CreateIndex
CREATE INDEX "sales_crm_legacy_team_maps_approvedById_idx" ON "sales_crm_legacy_team_maps"("approvedById");

-- CreateIndex
CREATE INDEX "sales_crm_migration_exceptions_batchId_type_idx" ON "sales_crm_migration_exceptions"("batchId", "type");

-- CreateIndex
CREATE INDEX "sales_crm_migration_exceptions_resolvedById_idx" ON "sales_crm_migration_exceptions"("resolvedById");

-- CreateIndex
CREATE INDEX "sales_crm_duplicate_candidates_batchId_idx" ON "sales_crm_duplicate_candidates"("batchId");

-- CreateIndex
CREATE INDEX "sales_crm_duplicate_candidates_entityType_matchKey_idx" ON "sales_crm_duplicate_candidates"("entityType", "matchKey");

-- CreateIndex
CREATE INDEX "sales_crm_duplicate_candidates_reviewedById_idx" ON "sales_crm_duplicate_candidates"("reviewedById");

-- CreateIndex
CREATE INDEX "sales_crm_import_rows_status_idx" ON "sales_crm_import_rows"("status");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_import_rows_batchId_rowNumber_key" ON "sales_crm_import_rows"("batchId", "rowNumber");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_idempotency_keys_key_key" ON "sales_crm_idempotency_keys"("key");

-- CreateIndex
CREATE INDEX "sales_crm_idempotency_keys_scope_createdAt_idx" ON "sales_crm_idempotency_keys"("scope", "createdAt");

-- AddForeignKey
ALTER TABLE "sales_crm_migration_batches" ADD CONSTRAINT "sales_crm_migration_batches_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_files" ADD CONSTRAINT "sales_crm_files_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_files" ADD CONSTRAINT "sales_crm_files_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_configurations" ADD CONSTRAINT "sales_crm_configurations_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_configurations" ADD CONSTRAINT "sales_crm_configurations_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_company_profiles" ADD CONSTRAINT "sales_crm_company_profiles_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_company_profiles" ADD CONSTRAINT "sales_crm_company_profiles_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_legacy_audit_logs" ADD CONSTRAINT "sales_crm_legacy_audit_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_legacy_audit_logs" ADD CONSTRAINT "sales_crm_legacy_audit_logs_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_legacy_archives" ADD CONSTRAINT "sales_crm_legacy_archives_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_legacy_user_maps" ADD CONSTRAINT "sales_crm_legacy_user_maps_apexUserId_fkey" FOREIGN KEY ("apexUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_legacy_user_maps" ADD CONSTRAINT "sales_crm_legacy_user_maps_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_legacy_department_maps" ADD CONSTRAINT "sales_crm_legacy_department_maps_apexDepartmentId_fkey" FOREIGN KEY ("apexDepartmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_legacy_department_maps" ADD CONSTRAINT "sales_crm_legacy_department_maps_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_legacy_team_maps" ADD CONSTRAINT "sales_crm_legacy_team_maps_apexTeamId_fkey" FOREIGN KEY ("apexTeamId") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_legacy_team_maps" ADD CONSTRAINT "sales_crm_legacy_team_maps_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_migration_exceptions" ADD CONSTRAINT "sales_crm_migration_exceptions_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_migration_exceptions" ADD CONSTRAINT "sales_crm_migration_exceptions_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_duplicate_candidates" ADD CONSTRAINT "sales_crm_duplicate_candidates_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_duplicate_candidates" ADD CONSTRAINT "sales_crm_duplicate_candidates_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Schema A business invariants that Prisma cannot express.
ALTER TABLE "sales_crm_migration_batches"
  ADD CONSTRAINT "sales_crm_migration_batches_mode_check"
  CHECK ("mode" IN ('DRY_RUN', 'APPLY'));

CREATE UNIQUE INDEX "sales_crm_migration_batches_one_running_key"
  ON "sales_crm_migration_batches" ((1))
  WHERE "status" = 'RUNNING';

ALTER TABLE "sales_crm_files"
  ADD CONSTRAINT "sales_crm_files_sizeBytes_check" CHECK ("sizeBytes" >= 0),
  ADD CONSTRAINT "sales_crm_files_uploader_identity_check"
    CHECK ("uploadedById" IS NOT NULL OR "legacyUploadedById" IS NOT NULL);

ALTER TABLE "sales_crm_configurations"
  ADD CONSTRAINT "sales_crm_configurations_version_check" CHECK ("version" >= 1),
  ADD CONSTRAINT "sales_crm_configurations_updater_identity_check"
    CHECK ("updatedById" IS NOT NULL OR "legacyUpdatedById" IS NOT NULL);

ALTER TABLE "sales_crm_company_profiles"
  ADD CONSTRAINT "sales_crm_company_profiles_updater_identity_check"
    CHECK ("updatedById" IS NOT NULL OR "legacyUpdatedById" IS NOT NULL);

ALTER TABLE "sales_crm_legacy_audit_logs"
  ADD CONSTRAINT "sales_crm_legacy_audit_logs_user_identity_check"
    CHECK ("userId" IS NOT NULL OR "legacyUserId" IS NOT NULL);

ALTER TABLE "sales_crm_legacy_user_maps"
  ADD CONSTRAINT "sales_crm_legacy_user_maps_matchMethod_check"
    CHECK ("matchMethod" IN ('EMAIL', 'MANUAL', 'UNMATCHED'));

ALTER TABLE "sales_crm_legacy_department_maps"
  ADD CONSTRAINT "sales_crm_legacy_department_maps_matchMethod_check"
    CHECK ("matchMethod" IN ('EMAIL', 'NAME', 'MANUAL', 'UNMATCHED'));

ALTER TABLE "sales_crm_legacy_team_maps"
  ADD CONSTRAINT "sales_crm_legacy_team_maps_matchMethod_check"
    CHECK ("matchMethod" IN ('EMAIL', 'NAME', 'MANUAL', 'UNMATCHED'));

ALTER TABLE "sales_crm_duplicate_candidates"
  ADD CONSTRAINT "sales_crm_duplicate_candidates_entityType_check"
    CHECK ("entityType" IN ('LEAD', 'CLIENT', 'CONTACT', 'TRAINER', 'VENDOR')),
  ADD CONSTRAINT "sales_crm_duplicate_candidates_status_check"
    CHECK ("status" IN ('OPEN', 'CONFIRMED_DISTINCT', 'CONFIRMED_DUPLICATE'));
