-- Regression test for the WP-04 owner identity repair.
-- DISPOSABLE LOCAL OR INTEGRATION DATABASES ONLY. Runs in one transaction that
-- is always rolled back; it leaves no rows behind. Any failed assertion raises.
--   psql -v ON_ERROR_STOP=1 -f regression.sql   (with search_path on the test schema)

BEGIN;

INSERT INTO "roles" ("id", "name", "level") VALUES ('rg_role', 'RG_ROLE', 4);
INSERT INTO "users" ("id", "email", "name", "password", "roleId", "updatedAt")
VALUES ('rg_owner', 'rg.owner@example.test', 'RG Owner', 'x', 'rg_role', now());

-- 1. Ownerless rows are accepted on all five tables (source owner_id is optional).
INSERT INTO "sales_crm_clients" ("id", "companyName", "normalizedCompanyName", "updatedAt") VALUES ('rg_c0', 'Ownerless Co', 'ownerless co', now());
INSERT INTO "sales_crm_trainers" ("id", "firstName", "lastName", "email", "updatedAt") VALUES ('rg_t0', 'No', 'Owner', 'rg.t0@example.test', now());
INSERT INTO "sales_crm_vendors" ("id", "companyName", "normalizedCompanyName", "email", "updatedAt") VALUES ('rg_v0', 'Ownerless Vendor', 'ownerless vendor', 'rg.v0@example.test', now());
INSERT INTO "sales_crm_service_lines" ("id", "name", "updatedAt") VALUES ('rg_s0', 'RG Ownerless Line', now());
INSERT INTO "sales_crm_lead_master_records" ("id", "companyName", "normalizedCompanyName", "updatedAt") VALUES ('rg_l0', 'Ownerless Lead Co', 'ownerless lead co', now());

-- 2. Rows owned by an Apex user, and rows keeping only legacy owner evidence.
INSERT INTO "sales_crm_clients" ("id", "companyName", "normalizedCompanyName", "ownerId", "updatedAt") VALUES ('rg_c1', 'Owned Co', 'owned co', 'rg_owner', now());
INSERT INTO "sales_crm_clients" ("id", "companyName", "normalizedCompanyName", "legacyOwnerId", "updatedAt") VALUES ('rg_c2', 'Legacy Co', 'legacy co', 'legacy-owner-uuid', now());
INSERT INTO "sales_crm_trainers" ("id", "firstName", "lastName", "email", "ownerId", "updatedAt") VALUES ('rg_t1', 'Owned', 'Trainer', 'rg.t1@example.test', 'rg_owner', now());
INSERT INTO "sales_crm_vendors" ("id", "companyName", "normalizedCompanyName", "email", "ownerId", "updatedAt") VALUES ('rg_v1', 'Owned Vendor', 'owned vendor', 'rg.v1@example.test', 'rg_owner', now());
INSERT INTO "sales_crm_service_lines" ("id", "name", "ownerId", "updatedAt") VALUES ('rg_s1', 'RG Owned Line', 'rg_owner', now());
INSERT INTO "sales_crm_lead_master_records" ("id", "companyName", "normalizedCompanyName", "ownerId", "updatedAt") VALUES ('rg_l1', 'Owned Lead Co', 'owned lead co', 'rg_owner', now());

-- 3. ON DELETE SET NULL now works: deleting the owner clears ownerId on all five tables.
DELETE FROM "users" WHERE "id" = 'rg_owner';
DO $$
BEGIN
  IF (SELECT "ownerId" FROM "sales_crm_clients" WHERE "id" = 'rg_c1') IS NOT NULL THEN RAISE EXCEPTION 'client owner not set null'; END IF;
  IF (SELECT "ownerId" FROM "sales_crm_trainers" WHERE "id" = 'rg_t1') IS NOT NULL THEN RAISE EXCEPTION 'trainer owner not set null'; END IF;
  IF (SELECT "ownerId" FROM "sales_crm_vendors" WHERE "id" = 'rg_v1') IS NOT NULL THEN RAISE EXCEPTION 'vendor owner not set null'; END IF;
  IF (SELECT "ownerId" FROM "sales_crm_service_lines" WHERE "id" = 'rg_s1') IS NOT NULL THEN RAISE EXCEPTION 'service line owner not set null'; END IF;
  IF (SELECT "ownerId" FROM "sales_crm_lead_master_records" WHERE "id" = 'rg_l1') IS NOT NULL THEN RAISE EXCEPTION 'lead master owner not set null'; END IF;
  IF (SELECT "legacyOwnerId" FROM "sales_crm_clients" WHERE "id" = 'rg_c2') <> 'legacy-owner-uuid' THEN RAISE EXCEPTION 'legacy owner evidence changed'; END IF;
END $$;

-- 4. The five owner checks are gone; every creator/actor identity check remains.
DO $$
DECLARE missing text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
             WHERE t.relnamespace = current_schema()::regnamespace AND c.conname LIKE '%\_owner\_identity\_check' ESCAPE '\'
               AND t.relname IN ('sales_crm_clients', 'sales_crm_trainers', 'sales_crm_vendors', 'sales_crm_service_lines', 'sales_crm_lead_master_records')) THEN
    RAISE EXCEPTION 'an owner identity check still exists';
  END IF;
  SELECT string_agg(n, ', ') INTO missing FROM unnest(ARRAY[
    'sales_crm_client_activities_creator_identity_check',
    'sales_crm_client_followups_creator_identity_check',
    'sales_crm_client_notes_creator_identity_check',
    'sales_crm_trainer_activities_creator_identity_check',
    'sales_crm_trainer_feedbacks_creator_identity_check']) n
  WHERE NOT EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
                    WHERE t.relnamespace = current_schema()::regnamespace AND c.conname = n);
  IF missing IS NOT NULL THEN RAISE EXCEPTION 'creator identity checks missing: %', missing; END IF;
END $$;

-- 5. A creator with neither an Apex user nor legacy evidence is still rejected.
DO $$
BEGIN
  BEGIN
    INSERT INTO "sales_crm_client_notes" ("id", "clientId", "body", "updatedAt") VALUES ('rg_n0', 'rg_c0', 'x', now());
    RAISE EXCEPTION 'creator identity check did not reject an anonymous note';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;

SELECT 'WP-04 owner identity repair regression: all passed';
ROLLBACK;
