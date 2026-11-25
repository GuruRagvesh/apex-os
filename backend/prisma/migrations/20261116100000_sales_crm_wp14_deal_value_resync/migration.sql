-- WP-14 / deals value switch, step 3a (docs/sales-crm-migration/phase-2/02-MODEL-BY-MODEL-DESIGN.md section 1b).
--
-- DATA ONLY: no table, column, index or constraint changes.
--
-- WP-06 added sales_deals.value_next (numeric(15,2)) and backfilled it from the Float value. Deals created or updated between
-- WP-06 and this release only wrote the Float, so their value_next is stale (0 for new rows). From this release the service
-- dual-writes both columns and READS value_next, so the two must agree before the switch. This statement is idempotent: a second
-- run changes no rows. WP-23 later drops value and renames value_next to value.
--
-- DEPLOYMENT: this migration must run BEFORE any code that reads value_next is deployed. Before it is executed in any shared
-- environment (staging or production) a verified database backup and a pre and post row-count report are required; it is
-- not to be applied to a shared database without that approval.
UPDATE "sales_deals"
SET "value_next" = round("value"::numeric, 2)
WHERE "value_next" IS DISTINCT FROM round("value"::numeric, 2);
