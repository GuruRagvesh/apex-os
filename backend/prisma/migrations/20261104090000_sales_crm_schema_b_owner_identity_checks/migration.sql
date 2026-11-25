-- WP-04 repair: owner identity checks on optional owners.
--
-- Schema B (20261103200000) required "ownerId IS NOT NULL OR legacyOwnerId IS
-- NOT NULL" on five master-data tables. In the standalone CRM the owner of
-- these records is optional (owner_id is nullable, ON DELETE SET NULL), so the
-- checks were wrong in two ways:
--   1. a legitimately ownerless source row could not be migrated, although
--      decision 19 says ownerless records migrate unchanged; and
--   2. deleting an Apex user who owns a record failed, because the declared
--      ON DELETE SET NULL produced a row the check rejected.
--
-- Only these five owner checks are removed. Every creator/actor identity check
-- stays: the source requires a creator on those rows, and their foreign keys
-- are RESTRICT, not SET NULL.

ALTER TABLE "sales_crm_clients" DROP CONSTRAINT "sales_crm_clients_owner_identity_check";
ALTER TABLE "sales_crm_trainers" DROP CONSTRAINT "sales_crm_trainers_owner_identity_check";
ALTER TABLE "sales_crm_vendors" DROP CONSTRAINT "sales_crm_vendors_owner_identity_check";
ALTER TABLE "sales_crm_service_lines" DROP CONSTRAINT "sales_crm_service_lines_owner_identity_check";
ALTER TABLE "sales_crm_lead_master_records" DROP CONSTRAINT "sales_crm_lead_master_records_owner_identity_check";
