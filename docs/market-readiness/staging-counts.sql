-- Market readiness: counts from staging (read only, counts only)
--
-- 1. Tickets: how many carry a project, client, due date, owner and reviewer,
--    and how many were finished by the person who did the work.
-- 2. Failures of the last 30 days that the database records. Server logs hold
--    the rest; the app does not store failed background jobs.
--
-- Run in the Render shell:
--   psql "${DATABASE_URL%%\?*}" -P pager=off -f ../docs/market-readiness/staging-counts.sql
-- One READ ONLY transaction, always rolled back. Prints no name, email or ID.

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL timezone = 'UTC';

\echo '1. Tickets'
\echo '    self_approved = the recorded reviewer was an assignee. self_finished_no_review = an assignee moved it to DONE and no approval is recorded.'
WITH t AS (
  SELECT k.*,
    EXISTS (SELECT 1 FROM meetings m WHERE m."ticketId" = k.id) AS is_meeting,
    EXISTS (SELECT 1 FROM asset_requests a WHERE a."ticketId" = k.id) AS is_asset,
    EXISTS (SELECT 1 FROM meetings m WHERE m."ticketId" = k.id AND nullif(btrim(m."clientName"), '') IS NOT NULL) AS has_client,
    (k."assignedToId" IS NOT NULL OR EXISTS (SELECT 1 FROM ticket_assignees ta WHERE ta."ticketId" = k.id)) AS has_owner,
    EXISTS (SELECT 1 FROM review_cycle_logs r WHERE r."ticketId" = k.id AND r."reviewerId" IS NOT NULL) AS has_reviewer
  FROM tickets k
), ok AS (
  SELECT DISTINCT ON ("ticketId") "ticketId", "reviewerId", "assigneeId"
  FROM review_cycle_logs WHERE decision = 'APPROVED' ORDER BY "ticketId", "cycleNo" DESC
), done AS (
  SELECT DISTINCT ON ("ticketId") "ticketId", "changedById"
  FROM ticket_history WHERE field = 'status' AND "newValue" = 'DONE' ORDER BY "ticketId", "changedAt" DESC
), x AS (
  SELECT t.*, ok."ticketId" IS NOT NULL AS approved,
    (ok."reviewerId" = coalesce(ok."assigneeId", t."assignedToId")
      OR EXISTS (SELECT 1 FROM ticket_assignees ta WHERE ta."ticketId" = t.id AND ta."userId" = ok."reviewerId")) AS by_self,
    (done."changedById" = t."assignedToId"
      OR EXISTS (SELECT 1 FROM ticket_assignees ta WHERE ta."ticketId" = t.id AND ta."userId" = done."changedById")) AS done_by_self
  FROM t LEFT JOIN ok ON ok."ticketId" = t.id LEFT JOIN done ON done."ticketId" = t.id
)
SELECT g.period, count(x.id) AS tickets,
  count(*) FILTER (WHERE is_meeting) AS meeting,
  count(*) FILTER (WHERE is_asset) AS asset,
  count(*) FILTER (WHERE status IN ('PENDING_APPROVAL', 'OPEN', 'IN_PROGRESS', 'REVIEW')) AS open_now,
  count(*) FILTER (WHERE "projectId" IS NOT NULL) AS with_project,
  count(*) FILTER (WHERE has_client) AS client_text_from_meeting,
  count(*) FILTER (WHERE "dueDate" IS NOT NULL) AS with_due_date,
  count(*) FILTER (WHERE has_owner) AS with_owner,
  count(*) FILTER (WHERE has_reviewer) AS with_reviewer,
  count(*) FILTER (WHERE "reworkCount" > 0) AS sent_back,
  count(*) FILTER (WHERE status IN ('DONE', 'CLOSED')) AS finished,
  count(*) FILTER (WHERE status IN ('DONE', 'CLOSED') AND approved AND by_self) AS self_approved,
  count(*) FILTER (WHERE status IN ('DONE', 'CLOSED') AND NOT approved AND NOT is_meeting AND NOT is_asset AND done_by_self) AS self_finished_no_review
FROM (VALUES (1, 'all time', '-infinity'::timestamp), (2, 'created in last 90 days', now()::timestamp - interval '90 days')) g(n, period, since)
LEFT JOIN x ON x."createdAt" >= g.since
GROUP BY g.n, g.period ORDER BY g.n;

\echo '2. Projects'
SELECT count(*) AS projects, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM tickets t WHERE t."projectId" = p.id)) AS with_tickets,
  count(*) FILTER (WHERE EXISTS (SELECT 1 FROM tickets t WHERE t."projectId" = p.id AND t.status NOT IN ('DONE', 'CLOSED'))) AS with_open_tickets
FROM projects p;

\echo '3. Failures the database records, last 30 days (state rows show the position now)'
SELECT * FROM (
  SELECT 1 AS n, 'Phone alerts tried, not delivered' AS failure, count(*) AS count FROM notifications WHERE "pushAttemptedAt" >= now() - interval '30 days' AND "pushDeliveredAt" IS NULL
  UNION ALL SELECT 2, 'Phone alerts tried (all)', count(*) FROM notifications WHERE "pushAttemptedAt" >= now() - interval '30 days'
  UNION ALL SELECT 3, 'Phone devices switched off after failures', count(*) FROM push_subscriptions WHERE "disabledAt" >= now() - interval '30 days'
  UNION ALL SELECT 4, 'Invitation emails failed or skipped', count(*) FROM user_invitations WHERE "createdAt" >= now() - interval '30 days' AND "deliveryStatus" IN ('FAILED', 'SKIPPED')
  UNION ALL SELECT 5, 'Attendance imports failed', count(*) FROM attendance_import_batches WHERE "createdAt" >= now() - interval '30 days' AND status::text = 'FAILED'
  UNION ALL SELECT 6, 'Attendance import rows failed', coalesce(sum("failedRows"), 0) FROM attendance_import_batches WHERE "createdAt" >= now() - interval '30 days'
  UNION ALL SELECT 7, 'Department transfers failed or stuck', count(*) FROM department_transfers WHERE "updatedAt" >= now() - interval '30 days' AND status::text IN ('FAILED', 'REVIEW_REQUIRED')
  UNION ALL SELECT 8, 'Workdays closed by the system', count(*) FROM work_sessions WHERE "autoClosedAt" >= now() - interval '30 days'
  UNION ALL SELECT 9, 'Workdays from past days still open (now)', count(*) FROM work_sessions WHERE date < (now() AT TIME ZONE 'Asia/Kolkata')::date AND "loginAt" IS NOT NULL AND "logoutAt" IS NULL AND NOT "autoClosed"
  UNION ALL SELECT 10, 'Ticket timers running over 12 hours (now)', count(*) FROM ticket_time_logs WHERE "endedAt" IS NULL AND "startedAt" < now() - interval '12 hours'
  UNION ALL SELECT 11, 'Attendance days over 3 days old, not locked', count(*) FROM daily_attendance WHERE date BETWEEN (now() AT TIME ZONE 'Asia/Kolkata')::date - 30 AND (now() AT TIME ZONE 'Asia/Kolkata')::date - 4 AND NOT locked
  UNION ALL SELECT 12, 'Setup problems open (now)', count(*) FROM user_setup_issues WHERE status::text = 'OPEN'
) f ORDER BY n;

\echo '4. Days in the last 30 (not Sundays) with no attendance result for anyone: the nightly job did not run, or a holiday'
SELECT count(*) AS days_checked, count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM daily_attendance a WHERE a.date = d::date)) AS days_with_no_results
FROM generate_series((now() AT TIME ZONE 'Asia/Kolkata')::date - 30, (now() AT TIME ZONE 'Asia/Kolkata')::date - 1, interval '1 day') d
WHERE extract(dow FROM d) <> 0;

ROLLBACK;
