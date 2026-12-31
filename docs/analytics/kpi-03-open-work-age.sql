-- KPI 3: open work and its age (read only, counts only)
--
-- How old the open tickets are, by status.
-- Run in the Render shell (staging now, production later, unchanged):
--   psql "${DATABASE_URL%%\?*}" -P pager=off -f ../docs/analytics/kpi-03-open-work-age.sql
-- One READ ONLY transaction, always rolled back. Prints no person's name, email,
-- ID or ticket number. Months are company months (Asia/Kolkata), last 12 months.
--
-- Tables read: tickets, users, departments, meetings.
--
-- Open = OPEN, IN_PROGRESS or REVIEW now. Age = whole days since the ticket was raised.

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL timezone = 'UTC';  -- timestamps are stored in UTC without a zone

\echo 'Open tickets by age since raised, and status'
WITH counted AS (  -- not a request, not a meeting ticket, owner not a system or Testing account
  SELECT t.*
  FROM tickets t
  LEFT JOIN users o ON o.id = t."assignedToId"
  LEFT JOIN departments od ON od.id = o."departmentId"
  LEFT JOIN departments td ON td.id = t."departmentId"
  WHERE t.status <> 'PENDING_APPROVAL'
    AND NOT EXISTS (SELECT 1 FROM meetings m WHERE m."ticketId" = t.id)
    AND CASE WHEN o.id IS NULL THEN coalesce(td.name, '') <> 'Testing'
             ELSE NOT o."isSystemAccount" AND coalesce(od.name, '') <> 'Testing' END
), aged AS (
  SELECT status::text AS status, "assignedToId" IS NULL AS unowned,
         floor(extract(epoch FROM (now() AT TIME ZONE 'UTC') - "createdAt") / 86400) AS d
  FROM counted WHERE status IN ('OPEN', 'IN_PROGRESS', 'REVIEW')
)
SELECT coalesce(status, 'ALL') AS status, count(*) AS open_tickets,
       count(*) FILTER (WHERE d <= 2) AS d0_2,
       count(*) FILTER (WHERE d BETWEEN 3 AND 7) AS d3_7,
       count(*) FILTER (WHERE d BETWEEN 8 AND 30) AS d8_30,
       count(*) FILTER (WHERE d BETWEEN 31 AND 90) AS d31_90,
       count(*) FILTER (WHERE d > 90) AS d90_plus,
       percentile_disc(0.5) WITHIN GROUP (ORDER BY d) AS median_days, max(d) AS oldest_days,
       count(*) FILTER (WHERE unowned) AS nobody_owns
FROM aged GROUP BY ROLLUP (status) ORDER BY status NULLS LAST;

ROLLBACK;
