-- KPI 12: attendance and leave (read only, counts only)
--
-- Person-days by month: working, present, late, leave, absent.
-- Run in the Render shell (staging now, production later, unchanged):
--   psql "${DATABASE_URL%%\?*}" -P pager=off -f ../docs/analytics/kpi-12-attendance.sql
-- One READ ONLY transaction, always rolled back. Prints no person's name, email,
-- ID or ticket number. Months are company months (Asia/Kolkata), last 12 months.
--
-- Tables read: daily_attendance, leave_requests, users, departments.
--
-- Same day rules as the monthly attendance report (console/export/report-assembler.ts,
-- resolveDay), read from the stored day results:
--  * working day: any stored day that is not WEEKLY_OFF or HOLIDAY;
--  * present: PRESENT, LATE or LATE_EXEMPTED. late: present, with a punch-in and late minutes;
--  * on leave: LEAVE, or LWP from approved unpaid leave; an approved half-day leave is 0.5;
--  * absent: ABSENT, or any other LWP (the unreported-absence rule);
--  * to check: NEEDS_REVIEW, or a missing punch, location, face or correction status.
-- Left out: today, days before joining or after leaving, system and Testing accounts.
-- Two things the report does that SQL here cannot, because the business calendar is
-- worked out in code: (1) a working day nobody evaluated is Unresolved in the report but
-- has no stored row (Section B estimates these); (2) an absence stored on a calendar day
-- off is held for review there and counts as absent here. Read these as close to, not a
-- replacement for, the monthly report.
-- Apex has no "unplanned absence". Section A shows its two possible parts: absent with no
-- leave, and leave applied for on the day itself or later. The KPI page must pick.

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL timezone = 'UTC';  -- timestamps are stored in UTC without a zone

\echo 'A. Person-days by month'
WITH people AS (
  SELECT u.id, u."joiningDate"::date AS joined, u."lastWorkingDate"::date AS last_day
  FROM users u LEFT JOIN departments d ON d.id = u."departmentId"
  WHERE NOT u."isSystemAccount" AND coalesce(d.name, '') <> 'Testing'
), days AS (
  SELECT a.*, a.status::text AS st, to_char(a.date, 'YYYY-MM') AS month,
         (a."evaluationState" = 'NEEDS_REVIEW' OR a.status IN ('MISSING_PUNCH', 'PENDING_REGULARIZATION', 'GEO_MISMATCH', 'FACE_MISSING')) AS to_check,
         (l."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date >= a.date AS applied_late
  FROM daily_attendance a
  JOIN people p ON p.id = a."userId"
  LEFT JOIN leave_requests l ON l.id = a."leaveRequestId"
  WHERE a.date < (now() AT TIME ZONE 'Asia/Kolkata')::date
    AND a.date >= (date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') - interval '11 months')::date
    AND (p.joined IS NULL OR a.date >= p.joined) AND (p.last_day IS NULL OR a.date <= p.last_day)
), judged AS (
  SELECT month, "userId", to_check,
         st IN ('PRESENT', 'LATE', 'LATE_EXEMPTED') AND NOT to_check AS present,
         st = 'HALF_DAY' AND NOT to_check AS half_day,
         st = 'HALF_DAY' AND NOT to_check AND coalesce("calculationReason", '') = 'APPROVED_HALF_DAY_LEAVE' AS half_leave,
         (st = 'LEAVE' OR (st = 'LWP' AND coalesce("calculationReason", '') = 'APPROVED_UNPAID_LEAVE')) AND NOT to_check AS on_leave,
         (st = 'ABSENT' OR (st = 'LWP' AND coalesce("calculationReason", '') <> 'APPROVED_UNPAID_LEAVE')) AND NOT to_check AS absent,
         "punchInAt" IS NOT NULL AND "lateMinutes" > 0 AS late_in, applied_late
  FROM days WHERE st NOT IN ('WEEKLY_OFF', 'HOLIDAY')
)
SELECT coalesce(month, 'ALL') AS month, count(DISTINCT "userId") AS people, count(*) AS working_days,
       count(*) FILTER (WHERE present) AS present,
       count(*) FILTER (WHERE present AND late_in) AS of_which_late,
       count(*) FILTER (WHERE half_day) AS half_days,
       count(*) FILTER (WHERE on_leave) + 0.5 * count(*) FILTER (WHERE half_leave) AS on_leave,
       count(*) FILTER (WHERE absent) AS absent_no_leave,
       count(*) FILTER (WHERE (on_leave OR half_leave) AND applied_late) AS leave_applied_same_day_or_later,
       count(*) FILTER (WHERE to_check) AS to_check
FROM judged GROUP BY ROLLUP (month) ORDER BY month NULLS LAST;

\echo 'B. How complete the day results are (an estimate: a day counts as working when most stored results that day are)'
WITH people AS (
  SELECT u.id, u."isActive", u."joiningDate"::date AS joined, u."lastWorkingDate"::date AS last_day
  FROM users u LEFT JOIN departments d ON d.id = u."departmentId"
  WHERE NOT u."isSystemAccount" AND coalesce(d.name, '') <> 'Testing'
), dates AS (
  SELECT a.date, to_char(a.date, 'YYYY-MM') AS month,
         count(*) FILTER (WHERE a.status NOT IN ('WEEKLY_OFF', 'HOLIDAY')) * 2 > count(*) AS working
  FROM daily_attendance a JOIN people p ON p.id = a."userId"
  WHERE a.date < (now() AT TIME ZONE 'Asia/Kolkata')::date
    AND a.date >= (date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') - interval '11 months')::date
  GROUP BY a.date
)
SELECT d.month, count(DISTINCT d.date) AS dates_with_results,
       count(DISTINCT d.date) FILTER (WHERE d.working) AS working_dates,
       count(*) FILTER (WHERE d.working AND a.id IS NULL) AS person_days_with_no_result
FROM dates d
JOIN people p ON (p.joined IS NULL OR d.date >= p.joined)
  AND (p.last_day IS NULL OR d.date <= p.last_day) AND (p."isActive" OR p.last_day IS NOT NULL)
LEFT JOIN daily_attendance a ON a."userId" = p.id AND a.date = d.date
GROUP BY d.month ORDER BY d.month;

ROLLBACK;
