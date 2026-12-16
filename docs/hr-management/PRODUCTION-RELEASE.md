# HR Management: production release plan

Written 7 Dec 2026 against main 1e562a20 (#266) and staging 1887a09e. Nothing here
has been run. Production is changed only by the owner, under
`docs/operations/deployment/MIGRATION_RELEASE_PROCEDURE.md`, through the production
service's own Render Shell, never from a local PC.

Rules that apply throughout (owner decisions, 7 Dec 2026):
- Nothing goes to main without green GitHub CI. CI is blocked by billing today, so
  **this release waits for billing to be fixed** and for a green run on staging.
- Never merge a PR titled "do not merge…".
- Run `migrate status` first; run `migrate deploy` only if the pending list is exactly
  what this plan expects.

---

## 1. Migration pre-check results and what to do

`production-migration-precheck.sql` (read-only, ends in ROLLBACK) covers three
migrations released in #266: `20261104100000_sales_crm_schema_c_leads`,
`20261104110000_sales_crm_schema_d_pipeline_operations`,
`20261121180000_sales_crm_membership_approved_only`.

**Current result (owner, 7 Dec 2026, read-only `migrate status` in the production
Render Shell):** separate database from staging, 113 migrations, "Database schema is
up to date". All 17 migrations from #266 are applied. Outcome A below applies.

| Outcome | What you see | What to do |
|---|---|---|
| A. All applied | `migrate status`: up to date. Pre-check section 0 shows `finished_at` set for all three. | Nothing to fix. Sections 1–4 are only sanity checks; counts above 0 there are rows that were already accepted when the migration ran, so leave them. Continue with section 3 of this plan. |
| B. Some missing | `migrate status` lists pending migrations. | Run the pre-check sections for the missing ones only (skip a section whose table in 0b is NULL). If every count is 0 and section 4 returns exactly 1 matching active SUPER_ADMIN, take a backup (section 3, step 1) and run `npx prisma migrate deploy` in the production Render Shell. Then `migrate status` again: up to date. |
| C. Bad values found | A count above 0 in sections 1–2, or section 4 not exactly 1 row with `matches = 1`, `is_active = true`, `is_system_account = false`, `role_name = SUPER_ADMIN`. | Do not deploy the migration: it would roll back as a whole. Send the counts (not the values) to a session; it proposes a reviewed data fix as a separate PR. Data changes need your written approval per value class. Section 3 counts above the approved 12 ACTIVE members mean the membership migration would remove people: confirm that list first. |
| D. A migration failed | `migrate status` shows a failed migration. | Stop. Do not run `migrate resolve` without a reviewed plan. Restore path per `MIGRATION_RELEASE_PROCEDURE.md`. |

## 2. What goes to main, and in what order

Everything below is on staging and not on main (1e562a20). All of it merged into
staging on 7 Dec 2026.

| Order | PR | What | Migration | CI before main |
|---|---|---|---|---|
| 1 | #235 | Memory: Prisma connection defaults; heap flags in `start:prod` | none | needs green run |
| 2 | #275 | Memory: no base64 photos on hot paths | none | needs green run |
| 3 | #268 | HR monthly register uses the monthly report builder (golden test) | none | needs green run |
| 4 | #269 | `/asset-forms` redirect removed | none | needs green run |
| 5 | #270 | PARITY-MAP corrected (docs) | none | docs only |
| 6 | #271 | Inventory retires only with main switch AND Assets switch | none | needs green run |
| 7 | #272 | Analytics tiles follow report rules; Needs attention; "Download for people shown" | none | merged to staging without CI |
| 8 | #273 | Analytics capped at 12 months; "Days final this month" | none | merged to staging without CI |
| 9 | #263 | Overnight report (docs) | none | docs only |
| 10 | #259 | Assets schema | **`20261205133846_hr_assets_additive`** | needs green run; see 2.1 |
| 11 | #257 | Assets tab and My assets (switches off) | none (needs #259 columns applied) | needs green run |
| 12 | #276 (CI triggers, Node 26.14.0) and this docs PR | CI and docs | none | #276 needs its own green run |

The practical way is one `staging → main` PR, like #266. The order above matters only
for the migration (2.1).

### 2.1 The Assets migration must be in the database before its code runs

This is what broke staging on 7 Dec: #259 changed `schema.prisma`, Prisma reads every
column of a model on queries without a `select`, and the columns did not exist yet
(P2022 on `GET /api/assets`). The Render Shell can only run migration files that the
running build contains, so on staging the migration could only be applied after the
code was live.

Recommended for production: **two releases.**
1. **Release 1, migration only.** A PR to main containing only the folder
   `backend/prisma/migrations/20261205133846_hr_assets_additive/` (no `schema.prisma`
   change, no code). Deploy. The running code does not know the new columns and
   ignores them. In the production Render Shell: `migrate status` must list exactly
   `20261205133846_hr_assets_additive` as pending, then `migrate deploy`, then
   `migrate status`: up to date.
2. **Release 2, everything else** (the table above). Its schema then matches the
   database from the first request.

Alternative (one release): accept a few minutes of 500s on asset pages between deploy
and `migrate deploy`, as happened on staging. Not recommended.

### 2.3 Rule for every new column: release 1 contains only migration folders (owner, 11 Dec 2026)

Owner, 11 Dec 2026: the first production release for any new column contains ONLY
the migration folders, never `schema.prisma` or code that reads the new columns.
Prisma reads every column of a model on a query without a `select`. Shared selects
such as `user-row-select.ts` list every column. So as soon as a build knows a column,
it reads that column, and until the migration is applied that read fails with P2022.

Staging got this wrong again: #338 (a5810320, 11 Dec) was called "migration only"
but also added the `schema.prisma` fields and the `user-row-select.ts` columns. From
the staging backend redeploy until the owner applies the migration, user reads on
staging fail.

**Plan for the next production release (main 3c5dc761 → staging):**

| Release | Contains | Production Render Shell |
|---|---|---|
| **1. Migration folders only** (+ two read-only SQL docs) | A PR to main that adds only two migration folders and two SQL files (exception below):<br>• `backend/prisma/migrations/20261211090000_people_probation_contract_end/`: two nullable columns on `users` (`probationEndsOn`, `contractEndsOn`).<br>• `backend/prisma/migrations/20261214100000_absent_day_checks/`: a new enum `AbsentDayDecision` and a new table `absent_day_checks` (HR's answer for absent days). No foreign keys, nothing existing changes.<br>• `docs/hr-management/attendance-month-coverage.sql` and `docs/hr-management/attendance-review-why.sql`.<br>No `schema.prisma`, no `user-row-select.ts`, no code. Build it from main (`git checkout github/staging -- backend/prisma/migrations/20261211090000_people_probation_contract_end backend/prisma/migrations/20261214100000_absent_day_checks docs/hr-management/attendance-month-coverage.sql docs/hr-management/attendance-review-why.sql`), not as a merge of staging. | After deploy: `migrate status` must list exactly these two as pending, in this order: `20261211090000_people_probation_contract_end`, `20261214100000_absent_day_checks`. Back up (section 3, step 1), then `migrate deploy`, then `migrate status`: up to date. The running code ignores the new columns and the new table. |
| **2. Everything else** | The usual `staging → main` PR: the `schema.prisma` fields, `user-row-select.ts`, #328 (HR enters the dates) and the other staging work. | No migration step: `migrate status` is already up to date. |

**Release 1 migration list (checked 15 Dec 2026, staging against main 3c5dc761):**
`git diff --name-only --diff-filter=AMD github/main github/staging -- backend/prisma/migrations`
lists exactly two folders: `20261211090000_people_probation_contract_end/` and
`20261214100000_absent_day_checks/` (the second came with #366, 15 Dec). Both only add.
No migration was removed or changed. Run the same command again on the day of the release; any new
folder joins release 1.

**One exception: two read-only SQL files (owner, 14 and 15 Dec 2026).**
Release 1 may also carry `docs/hr-management/attendance-month-coverage.sql` and
`docs/hr-management/attendance-review-why.sql`, so the owner can run them read-only on
production before the code release. Run them in the production Render Shell, after the
release 1 deploy:
`psql "$DATABASE_URL" -f docs/hr-management/attendance-month-coverage.sql`
`psql "$DATABASE_URL" -f docs/hr-management/attendance-review-why.sql`
They are documentation only: no build, start command, migration or code reads or runs
them. Each runs inside `BEGIN TRANSACTION READ ONLY … ROLLBACK` and prints counts only.
Every table they read already exists on main. Nothing else outside
`backend/prisma/migrations/` goes into release 1.

Order on production: **1. migration folders only → 2. code (staging → main) → 3. switches**
(section 3), each step only after the previous one is checked.

Checks before opening release 1:
- `git diff --name-only github/main <release-1 branch>` lists only files under
  `backend/prisma/migrations/` (the two folders above), plus the two SQL files above.
- Both folder names sort after every migration on main (main's newest is
  `20261210090000_employee_leave_balances`).
- Any later column follows the same two steps. The new column must exist in
  production before any `schema.prisma` that names it reaches main.

### 2.2 Fixes main needs

- None for P2022: main has neither the #259 schema nor its code.
- Start command: `render.yaml` says `node dist/main.js` (no heap cap); check the
  production service's setting in Render. Production has 2 GB, so this is not urgent.
- Node version: #276 pins 26.14.0 (owner decision, 7 Dec 2026) in `.nvmrc`, CI and
  `engines`. Render picks the version from `engines`, so release 2 runs 26.14.0.
  Check production's last deploy log: if it already runs 26.x, nothing changes.

## 3. Backup, deploy, switch on, roll back

1. **Backup.** Confirm a verified backup from today (DEVELOPMENT_SAFETY_RULES rules 5–7):
   `npm run backup:pre-migration` in the production Render Shell, or the managed
   Render backup. Note its name.
2. **CI.** Green run on staging for the exact commit being released.
3. **Release 1** (2.1): PR → green CI → merge → deploy → Render Shell:
   `npx prisma migrate status` → `npx prisma migrate deploy` → `npx prisma migrate status`.
4. **Release 2:** PR `staging → main` → green CI → your approval → merge → deploy.
   Tag `prod-YYYY-MM-DD-NN`.
5. **Smoke test** (switches still off): sign in as super admin; Home, Attendance,
   Inventory (`/assets`) and Tickets load with no 500. Render logs: no P2022.
6. **Switch on** when ready: Settings → Feature switches → HR Management, then People,
   then Attendance, each with a reason. Leave Assets and My assets off until the
   Assets work (Block 7) is signed off on staging.
7. **Walk** `STAGING-CHECKLIST.md` sections C–F in production with one account per
   role, skipping steps that change data (C9 approvals, D3).

**Rollback:**
- Features: turn HR Management off. Instant, audited, no deploy.
- Code: a revert PR of the release merge on main, then deploy.
- Migration: additive only, so it can stay after a code revert. Its `rollback.sql`
  exists; run it only with your approval and after a backup, since it drops the new
  columns and tables with any data in them.
- #258 (safe login fields) has no data rollback; reverting it would only re-expose fields.

## 4. Deferred parity rows: what users lose when the main switch is on

The main switch removes My Team, Analytics, Attendance Console and Insights from the
sidebar and redirects them (Inventory only when Assets is on too). Not rebuilt yet
(`parity/PARITY-MAP.md`, kept in code, hidden):

| Was on | What | Where it goes |
|---|---|---|
| Attendance Console | Creator confirms own recovery decision | Still on `/attendance/import` |
| Attendance Console | Held corrections and apply; unreported-absence decisions; evaluate/finalize a day | No UI today either; server rules keep running |
| Attendance Console | Data health panel | Deferred → Data Health |
| My Team | Member role, email, open tickets, availability, workload; live work state, breaks, stale-session banner; "Add" and its pending list | Deferred → Team. Today's in/out and status remain in the Daily register |
| Insights | Workday, Work and Output, Accounts and Projects, Sales, Business Overview dashboards | Deferred; lost while the switch is on |
| Insights | Assets dashboard | Deferred → Assets tab analytics |
| Inventory (only when Assets is on) | Import workbook; edit an allocation; rentals list and rent paid; Mobile & SIM | Deferred → Assets follow-ups |

The Console "Needs attention" list (Console 6), once deferred, was built in #272.

If any of these is needed daily by someone, keep the main switch off in production
until it has a home, or give that person the old page by turning the switch off.
