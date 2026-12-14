-- Assets: holder-linking backfill DRY RUN (STAGING, read only, counts only).
--
-- Run in the staging Render shell, for example:
--   psql "$DATABASE_URL" -f docs/hr-management/holder-link-dry-run.sql
-- Everything runs inside one READ ONLY transaction and is rolled back.
-- It prints counts only: no names, emails, IDs or amounts. Nothing is linked.
--
-- Open allocations with no userId, split by how the backfill would link them:
--   1 by employee ID   : allocation employeeId equals exactly one user's employeeId or id
--   2 by exact name    : no ID link, and the trimmed, case-insensitive name equals exactly one user's name
--   3 name fits several: the exact name equals two or more users' names (left for HR)
--   4 no match         : neither (left for HR)
-- Each allocation lands in exactly one bucket. System accounts are never candidates.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';

WITH cand AS (
  SELECT id, "employeeId", lower(btrim(name)) AS nm
  FROM users
  WHERE "isSystemAccount" = false
),
open_unlinked AS (
  SELECT a.id,
         nullif(btrim(a."employeeId"), '')     AS code,
         lower(btrim(a."employeeName"))       AS nm
  FROM asset_allocations a
  WHERE a.returned = false AND a."userId" IS NULL
),
scored AS (
  SELECT o.id,
         (SELECT count(*) FROM cand c WHERE o.code IS NOT NULL AND (c."employeeId" = o.code OR c.id = o.code)) AS id_hits,
         (SELECT count(*) FROM cand c WHERE o.nm <> '' AND c.nm = o.nm)                                       AS name_hits
  FROM open_unlinked o
)
SELECT
  (SELECT count(*) FROM asset_allocations WHERE returned = false)                          AS open_allocations,
  (SELECT count(*) FROM asset_allocations WHERE returned = false AND "userId" IS NOT NULL) AS already_linked,
  count(*)                                                                                 AS open_unlinked,
  count(*) FILTER (WHERE id_hits = 1)                                                      AS "1_by_employee_id",
  count(*) FILTER (WHERE id_hits <> 1 AND name_hits = 1)                                   AS "2_by_exact_name",
  count(*) FILTER (WHERE id_hits <> 1 AND name_hits > 1)                                   AS "3_name_fits_several",
  count(*) FILTER (WHERE id_hits <> 1 AND name_hits = 0)                                   AS "4_no_match",
  count(*) FILTER (WHERE id_hits > 1)                                                      AS id_fits_several_people
FROM scored;

ROLLBACK;
