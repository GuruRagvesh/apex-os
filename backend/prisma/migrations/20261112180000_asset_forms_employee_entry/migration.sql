-- Asset forms: the employee fills in every field (HR only picks the form and the
-- person). Adds the employee-entered details, the "issued by" admin, and the
-- HR-review markers for assets Apex showed as held by someone else.
--
-- Additive only: new nullable columns and a wider outcome CHECK. No row is
-- updated or deleted.

ALTER TABLE "asset_forms"
  ADD COLUMN "enteredName" TEXT,
  ADD COLUMN "enteredEmployeeCode" TEXT,
  ADD COLUMN "enteredDepartment" TEXT,
  ADD COLUMN "enteredDesignation" TEXT,
  ADD COLUMN "enteredManager" TEXT,
  ADD COLUMN "issuedById" TEXT,
  ADD COLUMN "issuedByName" TEXT,
  ADD COLUMN "issuedDate" DATE;

ALTER TABLE "asset_form_items"
  ADD COLUMN "heldByName" TEXT,
  ADD COLUMN "conflictAllocationId" TEXT;

ALTER TABLE "asset_form_items" DROP CONSTRAINT "asset_form_items_outcome_check";
ALTER TABLE "asset_form_items" ADD CONSTRAINT "asset_form_items_outcome_check"
  CHECK ("outcome" IS NULL OR "outcome" IN ('ASSIGNED', 'PENDING_REVIEW', 'REJECTED', 'RETURNED', 'SENT_TO_REPAIR', 'RELEASED', 'CANCELLED'));
