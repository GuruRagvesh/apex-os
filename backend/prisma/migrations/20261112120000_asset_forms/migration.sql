-- Online asset forms: HR sends an ASSIGN or HANDOVER form (SINGLE or MULTIPLE
-- assets) to one employee, who confirms it with a required acknowledgement.
--
-- Additive only: two new tables. No existing row is read, updated or deleted.
-- Not declared in schema.prisma (Prisma cannot express them): the CHECK
-- constraints and the partial unique index "asset_form_items_one_open_per_asset".

CREATE TABLE "asset_forms" (
    "id" TEXT NOT NULL,
    "formCode" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SENT',
    "recipientId" TEXT NOT NULL,
    "recipientName" TEXT NOT NULL,
    "recipientEmployeeCode" TEXT,
    "recipientEmail" TEXT NOT NULL,
    "recipientDepartment" TEXT,
    "recipientDesignation" TEXT,
    "recipientManager" TEXT,
    "sentById" TEXT NOT NULL,
    "sentByName" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "emailSentAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "acknowledgementText" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "verifiedById" TEXT,
    "verifiedByName" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "adminRemark" TEXT,
    "cancelledById" TEXT,
    "cancelledByName" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_forms_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "asset_forms_purpose_check" CHECK ("purpose" IN ('ASSIGN', 'HANDOVER')),
    CONSTRAINT "asset_forms_scope_check" CHECK ("scope" IN ('SINGLE', 'MULTIPLE')),
    CONSTRAINT "asset_forms_status_check" CHECK ("status" IN ('SENT', 'SUBMITTED', 'COMPLETED', 'CANCELLED')),
    -- A submitted or completed form always carries the employee's acknowledgement.
    CONSTRAINT "asset_forms_acknowledged_check" CHECK ("status" IN ('SENT', 'CANCELLED') OR "acknowledgedAt" IS NOT NULL)
);

CREATE TABLE "asset_form_items" (
    "id" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "assetTypeName" TEXT,
    "assetCode" TEXT NOT NULL,
    "brandModel" TEXT NOT NULL,
    "specification" TEXT,
    "serialNumber" TEXT,
    "ownership" TEXT NOT NULL,
    "entityName" TEXT,
    "issueDate" DATE,
    "conditionAtIssue" TEXT,
    "chargerIncluded" BOOLEAN,
    "priorAssetStatus" TEXT NOT NULL,
    "allocationId" TEXT,
    "response" TEXT,
    "employeeCondition" TEXT,
    "employeeRemark" TEXT,
    "returnDate" DATE,
    "verifiedCondition" TEXT,
    "outcome" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_form_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "asset_form_items_response_check" CHECK ("response" IS NULL OR "response" IN ('RECEIVED', 'NOT_RECEIVED', 'HANDED_OVER')),
    CONSTRAINT "asset_form_items_outcome_check" CHECK ("outcome" IS NULL OR "outcome" IN ('ASSIGNED', 'RELEASED', 'RETURNED', 'SENT_TO_REPAIR', 'CANCELLED'))
);

CREATE UNIQUE INDEX "asset_forms_formCode_key" ON "asset_forms"("formCode");
CREATE INDEX "asset_forms_recipientId_status_idx" ON "asset_forms"("recipientId", "status");
CREATE INDEX "asset_forms_status_idx" ON "asset_forms"("status");
CREATE INDEX "asset_forms_sentAt_idx" ON "asset_forms"("sentAt");
CREATE INDEX "asset_form_items_assetId_idx" ON "asset_form_items"("assetId");
CREATE UNIQUE INDEX "asset_form_items_formId_position_key" ON "asset_form_items"("formId", "position");
-- An asset can sit on at most one open form at a time (the "Reserved" hold).
CREATE UNIQUE INDEX "asset_form_items_one_open_per_asset" ON "asset_form_items"("assetId") WHERE "active" = true;

ALTER TABLE "asset_form_items" ADD CONSTRAINT "asset_form_items_formId_fkey" FOREIGN KEY ("formId") REFERENCES "asset_forms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "asset_form_items" ADD CONSTRAINT "asset_form_items_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "company_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
