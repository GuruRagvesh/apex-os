-- Stored days that approved leave would change, by month (read only, counts only)
--
-- Leave approved after its day was stored used to leave the day absent. New
-- approvals now update the day; past days are NOT repaired. This counts them so
-- the owner can decide. Run in the Render shell:
--   psql "${DATABASE_URL%%\?*}" -P pager=off -f ../docs/analytics/leave-days-to-update.sql
-- One READ ONLY transaction, always rolled back. Prints no person's name, email or ID.
--
-- Counted: ABSENT and LWP days with no leave behind them that an approved leave
-- request covers, and HALF_DAY days when that leave is a half day. The last 12
-- months up to yesterday, in company time. Left out: system and Testing accounts,
-- and days before joining or after the last working day.
--
-- Tables read: daily_attendance, leave_requests, attendance_month_closes,
-- attendance_regularizations, attendance_rule_versions, users, departments.

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL timezone = 'UTC';

\set days '(SELECT a.*, a.status::text AS st, to_char(a.date, ''YYYY-MM'') AS month, coalesce(c.status::text, ''OPEN'') AS month_status, l.leaves, l."isHalfDay", l.type, l.stage, EXISTS (SELECT 1 FROM attendance_regularizations r WHERE r."userId" = a."userId" AND r.date = a.date AND r."proposedStatus" IS NOT NULL AND ((r.status = ''HR_APPROVED'' AND r."hrDecisionAt" IS NOT NULL) OR (r.status = ''APPROVED'' AND r."applicationStatus" = ''APPLIED'')) AND EXISTS (SELECT 1 FROM attendance_rule_versions v WHERE v."effectiveFrom" <= a.date)) AS hr_decided FROM daily_attendance a JOIN users u ON u.id = a."userId" LEFT JOIN departments d ON d.id = u."departmentId" LEFT JOIN attendance_month_closes c ON c.month = to_char(a.date, ''YYYY-MM'') CROSS JOIN LATERAL (SELECT count(*) AS leaves, bool_and(q."isHalfDay") AS "isHalfDay", min(q.type::text) AS type, min(q."approvalStage"::text) AS stage FROM leave_requests q WHERE q."userId" = a."userId" AND q.status = ''APPROVED'' AND a.date BETWEEN (q."startDate" AT TIME ZONE ''UTC'' AT TIME ZONE ''Asia/Kolkata'')::date AND (q."endDate" AT TIME ZONE ''UTC'' AT TIME ZONE ''Asia/Kolkata'')::date) l WHERE l.leaves > 0 AND a."leaveRequestId" IS NULL AND (a.status::text IN (''ABSENT'', ''LWP'') OR (a.status::text = ''HALF_DAY'' AND l."isHalfDay")) AND NOT u."isSystemAccount" AND coalesce(d.name, '''') <> ''Testing'' AND a.date < (now() AT TIME ZONE ''Asia/Kolkata'')::date AND a.date >= (date_trunc(''month'', now() AT TIME ZONE ''Asia/Kolkata'') - interval ''11 months'')::date AND (u."joiningDate" IS NULL OR a.date >= u."joiningDate"::date) AND (u."lastWorkingDate" IS NULL OR a.date <= u."lastWorkingDate"::date))'

\echo '1. Days that would change, by month'
\echo '    would_change = the month is open, one leave covers the day and HR has not decided the day. This is what a repair would touch.'
\echo '    closed_month = payroll closed or sent: a repair would change nothing there, only list the day for HR.'
\echo '    needs_a_person = two approved leaves on the day, or HR already decided the day (open months).'
WITH d AS (SELECT *, CASE WHEN month_status IN ('FINALIZED', 'SENT') THEN 'closed' WHEN leaves > 1 OR hr_decided THEN 'person' ELSE 'change' END AS what FROM :days x)
SELECT coalesce(month, 'ALL') AS month, count(*) AS covered_by_leave,
       count(*) FILTER (WHERE what = 'change') AS would_change,
       count(DISTINCT "userId") FILTER (WHERE what = 'change') AS people,
       count(*) FILTER (WHERE what = 'closed') AS closed_month,
       count(*) FILTER (WHERE what = 'person') AS needs_a_person
FROM d GROUP BY ROLLUP (month) ORDER BY month NULLS LAST;

\echo '2. The would_change days only: what they are now and what they need'
\echo '    leave_not_complete = the leave itself also needs its approval stage set to COMPLETE first (old one-step approvals).'
\echo '    to_unpaid_leave = the leave is unpaid: the day stays unpaid but gets its leave. pay_cut_now = days with an unpaid part stored today.'
WITH d AS (SELECT * FROM :days x WHERE month_status NOT IN ('FINALIZED', 'SENT') AND leaves = 1 AND NOT hr_decided)
SELECT coalesce(month, 'ALL') AS month, count(*) AS would_change,
       count(*) FILTER (WHERE st = 'ABSENT') AS absent, count(*) FILTER (WHERE st = 'LWP') AS lwp, count(*) FILTER (WHERE st = 'HALF_DAY') AS half_day,
       count(*) FILTER (WHERE locked OR "evaluationState" = 'FINALIZED') AS locked,
       count(*) FILTER (WHERE stage <> 'COMPLETE') AS leave_not_complete,
       count(*) FILTER (WHERE type = 'UNPAID') AS to_unpaid_leave,
       count(*) FILTER (WHERE "lwpDeducted" > 0) AS pay_cut_now
FROM d GROUP BY ROLLUP (month) ORDER BY month NULLS LAST;

ROLLBACK;
