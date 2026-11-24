-- Asset forms: an employee can list an asset that is not in Apex yet
-- ("My asset isn't in this list"). HR then links it to an existing asset,
-- registers it as a new asset, or rejects it.
--
-- Additive only: assetId and assetCode become nullable, four new columns, and
-- a CHECK that only an unregistered item may have no asset. No row is updated
-- or deleted; existing rows all have an asset and keep unregistered = false.

ALTER TABLE "asset_form_items"
  ALTER COLUMN "assetId" DROP NOT NULL,
  ALTER COLUMN "assetCode" DROP NOT NULL,
  ADD COLUMN "unregistered" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "enteredAssetCode" TEXT,
  ADD COLUMN "suggestedAssetId" TEXT,
  ADD COLUMN "suggestedAssetCode" TEXT;

ALTER TABLE "asset_form_items" ADD CONSTRAINT "asset_form_items_asset_or_unregistered_check"
  CHECK ("assetId" IS NOT NULL OR "unregistered" = true);
