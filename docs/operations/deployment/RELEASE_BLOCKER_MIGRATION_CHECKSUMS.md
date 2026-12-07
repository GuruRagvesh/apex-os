# Release blocker: historical migration checksum mismatches

Status: OPEN. Found 2026-11-23 during the Sales CRM membership verification. Separate from, and not caused by, that work.
Scope rule: do not edit these migration files and do not edit `_prisma_migrations` to make the numbers agree.

## Evidence (local clone `apex_os_render_clone_20260928`, read-only comparison)

Prisma records a SHA-256 of each `migration.sql` when it applies it. Comparing the recorded value with the file in the repository:

- 100 history rows, 60 match exactly (including all five migrations from the Sales CRM membership work: WP14, 120000, 160000, 170000, 180000).
- 36 of the mismatches are explained exactly by line endings: the recorded checksum equals the SHA-256 of the file with CRLF normalised to LF.
  Likely cause: the files were applied from an LF checkout and are now checked out with CRLF (Windows autocrlf).
  Action: confirm `.gitattributes` pins `prisma/migrations/**` to `eol=lf`, then re-compare. No migration edit is involved.
- 4 are NOT explained by line endings:
  - `20260603165000_fix_workday_autoclose_resume_sessions` (the history table holds two rows for this name)
  - `20261008000000_phase7_operations_workday`
  - `20261023150000_aniket_qc_reports_to_rajashree`
  - `20261026123000_backfill_company_reporting_tree`

Git shows none of the four files modified in the working tree; their last commits are 2026-06-03, 2026-10-09, 2026-10-27 and 2026-10-27.
So either the files changed after they were applied (a later commit), or the database rows were recorded from a different version
of the file (for example a manual `migrate resolve`, or a squash/rebase). That cannot be told from the database alone.

## Why it blocks a release

Any environment built or verified from these files will not match the history recorded in the environments that already ran them.
`prisma migrate status` reports "Database schema is up to date" on the local clone despite these differences, so nothing in the normal
release commands warns about them; only a checksum audit like the one above shows them. A replay from empty also
already fails in an old attendance migration (missing `DailyAttendanceEvaluationState` type), so the chain cannot currently be rebuilt from scratch.

## Required before a staging/production release

1. For each of the four: find the commit that last changed the file and compare it with the date the row was applied
   (`started_at`) in every environment (local clone, staging, production). Record who changed it and why.
2. Decide per migration: restore the applied content, or document an approved exception. Only then touch anything, with its own review.
3. Pin line endings for `prisma/migrations/**` and re-run the comparison; the 36 line-ending cases should disappear.
4. Re-run the comparison in staging and production read-only before the release gate.
