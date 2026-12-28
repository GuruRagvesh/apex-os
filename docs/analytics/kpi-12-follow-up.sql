-- KPI 12 and 14 follow-up: late, absent and "never ended" (read only, counts only)
--
-- Three checks on figures that looked wrong in run-all.sql.
-- Run in the Render shell (staging now, production later, unchanged):
--   psql "${DATABASE_URL%%\?*}" -P pager=off -f ../docs/analytics/kpi-12-follow-up.sql
-- One READ ONLY transaction, always rolled back. Prints no person's name, email,
-- ID or ticket number.
--
-- Tables read: daily_attendance, shift_policies, attendance_rule_versions,
-- attendance_regularizations, unreported_absence_decisions, leave_requests,
-- work_sessions, break_logs, app_settings, users, departments.
--
-- Times are stored in UTC without a zone, so company time is always
--   AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata'
-- (one AT TIME ZONE 'Asia/Kolkata' alone is wrong by 5 h 30 min).
-- Left out everywhere: system and Testing accounts, unless a line says otherwise.

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL timezone = 'UTC';

-- The people and stored days every attendance section uses (same limits as KPI 12).
\set days '(SELECT a.*, a.status::text AS st, to_char(a.date, ''YYYY-MM'') AS month, coalesce(a."calculationReason", ''(none)'') AS reason FROM daily_attendance a JOIN users u ON u.id = a."userId" LEFT JOIN departments d ON d.id = u."departmentId" WHERE NOT u."isSystemAccount" AND coalesce(d.name, '''') <> ''Testing'' AND a.date < (now() AT TIME ZONE ''Asia/Kolkata'')::date AND a.date >= (date_trunc(''month'', now() AT TIME ZONE ''Asia/Kolkata'') - interval ''11 months'')::date AND (u."joiningDate" IS NULL OR a.date >= u."joiningDate"::date) AND (u."lastWorkingDate" IS NULL OR a.date <= u."lastWorkingDate"::date))'
-- Approved leave with its first and last day in company time.
\set approved '(SELECT l.*, (l."startDate" AT TIME ZONE ''UTC'' AT TIME ZONE ''Asia/Kolkata'')::date AS first_day, (l."endDate" AT TIME ZONE ''UTC'' AT TIME ZONE ''Asia/Kolkata'')::date AS last_day, (l."approvedAt" AT TIME ZONE ''UTC'' AT TIME ZONE ''Asia/Kolkata'')::date AS approved_on FROM leave_requests l WHERE l.status = ''APPROVED'')'

\echo '1a. Late: present days with a punch-in, stored minutes against the clock in company time'
\echo '    stored_late = what KPI 12 counted. after_shift_start / after_grace = worked out here from the punch-in and that day''s shift.'
\echo '    if_read_as_utc = what after_grace would be if the punch-in were wrongly read without the 5 h 30 min.'
WITH p AS (
  SELECT d.month, d."lateMinutes", s.id AS shift_id, s."graceMinutes" AS grace, s."startTime"::time AS starts,
         d."punchInAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata' AS in_ist, d."punchInAt" AS in_utc, d.date
  FROM :days d LEFT JOIN shift_policies s ON s.id = d."shiftPolicyId"
  WHERE d.st IN ('PRESENT', 'LATE', 'LATE_EXEMPTED') AND d."evaluationState" <> 'NEEDS_REVIEW' AND d."punchInAt" IS NOT NULL
)
SELECT coalesce(month, 'ALL') AS month, count(*) AS present_days,
       count(*) FILTER (WHERE "lateMinutes" > 0) AS stored_late,
       round(100.0 * count(*) FILTER (WHERE "lateMinutes" > 0) / count(*), 1) AS stored_late_pct,
       count(shift_id) AS with_a_shift,
       count(*) FILTER (WHERE in_ist > date + starts) AS after_shift_start,
       round(100.0 * count(*) FILTER (WHERE in_ist > date + starts) / nullif(count(shift_id), 0), 1) AS after_shift_start_pct,
       count(*) FILTER (WHERE in_ist > date + starts + make_interval(mins => grace)) AS after_grace,
       round(100.0 * count(*) FILTER (WHERE in_ist > date + starts + make_interval(mins => grace)) / nullif(count(shift_id), 0), 1) AS after_grace_pct,
       round(100.0 * count(*) FILTER (WHERE in_utc > date + starts + make_interval(mins => grace)) / nullif(count(shift_id), 0), 1) AS if_read_as_utc_pct,
       count(*) FILTER (WHERE in_ist::date <> date) AS punch_in_on_another_date,
       to_char(percentile_disc(0.5) WITHIN GROUP (ORDER BY in_ist::time), 'HH24:MI') AS middle_punch_in
FROM p GROUP BY ROLLUP (month) ORDER BY month NULLS LAST;

\echo '1b. Punch-in hour (company time) and where the time came from'
\echo '    Most punch-ins from 14:00 on would mean 5 h 30 min was added twice; most before 06:00 that it was never added.'
WITH p AS (
  SELECT extract(hour FROM d."punchInAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::int AS hour, d."lateMinutes",
         CASE WHEN r."entrySource" IN ('BULK_IMPORT', 'HISTORICAL_IMPORT') THEN 'import'
              WHEN r.id IS NOT NULL THEN 'correction'
              WHEN d."punchInEvidenceId" IS NOT NULL THEN 'punch' ELSE 'session' END AS source
  FROM :days d LEFT JOIN attendance_regularizations r ON r.id = d."lastRegularizationId"
  WHERE d.st IN ('PRESENT', 'LATE', 'LATE_EXEMPTED') AND d."evaluationState" <> 'NEEDS_REVIEW' AND d."punchInAt" IS NOT NULL
)
SELECT coalesce(lpad(hour::text, 2, '0') || ':00', 'ALL') AS punch_in_hour, count(*) AS days,
       count(*) FILTER (WHERE "lateMinutes" > 0) AS stored_late,
       count(*) FILTER (WHERE source = 'import') AS from_import,
       count(*) FILTER (WHERE source = 'correction') AS from_correction,
       count(*) FILTER (WHERE source = 'punch') AS from_punch,
       count(*) FILTER (WHERE source = 'session') AS from_work_session
FROM p GROUP BY ROLLUP (hour) ORDER BY hour NULLS LAST;

\echo '1c. The limits in use: shift start and grace on those days, then the saved attendance rules'
SELECT coalesce(s."startTime", '(no shift on the day)') AS shift_start, s."graceMinutes" AS grace_minutes,
       d."ruleVersionId" IS NOT NULL AS under_saved_rules, count(*) AS days,
       count(*) FILTER (WHERE d."lateMinutes" > 0) AS stored_late
FROM :days d LEFT JOIN shift_policies s ON s.id = d."shiftPolicyId"
WHERE d.st IN ('PRESENT', 'LATE', 'LATE_EXEMPTED') AND d."punchInAt" IS NOT NULL
GROUP BY 1, 2, 3 ORDER BY 4 DESC;
SELECT version, "effectiveFrom" AS from_date, rules->'arrival'->>'standardUntil' AS on_time_until,
       rules->'arrival'->>'flexibleUntil' AS flexible_until, rules->'arrival'->>'lateUntil' AS late_until
FROM attendance_rule_versions ORDER BY version;

\echo '2a. Absent and unpaid days since April: what wrote them'
\echo '    by_absence_job = the 01:00 job''s own decision on the day. Evaluation hour (company time): 00 = nightly pass, 01 = 01:00 job, 10-20 = hourly pass, others = by hand or import.'
SELECT d.month, d.st AS status, d.reason,
       CASE WHEN r."entrySource" IN ('BULK_IMPORT', 'HISTORICAL_IMPORT') THEN 'import'
            WHEN r.id IS NOT NULL THEN 'correction' ELSE 'evaluation' END AS written_through,
       count(*) AS person_days, count(DISTINCT d."userId") AS people,
       count(*) FILTER (WHERE u.outcome = 'APPLIED') AS by_absence_job,
       count(*) FILTER (WHERE u.outcome = 'SKIPPED_SETTLED') AS job_left_as_is,
       count(*) FILTER (WHERE extract(hour FROM e.at) = 0) AS evaluated_00,
       count(*) FILTER (WHERE extract(hour FROM e.at) = 1) AS evaluated_01,
       count(*) FILTER (WHERE extract(hour FROM e.at) BETWEEN 10 AND 20) AS evaluated_10_20,
       count(*) FILTER (WHERE extract(hour FROM e.at) NOT IN (0, 1) AND extract(hour FROM e.at) NOT BETWEEN 10 AND 20) AS evaluated_other,
       count(*) FILTER (WHERE d.locked) AS locked
FROM :days d
LEFT JOIN attendance_regularizations r ON r.id = d."lastRegularizationId"
LEFT JOIN unreported_absence_decisions u ON u."userId" = d."userId" AND u."businessDate" = d.date
CROSS JOIN LATERAL (SELECT d."evaluatedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata' AS at) e
WHERE d.st IN ('ABSENT', 'LWP') AND d.date >= '2026-04-01'
GROUP BY 1, 2, 3, 4 ORDER BY 1, 5 DESC;

\echo '2b. Absent or unpaid days since April that an APPROVED leave request covers'
\echo '    wrongly_absent leaves out approved unpaid leave, which is rightly unpaid. not_complete = approved, but its approval stage is not COMPLETE, so attendance ignores it.'
WITH hit AS (
  SELECT d.month, d.reason, d.date, d."lwpDeducted", l."approvalStage"::text AS stage, l.approved_on, l."isHalfDay", u.outcome
  FROM :days d
  LEFT JOIN unreported_absence_decisions u ON u."userId" = d."userId" AND u."businessDate" = d.date
  LEFT JOIN LATERAL (
    SELECT * FROM :approved l WHERE l."userId" = d."userId" AND d.date BETWEEN l.first_day AND l.last_day
    ORDER BY (l."approvalStage" = 'COMPLETE') DESC, l."createdAt" LIMIT 1
  ) l ON true
  WHERE d.st IN ('ABSENT', 'LWP') AND d.date >= '2026-04-01'
)
SELECT coalesce(month, 'ALL') AS month, count(*) AS absent_or_unpaid, count(stage) AS covered_by_approved_leave,
       count(stage) FILTER (WHERE reason = 'APPROVED_UNPAID_LEAVE') AS approved_unpaid_leave,
       count(stage) FILTER (WHERE reason <> 'APPROVED_UNPAID_LEAVE') AS wrongly_absent,
       count(stage) FILTER (WHERE reason <> 'APPROVED_UNPAID_LEAVE' AND "lwpDeducted" > 0) AS of_which_pay_cut,
       count(stage) FILTER (WHERE reason <> 'APPROVED_UNPAID_LEAVE' AND stage <> 'COMPLETE') AS of_which_not_complete,
       count(stage) FILTER (WHERE reason <> 'APPROVED_UNPAID_LEAVE' AND stage = 'COMPLETE' AND approved_on > date) AS of_which_approved_after_the_day,
       count(stage) FILTER (WHERE reason <> 'APPROVED_UNPAID_LEAVE' AND outcome = 'APPLIED') AS of_which_by_absence_job
FROM hit GROUP BY ROLLUP (month) ORDER BY month NULLS LAST;

\echo '2c. The other way round: every day of approved leave since April (up to yesterday), and what attendance says about it'
SELECT to_char(g.day, 'YYYY-MM') AS month, l."approvalStage"::text AS approval_stage,
       coalesce(d.status::text, '(no attendance result)') AS attendance_says, coalesce(d."calculationReason", '-') AS reason, count(*) AS person_days
FROM :approved l
JOIN users u ON u.id = l."userId" AND NOT u."isSystemAccount"
LEFT JOIN departments dp ON dp.id = u."departmentId"
CROSS JOIN LATERAL generate_series(greatest(l.first_day, date '2026-04-01'), least(l.last_day, (now() AT TIME ZONE 'Asia/Kolkata')::date - 1), interval '1 day') AS g(day)
LEFT JOIN daily_attendance d ON d."userId" = l."userId" AND d.date = g.day::date
WHERE coalesce(dp.name, '') <> 'Testing'
GROUP BY 1, 2, 3, 4 ORDER BY 1, 5 DESC;

\echo '2d. All leave requests by status and approval stage (system and Testing accounts included)'
SELECT status::text, "approvalStage"::text AS approval_stage, "routingSnapshotId" IS NOT NULL AS has_a_routed_approver,
       count(*) AS requests, to_char(min("createdAt"), 'YYYY-MM') AS first_made, to_char(max("createdAt"), 'YYYY-MM') AS last_made
FROM leave_requests GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;

\echo '3a. Work sessions still marked as running (LOGGED_IN, WORKING, ON_BREAK, IDLE), all accounts, all dates: why KPI 14 does not call them never ended'
\echo '    KPI 14 looks at the end time, not at the status. The first reason that fits is shown.'
SELECT s.status,
       CASE WHEN u."isSystemAccount" THEN 'system account'
            WHEN coalesce(d.name, '') = 'Testing' THEN 'Testing account'
            WHEN s.date >= (now() AT TIME ZONE 'Asia/Kolkata')::date THEN 'today or later'
            WHEN s.date < (date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') - interval '11 months')::date THEN 'older than 12 months'
            WHEN s."startWorkAt" IS NULL THEN 'work never started'
            WHEN s."logoutAt" IS NOT NULL THEN 'has an end time, only the status is stale'
            WHEN EXISTS (SELECT 1 FROM work_sessions x WHERE x."userId" = s."userId" AND x.date = s.date AND x."startWorkAt" IS NOT NULL
                           AND (x."autoClosed" OR x."closureReason" = 'AUTO_LOGOUT_INACTIVE')) THEN 'counted as auto-closed that day'
            ELSE 'should have been counted' END AS why_not_counted,
       count(*) AS sessions, count(*) FILTER (WHERE s."logoutAt" IS NULL) AS no_end_time,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM break_logs b WHERE b."workSessionId" = s.id AND b."endAt" IS NULL AND b."breakType"::text = 'MEETING')) AS in_an_open_meeting,
       min(s.date) AS first_day, max(s.date) AS last_day
FROM work_sessions s JOIN users u ON u.id = s."userId" LEFT JOIN departments d ON d.id = u."departmentId"
WHERE s.status IN ('LOGGED_IN', 'WORKING', 'ON_BREAK', 'IDLE')
GROUP BY 1, 2 ORDER BY 3 DESC;

\echo '3b. The auto-close switch (blank = on, 23:59)'
SELECT value->>'autoClose' AS auto_close, value->>'autoCloseTime' AS auto_close_time FROM app_settings WHERE key = 'workday_policy';

ROLLBACK;
