-- Company employee IDs (OWN####), gender, joining and leaving dates from HR's
-- employee list (17 Nov 2026), and the former employees who never had an
-- Apex account, added as archived profiles that cannot log in.
--
-- Data only; no table changes. Safe on any database, and safe to run twice:
--   * people are found by their work email (lower-case). Anyone not found is
--     skipped, so an environment without them is left alone;
--   * an ID is not given to a person if a different account already holds it;
--   * records that saved a person's old ID as text move to the new ID;
--   * archived profiles are added only if their id, email, ID and name are free.
-- The OWN number is the person's Employee ID from now on (users."employeeId").
-- HR's attendance file also uses OWN numbers, so attendance imports match it.

-- 1. People who have an Apex account (44).
DROP TABLE IF EXISTS _company_ids;
CREATE TEMP TABLE _company_ids (email TEXT, employee_id TEXT, gender TEXT, joined DATE, left_on DATE) ON COMMIT DROP;
INSERT INTO _company_ids (email, employee_id, gender, joined, left_on) VALUES
  ('aniket.phapale@technoedgels.com', 'OWN0027', 'Male', DATE '2024-03-05', NULL),
  ('anshika.patel@technoedgels.com', 'OWN0004', 'Female', DATE '2021-04-24', NULL),
  ('charu.kadam@technoedgels.com', 'OWN0024', 'Female', DATE '2024-02-16', NULL),
  ('dhruvtechnointern@outlook.com', 'OWN0065', 'Male', DATE '2026-08-24', NULL),
  ('guru.thanumoorthy@technoedgels.com', 'OWN0014', 'Male', DATE '2022-11-14', NULL),
  ('harshada.patil@technoedgels.com', 'OWN0040', 'Female', DATE '2025-09-17', NULL),
  ('harshal.tilekar@technoedgels.com', 'OWN0047', 'Male', DATE '2026-02-16', NULL),
  ('ajay.singh@technoedgels.com', 'OWN0019', 'Male', DATE '2024-01-15', DATE '2026-09-30'),
  ('irfan@technoedgels.com', 'OWN0035', 'Male', DATE '2025-01-06', DATE '2026-10-31'),
  ('kanishk.technointern@outlook.com', 'OWN0063', 'Male', DATE '2026-08-24', NULL),
  ('finance@technoedgels.com', 'OWN0029', 'Female', DATE '2024-06-04', NULL),
  ('krunal.mehta@technoedgels.com', 'OWN0007', 'Male', DATE '2022-04-01', NULL),
  ('mahendra@technoedgels.com', 'OWN0025', 'Male', DATE '2024-02-26', DATE '2026-10-31'),
  ('mitali.kamble@technoedgels.com', 'OWN0067', 'Female', DATE '2026-09-28', NULL),
  ('narendra.suthar@technoedgels.com', 'OWN0030', 'Male', DATE '2024-06-24', NULL),
  ('vishal@technoedgels.com', 'OWN0028', 'Male', DATE '2024-05-13', DATE '2026-07-31'),
  ('pavan.lalwani@technoedgels.com', 'OWN0001', 'Male', DATE '2020-12-01', NULL),
  ('pawan.tiwari@technoedgels.com', 'OWN0038', 'Male', DATE '2025-07-31', NULL),
  ('arpit.bharuka@technoedgels.com', 'OWN0031', 'Male', DATE '2024-07-02', DATE '2026-08-14'),
  ('accounts@technoedgels.com', 'OWN0002', 'Female', DATE '2020-12-01', NULL),
  ('pooja.kamble@technoedgels.com', 'OWN0022', 'Female', DATE '2024-02-12', DATE '2026-10-31'),
  ('gaurav@technoedgels.com', 'OWN0034', 'Male', DATE '2025-01-06', DATE '2026-09-10'),
  ('technointern606@outlook.com', 'OWN0052', 'Male', DATE '2026-04-09', NULL),
  ('pankaj@technoedgels.com', 'OWN0037', 'Male', DATE '2025-06-16', DATE '2026-06-19'),
  ('rajashree.solanki@technoedgels.com', 'OWN0026', 'Female', DATE '2024-02-26', NULL),
  ('revati.patil@technoedgels.com', 'OWN0033', 'Female', DATE '2024-10-07', DATE '2026-10-31'),
  ('honey.dembani@technoedgels.com', 'OWN0042', 'Female', DATE '2025-11-06', DATE '2026-06-30'),
  ('salman.technoedgels@gmail.com', 'OWN0039', 'Male', DATE '2025-07-31', NULL),
  ('gunjan.ranglani@technoedgels.com', 'OWN0048', 'Female', DATE '2026-02-17', DATE '2026-08-06'),
  ('sarika.technointern@outlook.com', 'OWN0068', 'Female', DATE '2026-09-28', NULL),
  ('technointern607@outlook.com', 'OWN0053', 'Female', DATE '2026-04-13', NULL),
  ('sherin.technointern@outlook.com', 'OWN0064', 'Female', DATE '2026-08-24', DATE '2026-10-31'),
  ('shruti.technointern@outlook.com', 'OWN0062', 'Female', DATE '2026-08-24', NULL),
  ('hr@technoedgels.com', 'OWN0051', NULL, DATE '2026-05-25', NULL),
  ('shubhendu@technoedgels.com', 'OWN0012', 'Male', DATE '2022-09-26', DATE '2026-10-31'),
  ('snehal.p@technoedgels.com', 'OWN0020', 'Female', DATE '2024-01-23', NULL),
  ('technointern605@outlook.com', 'OWN0049', 'Female', DATE '2026-03-23', NULL),
  ('sumedh.sadaphal@technoedgels.com', 'OWN0008', 'Male', DATE '2025-11-17', NULL),
  ('sushant.gire@technoedgels.com', 'OWN0032', 'Male', DATE '2024-10-05', NULL),
  ('tejas.technointern@outlook.com', 'OWN0066', 'Male', NULL, NULL),
  ('tejas.kadam@technoedgels.com', 'OWN0005', 'Male', DATE '2021-07-15', NULL),
  ('trishank.pal@technoedgels.com', 'OWN0023', 'Male', DATE '2024-02-12', DATE '2026-10-31'),
  ('vaishnavi@technoedgels.com', 'OWN0021', 'Female', DATE '2024-02-01', NULL),
  ('vivek.mehta@technoedgels.com', 'OWN0061', 'Male', DATE '2026-08-24', NULL);

-- Records that saved the person's old ID as text (asset requests, assignments,
-- SIM / phone records) move to the new ID, so they stay with the person.
-- Asset-form snapshots and attendance-import rows keep what was submitted.
UPDATE "asset_requests" t SET "employeeId" = c.employee_id
FROM "users" u JOIN _company_ids c ON lower(u."email") = c.email
WHERE u."employeeId" IS NOT NULL AND u."employeeId" <> c.employee_id AND t."employeeId" = u."employeeId"
  AND NOT EXISTS (SELECT 1 FROM "users" o WHERE o."employeeId" = c.employee_id AND o."id" <> u."id");
UPDATE "asset_allocations" t SET "employeeId" = c.employee_id
FROM "users" u JOIN _company_ids c ON lower(u."email") = c.email
WHERE u."employeeId" IS NOT NULL AND u."employeeId" <> c.employee_id AND t."employeeId" = u."employeeId"
  AND NOT EXISTS (SELECT 1 FROM "users" o WHERE o."employeeId" = c.employee_id AND o."id" <> u."id");
UPDATE "asset_mobile_subscriptions" t SET "employeeId" = c.employee_id
FROM "users" u JOIN _company_ids c ON lower(u."email") = c.email
WHERE u."employeeId" IS NOT NULL AND u."employeeId" <> c.employee_id AND t."employeeId" = u."employeeId"
  AND NOT EXISTS (SELECT 1 FROM "users" o WHERE o."employeeId" = c.employee_id AND o."id" <> u."id");

UPDATE "users" u SET
  "employeeId" = c.employee_id,
  "gender" = COALESCE(c.gender, u."gender"),
  "joiningDate" = COALESCE(c.joined, u."joiningDate"),
  "lastWorkingDate" = COALESCE(c.left_on, u."lastWorkingDate"),
  "updatedAt" = CURRENT_TIMESTAMP
FROM _company_ids c
WHERE lower(u."email") = c.email
  AND NOT EXISTS (SELECT 1 FROM "users" o WHERE o."employeeId" = c.employee_id AND o."id" <> u."id");

-- 2. Former employees with no Apex account (11): archived, no login.
--    The password value is not a bcrypt hash, so no password can ever match it
--    (the same rule as the system "Deleted account").
DROP TABLE IF EXISTS _former;
CREATE TEMP TABLE _former (id TEXT, name TEXT, email TEXT, employee_id TEXT, gender TEXT, joined DATE, left_on DATE) ON COMMIT DROP;
INSERT INTO _former (id, name, email, employee_id, gender, joined, left_on) VALUES
  ('former-own0010', 'Niraj Kumar Thakur', 'former.own0010@no-login.invalid', 'OWN0010', 'Male', DATE '2022-08-16', DATE '2026-05-07'),
  ('former-own0016', 'Subhajeet Das', 'former.own0016@no-login.invalid', 'OWN0016', 'Male', DATE '2023-03-20', DATE '2026-04-24'),
  ('former-own0018', 'Balendu Anand', 'former.own0018@no-login.invalid', 'OWN0018', 'Male', DATE '2023-05-22', DATE '2026-06-12'),
  ('former-own0036', 'Rupali Singh', 'former.own0036@no-login.invalid', 'OWN0036', 'Female', DATE '2025-04-16', DATE '2026-04-30'),
  ('former-own0041', 'Sanika Shital Dongare', 'former.own0041@no-login.invalid', 'OWN0041', 'Female', DATE '2025-11-03', DATE '2026-06-20'),
  ('former-own0043', 'Sahil Bhagwan Waykar', 'former.own0043@no-login.invalid', 'OWN0043', 'Male', DATE '2025-11-10', DATE '2026-06-19'),
  ('former-own0044', 'Shruti Kulkarni', 'former.own0044@no-login.invalid', 'OWN0044', 'Female', DATE '2025-11-10', DATE '2026-06-29'),
  ('former-own0050', 'Snehal Udachan', 'former.own0050@no-login.invalid', 'OWN0050', 'Female', DATE '2026-03-26', DATE '2026-09-10'),
  ('former-own0054', 'Suyash Yadav', 'former.own0054@no-login.invalid', 'OWN0054', 'Male', DATE '2026-04-13', DATE '2026-06-10'),
  ('former-own0055', 'Swayam Gumate', 'former.own0055@no-login.invalid', 'OWN0055', 'Male', DATE '2026-04-07', DATE '2026-06-10'),
  ('former-own0060', 'Akshada Kadam', 'former.own0060@no-login.invalid', 'OWN0060', NULL, DATE '2026-05-04', DATE '2026-06-20');

INSERT INTO "users" ("id", "email", "name", "password", "roleId", "isActive", "mustChangePassword", "employeeId", "gender", "joiningDate", "lastWorkingDate", "employmentState", "updatedAt")
SELECT f.id, f.email, f.name, '!disabled-no-login!', r."id", false, true, f.employee_id, f.gender, f.joined, f.left_on, 'ARCHIVED', CURRENT_TIMESTAMP
FROM _former f
JOIN "roles" r ON r."name" = 'EMPLOYEE'
WHERE NOT EXISTS (SELECT 1 FROM "users" u WHERE u."id" = f.id OR lower(u."email") = f.email OR u."employeeId" = f.employee_id)
  -- Someone with the same name already in Apex (with a real email): not a second profile.
  AND NOT EXISTS (SELECT 1 FROM "users" u WHERE u."id" <> f.id AND lower(regexp_replace(btrim(u."name"), '\s+', ' ', 'g')) = lower(f.name));

-- Their time at the company, so reports place them correctly.
INSERT INTO "employment_periods" ("id", "userId", "startDate", "endDate", "startReason", "endReason", "updatedAt")
SELECT f.id || '-period', f.id, COALESCE(f.joined, f.left_on), f.left_on, 'LEGACY_BACKFILL', CASE WHEN f.left_on IS NULL THEN NULL ELSE 'OTHER'::"EmploymentEndReason" END, CURRENT_TIMESTAMP
FROM _former f
WHERE COALESCE(f.joined, f.left_on) IS NOT NULL
  AND EXISTS (SELECT 1 FROM "users" u WHERE u."id" = f.id)
  AND NOT EXISTS (SELECT 1 FROM "employment_periods" p WHERE p."id" = f.id || '-period');

-- The archived marker Apex reads (Users & Roles -> Archived users).
INSERT INTO "operational_events" ("id", "actorId", "entityType", "entityId", "action", "fromState", "toState", "metadata", "timestamp")
SELECT f.id || '-archived', f.id, 'User', f.id, 'USER_ARCHIVED', 'DEACTIVATED', 'ARCHIVED',
  jsonb_build_object('reason', 'Former employee from HR''s employee list; never had an Apex login', 'employeeId', f.employee_id, 'leftOn', f.left_on),
  CURRENT_TIMESTAMP
FROM _former f
WHERE EXISTS (SELECT 1 FROM "users" u WHERE u."id" = f.id)
  AND NOT EXISTS (SELECT 1 FROM "operational_events" e WHERE e."id" = f.id || '-archived');
