-- Rollback for 20261205133846_hr_assets_additive. NOT run automatically and NOT a
-- migration. Run by a person only, after taking a verified backup, and only if
-- the new columns and tables hold nothing that must be kept. It removes only what
-- the migration added. Then delete the row for this migration from
-- "_prisma_migrations" so Prisma does not think it is applied.
-- Preferred rollback instead: leave the schema in place (the old code ignores
-- these columns and tables) and roll back the application only.
BEGIN;
DROP TABLE IF EXISTS "asset_request_attachments";
DROP TABLE IF EXISTS "asset_form_documents";
DROP TABLE IF EXISTS "asset_signatures";
DROP INDEX IF EXISTS "asset_allocations_userId_idx";
DROP INDEX IF EXISTS "asset_forms_batchId_idx";
DROP INDEX IF EXISTS "asset_requests_managerId_idx";
ALTER TABLE "asset_types" DROP COLUMN IF EXISTS "category", DROP COLUMN IF EXISTS "hasSpecs";
ALTER TABLE "company_assets" DROP COLUMN IF EXISTS "brand", DROP COLUMN IF EXISTS "model", DROP COLUMN IF EXISTS "serialNumber", DROP COLUMN IF EXISTS "specs", DROP COLUMN IF EXISTS "warrantyEndsOn", DROP COLUMN IF EXISTS "rentStartsOn", DROP COLUMN IF EXISTS "rentRenewsOn", DROP COLUMN IF EXISTS "condition", DROP COLUMN IF EXISTS "missingSince", DROP COLUMN IF EXISTS "lastSeenNote", DROP COLUMN IF EXISTS "entityName", DROP COLUMN IF EXISTS "retiredAt", DROP COLUMN IF EXISTS "retiredById", DROP COLUMN IF EXISTS "retiredReason";
ALTER TABLE "asset_allocations" DROP COLUMN IF EXISTS "userId", DROP COLUMN IF EXISTS "createdById", DROP COLUMN IF EXISTS "closedById", DROP COLUMN IF EXISTS "closedAt";
ALTER TABLE "asset_repairs" DROP COLUMN IF EXISTS "problemCategory", DROP COLUMN IF EXISTS "reportedById";
ALTER TABLE "asset_requests" DROP COLUMN IF EXISTS "managerId", DROP COLUMN IF EXISTS "managerDecision", DROP COLUMN IF EXISTS "managerDecidedAt", DROP COLUMN IF EXISTS "managerNote", DROP COLUMN IF EXISTS "readyAt", DROP COLUMN IF EXISTS "readyById", DROP COLUMN IF EXISTS "handedOverAt", DROP COLUMN IF EXISTS "handedOverById", DROP COLUMN IF EXISTS "cancelledAt", DROP COLUMN IF EXISTS "cancelledById", DROP COLUMN IF EXISTS "cancelReason", DROP COLUMN IF EXISTS "transferToUserId", DROP COLUMN IF EXISTS "lostOn", DROP COLUMN IF EXISTS "lostPlace";
ALTER TABLE "asset_forms" DROP COLUMN IF EXISTS "batchId", DROP COLUMN IF EXISTS "signatureMethod", DROP COLUMN IF EXISTS "signedAt";
COMMIT;
