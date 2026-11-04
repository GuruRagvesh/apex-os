-- Regression test for the WP-03 audit user identity repair.
-- DISPOSABLE LOCAL OR INTEGRATION DATABASES ONLY. Runs in one transaction that
-- is always rolled back; it leaves no rows behind. Any failed assertion raises.
--   psql -v ON_ERROR_STOP=1 -f regression.sql   (with search_path on the test schema)

BEGIN;

INSERT INTO "roles" ("id", "name", "level") VALUES ('ra_role', 'RA_ROLE', 4);
INSERT INTO "users" ("id", "email", "name", "password", "roleId", "updatedAt") VALUES
  ('ra_operator', 'ra.operator@example.test', 'RA Operator', 'x', 'ra_role', now()),
  ('ra_actor', 'ra.actor@example.test', 'RA Actor', 'x', 'ra_role', now());
INSERT INTO "sales_crm_migration_batches" ("id", "mode", "status", "sourceSnapshotLabel", "sourceManifest", "operatorId")
VALUES ('ra_batch', 'APPLY', 'COMPLETED', 'regression', '{}'::jsonb, 'ra_operator');

-- 1. A source audit row without any user (a system event) is accepted.
INSERT INTO "sales_crm_legacy_audit_logs" ("id", "legacyId", "action", "collection", "createdAt", "migrationBatchId")
VALUES ('ra_a0', 'legacy-audit-0', 'SYSTEM_JOB', 'system', now(), 'ra_batch');

-- 2. Rows linked to an Apex user only, and rows keeping both identities.
INSERT INTO "sales_crm_legacy_audit_logs" ("id", "legacyId", "userId", "action", "collection", "createdAt", "migrationBatchId")
VALUES ('ra_a1', 'legacy-audit-1', 'ra_actor', 'UPDATE', 'leads', now(), 'ra_batch');
INSERT INTO "sales_crm_legacy_audit_logs" ("id", "legacyId", "userId", "legacyUserId", "action", "collection", "createdAt", "migrationBatchId")
VALUES ('ra_a2', 'legacy-audit-2', 'ra_actor', 'legacy-user-uuid', 'UPDATE', 'leads', now(), 'ra_batch');

-- 3. ON DELETE SET NULL now works: deleting the user clears userId and keeps the rows.
DELETE FROM "users" WHERE "id" = 'ra_actor';
DO $$
BEGIN
  IF (SELECT count(*) FROM "sales_crm_legacy_audit_logs" WHERE "id" IN ('ra_a0', 'ra_a1', 'ra_a2')) <> 3 THEN RAISE EXCEPTION 'audit rows lost'; END IF;
  IF EXISTS (SELECT 1 FROM "sales_crm_legacy_audit_logs" WHERE "id" IN ('ra_a1', 'ra_a2') AND "userId" IS NOT NULL) THEN RAISE EXCEPTION 'audit user not set null'; END IF;
  IF (SELECT "legacyUserId" FROM "sales_crm_legacy_audit_logs" WHERE "id" = 'ra_a2') <> 'legacy-user-uuid' THEN RAISE EXCEPTION 'legacy user evidence changed'; END IF;
END $$;

-- 4. The audit check is gone; the required-actor identity checks remain.
DO $$
DECLARE missing text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
             WHERE t.relnamespace = current_schema()::regnamespace AND c.conname = 'sales_crm_legacy_audit_logs_user_identity_check') THEN
    RAISE EXCEPTION 'the audit user identity check still exists';
  END IF;
  SELECT string_agg(n, ', ') INTO missing FROM unnest(ARRAY[
    'sales_crm_files_uploader_identity_check',
    'sales_crm_configurations_updater_identity_check',
    'sales_crm_company_profiles_updater_identity_check',
    'sales_crm_client_notes_creator_identity_check']) n
  WHERE NOT EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
                    WHERE t.relnamespace = current_schema()::regnamespace AND c.conname = n);
  IF missing IS NOT NULL THEN RAISE EXCEPTION 'required actor identity checks missing: %', missing; END IF;
END $$;

-- 5. The operator is still protected: a migration batch blocks deleting its operator.
DO $$
BEGIN
  BEGIN
    DELETE FROM "users" WHERE "id" = 'ra_operator';
    RAISE EXCEPTION 'operator delete was not restricted';
  EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN NULL;
  END;
END $$;

SELECT 'WP-03 audit user identity repair regression: all passed';
ROLLBACK;
