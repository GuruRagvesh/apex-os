-- KPI 14: record quality (read only, counts only)
--
-- How much of the work and the workdays is recorded well enough to trust.
-- Run in the Render shell (staging now, production later, unchanged):
--   psql "${DATABASE_URL%%\?*}" -P pager=off -f ../docs/analytics/kpi-14-record-quality.sql
-- One READ ONLY transaction, always rolled back. Prints no person's name, email,
-- ID or ticket number. Months are company months (Asia/Kolkata), last 12 months.
--
-- Tables read: tickets, ticket_history, task_types, ticket_time_logs, review_cycle_logs, work_sessions, users, departments, meetings.
--
-- Real type = a type of work other than the company-wide "General".
-- Time recorded = at least one finished timer of the person doing the work.
-- Review = a review round decided APPROVED or REWORK; "by another" = the reviewer is not
-- the person whose work it was.
-- Workday = one person on one date with work started. Ended by the person = every session
-- closed, none by the system (autoClosed, or AUTO_LOGOUT_INACTIVE).

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL timezone = 'UTC';  -- timestamps are stored in UTC without a zone

\echo 'A. Finished tickets by month: share with each record in place (percent)'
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
), stamped AS (
  SELECT c.*,
         CASE WHEN c.status = 'DONE' THEN least(c."actualCompletedAt", c."resolvedAt", c."closedAt")
              WHEN c.status = 'CLOSED' AND c."actualCompletedAt" < c."cancelledAt"
                THEN least(c."actualCompletedAt", c."resolvedAt", c."closedAt") END AS row_finish,
         (SELECT min(h."changedAt") FROM ticket_history h
           WHERE h."ticketId" = c.id AND h.field = 'status' AND h."newValue" = 'DONE') AS first_done
  FROM counted c
), finished AS (  -- first time it reached Done; closed without Done = cancelled, left out
  SELECT s.*, least(s.row_finish, s.first_done) AS finished_at,
         to_char(least(s.row_finish, s.first_done) AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month
  FROM stamped s
  WHERE s.row_finish IS NOT NULL
), recent AS (
  SELECT * FROM finished
  WHERE month > to_char((now() AT TIME ZONE 'Asia/Kolkata') - interval '12 months', 'YYYY-MM')
), q AS (
  SELECT r.month,
         r."taskTypeId" IS NOT NULL AND NOT (tt."isGlobal" AND tt.name = 'General') AS real_type,
         r."dueDate" IS NOT NULL AS due_date,
         EXISTS (SELECT 1 FROM ticket_time_logs l WHERE l."ticketId" = r.id AND l."ownerType" = 'ASSIGNEE'
                   AND l.stage IN ('WORK', 'REWORK') AND l."countsAsWork" AND l."endedAt" IS NOT NULL
                   AND coalesce(l."durationSeconds", extract(epoch FROM l."endedAt" - l."startedAt")) > 0) AS time_recorded,
         EXISTS (SELECT 1 FROM review_cycle_logs v WHERE v."ticketId" = r.id AND v.decision IN ('APPROVED', 'REWORK')) AS reviewed,
         EXISTS (SELECT 1 FROM review_cycle_logs v WHERE v."ticketId" = r.id AND v.decision IN ('APPROVED', 'REWORK')
                   AND v."reviewerId" <> v."assigneeId") AS reviewed_by_another
  FROM recent r LEFT JOIN task_types tt ON tt.id = r."taskTypeId"
)
SELECT coalesce(month, 'ALL') AS month, count(*) AS finished,
       round(100.0 * count(*) FILTER (WHERE real_type) / count(*), 1) AS real_type,
       round(100.0 * count(*) FILTER (WHERE due_date) / count(*), 1) AS due_date,
       round(100.0 * count(*) FILTER (WHERE time_recorded) / count(*), 1) AS time_recorded,
       round(100.0 * count(*) FILTER (WHERE reviewed) / count(*), 1) AS reviewed,
       round(100.0 * count(*) FILTER (WHERE reviewed_by_another) / count(*), 1) AS reviewed_by_another,
       round(100.0 * count(*) FILTER (WHERE real_type AND due_date AND time_recorded AND reviewed) / count(*), 1) AS all_four
FROM q GROUP BY ROLLUP (month) HAVING count(*) > 0 ORDER BY month NULLS LAST;

\echo 'B. Workdays by month: who ended them'
WITH person_days AS (
  SELECT s."userId", s.date,
         bool_or(s."autoClosed" OR coalesce(s."closureReason", '') = 'AUTO_LOGOUT_INACTIVE') AS by_system,
         bool_or(s."logoutAt" IS NULL) AS still_open
  FROM work_sessions s JOIN users u ON u.id = s."userId"
  LEFT JOIN departments d ON d.id = u."departmentId"
  WHERE s."startWorkAt" IS NOT NULL AND NOT u."isSystemAccount" AND coalesce(d.name, '') <> 'Testing'
    AND s.date < (now() AT TIME ZONE 'Asia/Kolkata')::date
    AND s.date >= (date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') - interval '11 months')::date
  GROUP BY s."userId", s.date
)
SELECT coalesce(to_char(date, 'YYYY-MM'), 'ALL') AS month, count(*) AS workdays,
       count(*) FILTER (WHERE by_system) AS auto_closed,
       count(*) FILTER (WHERE still_open AND NOT by_system) AS never_ended,
       count(*) FILTER (WHERE NOT by_system AND NOT still_open) AS ended_by_person,
       round(100.0 * count(*) FILTER (WHERE NOT by_system AND NOT still_open) / count(*), 1) AS ended_by_person_pct
FROM person_days GROUP BY ROLLUP (to_char(date, 'YYYY-MM')) HAVING count(*) > 0 ORDER BY month;

ROLLBACK;
