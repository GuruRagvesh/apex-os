-- ===========================================================================
-- GATE 4 — legacy Float distribution on the RESTORED production copy.
--
-- READ ONLY. Every statement is a SELECT. Run it against apex_restore_test,
-- never production:
--
--   psql -h 127.0.0.1 -p 55432 -U postgres -d apex_restore_test \
--        -f gate4-float-distribution.sql
--
-- The classification below is the SAME rule as
-- strictLegacyFloatToUnits() in
-- backend/src/modules/platform/attendance/audit/legacy-units-audit.ts:
-- a value counts only when value*6 is within 1e-12 of a whole number AND that
-- whole number is one of 0, 2, 3, 5, 6. Anything else is UNRECOGNISED and is
-- never rounded into a supported amount.
--
-- 4 units (2/3) is deliberately NOT recognised. No consequence path produces
-- it, so its presence would be a finding rather than a conversion.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Q1. Distinct values and counts, per column, with the verdict.
--     This is the table that settles the decision.
-- ---------------------------------------------------------------------------
WITH raw AS (
  SELECT 'leaveDeducted' AS column_name, "leaveDeducted" AS days FROM daily_attendance
  UNION ALL
  SELECT 'lwpDeducted'   AS column_name, "lwpDeducted"   AS days FROM daily_attendance
),
tallied AS (
  SELECT column_name, days, COUNT(*) AS row_count
  FROM raw
  GROUP BY column_name, days
),
classified AS (
  SELECT
    column_name,
    days,
    row_count,
    ROUND(days * 6)::int AS candidate_units,
    CASE
      WHEN days IS NULL                                   THEN 'ABSENT'
      WHEN days < 0                                       THEN 'UNRECOGNISED: NEGATIVE'
      WHEN ABS(days * 6 - ROUND(days * 6)) > 1e-12        THEN 'UNRECOGNISED: NOT_A_SIXTH'
      WHEN ROUND(days * 6) > 6                            THEN 'UNRECOGNISED: EXCEEDS_ONE_DAY'
      WHEN ROUND(days * 6)::int NOT IN (0, 2, 3, 5, 6)    THEN 'UNRECOGNISED: UNSUPPORTED_FRACTION'
      ELSE 'RECOGNISED'
    END AS verdict
  FROM tallied
)
SELECT
  column_name,
  days,
  row_count,
  verdict,
  CASE WHEN verdict = 'RECOGNISED' THEN candidate_units END AS units
FROM classified
ORDER BY column_name, row_count DESC, days;

-- ---------------------------------------------------------------------------
-- Q2. The totals per unit amount. This is the summary line for the decision.
-- ---------------------------------------------------------------------------
WITH raw AS (
  SELECT 'leaveDeducted' AS column_name, "leaveDeducted" AS days FROM daily_attendance
  UNION ALL
  SELECT 'lwpDeducted'   AS column_name, "lwpDeducted"   AS days FROM daily_attendance
),
classified AS (
  SELECT
    column_name,
    CASE
      WHEN days IS NULL                                THEN 'ABSENT (null)'
      WHEN days < 0                                    THEN 'UNRECOGNISED'
      WHEN ABS(days * 6 - ROUND(days * 6)) > 1e-12     THEN 'UNRECOGNISED'
      WHEN ROUND(days * 6) > 6                         THEN 'UNRECOGNISED'
      WHEN ROUND(days * 6)::int NOT IN (0, 2, 3, 5, 6)  THEN 'UNRECOGNISED'
      ELSE ROUND(days * 6)::int::text || ' units'
    END AS bucket
  FROM raw
)
SELECT column_name, bucket, COUNT(*) AS rows
FROM classified
GROUP BY column_name, bucket
ORDER BY column_name,
         CASE bucket
           WHEN '0 units' THEN 1 WHEN '2 units' THEN 2 WHEN '3 units' THEN 3
           WHEN '5 units' THEN 4 WHEN '6 units' THEN 5
           WHEN 'ABSENT (null)' THEN 6 ELSE 7 END;

-- ---------------------------------------------------------------------------
-- Q3. THE VERDICT LINE. If unrecognised_rows is 0 for both columns, the
--     conversion is deterministic and Gate 4 passes on real data.
-- ---------------------------------------------------------------------------
WITH raw AS (
  SELECT 'leaveDeducted' AS column_name, "leaveDeducted" AS days FROM daily_attendance
  UNION ALL
  SELECT 'lwpDeducted'   AS column_name, "lwpDeducted"   AS days FROM daily_attendance
)
SELECT
  column_name,
  COUNT(*) AS total_rows,
  COUNT(*) FILTER (
    WHERE days IS NOT NULL
      AND (days < 0
        OR ABS(days * 6 - ROUND(days * 6)) > 1e-12
        OR ROUND(days * 6) > 6
        OR ROUND(days * 6)::int NOT IN (0, 2, 3, 5, 6))
  ) AS unrecognised_rows,
  COUNT(*) FILTER (WHERE days IS NULL) AS null_rows,
  MIN(days) AS min_days,
  MAX(days) AS max_days
FROM raw
GROUP BY column_name
ORDER BY column_name;

-- ---------------------------------------------------------------------------
-- Q4. The offending ROWS, if any. Ids and dates only -- no names, no PII.
--     Empty result here is the pass condition.
-- ---------------------------------------------------------------------------
SELECT
  id, "userId", date::date, status,
  "leaveDeducted", "lwpDeducted", "evaluationState", locked
FROM daily_attendance
WHERE
  ("leaveDeducted" IS NOT NULL AND (
     "leaveDeducted" < 0
     OR ABS("leaveDeducted" * 6 - ROUND("leaveDeducted" * 6)) > 1e-12
     OR ROUND("leaveDeducted" * 6) > 6
     OR ROUND("leaveDeducted" * 6)::int NOT IN (0, 2, 3, 5, 6)))
  OR
  ("lwpDeducted" IS NOT NULL AND (
     "lwpDeducted" < 0
     OR ABS("lwpDeducted" * 6 - ROUND("lwpDeducted" * 6)) > 1e-12
     OR ROUND("lwpDeducted" * 6) > 6
     OR ROUND("lwpDeducted" * 6)::int NOT IN (0, 2, 3, 5, 6)))
ORDER BY date DESC
LIMIT 200;

-- ---------------------------------------------------------------------------
-- Q5. Period separation for any offending rows: an unconvertible value inside
--     a FINALIZED or SENT month is a different problem from one in the open
--     month, because sealed history must not be silently rewritten.
-- ---------------------------------------------------------------------------
SELECT
  TO_CHAR(da.date, 'YYYY-MM')   AS month,
  COALESCE(mc.status, 'OPEN')   AS month_close_status,
  COUNT(*)                      AS unconvertible_rows,
  COUNT(*) FILTER (WHERE da.locked) AS of_which_locked
FROM daily_attendance da
LEFT JOIN attendance_month_closes mc ON mc.month = TO_CHAR(da.date, 'YYYY-MM')
WHERE
  ("leaveDeducted" IS NOT NULL AND (
     ABS("leaveDeducted" * 6 - ROUND("leaveDeducted" * 6)) > 1e-12
     OR ROUND("leaveDeducted" * 6)::int NOT IN (0, 2, 3, 5, 6)))
  OR
  ("lwpDeducted" IS NOT NULL AND (
     ABS("lwpDeducted" * 6 - ROUND("lwpDeducted" * 6)) > 1e-12
     OR ROUND("lwpDeducted" * 6)::int NOT IN (0, 2, 3, 5, 6)))
GROUP BY 1, 2
ORDER BY 1 DESC;
