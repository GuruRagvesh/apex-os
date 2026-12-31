-- KPI 2: finished on time (read only, counts only)
--
-- How many finished tickets met their due date, and how often the date moved.
-- Run in the Render shell (staging now, production later, unchanged):
--   psql "${DATABASE_URL%%\?*}" -P pager=off -f ../docs/analytics/kpi-02-on-time.sql
-- One READ ONLY transaction, always rolled back. Prints no person's name, email,
-- ID or ticket number. Months are company months (Asia/Kolkata), last 12 months.
--
-- Tables read: tickets, ticket_history, users, departments, meetings, operational_events.
--
-- On time = finished on or before the due DAY, company time.
-- The due date compared here is the one on the ticket TODAY. Apex does not keep the
-- first due date: ticket_history records only status, owner, priority and title
-- (tickets.service.ts, trackedFields). So changes cannot be counted exactly.
-- Section B gives a ceiling instead: the edit form always sends the due date, changed
-- or not, and each save is logged with the field names but not the values.

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL timezone = 'UTC';  -- timestamps are stored in UTC without a zone

\echo 'A. Finished tickets by month: on time against the due date on the ticket today'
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
), days AS (
  SELECT month, ("dueDate" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date AS due, (finished_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date AS fin,
         ("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date AS raised, ("submittedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date AS submitted
  FROM recent
)
SELECT coalesce(month, 'ALL') AS month, count(*) AS finished,
       count(due) AS with_due_date,
       count(*) FILTER (WHERE fin <= due) AS on_time,
       round(100.0 * count(*) FILTER (WHERE fin <= due) / nullif(count(due), 0), 1) AS on_time_pct,
       count(*) FILTER (WHERE coalesce(submitted, fin) <= due) AS on_time_if_judged_when_sent_for_review,
       count(*) FILTER (WHERE due = raised) AS due_same_day_as_raised,
       count(*) FILTER (WHERE due < raised) AS due_before_raised
FROM days GROUP BY ROLLUP (month) ORDER BY month NULLS LAST;

\echo 'B. Due date changes: a CEILING, not a count (see the note at the top)'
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
), saves AS (
  SELECT r.id, r.month, count(e.id) AS n
  FROM recent r
  LEFT JOIN operational_events e ON e."entityType" = 'Ticket' AND e."entityId" = r.id
    AND e.action = 'TICKET_UPDATED' AND e.metadata->'fields' ? 'dueDate'
  GROUP BY r.id, r.month
)
SELECT coalesce(month, 'ALL') AS month, count(*) AS finished,
       count(*) FILTER (WHERE n = 0) AS never_saved_in_edit_form,
       count(*) FILTER (WHERE n = 1) AS saved_once,
       count(*) FILTER (WHERE n = 2) AS saved_twice,
       count(*) FILTER (WHERE n >= 3) AS saved_3_plus,
       round(100.0 * count(*) FILTER (WHERE n > 0) / nullif(count(*), 0), 1) AS changed_at_most_pct
FROM saves GROUP BY ROLLUP (month) ORDER BY month NULLS LAST;

ROLLBACK;
