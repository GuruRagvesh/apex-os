-- HR's own attendance sheet, imported from HR Management › Attendance.
--
-- Additive only. Nothing existing is changed or removed:
--   * a new row class KEPT: a sheet row that is stored and shown but never
--     applied (a code with no Apex status, a weekly off, a totals row, a note);
--   * the original cells of every sheet row (sourceCells), so columns Apex has
--     no field for are kept;
--   * the sheet setup on the batch, and a count of kept rows.
--
-- Maker / checker: an Admin or Super Admin imports HR's sheet in one step
-- (owner decision, 9 Dec 2026), so the uploader may also be the approver ON A
-- SHEET BATCH ONLY. Batches in Apex's own template keep the two-person rule.

ALTER TYPE "AttendanceImportRowClass" ADD VALUE IF NOT EXISTS 'KEPT';

ALTER TABLE "attendance_import_rows" ADD COLUMN "sourceCells" JSONB;

ALTER TABLE "attendance_import_batches"
  ADD COLUMN "keptRows" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "sheetSetup" JSONB;

ALTER TABLE "attendance_import_batches"
  DROP CONSTRAINT IF EXISTS "attendance_import_batches_approver_differs_from_uploader";
ALTER TABLE "attendance_import_batches"
  ADD CONSTRAINT "attendance_import_batches_approver_differs_from_uploader"
  CHECK ("approvedById" IS NULL OR "approvedById" <> "uploadedById" OR "sheetSetup" IS NOT NULL);
