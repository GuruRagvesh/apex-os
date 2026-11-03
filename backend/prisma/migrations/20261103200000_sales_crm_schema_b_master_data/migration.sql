-- CreateEnum
CREATE TYPE "SalesCrmTrainerAvailability" AS ENUM ('AVAILABLE', 'ASSIGNED_BUSY', 'ON_LEAVE');

-- CreateTable
CREATE TABLE "sales_crm_clients" (
    "id" TEXT NOT NULL,
    "companyName" VARCHAR(250) NOT NULL,
    "normalizedCompanyName" VARCHAR(250) NOT NULL,
    "industry" VARCHAR(150),
    "city" VARCHAR(150),
    "country" VARCHAR(100),
    "gst" TEXT,
    "status" VARCHAR(30) NOT NULL DEFAULT 'Active',
    "clientCode" VARCHAR(30),
    "classification" VARCHAR(50),
    "paymentTerms" VARCHAR(100),
    "website" VARCHAR(500),
    "operatingLocations" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "empanelledAt" DATE,
    "logisticsValue" DECIMAL(15,2),
    "data" JSONB NOT NULL DEFAULT '{}',
    "ownerId" TEXT,
    "legacyOwnerId" TEXT,
    "archivedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_contacts" (
    "id" TEXT NOT NULL,
    "clientId" TEXT,
    "firstName" VARCHAR(100) NOT NULL,
    "lastName" VARCHAR(100) NOT NULL,
    "email" TEXT,
    "phone" VARCHAR(50),
    "normalizedPhone" VARCHAR(30),
    "contactType" VARCHAR(30) NOT NULL DEFAULT 'Normal',
    "designation" VARCHAR(150),
    "department" VARCHAR(150),
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "isDecisionMaker" BOOLEAN NOT NULL DEFAULT false,
    "data" JSONB NOT NULL DEFAULT '{}',
    "archivedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_trainers" (
    "id" TEXT NOT NULL,
    "firstName" VARCHAR(100) NOT NULL,
    "lastName" VARCHAR(100) NOT NULL,
    "email" TEXT NOT NULL,
    "phone" VARCHAR(50),
    "normalizedPhone" VARCHAR(30),
    "status" VARCHAR(30) NOT NULL DEFAULT 'Active',
    "trainerCode" VARCHAR(30),
    "availability" "SalesCrmTrainerAvailability" NOT NULL DEFAULT 'AVAILABLE',
    "location" VARCHAR(150),
    "technologies" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "trainingTopics" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "certifications" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "education" VARCHAR(500),
    "experienceYears" INTEGER,
    "trainingExperienceYears" INTEGER,
    "dailyRate" DECIMAL(15,2),
    "deliveryModes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "preferredLocations" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "availableFrom" DATE,
    "previousClients" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "data" JSONB NOT NULL DEFAULT '{}',
    "ownerId" TEXT,
    "legacyOwnerId" TEXT,
    "archivedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_trainers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_client_trainers" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "trainerId" TEXT NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
    "empanelledAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_client_trainers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_client_activities" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "activityType" VARCHAR(100) NOT NULL,
    "comment" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdById" TEXT,
    "legacyCreatedById" TEXT,
    "occurredAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_client_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_client_followups" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "type" VARCHAR(100) NOT NULL,
    "nextAction" VARCHAR(500) NOT NULL,
    "comment" TEXT,
    "dueAt" TIMESTAMPTZ NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'Pending',
    "completedAt" TIMESTAMPTZ,
    "createdById" TEXT,
    "legacyCreatedById" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_client_followups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_client_notes" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "category" VARCHAR(100),
    "isPinned" BOOLEAN NOT NULL DEFAULT false,
    "visibility" VARCHAR(30) NOT NULL DEFAULT 'OWNER',
    "createdById" TEXT,
    "legacyCreatedById" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_client_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_trainer_activities" (
    "id" TEXT NOT NULL,
    "trainerId" TEXT NOT NULL,
    "activityType" VARCHAR(100) NOT NULL,
    "comment" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdById" TEXT,
    "legacyCreatedById" TEXT,
    "occurredAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_trainer_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_trainer_feedbacks" (
    "id" TEXT NOT NULL,
    "trainerId" TEXT NOT NULL,
    "requirementId" TEXT,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "createdById" TEXT,
    "legacyCreatedById" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_trainer_feedbacks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_vendors" (
    "id" TEXT NOT NULL,
    "companyName" VARCHAR(250) NOT NULL,
    "normalizedCompanyName" VARCHAR(250) NOT NULL,
    "email" TEXT NOT NULL,
    "phone" VARCHAR(50),
    "normalizedPhone" VARCHAR(30),
    "gst" TEXT,
    "status" VARCHAR(30) NOT NULL DEFAULT 'Active',
    "data" JSONB NOT NULL DEFAULT '{}',
    "ownerId" TEXT,
    "legacyOwnerId" TEXT,
    "archivedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_vendors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_service_lines" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" VARCHAR(150),
    "serviceType" VARCHAR(150),
    "status" VARCHAR(30) NOT NULL DEFAULT 'Active',
    "data" JSONB NOT NULL DEFAULT '{}',
    "ownerId" TEXT,
    "legacyOwnerId" TEXT,
    "archivedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_service_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_lead_master_records" (
    "id" TEXT NOT NULL,
    "companyName" VARCHAR(250) NOT NULL,
    "normalizedCompanyName" VARCHAR(250) NOT NULL,
    "serviceInterest" VARCHAR(250) NOT NULL DEFAULT '',
    "pipelineStage" VARCHAR(100),
    "convertedRequirementId" VARCHAR(100),
    "status" VARCHAR(30) NOT NULL DEFAULT 'Active',
    "data" JSONB NOT NULL DEFAULT '{}',
    "ownerId" TEXT,
    "legacyOwnerId" TEXT,
    "archivedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "legacyId" TEXT,
    "migrationBatchId" TEXT,

    CONSTRAINT "sales_crm_lead_master_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_clients_normalizedCompanyName_key" ON "sales_crm_clients"("normalizedCompanyName");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_clients_clientCode_key" ON "sales_crm_clients"("clientCode");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_clients_legacyId_key" ON "sales_crm_clients"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_clients_archivedAt_idx" ON "sales_crm_clients"("archivedAt");

-- CreateIndex
CREATE INDEX "sales_crm_clients_ownerId_idx" ON "sales_crm_clients"("ownerId");

-- CreateIndex
CREATE INDEX "sales_crm_clients_migrationBatchId_idx" ON "sales_crm_clients"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_contacts_normalizedPhone_key" ON "sales_crm_contacts"("normalizedPhone");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_contacts_legacyId_key" ON "sales_crm_contacts"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_contacts_clientId_idx" ON "sales_crm_contacts"("clientId");

-- CreateIndex
CREATE INDEX "sales_crm_contacts_archivedAt_idx" ON "sales_crm_contacts"("archivedAt");

-- CreateIndex
CREATE INDEX "sales_crm_contacts_migrationBatchId_idx" ON "sales_crm_contacts"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_trainers_normalizedPhone_key" ON "sales_crm_trainers"("normalizedPhone");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_trainers_trainerCode_key" ON "sales_crm_trainers"("trainerCode");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_trainers_legacyId_key" ON "sales_crm_trainers"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_trainers_ownerId_idx" ON "sales_crm_trainers"("ownerId");

-- CreateIndex
CREATE INDEX "sales_crm_trainers_archivedAt_idx" ON "sales_crm_trainers"("archivedAt");

-- CreateIndex
CREATE INDEX "sales_crm_trainers_migrationBatchId_idx" ON "sales_crm_trainers"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_client_trainers_legacyId_key" ON "sales_crm_client_trainers"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_client_trainers_trainerId_status_idx" ON "sales_crm_client_trainers"("trainerId", "status");

-- CreateIndex
CREATE INDEX "sales_crm_client_trainers_migrationBatchId_idx" ON "sales_crm_client_trainers"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_client_trainers_clientId_trainerId_key" ON "sales_crm_client_trainers"("clientId", "trainerId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_client_activities_legacyId_key" ON "sales_crm_client_activities"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_client_activities_clientId_occurredAt_idx" ON "sales_crm_client_activities"("clientId", "occurredAt");

-- CreateIndex
CREATE INDEX "sales_crm_client_activities_migrationBatchId_idx" ON "sales_crm_client_activities"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_client_followups_legacyId_key" ON "sales_crm_client_followups"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_client_followups_clientId_dueAt_idx" ON "sales_crm_client_followups"("clientId", "dueAt");

-- CreateIndex
CREATE INDEX "sales_crm_client_followups_status_dueAt_idx" ON "sales_crm_client_followups"("status", "dueAt");

-- CreateIndex
CREATE INDEX "sales_crm_client_followups_migrationBatchId_idx" ON "sales_crm_client_followups"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_client_notes_legacyId_key" ON "sales_crm_client_notes"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_client_notes_clientId_createdAt_idx" ON "sales_crm_client_notes"("clientId", "createdAt");

-- CreateIndex
CREATE INDEX "sales_crm_client_notes_migrationBatchId_idx" ON "sales_crm_client_notes"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_trainer_activities_legacyId_key" ON "sales_crm_trainer_activities"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_trainer_activities_trainerId_occurredAt_idx" ON "sales_crm_trainer_activities"("trainerId", "occurredAt");

-- CreateIndex
CREATE INDEX "sales_crm_trainer_activities_migrationBatchId_idx" ON "sales_crm_trainer_activities"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_trainer_feedbacks_legacyId_key" ON "sales_crm_trainer_feedbacks"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_trainer_feedbacks_trainerId_createdAt_idx" ON "sales_crm_trainer_feedbacks"("trainerId", "createdAt");

-- CreateIndex
CREATE INDEX "sales_crm_trainer_feedbacks_requirementId_idx" ON "sales_crm_trainer_feedbacks"("requirementId");

-- CreateIndex
CREATE INDEX "sales_crm_trainer_feedbacks_migrationBatchId_idx" ON "sales_crm_trainer_feedbacks"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_vendors_normalizedCompanyName_key" ON "sales_crm_vendors"("normalizedCompanyName");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_vendors_normalizedPhone_key" ON "sales_crm_vendors"("normalizedPhone");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_vendors_legacyId_key" ON "sales_crm_vendors"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_vendors_ownerId_idx" ON "sales_crm_vendors"("ownerId");

-- CreateIndex
CREATE INDEX "sales_crm_vendors_archivedAt_idx" ON "sales_crm_vendors"("archivedAt");

-- CreateIndex
CREATE INDEX "sales_crm_vendors_migrationBatchId_idx" ON "sales_crm_vendors"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_service_lines_legacyId_key" ON "sales_crm_service_lines"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_service_lines_ownerId_idx" ON "sales_crm_service_lines"("ownerId");

-- CreateIndex
CREATE INDEX "sales_crm_service_lines_archivedAt_idx" ON "sales_crm_service_lines"("archivedAt");

-- CreateIndex
CREATE INDEX "sales_crm_service_lines_migrationBatchId_idx" ON "sales_crm_service_lines"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_lead_master_records_legacyId_key" ON "sales_crm_lead_master_records"("legacyId");

-- CreateIndex
CREATE INDEX "sales_crm_lead_master_records_ownerId_idx" ON "sales_crm_lead_master_records"("ownerId");

-- CreateIndex
CREATE INDEX "sales_crm_lead_master_records_archivedAt_idx" ON "sales_crm_lead_master_records"("archivedAt");

-- CreateIndex
CREATE INDEX "sales_crm_lead_master_records_migrationBatchId_idx" ON "sales_crm_lead_master_records"("migrationBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_lead_master_records_normalizedCompanyName_service_key" ON "sales_crm_lead_master_records"("normalizedCompanyName", "serviceInterest");

-- AddForeignKey
ALTER TABLE "sales_crm_clients" ADD CONSTRAINT "sales_crm_clients_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_clients" ADD CONSTRAINT "sales_crm_clients_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_contacts" ADD CONSTRAINT "sales_crm_contacts_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "sales_crm_clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_contacts" ADD CONSTRAINT "sales_crm_contacts_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_trainers" ADD CONSTRAINT "sales_crm_trainers_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_trainers" ADD CONSTRAINT "sales_crm_trainers_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_client_trainers" ADD CONSTRAINT "sales_crm_client_trainers_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "sales_crm_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_client_trainers" ADD CONSTRAINT "sales_crm_client_trainers_trainerId_fkey" FOREIGN KEY ("trainerId") REFERENCES "sales_crm_trainers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_client_trainers" ADD CONSTRAINT "sales_crm_client_trainers_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_client_activities" ADD CONSTRAINT "sales_crm_client_activities_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "sales_crm_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_client_activities" ADD CONSTRAINT "sales_crm_client_activities_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_client_activities" ADD CONSTRAINT "sales_crm_client_activities_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_client_followups" ADD CONSTRAINT "sales_crm_client_followups_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "sales_crm_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_client_followups" ADD CONSTRAINT "sales_crm_client_followups_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_client_followups" ADD CONSTRAINT "sales_crm_client_followups_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_client_notes" ADD CONSTRAINT "sales_crm_client_notes_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "sales_crm_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_client_notes" ADD CONSTRAINT "sales_crm_client_notes_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_client_notes" ADD CONSTRAINT "sales_crm_client_notes_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_trainer_activities" ADD CONSTRAINT "sales_crm_trainer_activities_trainerId_fkey" FOREIGN KEY ("trainerId") REFERENCES "sales_crm_trainers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_trainer_activities" ADD CONSTRAINT "sales_crm_trainer_activities_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_trainer_activities" ADD CONSTRAINT "sales_crm_trainer_activities_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_trainer_feedbacks" ADD CONSTRAINT "sales_crm_trainer_feedbacks_trainerId_fkey" FOREIGN KEY ("trainerId") REFERENCES "sales_crm_trainers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_trainer_feedbacks" ADD CONSTRAINT "sales_crm_trainer_feedbacks_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "sales_requirements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_trainer_feedbacks" ADD CONSTRAINT "sales_crm_trainer_feedbacks_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_trainer_feedbacks" ADD CONSTRAINT "sales_crm_trainer_feedbacks_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_vendors" ADD CONSTRAINT "sales_crm_vendors_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_vendors" ADD CONSTRAINT "sales_crm_vendors_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_service_lines" ADD CONSTRAINT "sales_crm_service_lines_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_service_lines" ADD CONSTRAINT "sales_crm_service_lines_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_master_records" ADD CONSTRAINT "sales_crm_lead_master_records_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_lead_master_records" ADD CONSTRAINT "sales_crm_lead_master_records_migrationBatchId_fkey" FOREIGN KEY ("migrationBatchId") REFERENCES "sales_crm_migration_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Source-compatible case-insensitive uniqueness. Prisma cannot represent
-- functional indexes, so these are deliberately owned by this migration.
CREATE UNIQUE INDEX "sales_crm_clients_gst_lower_key"
  ON "sales_crm_clients" (lower("gst")) WHERE "gst" IS NOT NULL;
CREATE UNIQUE INDEX "sales_crm_contacts_email_lower_key"
  ON "sales_crm_contacts" (lower("email")) WHERE "email" IS NOT NULL;
CREATE UNIQUE INDEX "sales_crm_trainers_email_lower_key"
  ON "sales_crm_trainers" (lower("email"));
CREATE UNIQUE INDEX "sales_crm_vendors_email_lower_key"
  ON "sales_crm_vendors" (lower("email"));
CREATE UNIQUE INDEX "sales_crm_vendors_gst_lower_key"
  ON "sales_crm_vendors" (lower("gst")) WHERE "gst" IS NOT NULL;
CREATE UNIQUE INDEX "sales_crm_service_lines_name_lower_key"
  ON "sales_crm_service_lines" (lower("name"));

-- Historical owner/creator evidence must never be silently lost. New service
-- writes will require the Apex FK; migrated rows may retain the legacy ID.
ALTER TABLE "sales_crm_clients"
  ADD CONSTRAINT "sales_crm_clients_owner_identity_check"
    CHECK ("ownerId" IS NOT NULL OR "legacyOwnerId" IS NOT NULL);
ALTER TABLE "sales_crm_trainers"
  ADD CONSTRAINT "sales_crm_trainers_owner_identity_check"
    CHECK ("ownerId" IS NOT NULL OR "legacyOwnerId" IS NOT NULL),
  ADD CONSTRAINT "sales_crm_trainers_experienceYears_check"
    CHECK ("experienceYears" IS NULL OR "experienceYears" >= 0),
  ADD CONSTRAINT "sales_crm_trainers_trainingExperienceYears_check"
    CHECK ("trainingExperienceYears" IS NULL OR "trainingExperienceYears" >= 0),
  ADD CONSTRAINT "sales_crm_trainers_dailyRate_check"
    CHECK ("dailyRate" IS NULL OR "dailyRate" >= 0);
ALTER TABLE "sales_crm_vendors"
  ADD CONSTRAINT "sales_crm_vendors_owner_identity_check"
    CHECK ("ownerId" IS NOT NULL OR "legacyOwnerId" IS NOT NULL);
ALTER TABLE "sales_crm_service_lines"
  ADD CONSTRAINT "sales_crm_service_lines_owner_identity_check"
    CHECK ("ownerId" IS NOT NULL OR "legacyOwnerId" IS NOT NULL);
ALTER TABLE "sales_crm_lead_master_records"
  ADD CONSTRAINT "sales_crm_lead_master_records_owner_identity_check"
    CHECK ("ownerId" IS NOT NULL OR "legacyOwnerId" IS NOT NULL);

ALTER TABLE "sales_crm_client_activities"
  ADD CONSTRAINT "sales_crm_client_activities_creator_identity_check"
    CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL);
ALTER TABLE "sales_crm_client_followups"
  ADD CONSTRAINT "sales_crm_client_followups_creator_identity_check"
    CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL);
ALTER TABLE "sales_crm_client_notes"
  ADD CONSTRAINT "sales_crm_client_notes_creator_identity_check"
    CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL);
ALTER TABLE "sales_crm_trainer_activities"
  ADD CONSTRAINT "sales_crm_trainer_activities_creator_identity_check"
    CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL);
ALTER TABLE "sales_crm_trainer_feedbacks"
  ADD CONSTRAINT "sales_crm_trainer_feedbacks_creator_identity_check"
    CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL),
  ADD CONSTRAINT "sales_crm_trainer_feedbacks_rating_check"
    CHECK ("rating" BETWEEN 1 AND 5);
