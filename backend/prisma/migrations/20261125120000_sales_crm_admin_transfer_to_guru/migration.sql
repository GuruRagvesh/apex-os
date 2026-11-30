-- Sales CRM membership: transfer the approved administrator from subrat@technoedgels.com to guru.thanumoorthy@technoedgels.com.
--
-- 2026-11-25 policy change: Guru Thanumoorthy replaces Subrat as the approved Sales CRM administrator. The approved list stays at
-- 12 people. 20261121180000 was corrected in place for databases where it had never succeeded (fresh databases, and staging,
-- where it failed and rolled back as a whole). This forward migration is for a database where the PREVIOUS Subrat version of
-- 20261121180000 already succeeded. Everywhere else it finds nothing to do and writes nothing.
--
--   1. makes sure guru.thanumoorthy@technoedgels.com has one ACTIVE membership, using exactly one matching account
--      (case-insensitive). It FAILS the migration if that account is missing, matched more than once, inactive, a system account
--      or not SUPER_ADMIN. It never creates a user and never changes a role. Missing -> MEMBER_ADDED, REMOVED -> MEMBER_REACTIVATED;
--   2. moves every ACTIVE membership whose account is not on the approved list (which now includes Subrat), or is a system account,
--      to REMOVED. The row and its history are kept, and one MEMBER_REMOVED access-audit row is written per change. Nothing is deleted;
--   3. asserts the final state.
-- The administrator is added before anyone is removed, so the CRM is never left without one. No users, roles, departments,
-- passwords or existing audit rows are changed, and nothing is emailed.
--
-- A database with no NON-SYSTEM user accounts skips the administrator requirement only (nothing to lock out). Idempotent: a second
-- run finds nothing to add and nothing ACTIVE to remove. Recovery: no automatic down migration. Every change is in
-- "sales_crm_access_audits" with the before state, and undoing a removal is a normal audited reactivation.

-- 1. The approved administrator: exactly one valid account, ACTIVE membership.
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
    VALUES ('crmm_' || admin_user."id", admin_user."id", 'ACTIVE', NULL, 'Approved administrator (transfer to Guru, 2026-11-25)', CURRENT_TIMESTAMP);
    INSERT INTO "sales_crm_access_audits" ("id", "userId", "actorId", "action", "before", "after", "reason")
    VALUES ('crmaud_xfer_add_' || admin_user."id" || '_' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'), admin_user."id", NULL, 'MEMBER_ADDED', NULL,
            jsonb_build_object('state', 'ACTIVE'), 'Approved Sales CRM administrator transferred to Guru Thanumoorthy (2026-11-25)');
  ELSIF existing."state" <> 'ACTIVE' THEN
    UPDATE "sales_crm_members"
       SET "state" = 'ACTIVE', "activatedAt" = CURRENT_TIMESTAMP, "removedAt" = NULL, "removalReason" = NULL,
           "reason" = 'Approved administrator (transfer to Guru, 2026-11-25)', "updatedAt" = CURRENT_TIMESTAMP
     WHERE "userId" = admin_user."id";
    INSERT INTO "sales_crm_access_audits" ("id", "userId", "actorId", "action", "before", "after", "reason")
    VALUES ('crmaud_xfer_react_' || admin_user."id" || '_' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'), admin_user."id", NULL, 'MEMBER_REACTIVATED',
            jsonb_build_object('state', existing."state"::text), jsonb_build_object('state', 'ACTIVE'),
            'Approved Sales CRM administrator transferred to Guru Thanumoorthy (2026-11-25)');
  END IF;
END $$;

-- 2. ACTIVE memberships outside the approved list (Subrat included) -> REMOVED (history kept).
WITH approved(email) AS (
  VALUES
    ('gunjan.ranglani@technoedgels.com'), ('harshal.tilekar@technoedgels.com'), ('mitali.kamble@technoedgels.com'),
    ('sumedh.sadaphal@technoedgels.com'), ('sushant.gire@technoedgels.com'), ('tejas.kadam@technoedgels.com'),
    ('ajay.singh@technoedgels.com'), ('krunal.mehta@technoedgels.com'), ('snehal.p@technoedgels.com'),
    ('vaishnavi@technoedgels.com'), ('pavan.lalwani@technoedgels.com'), ('guru.thanumoorthy@technoedgels.com')
),
before_rows AS (
  SELECT m."id", m."userId", m."reason", m."displayName", m."departmentId", m."roleLabel"
  FROM "sales_crm_members" m
  JOIN "users" u ON u."id" = m."userId"
  WHERE m."state" = 'ACTIVE'
    AND (lower(u."email") NOT IN (SELECT email FROM approved) OR u."isSystemAccount" = true)
),
removed AS (
  UPDATE "sales_crm_members" m
  SET "state" = 'REMOVED',
      "removedAt" = CURRENT_TIMESTAMP,
      "removalReason" = 'Approved Sales CRM administrator transferred to Guru Thanumoorthy; not on the approved list',
      "updatedAt" = CURRENT_TIMESTAMP
  FROM before_rows b
  WHERE m."id" = b."id" AND m."state" = 'ACTIVE'
  RETURNING m."id", m."userId"
)
INSERT INTO "sales_crm_access_audits" ("id", "userId", "actorId", "action", "before", "after", "reason")
SELECT 'crmaud_xfer_rm_' || r."id" || '_' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'), r."userId", NULL, 'MEMBER_REMOVED',
       jsonb_build_object('state', 'ACTIVE', 'reason', b."reason", 'displayName', b."displayName", 'departmentId', b."departmentId", 'roleLabel', b."roleLabel"),
       jsonb_build_object('state', 'REMOVED'),
       'Approved Sales CRM administrator transferred to Guru Thanumoorthy; not on the approved list'
FROM removed r JOIN before_rows b ON b."id" = r."id";

-- 3. Final-state assertions.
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
