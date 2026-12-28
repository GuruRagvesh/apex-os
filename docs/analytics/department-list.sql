-- Department list for the department-head interviews (read only, counts only)
--
-- What each department records today. Department names are printed; no person is.
-- Run in the Render shell (staging now, production later, unchanged):
--   psql "${DATABASE_URL%%\?*}" -P pager=off -f ../docs/analytics/department-list.sql
-- One READ ONLY transaction, always rolled back. Prints no person's name, email,
-- ID or ticket number. Months are company months (Asia/Kolkata), last 12 months.
--
-- Tables read: users, departments, tickets, ticket_history, task_types, ticket_time_logs, meetings.
--
-- Headcount = active accounts today that have joined, by the department on the person,
-- without system and Testing accounts. Tickets belong to their owner's department.
-- Uses tickets = in the last 3 months a person owned a ticket raised or finished, or ran a timer.

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL timezone = 'UTC';  -- timestamps are stored in UTC without a zone

\echo 'Departments: headcount, finished work (last 3 months), top types, ticket use'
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
), people AS (
  SELECT u.id, coalesce(d.name, '(no department)') AS dept
  FROM users u LEFT JOIN departments d ON d.id = u."departmentId"
  WHERE NOT u."isSystemAccount" AND coalesce(d.name, '') <> 'Testing'
), staff AS (
  SELECT p.* FROM people p JOIN users u ON u.id = p.id
  WHERE u."isActive" AND (u."joiningDate" IS NULL OR u."joiningDate"::date <= (now() AT TIME ZONE 'Asia/Kolkata')::date)
), since AS (SELECT (now() AT TIME ZONE 'UTC') - interval '3 months' AS t
), done AS (
  SELECT p.dept, coalesce(tt.name, 'No type') AS type
  FROM finished f JOIN people p ON p.id = f."assignedToId" LEFT JOIN task_types tt ON tt.id = f."taskTypeId", since
  WHERE f.finished_at >= since.t
), top AS (
  SELECT dept, string_agg(type || ' ' || n, ', ' ORDER BY rn) AS types
  FROM (SELECT dept, type, count(*) AS n, row_number() OVER (PARTITION BY dept ORDER BY count(*) DESC, type) AS rn
        FROM done GROUP BY dept, type) x
  WHERE rn <= 3 GROUP BY dept
), users_of_tickets AS (
  SELECT c."assignedToId" AS id FROM counted c, since WHERE c."createdAt" >= since.t
  UNION SELECT f."assignedToId" FROM finished f, since WHERE f.finished_at >= since.t
  UNION SELECT l."userId" FROM ticket_time_logs l JOIN counted c ON c.id = l."ticketId", since WHERE l."startedAt" >= since.t
), depts AS (SELECT dept FROM staff UNION SELECT dept FROM done)
SELECT x.dept AS department,
       (SELECT count(*) FROM staff s WHERE s.dept = x.dept) AS headcount,
       (SELECT count(*) FROM done d WHERE d.dept = x.dept) AS finished_3_months,
       coalesce(top.types, '-') AS top_types,
       (SELECT count(*) FROM staff s WHERE s.dept = x.dept AND s.id IN (SELECT id FROM users_of_tickets)) AS people_using_tickets,
       CASE WHEN EXISTS (SELECT 1 FROM staff s WHERE s.dept = x.dept AND s.id IN (SELECT id FROM users_of_tickets)) THEN 'yes' ELSE 'no' END AS uses_tickets
FROM depts x LEFT JOIN top ON top.dept = x.dept ORDER BY headcount DESC, department;

ROLLBACK;
