-- Attendance month coverage, Jul-Dec 2026: where each month's attendance came from.
--
-- Run (staging Render Shell, and the same file on production before release):
--   psql "$DATABASE_URL" -f docs/hr-management/attendance-month-coverage.sql
--
-- Read-only: the whole file runs inside BEGIN READ ONLY ... ROLLBACK, so the
-- database refuses any write. Counts only: no names, emails or employee IDs.
--
-- The same file is safe on staging and on production. If a table does not
-- exist yet on one of them (an unreleased migration), only that section prints
-- an error; ON_ERROR_ROLLBACK lets the remaining sections still run.
--
-- What it answers:
--   A  Which of the source tables exist, and how many migrations are applied.
--   B  Live punches per month: punch evidence (the current punch store),
--      workday sessions and work-status events, each with distinct people.
--   C  Imported sheet rows per month (attendance import), by apply state, and
--      the corrections an import created (BULK_IMPORT / HISTORICAL_IMPORT).
--   D  Day records per month, and how each one is backed: by live punches,
--      by an import correction, by another correction, or by nothing
--      (no punch, no session, no correction); D2 splits those by day status,
--      so weekly offs, holidays and leave are not mistaken for missing punches.
--   E  People with day records in the month who have zero punches and zero
--      workday sessions in that month.
--
-- Months are calendar months of the business date. Event timestamps are
-- stored in UTC and are converted to Asia/Kolkata before picking the month.
-- System accounts are excluded everywhere.

\set ON_ERROR_ROLLBACK on
\pset footer off

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';

\echo 'A. Source tables present, and applied migrations'
SELECT t AS table_name, to_regclass(t) IS NOT NULL AS present
FROM unnest(ARRAY['attendance_punch_evidence', 'work_sessions', 'attendance_events',
                  'attendance_import_batches', 'attendance_import_rows',
                  'attendance_regularizations', 'daily_attendance']) AS t;
SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS migrations_applied,
       max(migration_name) AS latest_migration
FROM _prisma_migrations;

\echo 'B. Live punches per month (punch evidence, workday sessions, work-status events)'
WITH months AS (
  SELECT generate_series(date '2026-07-01', date '2026-12-01', interval '1 month')::date AS m
),
staff AS (SELECT id FROM users WHERE "isSystemAccount" = false),
pe AS (
  SELECT date_trunc('month', p."businessDate")::date AS m,
         count(*) AS punches, count(DISTINCT p."userId") AS people
  FROM attendance_punch_evidence p JOIN staff s ON s.id = p."userId"
  WHERE p."businessDate" >= date '2026-07-01' AND p."businessDate" < date '2027-01-01'
  GROUP BY 1
),
ws AS (
  SELECT date_trunc('month', w.date)::date AS m,
         count(*) AS sessions, count(DISTINCT w."userId") AS people
  FROM work_sessions w JOIN staff s ON s.id = w."userId"
  WHERE w.date >= date '2026-07-01' AND w.date < date '2027-01-01'
  GROUP BY 1
),
ev AS (
  SELECT date_trunc('month', (e."timestamp" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date AS m,
         count(*) AS events, count(DISTINCT e."userId") AS people
  FROM attendance_events e JOIN staff s ON s.id = e."userId"
  WHERE e."timestamp" >= timestamp '2026-06-30 18:30' AND e."timestamp" < timestamp '2026-12-31 18:30'
  GROUP BY 1
)
SELECT to_char(months.m, 'YYYY-MM') AS month,
       coalesce(pe.punches, 0)  AS punch_evidence,  coalesce(pe.people, 0) AS punch_people,
       coalesce(ws.sessions, 0) AS workday_sessions, coalesce(ws.people, 0) AS session_people,
       coalesce(ev.events, 0)   AS status_events,   coalesce(ev.people, 0) AS event_people
FROM months
LEFT JOIN pe ON pe.m = months.m
LEFT JOIN ws ON ws.m = months.m
LEFT JOIN ev ON ev.m = months.m
ORDER BY months.m;

\echo 'C1. Imported sheet rows per month, by apply state'
WITH months AS (
  SELECT generate_series(date '2026-07-01', date '2026-12-01', interval '1 month')::date AS m
),
r AS (
  SELECT date_trunc('month', "businessDate")::date AS m,
         count(*) AS rows_total,
         count(*) FILTER (WHERE "applyState" = 'APPLIED')       AS applied,
         count(*) FILTER (WHERE "applyState" = 'PENDING')       AS pending,
         count(*) FILTER (WHERE "applyState" = 'SKIPPED_STALE') AS skipped_stale,
         count(*) FILTER (WHERE "applyState" = 'FAILED')        AS failed,
         count(*) FILTER (WHERE classification = 'KEPT')        AS kept_not_applied,
         count(DISTINCT "userId")                               AS people
  FROM attendance_import_rows
  WHERE "businessDate" >= date '2026-07-01' AND "businessDate" < date '2027-01-01'
  GROUP BY 1
)
SELECT to_char(months.m, 'YYYY-MM') AS month,
       coalesce(rows_total, 0) AS sheet_rows, coalesce(applied, 0) AS applied,
       coalesce(pending, 0) AS pending, coalesce(skipped_stale, 0) AS skipped_stale,
       coalesce(failed, 0) AS failed, coalesce(kept_not_applied, 0) AS kept_not_applied,
       coalesce(people, 0) AS people
FROM months LEFT JOIN r ON r.m = months.m
ORDER BY months.m;

\echo 'C2. Import batches by status (all time)'
SELECT status, count(*) AS batches,
       min("periodFrom") AS earliest_period_from, max("periodTo") AS latest_period_to
FROM attendance_import_batches
GROUP BY status ORDER BY status;

\echo 'C3. Corrections per month, by entry source and status'
SELECT to_char(date_trunc('month', g.date), 'YYYY-MM') AS month,
       g."entrySource" AS entry_source, g.status, count(*) AS corrections
FROM attendance_regularizations g
JOIN users u ON u.id = g."userId" AND u."isSystemAccount" = false
WHERE g.date >= date '2026-07-01' AND g.date < date '2027-01-01'
GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;

\echo 'D. Day records per month, and what backs each one'
WITH d AS (
  SELECT date_trunc('month', d.date)::date AS m, d."evaluationState" AS state,
         (d."punchInEvidenceId" IS NOT NULL OR d."punchOutEvidenceId" IS NOT NULL
          OR cardinality(d."workSessionIds") > 0)                      AS has_live,
         g."entrySource"                                               AS corr_source
  FROM daily_attendance d
  JOIN users u ON u.id = d."userId" AND u."isSystemAccount" = false
  LEFT JOIN attendance_regularizations g ON g.id = d."lastRegularizationId"
  WHERE d.date >= date '2026-07-01' AND d.date < date '2027-01-01'
)
SELECT to_char(m, 'YYYY-MM') AS month,
       count(*)                                                        AS day_records,
       count(*) FILTER (WHERE has_live)                                AS live_punch_or_session,
       count(*) FILTER (WHERE corr_source IN ('BULK_IMPORT', 'HISTORICAL_IMPORT')) AS from_sheet_import,
       count(*) FILTER (WHERE corr_source IS NOT NULL
                          AND corr_source NOT IN ('BULK_IMPORT', 'HISTORICAL_IMPORT')) AS from_other_correction,
       count(*) FILTER (WHERE NOT has_live AND corr_source IS NULL)    AS nothing_behind_it,
       count(*) FILTER (WHERE state = 'CALCULATED')                    AS calculated,
       count(*) FILTER (WHERE state = 'NEEDS_REVIEW')                  AS needs_review,
       count(*) FILTER (WHERE state = 'FINALIZED')                     AS finalized
FROM d GROUP BY m ORDER BY m;

\echo 'D2. Day records with nothing behind them, by day status'
SELECT to_char(date_trunc('month', d.date), 'YYYY-MM') AS month, d.status::text AS day_status, count(*) AS day_records
FROM daily_attendance d
JOIN users u ON u.id = d."userId" AND u."isSystemAccount" = false
WHERE d.date >= date '2026-07-01' AND d.date < date '2027-01-01'
  AND d."punchInEvidenceId" IS NULL AND d."punchOutEvidenceId" IS NULL
  AND cardinality(d."workSessionIds") = 0 AND d."lastRegularizationId" IS NULL
GROUP BY 1, 2 ORDER BY 1, 2;

\echo 'E. People with day records but zero punches and zero workday sessions in the month'
WITH months AS (
  SELECT generate_series(date '2026-07-01', date '2026-12-01', interval '1 month')::date AS m
),
people AS (
  SELECT DISTINCT date_trunc('month', d.date)::date AS m, d."userId"
  FROM daily_attendance d
  JOIN users u ON u.id = d."userId" AND u."isSystemAccount" = false
  WHERE d.date >= date '2026-07-01' AND d.date < date '2027-01-01'
),
flagged AS (
  SELECT p.m, p."userId",
         EXISTS (SELECT 1 FROM attendance_punch_evidence x
                 WHERE x."userId" = p."userId"
                   AND x."businessDate" >= p.m AND x."businessDate" < p.m + interval '1 month') AS has_punch,
         EXISTS (SELECT 1 FROM work_sessions w
                 WHERE w."userId" = p."userId"
                   AND w.date >= p.m AND w.date < p.m + interval '1 month')                     AS has_session
  FROM people p
)
SELECT to_char(months.m, 'YYYY-MM') AS month,
       count(f."userId")                                              AS people_with_day_records,
       count(f."userId") FILTER (WHERE NOT f.has_punch AND NOT f.has_session) AS zero_punches_zero_sessions,
       count(f."userId") FILTER (WHERE NOT f.has_punch AND f.has_session)     AS sessions_but_no_punch_evidence
FROM months LEFT JOIN flagged f ON f.m = months.m
GROUP BY months.m ORDER BY months.m;

ROLLBACK;
