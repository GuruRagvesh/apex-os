# Overnight run: 5–6 Dec 2026

Repo `GuruRagvesh/apex-os` (private), base `staging`. Nothing touched `main`, production, any production database or Render settings. No data deleted. No old page code deleted.

## 1. What's on staging

| PR | What | Merge commit | CI at merge |
|---|---|---|---|
| #254 | HR Management shell: navigation, feature switches, scope, placeholder pages, Settings → Feature switches (all off) | 86f78070 | green (all 7 checks) |
| #258 | Login and `/auth/me` send only a safe user field list; the browser's saved copy is cleaned | 0b34664b | green (all 7 checks on e121b2bc) |
| #255 | People and Attendance tabs, `/attendance/reviews` server redirect restored (switch-on hand-off to Attendance → Requests), the 7 HR specs in `docs/hr-management/` | eb5c15e8 | green (all 7 checks on dff69cb4) |
| #260 | HR may see stock and issue, return, repair (question 7) | dc00e6c0 | green (all 7 checks on 46bf0e48) |
| #261 | Retire the 5 old pages behind the main switch (sidebar + redirects) | 73eb9ace | green (all 7 checks on 72d1926b) |
| #262 | Parity rows 12 and 16 built; all 15 parity decisions recorded | ea38f9c4 | green (all 7 checks on 81e9ce35) |

CI on the `staging` branch after the last merge (ea38f9c4) was still running when this report was written; each PR was green on its own head and merged without conflicts.

**Not merged (open drafts):**
- #259: the Assets schema migration. A person must apply it on staging first (see 2).
- #257: Assets tab and My assets, now based on `staging`. It misses the 2% design target and several features need #259 (see 4 and 5). It now opens Issue, Return and Repair to HR (matching #260).

## 2. The migration (not run on staging)

- **Written and tested locally:** `backend/prisma/migrations/20261205133846_hr_assets_additive` (#259). It only adds nullable columns, three new tables (signatures, signed copies, request photos) and indexes. Applied, rolled back and re-applied on a local throwaway Postgres (127.0.0.1).
- **Why not on staging:** `MIGRATION_RELEASE_PROCEDURE.md` requires a person to read the staging host and database name off Render, and the staging connection string is only in the secrets folder, which I must not open. So I could not run it, and I did not merge #259: Prisma reads every column by default, so merging the schema before applying it would break Assets queries on staging.
- **Rollback:** preferred is to leave the schema (old code ignores it) and roll back the app. `rollback.sql` in the migration folder removes only what was added, after a verified backup.

## 3. Default decisions taken

**Parity rows** (full table in `docs/hr-management/parity/PARITY-MAP.md`):
- Built: Console 12 (filter by the day a request is for), Console 16 (sort by request date).
- Home already exists: Console 4 (Daily register tiles show vs yesterday).
- Home elsewhere: Inventory 31 (My assets → Request new), 33 (server reminders keep running, no UI), 34 (issuer = signed-in person).
- Deferred, old code kept: Console 6, 19, 36, 37, 38; Inventory 19, 23, 27, 37.

**Schema questions:**
1. Approved as one additive migration, minus the CHECK widening on `asset_forms` (it drops and re-adds a constraint; tonight's rule was "only add"). So the new form purposes (Transfer, Request new, Repair) wait.
2. No CHECK on `company_assets.status` (safest).
3. No allocation backfill script written.
4. Retention: signatures and signed copies kept as long as the asset record, never auto-deleted.
5. Laptop tiers: card dropped, no table.
6. Bulk add: agreed, not built tonight.
7. HR may issue, return, repair and see stock: built (#260), audited.

**Other:**
- Retirement covers everyone when the main switch is on. A redirect goes to the matching tab if the person has it, else HR Management, else Home (`/dashboard`).
- `/attendance/reviews` and the notification links: the server redirect is exactly as before; with HR Attendance on for the person, the Console hands them to Attendance → Requests (not on a reload).
- Login safe field list: `id, email, name, avatar, photoUrl, bio, designation, position, mustChangePassword, isActive, roleId, departmentId, employeeId, reportingManager, currentStatus`, role `{id,name,level}`, department `{id,name,color}`.

## 4. 5-width results (% of pixels that differ; allowed differences set aside in brackets)

| Page | 1680 | 1280 | 1024 | 820 | 390 |
|---|---|---|---|---|---|
| My assets (worst tab) | 0.93 (0.29) | 1.22 (0.38) | 1.53 (0.47) | 1.89 (0.55) | 4.80 (1.88) |
| Assets: analytics | 22.1 (12.1) | 23.7 (13.7) | 26.4 (18.8) | 26.4 (18.6) | 32.2 (21.5) |
| Assets: register | 17.5 (17.3) | 16.3 (15.9) | 16.3 (15.9) | 16.8 (16.3) | 21.2 (20.4) |
| Assets: requests | 3.0 (2.6) | 4.2 (3.6) | 4.4 (3.8) | 7.9 (7.1) | 16.7 (15.8) |

The Assets gap is mostly data the API doesn't carry yet (person role, category, condition, company, structured specs). Most of it needs #259.

## 5. Failed or skipped, and why

- **Staging migration:** needs a person (Render identity and the staging URL). See 2.
- **Assets fully working (step 5):** not done.
  - Done: HR actions (#260).
  - Blocked on #259 being applied: forms builder, signatures, manager step, lost/stolen flag, mark ready / handed over, My assets' disabled steps.
  - The Assets tab misses the 2% target. #257 stays a draft.
- **Switch-over on staging (step 6):** code merged (#261), but I did not turn the switches on. That needs a super admin signed in to staging, and I don't sign in with real passwords.
- **Proofs on staging** (My attendance pixel check, monthly report identical, no errors per role): not run, for the same sign-in reason. The local stack's database was down (not a server I started), so no live local run either.
- **Local live check of the reviews redirect:** skipped for the same reason; covered by unit and contract tests.
- **Local full backend unit run:** 6 suites fail on this Windows machine (backup, restore and pg tooling, plus one attendance recovery suite, timing out); they pass in CI and none touch tonight's changes.

## 6. What to check on staging

First, as super admin: Settings → Feature switches → turn on `analytics.hrManagement`, `.people`, `.attendance`. Leave `.assets` and `selfService.myAssets` off until #259 and #257 land.

- **Any user:** sign out and in. In the browser's dev tools → Application → Local storage → `apex-auth`, there should be no salary, bank, PAN or Aadhaar fields.
- **Super admin / admin:**
  - The sidebar has no My Team, Analytics, Attendance Console, Inventory Management or Insights.
  - Open `/attendance/admin?tab=reviews` → Attendance → Requests.
  - Open `/assets` → HR Management.
  - People and Attendance load. The Requests "Request for" day filter and sort work.
- **HR (not admin):** same as above. On the old Inventory page, before the switch is on, Issue, Return and Repair now work.
- **Manager / team lead:** People and Attendance show their own team only. `/team` → People.
- **Employee / intern:** no HR Management. `/insights` → Home. My attendance unchanged.
- **Switch `analytics.hrManagement` off:** everything is back as before.

## 7. Going to production (not done)

1. Confirm a recent verified backup (DEVELOPMENT_SAFETY_RULES 5 and 7).
2. Open a PR `staging → main` with only the merged PRs above. CI green. Approval for that release.
3. Merge, then tag `prod-YYYY-MM-DD-NN`.
4. No migration is needed for these PRs.
5. Switches default off in production; turn them on in Settings when ready.

**Rollback:**
- Turn `analytics.hrManagement` off. This is instant, audited and needs no deploy.
- For code: a revert PR of the merge commit.
- The login fix has no data rollback; reverting it would only re-expose fields.
