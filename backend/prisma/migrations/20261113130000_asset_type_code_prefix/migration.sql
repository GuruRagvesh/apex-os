-- Automatic Asset IDs: each asset type keeps its Asset ID prefix (LAPTOP → L,
-- MONITOR → S, DESKTOP → CPU …). A new asset gets <prefix>-<highest number + 1>.
--
-- Adds one nullable column, then fills it for each type from the prefix most of
-- its existing Asset IDs already use (e.g. L-36 → L). Types with no assets, or
-- whose IDs follow no <letters>-<number> pattern, stay empty; HR sets them when
-- registering the first asset of that type. No other column or row changes.

ALTER TABLE "asset_types" ADD COLUMN "codePrefix" TEXT;

UPDATE "asset_types" AS t
SET "codePrefix" = p.prefix
FROM (
  SELECT DISTINCT ON (a."assetTypeId")
         a."assetTypeId" AS type_id,
         upper(substring(a."assetCode" FROM '^([A-Za-z]+)-[0-9]+$')) AS prefix
  FROM "company_assets" a
  WHERE a."assetTypeId" IS NOT NULL
    AND a."assetCode" ~ '^[A-Za-z]+-[0-9]+$'
  GROUP BY a."assetTypeId", upper(substring(a."assetCode" FROM '^([A-Za-z]+)-[0-9]+$'))
  ORDER BY a."assetTypeId", count(*) DESC
) AS p
WHERE t."id" = p.type_id;
