-- HR Management: data gaps behind the cards (STAGING, read only, counts only).
--
-- Run in the staging Render shell, for example:
--   psql "$DATABASE_URL" -f docs/hr-management/staging-data-gaps.sql
-- Everything runs inside one READ ONLY transaction and is rolled back.
-- It prints counts only: no names, emails, IDs or amounts.

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';

\echo '1. Rented items without a monthly rent (not retired)'
SELECT count(*) AS rented_without_rent
FROM company_assets
WHERE upper(ownership) = 'RENTED'
  AND "monthlyRent" IS NULL
  AND upper(status) NOT IN ('RETURNED_TO_VENDOR', 'SCRAPPED', 'SOLD', 'LOST');

\echo '2. Assets missing type, company or purchase cost (not retired)'
SELECT
  count(*)                                                                    AS assets_in_stock,
  count(*) FILTER (WHERE "assetTypeId" IS NULL)                               AS no_type,
  count(*) FILTER (WHERE "entityName" IS NULL OR btrim("entityName") = '')    AS no_company,
  count(*) FILTER (WHERE upper(ownership) <> 'RENTED' AND "purchaseCost" IS NULL) AS owned_no_purchase_cost,
  count(*) FILTER (WHERE "acquisitionDate" IS NULL)                           AS no_date_added,
  count(*) FILTER (WHERE "warrantyEndsOn" IS NULL)                            AS no_warranty_date,
  count(*) FILTER (WHERE model IS NULL OR btrim(model) = '')                  AS no_model,
  count(*) FILTER (WHERE condition IS NULL)                                   AS no_condition
FROM company_assets
WHERE upper(status) NOT IN ('RETURNED_TO_VENDOR', 'SCRAPPED', 'SOLD', 'LOST');

\echo '3. Open allocations whose holder is not linked to a person'
SELECT
  count(*)                                                                    AS open_allocations,
  count(*) FILTER (WHERE a."userId" IS NULL)                                  AS no_user_link,
  count(*) FILTER (WHERE a."userId" IS NULL AND NOT EXISTS (
    SELECT 1 FROM users u
    WHERE (a."employeeId" IS NOT NULL AND u."employeeId" = a."employeeId")
       OR lower(btrim(u.name)) = lower(btrim(a."employeeName"))))            AS no_id_or_exact_name_match
FROM asset_allocations a
WHERE a.returned = false;

\echo '4. Asset requests by stage, with how long they have waited'
SELECT
  CASE
    WHEN "cancelledAt" IS NOT NULL OR upper(status) = 'CANCELLED'               THEN '6 cancelled'
    WHEN upper(coalesce(decision, '')) = 'REJECTED' OR upper(coalesce("managerDecision", '')) = 'REJECTED' OR upper(status) = 'REJECTED' THEN '5 rejected'
    WHEN "handedOverAt" IS NOT NULL                                             THEN '4 handed over'
    WHEN "readyAt" IS NOT NULL                                                  THEN '3 ready to collect'
    WHEN "managerId" IS NOT NULL AND "managerDecision" IS NULL AND decision IS NULL THEN '1 waiting for manager'
    WHEN decision IS NULL                                                       THEN '2 waiting for HR'
    ELSE '7 decided, not handed over'
  END AS stage,
  "requestType" AS kind,
  count(*) AS requests,
  count(*) FILTER (WHERE "updatedAt" < now() - interval '3 days')  AS untouched_3d_plus,
  count(*) FILTER (WHERE "updatedAt" < now() - interval '14 days') AS untouched_14d_plus
FROM asset_requests
GROUP BY 1, 2
ORDER BY 1, 2;

\echo '5. Asset forms by status'
SELECT status, count(*) AS forms,
       count(*) FILTER (WHERE "sentAt" < now() - interval '7 days') AS sent_7d_plus_ago
FROM asset_forms
GROUP BY status
ORDER BY status;

\echo '6. Active people without a manager or a department (system accounts left out)'
SELECT
  count(*) AS active_people,
  count(*) FILTER (WHERE u."departmentId" IS NULL) AS no_department,
  count(*) FILTER (WHERE (u."reportingManager" IS NULL OR btrim(u."reportingManager") = '')
                     AND NOT EXISTS (SELECT 1 FROM organization_reporting_lines l WHERE l."subjectUserId" = u.id)
                     AND NOT EXISTS (SELECT 1 FROM manager_dept_access m WHERE m."departmentId" = u."departmentId" AND m."managerId" <> u.id)) AS no_manager_found
FROM users u
WHERE u."isActive" = true AND u."isSystemAccount" = false;

\echo '7. Attendance: unresolved days per month (last 6 months, people still in the company)'
SELECT to_char(d.date, 'YYYY-MM') AS month,
  count(*) FILTER (WHERE d.status IN ('MISSING_PUNCH','PENDING_REGULARIZATION','GEO_MISMATCH','FACE_MISSING')) AS unresolved_status,
  count(*) FILTER (WHERE d."evaluationState" = 'NEEDS_REVIEW')                                            AS needs_review,
  count(*) FILTER (WHERE d."evaluationState" <> 'FINALIZED')                                              AS not_final,
  count(*)                                                                                                AS day_records
FROM daily_attendance d
JOIN users u ON u.id = d."userId" AND u."isSystemAccount" = false
WHERE d.date >= date_trunc('month', now()) - interval '5 months'
GROUP BY 1
ORDER BY 1;

\echo '8. Attendance corrections waiting for a decision, by age'
SELECT
  count(*) FILTER (WHERE status = 'PENDING')                                                  AS pending,
  count(*) FILTER (WHERE status = 'PENDING' AND "createdAt" < now() - interval '3 days')      AS pending_3d_plus
FROM attendance_regularizations;

\echo '9. HR Management switches (names and on/off only)'
SELECT key, value FROM app_settings WHERE key = 'feature_flags';

ROLLBACK;
