-- HR Management Assets: one additive migration (owner's overnight default, 5 Dec 2026).
-- Only ADD COLUMN (nullable, or NOT NULL with a default), CREATE TABLE and CREATE INDEX.
-- Nothing is dropped, renamed, narrowed or backfilled. Rollback: rollback.sql next to this file.

-- AlterTable
ALTER TABLE "asset_allocations" ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "closedById" TEXT,
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "userId" TEXT;

-- AlterTable
ALTER TABLE "asset_forms" ADD COLUMN     "batchId" TEXT,
ADD COLUMN     "signatureMethod" TEXT,
ADD COLUMN     "signedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "asset_repairs" ADD COLUMN     "problemCategory" TEXT,
ADD COLUMN     "reportedById" TEXT;

-- AlterTable
ALTER TABLE "asset_requests" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledById" TEXT,
ADD COLUMN     "handedOverAt" TIMESTAMP(3),
ADD COLUMN     "handedOverById" TEXT,
ADD COLUMN     "lostOn" DATE,
ADD COLUMN     "lostPlace" TEXT,
ADD COLUMN     "managerDecidedAt" TIMESTAMP(3),
ADD COLUMN     "managerDecision" TEXT,
ADD COLUMN     "managerId" TEXT,
ADD COLUMN     "managerNote" TEXT,
ADD COLUMN     "readyAt" TIMESTAMP(3),
ADD COLUMN     "readyById" TEXT,
ADD COLUMN     "transferToUserId" TEXT;

-- AlterTable
ALTER TABLE "asset_types" ADD COLUMN     "category" TEXT,
ADD COLUMN     "hasSpecs" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "company_assets" ADD COLUMN     "brand" TEXT,
ADD COLUMN     "condition" TEXT,
ADD COLUMN     "entityName" TEXT,
ADD COLUMN     "lastSeenNote" TEXT,
ADD COLUMN     "missingSince" DATE,
ADD COLUMN     "model" TEXT,
ADD COLUMN     "rentRenewsOn" DATE,
ADD COLUMN     "rentStartsOn" DATE,
ADD COLUMN     "retiredAt" TIMESTAMP(3),
ADD COLUMN     "retiredById" TEXT,
ADD COLUMN     "retiredReason" TEXT,
ADD COLUMN     "serialNumber" TEXT,
ADD COLUMN     "specs" JSONB,
ADD COLUMN     "warrantyEndsOn" DATE;

-- CreateTable
CREATE TABLE "asset_signatures" (
    "id" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "formId" TEXT,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "asset_signatures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_form_documents" (
    "id" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_form_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_request_attachments" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_request_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "asset_signatures_ownerUserId_idx" ON "asset_signatures"("ownerUserId");

-- CreateIndex
CREATE INDEX "asset_signatures_formId_idx" ON "asset_signatures"("formId");

-- CreateIndex
CREATE UNIQUE INDEX "asset_form_documents_formId_sha256_key" ON "asset_form_documents"("formId", "sha256");

-- CreateIndex
CREATE UNIQUE INDEX "asset_request_attachments_requestId_sha256_key" ON "asset_request_attachments"("requestId", "sha256");

-- CreateIndex
CREATE INDEX "asset_allocations_userId_idx" ON "asset_allocations"("userId");

-- CreateIndex
CREATE INDEX "asset_forms_batchId_idx" ON "asset_forms"("batchId");

-- CreateIndex
CREATE INDEX "asset_requests_managerId_idx" ON "asset_requests"("managerId");

-- AddForeignKey
ALTER TABLE "asset_signatures" ADD CONSTRAINT "asset_signatures_formId_fkey" FOREIGN KEY ("formId") REFERENCES "asset_forms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_form_documents" ADD CONSTRAINT "asset_form_documents_formId_fkey" FOREIGN KEY ("formId") REFERENCES "asset_forms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_request_attachments" ADD CONSTRAINT "asset_request_attachments_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "asset_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One live saved signature per admin; replacing one revokes the old row (history kept).
CREATE UNIQUE INDEX "asset_signatures_one_live_admin_saved" ON "asset_signatures"("ownerUserId") WHERE "kind" = 'ADMIN_SAVED' AND "revokedAt" IS NULL;

-- Signature kinds on the new table only.
ALTER TABLE "asset_signatures" ADD CONSTRAINT "asset_signatures_kind_check" CHECK ("kind" IN ('EMPLOYEE_FORM', 'ADMIN_SAVED'));
