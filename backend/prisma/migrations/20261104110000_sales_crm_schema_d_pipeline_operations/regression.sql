-- Regression and constraint tests for WP-06 / Schema D.
-- DISPOSABLE LOCAL OR INTEGRATION DATABASES ONLY. Runs in one transaction that
-- is always rolled back; it leaves no rows behind. Any failed assertion raises.
--   psql -v ON_ERROR_STOP=1 -f regression.sql   (with search_path on the test schema)
-- SQLSTATE: 23514 check, 23502 not null, 23505 unique, 23503 foreign key, 23001 restrict.

BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.expect_fail(sql text, state text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql; EXCEPTION WHEN others THEN
    IF SQLSTATE <> state THEN RAISE EXCEPTION 'expected % but got % (%) for: %', state, SQLSTATE, SQLERRM, sql; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'expected failure % but statement succeeded: %', state, sql;
END $$;

INSERT INTO "roles" ("id", "name", "level") VALUES ('rd_role', 'RD_ROLE', 4);
INSERT INTO "users" ("id", "email", "name", "password", "roleId", "updatedAt") VALUES
  ('rd_u1', 'rd1@example.test', 'RD1', 'x', 'rd_role', now()), ('rd_u2', 'rd2@example.test', 'RD2', 'x', 'rd_role', now()),
  ('rd_u3', 'rd3@example.test', 'RD3', 'x', 'rd_role', now()), ('rd_u4', 'rd4@example.test', 'RD4', 'x', 'rd_role', now()),
  ('rd_u5', 'rd5@example.test', 'RD5', 'x', 'rd_role', now()), ('rd_u6', 'rd6@example.test', 'RD6', 'x', 'rd_role', now());
INSERT INTO "sales_leads" ("id", "ownerId", "company", "poc", "email", "updatedAt") VALUES ('rd_l1', 'rd_u1', 'RD Co', 'P', 'p@rd.test', now());
INSERT INTO "sales_crm_clients" ("id", "companyName", "normalizedCompanyName", "updatedAt") VALUES ('rd_c1', 'RD Client', 'rd client', now());
INSERT INTO "sales_crm_contacts" ("id", "firstName", "lastName", "updatedAt") VALUES ('rd_p1', 'Poc', 'One', now());
INSERT INTO "sales_crm_trainers" ("id", "firstName", "lastName", "email", "updatedAt") VALUES
  ('rd_t1', 'T', 'One', 'rd.t1@example.test', now()), ('rd_t2', 'T', 'Two', 'rd.t2@example.test', now());
INSERT INTO "sales_crm_files" ("id", "storageKind", "storageKey", "fileName", "mimeType", "sizeBytes", "uploadedById") VALUES
  ('rd_f1', 'NONE', 'rd/f1', 'a.pdf', 'application/pdf', 1, 'rd_u1'),
  ('rd_f2', 'NONE', 'rd/f2', 'b.csv', 'text/csv', 1, 'rd_u1');

-- ── 1. Requirement: optional lead, defaults, vocabularies, ranges, relations ──
INSERT INTO "sales_requirements" ("id", "title", "priority", "status", "updatedAt") VALUES ('rd_r0', 'Direct pipeline', 'Medium', 'Requirement Received', now());
INSERT INTO "sales_requirements" ("id", "leadId", "clientId", "pocId", "title", "ownerId", "createdById", "transferredById", "sourcingConfirmedById", "sourcingLeadId", "updatedAt")
VALUES ('rd_r1', 'rd_l1', 'rd_c1', 'rd_p1', 'Linked', 'rd_u2', 'rd_u2', 'rd_u2', 'rd_u2', 'rd_u2', now());
DO $$
BEGIN
  IF (SELECT "status" FROM "sales_requirements" WHERE "id" = 'rd_r1') <> 'Requirement Received' THEN RAISE EXCEPTION 'status default'; END IF;
  IF (SELECT "sourcingState" FROM "sales_requirements" WHERE "id" = 'rd_r1') <> 'DRAFT_AWAITING_CONFIRMATION' THEN RAISE EXCEPTION 'sourcingState default'; END IF;
  IF (SELECT "origin"::text FROM "sales_requirements" WHERE "id" = 'rd_r1') <> 'LEGACY' THEN RAISE EXCEPTION 'origin default'; END IF;
END $$;
SELECT pg_temp.expect_fail($q$UPDATE "sales_requirements" SET "status" = 'Open' WHERE "id" = 'rd_r0'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_requirements" SET "priority" = 'Urgent' WHERE "id" = 'rd_r0'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_requirements" SET "batchSize" = 0 WHERE "id" = 'rd_r0'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_requirements" SET "numberOfBatches" = 0 WHERE "id" = 'rd_r0'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_requirements" SET "commercialValue" = -0.01 WHERE "id" = 'rd_r0'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_requirements" SET "requirementBudget" = -1 WHERE "id" = 'rd_r0'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_requirements" SET "trainerBudget" = -1 WHERE "id" = 'rd_r0'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_requirements" SET "costPerUnit" = -1 WHERE "id" = 'rd_r0'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_requirements" SET "trainingDuration" = -0.5 WHERE "id" = 'rd_r0'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_requirements" SET "trainingStartDate" = '2026-12-10', "trainingEndDate" = '2026-12-09' WHERE "id" = 'rd_r0'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_requirements" SET "origin" = 'UNKNOWN' WHERE "id" = 'rd_r0'$q$, '22P02');
UPDATE "sales_requirements" SET "batchSize" = 1, "numberOfBatches" = 1, "commercialValue" = 0, "requirementBudget" = 0, "trainerBudget" = 0, "costPerUnit" = 0,
  "trainingDuration" = 0, "trainingStartDate" = '2026-12-10', "trainingEndDate" = '2026-12-10', "code" = 'RD-1', "creationRequestId" = 'rd-cr-1',
  "transferIdempotencyKey" = 'rd-tk-1', "origin" = 'DIRECT_PIPELINE' WHERE "id" = 'rd_r0';
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_requirements" ("id", "title", "code", "updatedAt") VALUES ('rd_rx', 'x', 'RD-1', now())$q$, '23505');
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_requirements" ("id", "title", "creationRequestId", "updatedAt") VALUES ('rd_rx', 'x', 'rd-cr-1', now())$q$, '23505');
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_requirements" ("id", "title", "transferIdempotencyKey", "updatedAt") VALUES ('rd_rx', 'x', 'rd-tk-1', now())$q$, '23505');
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_requirements" ("id", "title", "clientId", "updatedAt") VALUES ('rd_rx', 'x', 'missing', now())$q$, '23503');

-- ── 2. Deal: vocabularies, amounts, value_next default ────────────────────
INSERT INTO "sales_deals" ("id", "leadId", "requirementId", "value", "updatedAt") VALUES ('rd_d1', 'rd_l1', 'rd_r1', 15.5, now());
DO $$
BEGIN
  IF (SELECT "status" FROM "sales_deals" WHERE "id" = 'rd_d1') <> 'Active' THEN RAISE EXCEPTION 'deal status default'; END IF;
  IF (SELECT "value_next" FROM "sales_deals" WHERE "id" = 'rd_d1') <> 0 THEN RAISE EXCEPTION 'value_next default (WP-14 resync covers rows written before the switch)'; END IF;
END $$;
SELECT pg_temp.expect_fail($q$UPDATE "sales_deals" SET "stage" = 'Open' WHERE "id" = 'rd_d1'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_deals" SET "paymentStatus" = 'Refunded' WHERE "id" = 'rd_d1'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_deals" SET "status" = 'Open' WHERE "id" = 'rd_d1'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_deals" SET "value" = -1 WHERE "id" = 'rd_d1'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_deals" SET "value_next" = -1 WHERE "id" = 'rd_d1'$q$, '23514');
UPDATE "sales_deals" SET "paymentStatus" = NULL, "stage" = 'Won', "wonById" = 'rd_u3', "wonAt" = now() WHERE "id" = 'rd_d1';
-- The WP-14 resync statement brings value_next in line with the Float value.
UPDATE "sales_deals" SET "value_next" = round("value"::numeric, 2) WHERE "value_next" IS DISTINCT FROM round("value"::numeric, 2) AND "id" = 'rd_d1';
DO $$ BEGIN IF (SELECT "value_next" FROM "sales_deals" WHERE "id" = 'rd_d1') <> 15.50 THEN RAISE EXCEPTION 'resync'; END IF; END $$;

-- ── 3. Requirement trainers ──────────────────────────────────────────────
INSERT INTO "sales_crm_requirement_trainers" ("id", "requirementId", "trainerId", "proposedRate", "approvedRate", "reviewedById", "updatedAt")
VALUES ('rd_rt1', 'rd_r1', 'rd_t1', 0, 1000, 'rd_u4', now());
DO $$ BEGIN IF (SELECT "status"::text FROM "sales_crm_requirement_trainers" WHERE "id" = 'rd_rt1') <> 'SELECTED' THEN RAISE EXCEPTION 'trainer status default'; END IF; END $$;
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_crm_requirement_trainers" ("id", "requirementId", "trainerId", "updatedAt") VALUES ('rd_rtx', 'rd_r1', 'rd_t1', now())$q$, '23505');
SELECT pg_temp.expect_fail($q$UPDATE "sales_crm_requirement_trainers" SET "proposedRate" = -1 WHERE "id" = 'rd_rt1'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_crm_requirement_trainers" SET "approvedRate" = -1 WHERE "id" = 'rd_rt1'$q$, '23514');
SELECT pg_temp.expect_fail($q$DELETE FROM "sales_crm_trainers" WHERE "id" = 'rd_t1'$q$, '23001');

-- ── 4. Activities and notes: required creator identity, RESTRICT ─────────
INSERT INTO "sales_crm_requirement_activities" ("id", "requirementId", "activityType", "comment", "createdById") VALUES ('rd_a1', 'rd_r1', 'Note', 'c', 'rd_u5');
INSERT INTO "sales_crm_requirement_activities" ("id", "requirementId", "activityType", "comment", "legacyCreatedById") VALUES ('rd_a2', 'rd_r1', 'Note', 'c', 'legacy-user');
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_crm_requirement_activities" ("id", "requirementId", "activityType", "comment") VALUES ('rd_ax', 'rd_r1', 'Note', 'c')$q$, '23514');
INSERT INTO "sales_crm_requirement_notes" ("id", "requirementId", "body", "createdById", "updatedAt") VALUES ('rd_n1', 'rd_r1', 'b', 'rd_u5', now());
INSERT INTO "sales_crm_requirement_notes" ("id", "requirementId", "body", "legacyCreatedById", "updatedAt") VALUES ('rd_n2', 'rd_r1', 'b', 'legacy-user', now());
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_crm_requirement_notes" ("id", "requirementId", "body", "updatedAt") VALUES ('rd_nx', 'rd_r1', 'b', now())$q$, '23514');
DO $$ BEGIN IF (SELECT "visibility" FROM "sales_crm_requirement_notes" WHERE "id" = 'rd_n1') <> 'OWNER' THEN RAISE EXCEPTION 'note visibility default'; END IF; END $$;
SELECT pg_temp.expect_fail($q$DELETE FROM "users" WHERE "id" = 'rd_u5'$q$, '23001');

-- ── 5. Trainer matches: uniqueness and ranges ─────────────────────────────
INSERT INTO "sales_crm_requirement_trainer_matches" ("id", "requirementId", "trainerId", "matchScore", "matchPercent", "matchedTechnologies", "missingTechnologies", "rank", "experienceYears")
VALUES ('rd_m1', 'rd_r1', 'rd_t2', 0, 100, ARRAY['aws'], ARRAY[]::text[], 1, 0);
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_crm_requirement_trainer_matches" ("id", "requirementId", "trainerId", "matchScore", "matchPercent", "matchedTechnologies", "missingTechnologies", "rank") VALUES ('rd_mx', 'rd_r1', 'rd_t2', 1, 1, '{}', '{}', 2)$q$, '23505');
SELECT pg_temp.expect_fail($q$UPDATE "sales_crm_requirement_trainer_matches" SET "matchPercent" = 101 WHERE "id" = 'rd_m1'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_crm_requirement_trainer_matches" SET "matchPercent" = -1 WHERE "id" = 'rd_m1'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_crm_requirement_trainer_matches" SET "rank" = 0 WHERE "id" = 'rd_m1'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_crm_requirement_trainer_matches" SET "matchScore" = -0.1 WHERE "id" = 'rd_m1'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_crm_requirement_trainer_matches" SET "experienceYears" = -1 WHERE "id" = 'rd_m1'$q$, '23514');

-- ── 6. Requirement ownership history ──────────────────────────────────────
INSERT INTO "sales_crm_requirement_ownership_histories" ("id", "requirementId", "previousOwnerId", "newOwnerId", "changedById") VALUES ('rd_h1', 'rd_r1', 'rd_u6', 'rd_u2', 'rd_u2');
INSERT INTO "sales_crm_requirement_ownership_histories" ("id", "requirementId", "legacyNewOwnerId", "legacyChangedById") VALUES ('rd_h2', 'rd_r1', 'legacy-a', 'legacy-b');
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_crm_requirement_ownership_histories" ("id", "requirementId", "changedById") VALUES ('rd_hx', 'rd_r1', 'rd_u2')$q$, '23514');
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_crm_requirement_ownership_histories" ("id", "requirementId", "newOwnerId") VALUES ('rd_hx', 'rd_r1', 'rd_u2')$q$, '23514');
-- The previous owner is optional and SET NULL: deleting that user keeps the history row.
DELETE FROM "users" WHERE "id" = 'rd_u6';
DO $$ BEGIN IF (SELECT "previousOwnerId" FROM "sales_crm_requirement_ownership_histories" WHERE "id" = 'rd_h1') IS NOT NULL THEN RAISE EXCEPTION 'previous owner not set null'; END IF; END $$;

-- ── 7. Documents: version uniqueness, version >= 1, file protection ───────
INSERT INTO "sales_crm_requirement_documents" ("id", "requirementId", "fileId", "category", "updatedAt") VALUES ('rd_rd1', 'rd_r1', 'rd_f1', 'SOW', now());
INSERT INTO "sales_crm_requirement_documents" ("id", "requirementId", "fileId", "category", "version", "updatedAt") VALUES ('rd_rd2', 'rd_r1', 'rd_f1', 'SOW', 2, now());
DO $$ BEGIN IF (SELECT "status"::text || ':' || "version" FROM "sales_crm_requirement_documents" WHERE "id" = 'rd_rd1') <> 'UPLOADED:1' THEN RAISE EXCEPTION 'document defaults'; END IF; END $$;
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_crm_requirement_documents" ("id", "requirementId", "fileId", "category", "version", "updatedAt") VALUES ('rd_rdx', 'rd_r1', 'rd_f1', 'SOW', 2, now())$q$, '23505');
SELECT pg_temp.expect_fail($q$UPDATE "sales_crm_requirement_documents" SET "version" = 0 WHERE "id" = 'rd_rd1'$q$, '23514');
INSERT INTO "sales_crm_trainer_documents" ("id", "trainerId", "fileId", "category", "updatedAt") VALUES ('rd_td1', 'rd_t2', 'rd_f1', 'CV', now());
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_crm_trainer_documents" ("id", "trainerId", "fileId", "category", "updatedAt") VALUES ('rd_tdx', 'rd_t2', 'rd_f1', 'CV', now())$q$, '23505');
SELECT pg_temp.expect_fail($q$UPDATE "sales_crm_trainer_documents" SET "version" = 0 WHERE "id" = 'rd_td1'$q$, '23514');
SELECT pg_temp.expect_fail($q$DELETE FROM "sales_crm_files" WHERE "id" = 'rd_f1'$q$, '23001');

-- ── 8. Import batches and rows ────────────────────────────────────────────
INSERT INTO "sales_crm_import_batches" ("id", "collection", "source", "dryRun", "fileId", "fileName", "rowsTotal", "rowsSucceeded", "rowsFailed", "status", "importedById")
VALUES ('rd_ib1', 'leads', 'LEAD_CSV', true, 'rd_f2', 'b.csv', 3, 0, 0, 'VALIDATED', 'rd_u3');
INSERT INTO "sales_crm_import_batches" ("id", "collection", "fileName", "rowsTotal", "rowsSucceeded", "rowsFailed", "status", "legacyImportedById")
VALUES ('rd_ib2', 'clients', 'c.csv', 3, 2, 1, 'PARTIAL', 'legacy-importer');
INSERT INTO "sales_crm_import_rows" ("id", "batchId", "rowNumber", "status", "raw") VALUES ('rd_ir1', 'rd_ib1', 2, 'CREATED', '{}'), ('rd_ir2', 'rd_ib1', 3, 'FAILED', '{}');
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_crm_import_rows" ("id", "batchId", "rowNumber", "status", "raw") VALUES ('rd_irx', 'rd_ib1', 2, 'CREATED', '{}')$q$, '23505');
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_crm_import_rows" ("id", "batchId", "rowNumber", "status", "raw") VALUES ('rd_irx', 'missing', 9, 'CREATED', '{}')$q$, '23503');
SELECT pg_temp.expect_fail($q$UPDATE "sales_crm_import_batches" SET "status" = 'Completed' WHERE "id" = 'rd_ib1'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_crm_import_batches" SET "source" = 'JSON' WHERE "id" = 'rd_ib1'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_crm_import_batches" SET "rowsFailed" = -1 WHERE "id" = 'rd_ib1'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_crm_import_batches" SET "status" = 'COMPLETED' WHERE "id" = 'rd_ib1'$q$, '23514');
SELECT pg_temp.expect_fail($q$UPDATE "sales_crm_import_batches" SET "rowsFailed" = 0 WHERE "id" = 'rd_ib2'$q$, '23514');
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_crm_import_batches" ("id", "collection", "fileName", "rowsTotal", "rowsSucceeded", "rowsFailed", "status") VALUES ('rd_ibx', 'x', 'x', 0, 0, 0, 'UPLOADED')$q$, '23514');
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_crm_import_batches" ("id", "collection", "fileId", "fileName", "rowsTotal", "rowsSucceeded", "rowsFailed", "status", "importedById") VALUES ('rd_ibx', 'x', 'rd_f2', 'x', 0, 0, 0, 'UPLOADED', 'rd_u3')$q$, '23505');
UPDATE "sales_crm_import_batches" SET "status" = 'APPLYING' WHERE "id" = 'rd_ib1';
UPDATE "sales_crm_import_batches" SET "status" = 'COMPLETED', "rowsSucceeded" = 2, "rowsFailed" = 1 WHERE "id" = 'rd_ib1';
SELECT pg_temp.expect_fail($q$DELETE FROM "users" WHERE "id" = 'rd_u3'$q$, '23001');
-- The import file is optional: deleting it keeps the batch and its file name.
DELETE FROM "sales_crm_files" WHERE "id" = 'rd_f2';
DO $$ BEGIN IF (SELECT "fileId" IS NULL AND "fileName" = 'b.csv' FROM "sales_crm_import_batches" WHERE "id" = 'rd_ib1') IS NOT TRUE THEN RAISE EXCEPTION 'import file not set null'; END IF; END $$;
DELETE FROM "sales_crm_import_batches" WHERE "id" = 'rd_ib1';
DO $$ BEGIN IF EXISTS (SELECT 1 FROM "sales_crm_import_rows" WHERE "batchId" = 'rd_ib1') THEN RAISE EXCEPTION 'import rows must cascade with their batch'; END IF; END $$;

-- ── 9. Export logs ────────────────────────────────────────────────────────
INSERT INTO "sales_crm_export_logs" ("id", "collection", "fileName", "filters", "rowCount", "createdById") VALUES ('rd_e1', 'leads', 'leads-2026-11-04.csv', '{"stage":"Cold"}', 0, 'rd_u4');
DO $$ BEGIN IF (SELECT "format" FROM "sales_crm_export_logs" WHERE "id" = 'rd_e1') <> 'csv' THEN RAISE EXCEPTION 'export format default'; END IF; END $$;
SELECT pg_temp.expect_fail($q$UPDATE "sales_crm_export_logs" SET "rowCount" = -1 WHERE "id" = 'rd_e1'$q$, '23514');
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_crm_export_logs" ("id", "collection", "rowCount") VALUES ('rd_ex', 'leads', 1)$q$, '23514');

-- ── 10. Notifications: required target, dedupe, history is never delivered ─
DO $$
DECLARE before_apex int;
BEGIN
  SELECT count(*) INTO before_apex FROM "notifications";
  INSERT INTO "sales_crm_notifications" ("id", "sourceEventId", "actorId", "targetUserId", "eventType", "entityType", "entityId", "leadId", "requirementId", "followupId", "title", "message", "readAt")
  VALUES ('rd_no1', 'evt-1', 'rd_u4', 'rd_u2', 'requirement.received', 'requirement', 'rd_r1', 'rd_l1', 'rd_r1', 'fu-missing', 'T', 'M', now()),
         ('rd_no2', NULL, NULL, 'rd_u2', 'x', 'lead', 'rd_l1', NULL, NULL, NULL, 'T', 'M', NULL),
         ('rd_no3', NULL, NULL, 'rd_u2', 'x', 'lead', 'rd_l1', NULL, NULL, NULL, 'T', 'M', NULL),
         ('rd_no4', 'evt-1', NULL, 'rd_u1', 'x', 'lead', 'rd_l1', NULL, NULL, NULL, 'T', 'M', NULL);
  IF (SELECT count(*) FROM "notifications") <> before_apex THEN RAISE EXCEPTION 'historical CRM notifications must not create Apex notifications'; END IF;
  IF (SELECT "readAt" IS NOT NULL FROM "sales_crm_notifications" WHERE "id" = 'rd_no1') IS NOT TRUE THEN RAISE EXCEPTION 'readAt must be preserved'; END IF;
END $$;
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_crm_notifications" ("id", "sourceEventId", "targetUserId", "eventType", "entityType", "entityId", "title", "message") VALUES ('rd_nox', 'evt-1', 'rd_u2', 'x', 'x', 'x', 'T', 'M')$q$, '23505');
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_crm_notifications" ("id", "eventType", "entityType", "entityId", "title", "message") VALUES ('rd_nox', 'x', 'x', 'x', 'T', 'M')$q$, '23502');
SELECT pg_temp.expect_fail($q$INSERT INTO "sales_crm_notifications" ("id", "targetUserId", "eventType", "entityType", "entityId", "title", "message") VALUES ('rd_nox', 'missing', 'x', 'x', 'x', 'T', 'M')$q$, '23503');

-- ── 11. Deletion behaviour of the shared parents ──────────────────────────
-- Actor (SET NULL) cleared; target (CASCADE) removes the person's inbox rows.
DELETE FROM "sales_crm_export_logs" WHERE "createdById" = 'rd_u4';
DELETE FROM "users" WHERE "id" = 'rd_u4';
DO $$ BEGIN IF (SELECT "actorId" FROM "sales_crm_notifications" WHERE "id" = 'rd_no1') IS NOT NULL THEN RAISE EXCEPTION 'notification actor not set null'; END IF;
  IF (SELECT "reviewedById" FROM "sales_crm_requirement_trainers" WHERE "id" = 'rd_rt1') IS NOT NULL THEN RAISE EXCEPTION 'trainer reviewer not set null'; END IF; END $$;
-- Requirement user links are SET NULL; children of other tables are untouched.
DELETE FROM "sales_crm_requirement_ownership_histories" WHERE "newOwnerId" = 'rd_u2' OR "changedById" = 'rd_u2';
DELETE FROM "users" WHERE "id" = 'rd_u2';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "sales_requirements" WHERE "id" = 'rd_r1' AND num_nonnulls("ownerId", "createdById", "transferredById", "sourcingConfirmedById", "sourcingLeadId") > 0) THEN
    RAISE EXCEPTION 'requirement user links not set null';
  END IF;
  IF EXISTS (SELECT 1 FROM "sales_crm_notifications" WHERE "targetUserId" = 'rd_u2') THEN RAISE EXCEPTION 'notifications of a deleted target must cascade'; END IF;
END $$;
-- Client and contact are SET NULL; the won-by user is SET NULL.
DELETE FROM "sales_crm_clients" WHERE "id" = 'rd_c1';
DELETE FROM "sales_crm_contacts" WHERE "id" = 'rd_p1';
DELETE FROM "users" WHERE "id" = 'rd_u3';
DO $$ BEGIN IF (SELECT "wonById" FROM "sales_deals" WHERE "id" = 'rd_d1') IS NOT NULL THEN RAISE EXCEPTION 'deal winner not set null'; END IF; END $$;
DO $$ BEGIN IF (SELECT "clientId" IS NULL AND "pocId" IS NULL FROM "sales_requirements" WHERE "id" = 'rd_r1') IS NOT TRUE THEN RAISE EXCEPTION 'client/contact not set null'; END IF; END $$;
-- A requirement delete cascades to all its children; a direct lead delete keeps the requirement.
DELETE FROM "sales_leads" WHERE "id" = 'rd_l1';
DO $$ BEGIN IF (SELECT "leadId" FROM "sales_requirements" WHERE "id" = 'rd_r1') IS NOT NULL THEN RAISE EXCEPTION 'lead delete must set requirement.leadId null'; END IF; END $$;
DELETE FROM "sales_requirements" WHERE "id" = 'rd_r1';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "sales_crm_requirement_trainers" WHERE "requirementId" = 'rd_r1')
     OR EXISTS (SELECT 1 FROM "sales_crm_requirement_activities" WHERE "requirementId" = 'rd_r1')
     OR EXISTS (SELECT 1 FROM "sales_crm_requirement_notes" WHERE "requirementId" = 'rd_r1')
     OR EXISTS (SELECT 1 FROM "sales_crm_requirement_trainer_matches" WHERE "requirementId" = 'rd_r1')
     OR EXISTS (SELECT 1 FROM "sales_crm_requirement_ownership_histories" WHERE "requirementId" = 'rd_r1')
     OR EXISTS (SELECT 1 FROM "sales_crm_requirement_documents" WHERE "requirementId" = 'rd_r1') THEN
    RAISE EXCEPTION 'requirement children must cascade';
  END IF;
END $$;
-- Trainer delete cascades its matches and documents.
DELETE FROM "sales_crm_trainers" WHERE "id" = 'rd_t2';
DO $$ BEGIN IF EXISTS (SELECT 1 FROM "sales_crm_trainer_documents" WHERE "trainerId" = 'rd_t2') THEN RAISE EXCEPTION 'trainer documents must cascade'; END IF; END $$;

-- ── 12. No identity CHECK on an optional or SET NULL user link ────────────
DO $$
DECLARE bad text;
BEGIN
  SELECT string_agg(c.conname, ', ') INTO bad
    FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
   WHERE t.relnamespace = current_schema()::regnamespace AND c.contype = 'c'
     AND ((t.relname IN ('sales_requirements', 'sales_deals', 'sales_crm_requirement_trainers', 'sales_crm_notifications') AND c.conname LIKE '%identity_check')
       OR (t.relname = 'sales_crm_requirement_ownership_histories' AND pg_get_constraintdef(c.oid) LIKE '%previousOwnerId%'));
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'identity CHECK on an optional/SET NULL link: %', bad; END IF;
END $$;

SELECT 'WP-06 regression: all passed';
ROLLBACK;
