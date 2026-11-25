-- WP-05 / Schema C: leads, lead children and ownership foundation.
--
-- Expand stage only. Existing Apex rows in sales_leads, sales_lead_activities
-- and sales_followups are kept exactly as they are:
--   * owner/creator FKs become nullable so migrated history with an
--     unresolved source user can be stored with legacy evidence; the
--     "Apex FK OR legacy id" CHECK is added only where the source identity is
--     required and the FK is RESTRICT/CASCADE (never SET NULL);
--   * lead phone becomes optional (source LinkedIn leads have none);
--   * tags_next and dueAt are added and backfilled from valid legacy values;
--     the legacy tags / followupDate / followupTime stay authoritative until
--     the WP-09 switch and are removed only in the WP-23 contract step;
--   * nothing is deleted, guessed or reinterpreted.
--
-- No source CRM data is migrated here and no seed or grant rows are created.

-- ── 0. Pre-checks: abort before any change if an existing Apex row would be
--       rejected by a constraint added below. Nothing is modified on failure.
DO $$
DECLARE bad_stage int; bad_priority int; bad_score int; bad_age int; bad_fu_status int;
BEGIN
  SELECT count(*) INTO bad_stage FROM "sales_leads"
    WHERE "leadStage" NOT IN ('Created', 'Cold', 'Level 0', 'Level 0(A)', 'Level 1', 'Level 1(A)', 'Level 2',
      'Level 3', 'Level 3(A)', 'Level 4', 'Level 4(A)', 'Level 4(B)', 'Level 5', 'Level 6', 'Closed', 'Invalid', 'Hold');
  SELECT count(*) INTO bad_priority FROM "sales_leads" WHERE "priority" NOT IN ('High', 'Medium', 'Low');
  SELECT count(*) INTO bad_score FROM "sales_leads" WHERE "score" IS NOT NULL AND ("score" < 0 OR "score" > 100);
  SELECT count(*) INTO bad_age FROM "sales_leads" WHERE "age" IS NOT NULL AND ("age" < 0 OR "age" > 150);
  SELECT count(*) INTO bad_fu_status FROM "sales_followups" WHERE "status" NOT IN ('Pending', 'Completed');
  IF bad_stage + bad_priority + bad_score + bad_age + bad_fu_status > 0 THEN
    RAISE EXCEPTION 'WP-05 pre-check failed: existing rows outside the source vocabularies (leadStage %, priority %, score %, age %, follow-up status %). No change was made; review these rows first.',
      bad_stage, bad_priority, bad_score, bad_age, bad_fu_status;
  END IF;
END $$;

-- ── 1. Schema changes (generated with prisma migrate diff from the WP-04 datamodel, reviewed) ──

-- CreateEnum
CREATE TYPE "SalesCrmLeadAccessType" AS ENUM ('FORMER_OWNER');

-- CreateEnum
CREATE TYPE "SalesCrmOwnershipTransferStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SalesCrmOwnershipApprovalDecision" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "sales_leads" ADD COLUMN     "branch" VARCHAR(150),
ADD COLUMN     "companyId" TEXT,
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "customerSegment" VARCHAR(150),
ADD COLUMN     "deletedAt" TIMESTAMPTZ,
ADD COLUMN     "entryType" VARCHAR(20) NOT NULL DEFAULT 'STANDARD',
ADD COLUMN     "gender" VARCHAR(50),
ADD COLUMN     "groupOwner" VARCHAR(200),
ADD COLUMN     "incomeRange" VARCHAR(100),
ADD COLUMN     "legacyCreatedById" TEXT,
ADD COLUMN     "legacyId" TEXT,
ADD COLUMN     "legacyOwnerId" TEXT,
ADD COLUMN     "migrationBatchId" TEXT,
ADD COLUMN     "nextFollowUpAt" TIMESTAMPTZ,
ADD COLUMN     "partnerName" VARCHAR(200),
ADD COLUMN     "qualificationResult" VARCHAR(150),
ADD COLUMN     "tags_next" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "technologies" TEXT[] DEFAULT ARRAY[]::TEXT[],
ALTER COLUMN "ownerId" DROP NOT NULL,
ALTER COLUMN "phone" DROP NOT NULL;

-- AlterTable
ALTER TABLE "sales_lead_activities" ADD COLUMN     "actorDepartmentId" TEXT,
ADD COLUMN     "actorTeamId" TEXT,
ADD COLUMN     "containsSensitiveData" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "legacyCreatedById" TEXT,
ADD COLUMN     "legacyId" TEXT,
ADD COLUMN     "message" TEXT,
ADD COLUMN     "migrationBatchId" TEXT,
ADD COLUMN     "stage" VARCHAR(50),
ADD COLUMN     "stageDetails" JSONB,
ALTER COLUMN "createdById" DROP NOT NULL;

-- AlterTable
ALTER TABLE "sales_followups" ADD COLUMN     "assignedDepartmentId" TEXT,
ADD COLUMN     "assignedTeamId" TEXT,
ADD COLUMN     "completedAt" TIMESTAMPTZ,
ADD COLUMN     "creationRequestId" VARCHAR(100),
ADD COLUMN     "dueAt" TIMESTAMPTZ,
ADD COLUMN     "legacyCreatedById" TEXT,
ADD COLUMN     "legacyId" TEXT,
ADD COLUMN     "migrationBatchId" TEXT,
ADD COLUMN     "nextAction" VARCHAR(500),
ALTER COLUMN "createdById" DROP NOT NULL;

-- CreateTable
CREATE TABLE "sales_crm_lead_phones" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "type" VARCHAR(20) NOT NULL,
    "normalizedPhone" VARCHAR(30) NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_lead_phones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_lead_notes" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdById" TEXT,
    "legacyCreatedById" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_lead_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_lead_access_grants" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "userId" TEXT,
    "legacyUserId" TEXT,
    "accessType" "SalesCrmLeadAccessType" NOT NULL,
    "grantedById" TEXT,
    "legacyGrantedById" TEXT,
    "grantedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_lead_access_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_ownership_transfer_requests" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "requestedById" TEXT,
    "legacyRequestedById" TEXT,
    "fromOwnerId" TEXT,
    "legacyFromOwnerId" TEXT,
    "toOwnerId" TEXT,
    "legacyToOwnerId" TEXT,
    "reason" VARCHAR(1000) NOT NULL,
    "status" "SalesCrmOwnershipTransferStatus" NOT NULL DEFAULT 'PENDING',
    "crossDepartment" BOOLEAN NOT NULL DEFAULT false,
    "completedAt" TIMESTAMPTZ,
    "reviewQueueItemId" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_ownership_transfer_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_ownership_transfer_approvals" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "approverId" TEXT,
    "legacyApproverId" TEXT,
    "departmentId" TEXT NOT NULL,
    "decision" "SalesCrmOwnershipApprovalDecision" NOT NULL DEFAULT 'PENDING',
    "comment" VARCHAR(1000),
    "decidedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_ownership_transfer_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_lead_ownership_histories" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "previousOwnerId" TEXT,
    "legacyPreviousOwnerId" TEXT,
    "newOwnerId" TEXT,
    "legacyNewOwnerId" TEXT,
    "changedById" TEXT,
    "legacyChangedById" TEXT,
    "transferRequestId" TEXT,
    "reason" VARCHAR(1000) NOT NULL,
    "changedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_lead_ownership_histories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_lead_column_preferences" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "columns" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_lead_column_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_lead_phones_normalizedPhone_key" ON "sales_crm_lead_phones"("normalizedPhone");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_lead_phones_legacyId_key" ON "sales_crm_lead_phones"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_lead_phones_migrationBatchId_idx" ON "sales_crm_lead_phones"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_lead_phones_leadId_type_key" ON "sales_crm_lead_phones"("leadId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_lead_notes_legacyId_key" ON "sales_crm_lead_notes"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_lead_notes_leadId_createdAt_idx" ON "sales_crm_lead_notes"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "sales_crm_lead_notes_createdById_idx" ON "sales_crm_lead_notes"("createdById");

-- CreateIndex
CREATE INDEX "sales_crm_lead_notes_migrationBatchId_idx" ON "sales_crm_lead_notes"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_lead_access_grants_legacyId_key" ON "sales_crm_lead_access_grants"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_lead_access_grants_userId_revokedAt_idx" ON "sales_crm_lead_access_grants"("userId", "revokedAt");

-- CreateIndex
CREATE INDEX "sales_crm_lead_access_grants_grantedById_idx" ON "sales_crm_lead_access_grants"("grantedById");

-- CreateIndex
CREATE INDEX "sales_crm_lead_access_grants_migrationBatchId_idx" ON "sales_crm_lead_access_grants"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_lead_access_grants_leadId_userId_accessType_key" ON "sales_crm_lead_access_grants"("leadId", "userId", "accessType");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_ownership_transfer_requests_legacyId_key" ON "sales_crm_ownership_transfer_requests"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_ownership_transfer_requests_leadId_status_idx" ON "sales_crm_ownership_transfer_requests"("leadId", "status");

-- CreateIndex
CREATE INDEX "sales_crm_ownership_transfer_requests_requestedById_created_idx" ON "sales_crm_ownership_transfer_requests"("requestedById", "createdAt");

-- CreateIndex
CREATE INDEX "sales_crm_ownership_transfer_requests_fromOwnerId_idx" ON "sales_crm_ownership_transfer_requests"("fromOwnerId");

-- CreateIndex
CREATE INDEX "sales_crm_ownership_transfer_requests_toOwnerId_idx" ON "sales_crm_ownership_transfer_requests"("toOwnerId");

-- CreateIndex
CREATE INDEX "sales_crm_ownership_transfer_requests_migrationBatchId_idx" ON "sales_crm_ownership_transfer_requests"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_ownership_transfer_approvals_legacyId_key" ON "sales_crm_ownership_transfer_approvals"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_ownership_transfer_approvals_approverId_decision_idx" ON "sales_crm_ownership_transfer_approvals"("approverId", "decision");

-- CreateIndex
CREATE INDEX "sales_crm_ownership_transfer_approvals_departmentId_idx" ON "sales_crm_ownership_transfer_approvals"("departmentId");

-- CreateIndex
CREATE INDEX "sales_crm_ownership_transfer_approvals_migrationBatchId_idx" ON "sales_crm_ownership_transfer_approvals"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_ownership_transfer_approvals_requestId_department_key" ON "sales_crm_ownership_transfer_approvals"("requestId", "departmentId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_lead_ownership_histories_transferRequestId_key" ON "sales_crm_lead_ownership_histories"("transferRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_lead_ownership_histories_legacyId_key" ON "sales_crm_lead_ownership_histories"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_lead_ownership_histories_leadId_changedAt_idx" ON "sales_crm_lead_ownership_histories"("leadId", "changedAt");

-- CreateIndex
CREATE INDEX "sales_crm_lead_ownership_histories_previousOwnerId_idx" ON "sales_crm_lead_ownership_histories"("previousOwnerId");

-- CreateIndex
CREATE INDEX "sales_crm_lead_ownership_histories_newOwnerId_idx" ON "sales_crm_lead_ownership_histories"("newOwnerId");

-- CreateIndex
CREATE INDEX "sales_crm_lead_ownership_histories_changedById_idx" ON "sales_crm_lead_ownership_histories"("changedById");

-- CreateIndex
CREATE INDEX "sales_crm_lead_ownership_histories_migrationBatchId_idx" ON "sales_crm_lead_ownership_histories"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_lead_column_preferences_userId_key" ON "sales_crm_lead_column_preferences"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_lead_column_preferences_legacyId_key" ON "sales_crm_lead_column_preferences"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_lead_column_preferences_migrationBatchId_idx" ON "sales_crm_lead_column_preferences"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_leads_legacyId_key" ON "sales_leads"("legacyId");

-- CreateIndex
CREATE INDEX "sales_leads_ownerId_createdAt_idx" ON "sales_leads"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "sales_leads_createdById_createdAt_idx" ON "sales_leads"("createdById", "createdAt");

-- CreateIndex
CREATE INDEX "sales_leads_leadSource_idx" ON "sales_leads"("leadSource");

-- CreateIndex
CREATE INDEX "sales_leads_priority_idx" ON "sales_leads"("priority");

-- CreateIndex
CREATE INDEX "sales_leads_company_idx" ON "sales_leads"("company");

-- CreateIndex
CREATE INDEX "sales_leads_deletedAt_idx" ON "sales_leads"("deletedAt");

-- CreateIndex
CREATE INDEX "sales_leads_companyId_idx" ON "sales_leads"("companyId");

-- CreateIndex
CREATE INDEX "sales_leads_migrationBatchId_idx" ON "sales_leads"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_lead_activities_legacyId_key" ON "sales_lead_activities"("legacyId");

-- CreateIndex
CREATE INDEX "sales_lead_activities_leadId_occurredAt_idx" ON "sales_lead_activities"("leadId", "occurredAt");

-- CreateIndex
CREATE INDEX "sales_lead_activities_createdById_occurredAt_idx" ON "sales_lead_activities"("createdById", "occurredAt");

-- CreateIndex
CREATE INDEX "sales_lead_activities_actorDepartmentId_occurredAt_idx" ON "sales_lead_activities"("actorDepartmentId", "occurredAt");

-- CreateIndex
CREATE INDEX "sales_lead_activities_actorTeamId_occurredAt_idx" ON "sales_lead_activities"("actorTeamId", "occurredAt");

-- CreateIndex
CREATE INDEX "sales_lead_activities_migrationBatchId_idx" ON "sales_lead_activities"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_followups_creationRequestId_key" ON "sales_followups"("creationRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_followups_legacyId_key" ON "sales_followups"("legacyId");

-- CreateIndex
CREATE INDEX "sales_followups_leadId_dueAt_idx" ON "sales_followups"("leadId", "dueAt");

-- CreateIndex
CREATE INDEX "sales_followups_status_dueAt_idx" ON "sales_followups"("status", "dueAt");

-- CreateIndex
CREATE INDEX "sales_followups_createdById_dueAt_idx" ON "sales_followups"("createdById", "dueAt");

-- CreateIndex
CREATE INDEX "sales_followups_assignedDepartmentId_dueAt_idx" ON "sales_followups"("assignedDepartmentId", "dueAt");

-- CreateIndex
CREATE INDEX "sales_followups_assignedTeamId_dueAt_idx" ON "sales_followups"("assignedTeamId", "dueAt");

-- CreateIndex
CREATE INDEX "sales_followups_migrationBatchId_idx" ON "sales_followups"("migrationBatchId");

-- AddForeignKey
ALTER TABLE "sales_leads" ADD CONSTRAINT "sales_leads_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_leads" ADD CONSTRAINT "sales_leads_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "sales_crm_clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_leads" ADD CONSTRAINT "sales_leads_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_lead_activities" ADD CONSTRAINT "sales_lead_activities_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_followups" ADD CONSTRAINT "sales_followups_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_phones" ADD CONSTRAINT "sales_crm_lead_phones_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "sales_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_phones" ADD CONSTRAINT "sales_crm_lead_phones_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_notes" ADD CONSTRAINT "sales_crm_lead_notes_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "sales_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_notes" ADD CONSTRAINT "sales_crm_lead_notes_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_notes" ADD CONSTRAINT "sales_crm_lead_notes_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_access_grants" ADD CONSTRAINT "sales_crm_lead_access_grants_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "sales_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_access_grants" ADD CONSTRAINT "sales_crm_lead_access_grants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_access_grants" ADD CONSTRAINT "sales_crm_lead_access_grants_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_access_grants" ADD CONSTRAINT "sales_crm_lead_access_grants_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_ownership_transfer_requests" ADD CONSTRAINT "sales_crm_ownership_transfer_requests_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "sales_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_ownership_transfer_requests" ADD CONSTRAINT "sales_crm_ownership_transfer_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_ownership_transfer_requests" ADD CONSTRAINT "sales_crm_ownership_transfer_requests_fromOwnerId_fkey" FOREIGN KEY ("fromOwnerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_ownership_transfer_requests" ADD CONSTRAINT "sales_crm_ownership_transfer_requests_toOwnerId_fkey" FOREIGN KEY ("toOwnerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_ownership_transfer_requests" ADD CONSTRAINT "sales_crm_ownership_transfer_requests_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_ownership_transfer_approvals" ADD CONSTRAINT "sales_crm_ownership_transfer_approvals_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "sales_crm_ownership_transfer_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_ownership_transfer_approvals" ADD CONSTRAINT "sales_crm_ownership_transfer_approvals_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_ownership_transfer_approvals" ADD CONSTRAINT "sales_crm_ownership_transfer_approvals_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_ownership_transfer_approvals" ADD CONSTRAINT "sales_crm_ownership_transfer_approvals_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_ownership_histories" ADD CONSTRAINT "sales_crm_lead_ownership_histories_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "sales_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_ownership_histories" ADD CONSTRAINT "sales_crm_lead_ownership_histories_previousOwnerId_fkey" FOREIGN KEY ("previousOwnerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_ownership_histories" ADD CONSTRAINT "sales_crm_lead_ownership_histories_newOwnerId_fkey" FOREIGN KEY ("newOwnerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_ownership_histories" ADD CONSTRAINT "sales_crm_lead_ownership_histories_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_ownership_histories" ADD CONSTRAINT "sales_crm_lead_ownership_histories_transferRequestId_fkey" FOREIGN KEY ("transferRequestId") REFERENCES "sales_crm_ownership_transfer_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_ownership_histories" ADD CONSTRAINT "sales_crm_lead_ownership_histories_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_column_preferences" ADD CONSTRAINT "sales_crm_lead_column_preferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_column_preferences" ADD CONSTRAINT "sales_crm_lead_column_preferences_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ── 2. Expand-stage backfills ───────────────────────────────────────────────

-- 2a. tags_next from legacy JSON tags. Only JSON arrays whose every element is
--     a string are copied. Any other non-null value is left untouched in
--     "tags" (still authoritative) and reported here; nothing is discarded.
--     Report query: SELECT "id", "tags" FROM "sales_leads" WHERE "tags" IS NOT NULL
--       AND NOT (jsonb_typeof("tags") = 'array' AND NOT EXISTS
--         (SELECT 1 FROM jsonb_array_elements("tags") e WHERE jsonb_typeof(e) <> 'string'));
UPDATE "sales_leads"
SET "tags_next" = ARRAY(SELECT jsonb_array_elements_text("tags"))
WHERE "tags" IS NOT NULL
  AND jsonb_typeof("tags") = 'array'
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("tags") e WHERE jsonb_typeof(e) <> 'string');

DO $$
DECLARE invalid_tags int; sample text;
BEGIN
  SELECT count(*), string_agg("id", ', ') FILTER (WHERE rn <= 20) INTO invalid_tags, sample
  FROM (SELECT "id", row_number() OVER (ORDER BY "id") AS rn FROM "sales_leads"
        WHERE "tags" IS NOT NULL
          AND NOT (jsonb_typeof("tags") = 'array'
                   AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("tags") e WHERE jsonb_typeof(e) <> 'string'))) x;
  IF invalid_tags > 0 THEN
    RAISE WARNING 'WP-05 tags report: % lead(s) have legacy tags that are not a JSON array of strings; kept unchanged in "tags", tags_next left empty. First ids: %', invalid_tags, sample;
  END IF;
END $$;

-- 2b. dueAt from followupDate ("YYYY-MM-DD") + optional followupTime ("HH:MM"
--     or "HH:MM:SS"), read as Asia/Kolkata local time; a missing time is
--     midnight local. Values that are not a real date/time are left NULL and
--     reported; followupDate/followupTime are never changed.
DO $$
DECLARE r record; invalid_count int := 0; sample text := '';
BEGIN
  FOR r IN SELECT "id", "followupDate", "followupTime" FROM "sales_followups" LOOP
    BEGIN
      IF r."followupDate" !~ '^\d{4}-\d{2}-\d{2}$'
         OR (r."followupTime" IS NOT NULL AND r."followupTime" !~ '^\d{2}:\d{2}(:\d{2})?$') THEN
        RAISE EXCEPTION 'unparseable';
      END IF;
      UPDATE "sales_followups"
      SET "dueAt" = ((r."followupDate" || ' ' || coalesce(r."followupTime", '00:00'))::timestamp AT TIME ZONE 'Asia/Kolkata')
      WHERE "id" = r."id";
    EXCEPTION WHEN others THEN
      invalid_count := invalid_count + 1;
      IF invalid_count <= 20 THEN sample := sample || CASE WHEN sample = '' THEN '' ELSE ', ' END || r."id"; END IF;
    END;
  END LOOP;
  IF invalid_count > 0 THEN
    RAISE WARNING 'WP-05 follow-up report: % follow-up(s) have a date/time that is not valid; dueAt left NULL, original strings kept. First ids: %', invalid_count, sample;
  END IF;
END $$;

-- ── 3. Constraints Prisma cannot express ────────────────────────────────────

-- Source vocabularies (standalone CRM migrations 20260714090000, 20260715140000,
-- 20260919131447).
ALTER TABLE "sales_leads"
  ADD CONSTRAINT "sales_leads_leadStage_check" CHECK ("leadStage" IN ('Created', 'Cold', 'Level 0', 'Level 0(A)',
    'Level 1', 'Level 1(A)', 'Level 2', 'Level 3', 'Level 3(A)', 'Level 4', 'Level 4(A)', 'Level 4(B)', 'Level 5',
    'Level 6', 'Closed', 'Invalid', 'Hold')),
  ADD CONSTRAINT "sales_leads_priority_check" CHECK ("priority" IN ('High', 'Medium', 'Low')),
  ADD CONSTRAINT "sales_leads_score_check" CHECK ("score" IS NULL OR "score" BETWEEN 0 AND 100),
  ADD CONSTRAINT "sales_leads_age_check" CHECK ("age" IS NULL OR "age" BETWEEN 0 AND 150),
  ADD CONSTRAINT "sales_leads_entryType_check" CHECK ("entryType" IN ('STANDARD', 'LINKEDIN')),
  -- Source owner is required and the FK is RESTRICT.
  ADD CONSTRAINT "sales_leads_owner_identity_check" CHECK ("ownerId" IS NOT NULL OR "legacyOwnerId" IS NOT NULL);
-- No creator identity CHECK on sales_leads: existing Apex leads predate
-- creator tracking and must not be rejected or given a guessed creator.

ALTER TABLE "sales_lead_activities"
  ADD CONSTRAINT "sales_lead_activities_creator_identity_check" CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL);

ALTER TABLE "sales_followups"
  ADD CONSTRAINT "sales_followups_status_check" CHECK ("status" IN ('Pending', 'Completed')),
  ADD CONSTRAINT "sales_followups_creator_identity_check" CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL);

ALTER TABLE "sales_crm_lead_phones"
  ADD CONSTRAINT "sales_crm_lead_phones_type_check" CHECK ("type" IN ('PRIMARY', 'ALTERNATE'));

ALTER TABLE "sales_crm_lead_notes"
  ADD CONSTRAINT "sales_crm_lead_notes_creator_identity_check" CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL);

-- Grant user FK is CASCADE (source), grantor FK RESTRICT: both identities required in the source.
ALTER TABLE "sales_crm_lead_access_grants"
  ADD CONSTRAINT "sales_crm_lead_access_grants_user_identity_check" CHECK ("userId" IS NOT NULL OR "legacyUserId" IS NOT NULL),
  ADD CONSTRAINT "sales_crm_lead_access_grants_grantor_identity_check" CHECK ("grantedById" IS NOT NULL OR "legacyGrantedById" IS NOT NULL);

ALTER TABLE "sales_crm_ownership_transfer_requests"
  ADD CONSTRAINT "sales_crm_ownership_transfer_requests_requester_identity_check" CHECK ("requestedById" IS NOT NULL OR "legacyRequestedById" IS NOT NULL),
  ADD CONSTRAINT "sales_crm_ownership_transfer_requests_from_owner_identity_check" CHECK ("fromOwnerId" IS NOT NULL OR "legacyFromOwnerId" IS NOT NULL),
  ADD CONSTRAINT "sales_crm_ownership_transfer_requests_to_owner_identity_check" CHECK ("toOwnerId" IS NOT NULL OR "legacyToOwnerId" IS NOT NULL);

ALTER TABLE "sales_crm_ownership_transfer_approvals"
  ADD CONSTRAINT "sales_crm_ownership_transfer_approvals_approver_identity_check" CHECK ("approverId" IS NOT NULL OR "legacyApproverId" IS NOT NULL);

ALTER TABLE "sales_crm_lead_ownership_histories"
  ADD CONSTRAINT "sales_crm_lead_ownership_histories_previous_owner_identity_check" CHECK ("previousOwnerId" IS NOT NULL OR "legacyPreviousOwnerId" IS NOT NULL),
  ADD CONSTRAINT "sales_crm_lead_ownership_histories_new_owner_identity_check" CHECK ("newOwnerId" IS NOT NULL OR "legacyNewOwnerId" IS NOT NULL),
  ADD CONSTRAINT "sales_crm_lead_ownership_histories_changed_by_identity_check" CHECK ("changedById" IS NOT NULL OR "legacyChangedById" IS NOT NULL);

-- Lead email is NOT unique in the source: duplicates are flagged in
-- sales_crm_duplicate_candidates, never rejected. Case-insensitive lookup only.
CREATE INDEX "sales_leads_email_lower_idx" ON "sales_leads" (lower("email"));
