-- All the KPI counts in one go (read only, counts only). Run in the Render shell:
--   psql "${DATABASE_URL%%\?*}" -P pager=off -f ../docs/analytics/run-all.sql
\echo '=== KPI 2: finished on time ==='
\ir kpi-02-on-time.sql
\echo '=== KPI 3: open work and its age ==='
\ir kpi-03-open-work-age.sql
\echo '=== KPI 11: time to review ==='
\ir kpi-11-time-to-review.sql
\echo '=== KPI 12: attendance and leave ==='
\ir kpi-12-attendance.sql
\echo '=== KPI 14: record quality ==='
\ir kpi-14-record-quality.sql
\echo '=== Department list ==='
\ir department-list.sql
