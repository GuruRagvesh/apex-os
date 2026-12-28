-- KPI 11: time to review (read only, counts only)
--
-- Days from sent for review to the decision.
-- Run in the Render shell (staging now, production later, unchanged):
--   psql "${DATABASE_URL%%\?*}" -P pager=off -f ../docs/analytics/kpi-11-time-to-review.sql
-- One READ ONLY transaction, always rolled back. Prints no person's name, email,
-- ID or ticket number. Months are company months (Asia/Kolkata), last 12 months.
--
-- Tables read: review_cycle_logs, tickets, users, departments, meetings.
--
-- One row per review round decided APPROVED or REWORK, by the month of the decision.
-- Withdrawn and cancelled rounds are not decisions. Elapsed days, weekends included.
-- Self-approved = the reviewer is the person whose work it was; shown apart because
-- those are usually instant and pull the typical value down.

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL timezone = 'UTC';  -- timestamps are stored in UTC without a zone

\echo 'A. Decided review rounds by month: typical (median) and slow (90th percentile) days'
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
), rounds AS (
  SELECT to_char(r."reviewEndedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month,
         extract(epoch FROM r."reviewEndedAt" - r."reviewStartedAt") / 86400.0 AS days,
         r.decision, coalesce(r."reviewerId" = r."assigneeId", false) AS self_approved
  FROM review_cycle_logs r JOIN counted c ON c.id = r."ticketId"
  WHERE r.decision IN ('APPROVED', 'REWORK') AND r."reviewEndedAt" >= r."reviewStartedAt"
)
SELECT coalesce(month, 'ALL') AS month, count(*) AS decided,
       count(*) FILTER (WHERE decision = 'REWORK') AS sent_back,
       count(*) FILTER (WHERE self_approved) AS self_approved,
       round((percentile_cont(0.5) WITHIN GROUP (ORDER BY days))::numeric, 2) AS median_days,
       round((percentile_cont(0.9) WITHIN GROUP (ORDER BY days))::numeric, 2) AS p90_days,
       round((percentile_cont(0.5) WITHIN GROUP (ORDER BY days) FILTER (WHERE NOT self_approved))::numeric, 2) AS median_by_another,
       round((percentile_cont(0.9) WITHIN GROUP (ORDER BY days) FILTER (WHERE NOT self_approved))::numeric, 2) AS p90_by_another,
       count(*) FILTER (WHERE days > 2) AS over_2_days
FROM rounds
WHERE month > to_char((now() AT TIME ZONE 'Asia/Kolkata') - interval '12 months', 'YYYY-MM')
GROUP BY ROLLUP (month) ORDER BY month NULLS LAST;

\echo 'B. All review rounds by decision, all time (only APPROVED and REWORK are counted above)'
SELECT coalesce(decision, 'no decision yet') AS decision, count(*) AS rounds,
       count(*) FILTER (WHERE "reviewStartedAt" IS NULL) AS no_start_time,
       count(*) FILTER (WHERE "reviewEndedAt" < "reviewStartedAt") AS end_before_start
FROM review_cycle_logs GROUP BY 1 ORDER BY 2 DESC;

ROLLBACK;
