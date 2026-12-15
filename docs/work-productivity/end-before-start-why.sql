-- Workday "End before start": what wrote those end times? (read only, counts only)
--
-- Owner item 4, 15 Dec 2026. Run in the staging Render shell:
--   psql "$DATABASE_URL" -f docs/work-productivity/end-before-start-why.sql
-- Everything runs inside one READ ONLY transaction and is rolled back.
-- It prints counts, dates and clock times only: no names, emails or IDs.
--
-- "End before start" = a work session whose logoutAt is earlier than its
-- startWorkAt (work-analytics.definitions.ts hasImpossibleTimes). Times are
-- shown in the company timezone, Asia/Kolkata (the code's default).
--
-- What the code says (read 15 Dec, staging 0a7975d1):
--  * The 15-minute auto-close job (scheduler.service.ts autoCloseMidnightSessions)
--    ends a stale open session at "the session's date + workday_policy.autoCloseTime".
--    It does not look at when the session started.
--  * Until 3 Aug 2026 (55ae5361) nothing stopped that end from landing before the
--    start. Since then workday.service.ts clamps a still-open session's end to its
--    start. The repair scripts of 5 Jun (scripts/repair-workday-sessions.ts,
--    scripts/audit-workday-sessions.ts) set the same "date + autoCloseTime" end.
--  * So if autoCloseTime was ever set to 14:34, every session that started after
--    14:34 and was left open got logoutAt = 14:34 on its own date: before its start.
-- Sections C to F test that. G and H show the setting and when it was changed.

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';

-- The sessions that end before they start, used by every section below.
\set ebs '(SELECT s.*, (s."logoutAt" AT TIME ZONE ''Asia/Kolkata'') AS end_local, (s."startWorkAt" AT TIME ZONE ''Asia/Kolkata'') AS start_local, (s."autoClosedAt" AT TIME ZONE ''Asia/Kolkata'') AS closed_local, (s."updatedAt" AT TIME ZONE ''Asia/Kolkata'') AS updated_local FROM work_sessions s JOIN users u ON u.id = s."userId" AND u."isSystemAccount" = false WHERE s."startWorkAt" IS NOT NULL AND s."logoutAt" IS NOT NULL AND s."logoutAt" < s."startWorkAt")'

\echo 'A. How many sessions end before they start, people and days'
SELECT count(*) AS sessions, count(DISTINCT "userId") AS people, count(DISTINCT date) AS days,
       min(date) AS first_day, max(date) AS last_day
FROM :ebs ebs;

\echo 'B. End clock time (company time), most common first'
SELECT to_char(end_local, 'HH24:MI:SS') AS end_time, count(*) AS sessions,
       count(DISTINCT "userId") AS people, count(DISTINCT date) AS days
FROM :ebs ebs GROUP BY 1 ORDER BY 2 DESC, 1;

\echo 'C. How they were closed (status, closure reason, auto-closed flag)'
SELECT status, coalesce("closureReason", '(none)') AS closure_reason, "autoClosed" AS auto_closed, count(*) AS sessions
FROM :ebs ebs GROUP BY 1, 2, 3 ORDER BY 4 DESC;

\echo 'D. End on the session''s own date, at a clock time earlier than the start? (the "date + autoCloseTime" pattern)'
SELECT (end_local::date = date) AS end_on_session_date,
       (end_local::time < start_local::time) AS end_time_before_start_time,
       count(*) AS sessions
FROM :ebs ebs GROUP BY 1, 2 ORDER BY 3 DESC;

\echo 'E. When the close was written: auto-close stamp and last update (company time), before or after the 3 Aug clamp'
SELECT to_char(closed_local, 'YYYY-MM-DD HH24:MI') AS auto_closed_at,
       to_char(updated_local, 'YYYY-MM-DD HH24:MI') AS last_updated,
       (closed_local < timestamp '2026-08-03') AS before_clamp_fix,
       count(*) AS sessions
FROM :ebs ebs GROUP BY 1, 2, 3 ORDER BY 1 NULLS LAST, 2;

\echo 'F. Attendance events recorded on those sessions (type and source)'
SELECT e."eventType" AS event_type, e.source, count(*) AS events,
       min(to_char(e."timestamp" AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI')) AS first_at,
       max(to_char(e."timestamp" AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI')) AS last_at
FROM attendance_events e JOIN :ebs ebs ON ebs.id = e."workSessionId"
GROUP BY 1, 2 ORDER BY 3 DESC;

\echo 'G. The workday policy now (auto-close switch and time) and when it was last saved'
SELECT value->>'autoClose' AS auto_close, value->>'autoCloseTime' AS auto_close_time,
       to_char("updatedAt" AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') AS last_saved
FROM app_settings WHERE key = 'workday_policy';

\echo 'H. Every recorded change to the workday policy (dates only; the log keeps no values)'
SELECT to_char("timestamp" AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') AS changed_at, count(*) AS changes
FROM operational_events
WHERE "entityType" = 'Setting' AND "entityId" = 'workday_policy' AND action = 'SETTINGS_UPDATED'
GROUP BY 1 ORDER BY 1;

\echo 'I. Same end clock time on sessions that do NOT end before start (was 14:34 a common cut-off?)'
SELECT to_char(s."logoutAt" AT TIME ZONE 'Asia/Kolkata', 'HH24:MI:SS') AS end_time,
       s."autoClosed" AS auto_closed, coalesce(s."closureReason", '(none)') AS closure_reason, count(*) AS sessions
FROM work_sessions s
WHERE s."logoutAt" IS NOT NULL
  AND to_char(s."logoutAt" AT TIME ZONE 'Asia/Kolkata', 'HH24:MI:SS') IN (SELECT to_char(end_local, 'HH24:MI:SS') FROM :ebs ebs)
GROUP BY 1, 2, 3 ORDER BY 4 DESC LIMIT 20;

ROLLBACK;
