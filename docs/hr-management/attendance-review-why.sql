-- HR Attendance: why days are not final or need review (read only, counts only).
--
-- Run in the staging Render shell, and the same file on production after release 1, for example:
--   psql "$DATABASE_URL" -f docs/hr-management/attendance-review-why.sql
-- Everything runs inside one READ ONLY transaction and is rolled back.
-- It prints counts and setting switches only: no names, emails, IDs or amounts.
--
-- "Not final" = the day is not locked (CALCULATED or NEEDS_REVIEW). Days are
-- locked by the 02:00 job only when attendance_v2 is in official mode.
-- NEEDS_REVIEW days are left out of the monthly report's attendance % (shown
-- as Unresolved / To check), never counted as absent.

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';

\echo 'A. Attendance processing mode (only OFFICIAL finalizes days at 02:00)'
SELECT key,
       value->>'automaticEvaluationEnabled' AS automatic,
       value->>'shadowEnabled'              AS shadow,
       value->>'officialWriteEnabled'       AS official
FROM app_settings WHERE key = 'attendance_v2';

\echo 'B. Needs-review days by month and reason'
SELECT to_char(d.date, 'YYYY-MM') AS month, coalesce(d."calculationReason", '(none)') AS reason, count(*) AS days
FROM daily_attendance d JOIN users u ON u.id = d."userId" AND u."isSystemAccount" = false
WHERE d."evaluationState" = 'NEEDS_REVIEW' AND d.date >= date_trunc('month', now()) - interval '5 months'
GROUP BY 1, 2 ORDER BY 1, 3 DESC;

\echo 'C. Needs-review days by month and flag'
SELECT to_char(d.date, 'YYYY-MM') AS month, f.flag, count(*) AS days
FROM daily_attendance d JOIN users u ON u.id = d."userId" AND u."isSystemAccount" = false
CROSS JOIN LATERAL unnest(CASE WHEN cardinality(d."exceptionFlags") = 0 THEN ARRAY['(no flag)'] ELSE d."exceptionFlags" END) AS f(flag)
WHERE d."evaluationState" = 'NEEDS_REVIEW' AND d.date >= date_trunc('month', now()) - interval '5 months'
GROUP BY 1, 2 ORDER BY 1, 3 DESC;

\echo 'D. Months closed for payroll'
SELECT month, status FROM attendance_month_closes ORDER BY month DESC LIMIT 6;

ROLLBACK;
