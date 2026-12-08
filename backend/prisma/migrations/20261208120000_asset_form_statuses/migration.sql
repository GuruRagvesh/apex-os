-- Asset forms: two more statuses (Block 7 item 4 follow-up).
--   PRINTED               HR printed the form for a paper signature.
--   SIGNED_COPY_RECEIVED  A signed copy was uploaded; HR checks it and completes the form.
--
-- Additive only: both CHECK constraints are widened (every row valid before stays
-- valid). DROP CONSTRAINT IF EXISTS + ADD in one migration is the accepted widening
-- pattern. No column, table or row is added, changed or removed.
--
-- asset_forms_acknowledged_check must widen too: a printed form, or one with only a
-- signed copy, has no online acknowledgement (acknowledgedAt) yet.

ALTER TABLE "asset_forms" DROP CONSTRAINT IF EXISTS "asset_forms_status_check";
ALTER TABLE "asset_forms" ADD CONSTRAINT "asset_forms_status_check"
  CHECK ("status" IN ('SENT', 'PRINTED', 'SIGNED_COPY_RECEIVED', 'SUBMITTED', 'COMPLETED', 'CANCELLED'));

ALTER TABLE "asset_forms" DROP CONSTRAINT IF EXISTS "asset_forms_acknowledged_check";
ALTER TABLE "asset_forms" ADD CONSTRAINT "asset_forms_acknowledged_check"
  CHECK ("status" IN ('SENT', 'PRINTED', 'SIGNED_COPY_RECEIVED', 'CANCELLED') OR "acknowledgedAt" IS NOT NULL);
