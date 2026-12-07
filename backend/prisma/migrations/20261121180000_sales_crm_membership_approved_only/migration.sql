-- Sales CRM membership: corrective step so the FINAL state has only explicitly approved ACTIVE members.
--
-- 20261121160000_sales_crm_membership (already applied on the local clone, so it is intentionally left byte-for-byte unchanged)
-- bootstrapped every active SUPER_ADMIN as a member. That is wider than the approved allowlist. This migration:
--   1. moves EVERY ACTIVE membership whose account email is not on the approved list (or whose account is a system account) to
--      REMOVED, whatever its original reason. The row and its history are kept: removedAt, removalReason and updatedAt are
--      set and one MEMBER_REMOVED access-audit row is written per change. Nothing is deleted;
--   2. makes sure the approved administrator guru.thanumoorthy@technoedgels.com has an ACTIVE membership, using exactly one matching
--      account. It FAILS the migration if that account is missing, matched more than once (case-insensitively), inactive, a
--      system account or not SUPER_ADMIN, so CRM administration can never be silently locked out;
--   3. asserts the final state and fails the migration if it is wrong.
-- Approved people who have no membership yet (including Mitali, who has no account) get no row here: they are added by the reviewed
-- reconciliation script through the audited service, never by SQL. Membership does not make anyone usable: entitlement still
-- requires an active global account, so approved-but-inactive people (Ajay, Gunjan) stay unusable until reactivated.
-- No users, roles, departments or passwords are changed, and nothing is emailed.
--
-- A brand-new database with no NON-SYSTEM user accounts yet (nothing to lock out) skips the administrator requirement only. Any database
-- that has real users must have exactly one valid administrator account or the migration fails. Fresh-environment setup is therefore:
-- migrate -> seed/onboard users -> run the membership reconciliation. Until reconciliation runs, Sales CRM stays fail-closed
-- (no ACTIVE member = no access) and scripts/sales-crm-membership-readiness.ts reports "no active CRM administrator".
--
-- Idempotent: a second run finds nothing ACTIVE to remove and nothing to add.
-- Recovery: no automatic down migration. Every change is in "sales_crm_access_audits" with the before state; undoing a removal is a
-- normal audited membership change (reactivation). Must run after 20261121170000 (it uses removedAt/removalReason).
--
-- 2026-11-25 policy change: guru.thanumoorthy@technoedgels.com replaced subrat@technoedgels.com as the approved administrator
-- (still 12 approved people). This file had never succeeded on a shared database: it failed and rolled back as a whole on
-- staging (no Subrat account), so it is corrected in place and retried after 'migrate resolve --rolled-back'. A database where the
-- previous Subrat version DID succeed is corrected by 20261125120000_sales_crm_admin_transfer_to_guru. The administrator row
-- gets no display-name override (NULL), so the CRM shows the account's real Apex name.

-- 1. Non-approved ACTIVE memberships -> REMOVED (history kept).
WITH approved(email) AS (
  VALUES
    ('gunjan.ranglani@technoedgels.com'), ('harshal.tilekar@technoedgels.com'), ('mitali.kamble@technoedgels.com'),
    ('sumedh.sadaphal@technoedgels.com'), ('sushant.gire@technoedgels.com'), ('tejas.kadam@technoedgels.com'),
    ('ajay.singh@technoedgels.com'), ('krunal.mehta@technoedgels.com'), ('snehal.p@technoedgels.com'),
    ('vaishnavi@technoedgels.com'), ('pavan.lalwani@technoedgels.com'), ('guru.thanumoorthy@technoedgels.com')
),
before_rows AS (
  SELECT m."id", m."userId", m."reason", m."displayName", m."departmentId", m."roleLabel", m."activatedAt"
  FROM "sales_crm_members" m
  JOIN "users" u ON u."id" = m."userId"
  WHERE m."state" = 'ACTIVE'
    AND (lower(u."email") NOT IN (SELECT email FROM approved) OR u."isSystemAccount" = true)
),
removed AS (
  UPDATE "sales_crm_members" m
  SET "state" = 'REMOVED',
      "removedAt" = CURRENT_TIMESTAMP,
      "removalReason" = 'Corrective migration: not on the approved Sales CRM list',
      "updatedAt" = CURRENT_TIMESTAMP
  FROM before_rows b
  WHERE m."id" = b."id" AND m."state" = 'ACTIVE'
  RETURNING m."id", m."userId"
)
INSERT INTO "sales_crm_access_audits" ("id", "userId", "actorId", "action", "before", "after", "reason")
SELECT 'crmaud_rm_' || r."id" || '_' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'), r."userId", NULL, 'MEMBER_REMOVED',
       jsonb_build_object('state', 'ACTIVE', 'reason', b."reason", 'displayName', b."displayName", 'departmentId', b."departmentId", 'roleLabel', b."roleLabel"),
       jsonb_build_object('state', 'REMOVED'),
       'Corrective migration: not on the approved Sales CRM list'
FROM removed r JOIN before_rows b ON b."id" = r."id";

-- 2. The approved administrator: exactly one valid account, ACTIVE membership.
DO $$
DECLARE
  matched integer;
  admin_user record;
  existing record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "users" WHERE "isSystemAccount" = false) THEN
    RETURN; -- no real accounts yet: nothing to lock out
  END IF;

  SELECT count(*) INTO matched FROM "users" WHERE lower("email") = 'guru.thanumoorthy@technoedgels.com';
  IF matched <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one account for guru.thanumoorthy@technoedgels.com (case-insensitive), found %', matched;
  END IF;

  SELECT u."id", u."isActive", u."isSystemAccount", r."name" AS role_name
    INTO admin_user
    FROM "users" u LEFT JOIN "roles" r ON r."id" = u."roleId"
   WHERE lower(u."email") = 'guru.thanumoorthy@technoedgels.com';
  IF admin_user."isActive" IS DISTINCT FROM true THEN RAISE EXCEPTION 'The approved administrator account is not active'; END IF;
  IF admin_user."isSystemAccount" IS DISTINCT FROM false THEN RAISE EXCEPTION 'The approved administrator account is a system account'; END IF;
  IF admin_user.role_name IS DISTINCT FROM 'SUPER_ADMIN' THEN RAISE EXCEPTION 'The approved administrator account is not SUPER_ADMIN'; END IF;

  SELECT * INTO existing FROM "sales_crm_members" WHERE "userId" = admin_user."id";
  IF NOT FOUND THEN
    INSERT INTO "sales_crm_members" ("id", "userId", "state", "displayName", "reason", "updatedAt")
    VALUES ('crmm_' || admin_user."id", admin_user."id", 'ACTIVE', NULL, 'Approved administrator (corrective migration)', CURRENT_TIMESTAMP);
    INSERT INTO "sales_crm_access_audits" ("id", "userId", "actorId", "action", "before", "after", "reason")
    VALUES ('crmaud_add_' || admin_user."id" || '_' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'), admin_user."id", NULL, 'MEMBER_ADDED', NULL,
            jsonb_build_object('state', 'ACTIVE'), 'Corrective migration: approved Sales CRM administrator');
  ELSIF existing."state" <> 'ACTIVE' THEN
    UPDATE "sales_crm_members"
       SET "state" = 'ACTIVE', "activatedAt" = CURRENT_TIMESTAMP, "removedAt" = NULL, "removalReason" = NULL,
           "reason" = 'Approved administrator (corrective migration)', "updatedAt" = CURRENT_TIMESTAMP
     WHERE "userId" = admin_user."id";
    INSERT INTO "sales_crm_access_audits" ("id", "userId", "actorId", "action", "before", "after", "reason")
    VALUES ('crmaud_react_' || admin_user."id" || '_' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'), admin_user."id", NULL, 'MEMBER_REACTIVATED',
            jsonb_build_object('state', existing."state"::text), jsonb_build_object('state', 'ACTIVE'), 'Corrective migration: approved Sales CRM administrator');
  END IF;
END $$;

-- 3. Final-state assertions (not limited to bootstrap rows).
DO $$
DECLARE
  bad integer;
BEGIN
  SELECT count(*) INTO bad FROM "sales_crm_members" m JOIN "users" u ON u."id" = m."userId"
   WHERE m."state" = 'ACTIVE' AND lower(u."email") NOT IN (
     'gunjan.ranglani@technoedgels.com', 'harshal.tilekar@technoedgels.com', 'mitali.kamble@technoedgels.com',
     'sumedh.sadaphal@technoedgels.com', 'sushant.gire@technoedgels.com', 'tejas.kadam@technoedgels.com',
     'ajay.singh@technoedgels.com', 'krunal.mehta@technoedgels.com', 'snehal.p@technoedgels.com',
     'vaishnavi@technoedgels.com', 'pavan.lalwani@technoedgels.com', 'guru.thanumoorthy@technoedgels.com');
  IF bad > 0 THEN RAISE EXCEPTION 'sales_crm_members still has % ACTIVE membership(s) for people who are not approved', bad; END IF;

  SELECT count(*) INTO bad FROM "sales_crm_members" m JOIN "users" u ON u."id" = m."userId"
   WHERE m."state" = 'ACTIVE' AND u."isSystemAccount" = true;
  IF bad > 0 THEN RAISE EXCEPTION 'sales_crm_members has an ACTIVE membership for a system account'; END IF;

  SELECT count(*) - count(DISTINCT "userId") INTO bad FROM "sales_crm_members";
  IF bad <> 0 THEN RAISE EXCEPTION 'sales_crm_members has more than one membership for a user'; END IF;

  IF EXISTS (SELECT 1 FROM "users" WHERE "isSystemAccount" = false) AND NOT EXISTS (
    SELECT 1 FROM "sales_crm_members" m JOIN "users" u ON u."id" = m."userId"
     WHERE m."state" = 'ACTIVE' AND lower(u."email") = 'guru.thanumoorthy@technoedgels.com'
  ) THEN
    RAISE EXCEPTION 'The approved administrator does not have an ACTIVE membership';
  END IF;
END $$;
