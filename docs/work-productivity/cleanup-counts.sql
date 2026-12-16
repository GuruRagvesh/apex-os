-- Work and Productivity: data clean-up list (read only, counts only)
--
-- Owner item 12, 15 Dec 2026. Run in the staging Render shell:
--   psql "$DATABASE_URL" -f docs/work-productivity/cleanup-counts.sql
-- Everything runs inside one READ ONLY transaction and is rolled back.
-- It prints counts only: no names, emails, IDs or ticket numbers.
-- Times are in the company timezone, Asia/Kolkata (the code's default).
--
-- Rules follow the Tickets page (work-analytics.definitions.ts):
--  * Counted ticket: not PENDING_APPROVAL and not a meeting ticket.
--  * Open: OPEN, IN_PROGRESS or REVIEW.
--  * Waiting for review: in REVIEW, and its latest review round has no decision.
--  * Picked up: a reviewer started the round (review_cycle_logs.reviewerId is set
--    by the first reviewer to start; tickets.service.ts).
--  * Auto-closed workday: a person-day with a session flagged autoClosed, or
--    closed with reason AUTO_LOGOUT_INACTIVE (isAutoClosed).

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';

\echo 'A. Open tickets with no activity since before 1 Nov 2026, by status'
\echo '   Activity = latest of: ticket update, history change, comment, time log (a running timer counts as now).'
WITH counted AS (
  SELECT t.id, t.status, t."updatedAt"
  FROM tickets t
  WHERE t.status IN ('OPEN', 'IN_PROGRESS', 'REVIEW')
    AND NOT EXISTS (SELECT 1 FROM meetings m WHERE m."ticketId" = t.id)
), last_activity AS (
  SELECT c.id, c.status,
         greatest(
           c."updatedAt",
           (SELECT max(h."changedAt") FROM ticket_history h WHERE h."ticketId" = c.id),
           (SELECT max(cm."createdAt") FROM comments cm WHERE cm."ticketId" = c.id),
           (SELECT max(coalesce(l."endedAt", now())) FROM ticket_time_logs l WHERE l."ticketId" = c.id)
         ) AS at
  FROM counted c
)
SELECT status, count(*) AS tickets,
       min(to_char(at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')) AS oldest_activity
FROM last_activity
WHERE at < timestamp '2026-11-01 00:00' AT TIME ZONE 'Asia/Kolkata'
GROUP BY ROLLUP (status) ORDER BY status NULLS LAST;

\echo 'B. Reviews waiting 14+ days (since the round started): not picked up vs picked up'
WITH latest AS (
  SELECT DISTINCT ON (r."ticketId") r."ticketId", r."reviewerId", r."reviewStartedAt", r.decision
  FROM review_cycle_logs r ORDER BY r."ticketId", r."cycleNo" DESC
)
SELECT state, count(*) AS reviews,
       count(*) FILTER (WHERE started < now() - interval '30 days') AS of_which_30_plus_days,
       count(*) FILTER (WHERE started < now() - interval '60 days') AS of_which_60_plus_days
FROM (
  SELECT CASE WHEN l."reviewerId" IS NULL THEN 'not picked up' ELSE 'picked up, no decision' END AS state,
         l."reviewStartedAt" AS started
  FROM tickets t JOIN latest l ON l."ticketId" = t.id
  WHERE t.status = 'REVIEW' AND l.decision IS NULL
    AND NOT EXISTS (SELECT 1 FROM meetings m WHERE m."ticketId" = t.id)
    AND l."reviewStartedAt" < now() - interval '14 days'
) w
GROUP BY ROLLUP (state) ORDER BY state NULLS LAST;

\echo 'C. Auto-closed workdays this month (company time), one row per person who has any, no names: most first; then everyone else in one row'
WITH month_days AS (
  SELECT s."userId", s.date,
         bool_or(s."autoClosed" OR s."closureReason" = 'AUTO_LOGOUT_INACTIVE') AS auto_closed
  FROM work_sessions s
  JOIN users u ON u.id = s."userId" AND u."isSystemAccount" = false
  WHERE s."startWorkAt" IS NOT NULL
    AND s.date >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date
  GROUP BY 1, 2
), per_person AS (
  SELECT "userId", count(*) AS workdays, count(*) FILTER (WHERE auto_closed) AS auto_closed_days
  FROM month_days GROUP BY 1
)
SELECT row_number() OVER (ORDER BY auto_closed_days DESC, workdays DESC)::text AS person,
       auto_closed_days, workdays,
       round(100.0 * auto_closed_days / nullif(workdays, 0)) AS auto_closed_pct
FROM per_person WHERE auto_closed_days > 0
UNION ALL
SELECT 'people with none: ' || count(*), 0, sum(workdays)::int, 0
FROM per_person WHERE auto_closed_days = 0
ORDER BY auto_closed_days DESC, workdays DESC;

\echo 'D. Auto-closed workdays this month, all people together (the ~20% pilot line)'
WITH month_days AS (
  SELECT s."userId", s.date,
         bool_or(s."autoClosed" OR s."closureReason" = 'AUTO_LOGOUT_INACTIVE') AS auto_closed
  FROM work_sessions s
  JOIN users u ON u.id = s."userId" AND u."isSystemAccount" = false
  WHERE s."startWorkAt" IS NOT NULL
    AND s.date >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date
  GROUP BY 1, 2
)
SELECT count(DISTINCT "userId") AS people, count(*) AS workdays,
       count(*) FILTER (WHERE auto_closed) AS auto_closed_days,
       round(100.0 * count(*) FILTER (WHERE auto_closed) / nullif(count(*), 0), 1) AS auto_closed_pct
FROM month_days;

ROLLBACK;
