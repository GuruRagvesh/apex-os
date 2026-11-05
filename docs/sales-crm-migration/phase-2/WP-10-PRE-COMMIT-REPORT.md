# WP-10 pre-commit report: Leads frontend parity

Date: 2026-11-05. Baseline: `4f767188`. Status: implemented and validated locally; nothing is staged, committed, pushed or deployed.

## Scope completed

- WP-10a eligible lead-owner endpoint and shared eligibility rules.
- CORS support for `X-Idempotency-Key` with preflight coverage.
- Server-side lead-create idempotency; the UI sends one key for one create attempt.
- Ownership-transfer target eligibility uses the same backend authority.
- Leads UI parity: server-authoritative access, paging, filtering, KPI cards, company lookup, columns, detail/edit/archive, activities, call log, responsive states and error panels.
- Sales CRM shell mobile overflow repair and accessible names for icon-only Import/Add Lead actions.
- Stage changes now send `expectedStage`; stale sequential tabs and concurrent updates return 409 instead of overwriting. Idempotency fingerprints include the full requested change.
- Obsolete build-time Sales CRM flags and local-data badge removed.

## Verification

| Check | Result |
|---|---|
| Focused stale-stage backend | 3 suites, 48 tests passed |
| Sales CRM backend | 31 suites, 728 tests passed |
| Full backend regression, four memory-safe shards | 240 suites, 5,081 tests passed |
| Frontend | 14 suites, 115 tests passed |
| Backend typecheck and TypeScript emit | Passed |
| Frontend typecheck and build | Passed |
| Prisma validate | Passed |
| Architecture boundaries | Passed |
| Backend lint | 0 errors, 973 warnings (repository constructor-parameter baseline remains) |
| Frontend lint | 60 errors, 17 warnings (exact pre-existing baseline); WP-10 changed files introduced no new lint error |

The `npm run build` backend wrapper reached only Prisma generation and was blocked by a Windows DLL rename lock from another Node process. Prisma validation and the independent TypeScript emit both pass; no source/build error was produced.

## Browser evidence

- At 375, 768 and 1280 px, document width equals viewport width; no horizontal page overflow.
- Mobile actions are 44 px high. Import and Add Lead keep accessible names when their visible labels are hidden.
- The 375 px create form opens from the real button, stays within the viewport and is keyboard focusable.
- Screenshots are kept locally under `outputs/wp10-browser/` and are not part of a proposed source commit.
- The two-tab stale-stage path is proved by backend stale/CAS/idempotency tests and frontend request/conflict-refresh tests. A live two-tab lead mutation was not performed because the local clone contains zero leads; no real record was created solely for that test.

## Local database repair

The local clone was ten migrations behind. The Leads screen returned 500 because `sales_leads.deletedAt` and `sales_crm_lead_column_preferences` did not exist.

1. The configured R2 backup command refused safely because local R2 credentials are absent.
2. A PostgreSQL custom-format dump was created at `outputs/wp10-browser/pre_local_crm_migrations_20261105_151315.dump` (7,689,353 bytes; 980 verified TOC entries).
3. `prisma migrate deploy` applied the ten pending repository migrations, including Sales CRM Schema A-D.
4. `prisma migrate status` now reports the schema is up to date; direct reads of Leads and column preferences succeed.

Only the local database at `127.0.0.1:5433` was changed. No staging, production or remote database was contacted.

## Cleanup and safety

- The disposable browser QA user and its generated attendance/audit events were deleted.
- The isolated browser session was closed.
- No existing user password or profile was read or changed.
- No remote Git command, staging action, commit, push, PR, merge or deployment occurred.

## Remaining approval gate

Review the exact diff and commit it locally in the previously approved scoped sequence. Keep the four planning files and `WP-11A-EXACT-DIFF.patch` unstaged unless they are separately approved.
