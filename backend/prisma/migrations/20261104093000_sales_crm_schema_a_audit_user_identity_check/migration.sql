-- WP-03 repair: user identity check on imported audit rows.
--
-- Schema A (20261103190000) required "userId IS NOT NULL OR legacyUserId IS
-- NOT NULL" on sales_crm_legacy_audit_logs. In the standalone CRM the audit
-- user is optional (audit_logs.user_id is nullable, ON DELETE SET NULL), and
-- the Apex foreign key is ON DELETE SET NULL too, so the check was wrong in
-- two ways:
--   1. a source audit row without a user (a system event) could not be
--      migrated; and
--   2. deleting an Apex user failed for any audit row linked to that user
--      without legacy evidence, because SET NULL produced a row the check
--      rejected.
--
-- Only this check is removed. The uploader, updater and creator identity
-- checks stay: the source requires those actors and their foreign keys are
-- RESTRICT, not SET NULL.

ALTER TABLE "sales_crm_legacy_audit_logs" DROP CONSTRAINT "sales_crm_legacy_audit_logs_user_identity_check";
