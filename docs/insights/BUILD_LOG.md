# Insights: build log

## Restyle, 20 Nov

The approved cleaner look (design canvas boards 01 to 10) is applied to every insights page on the ten stacked branches. **Presentation only:** counting rules, scope rules, endpoints and response shapes are unchanged. Nothing is merged, and every switch is still off.

**What changed**
- **Shared pieces, on 01, merged up the stack:**
  - The number tile shows the number (28px, bold), one short label with an 8px status dot, and an "i". The "i" text shows on hover, on keyboard focus and on tap, and Escape closes it. Near the left edge the text opens to the right, so it is never cut off.
  - Cards have a short title and the same "i". There is no subtitle and no numbered badge, and cards in a row are the same height.
  - Tiles, cards and panels have one `border-secondary` border, a 12px radius and no shadow.
  - The page subtitle is gone. The scope note is a plain chip: "Scope: Whole company" or "Scope: My team".
  - The old tile and card props were removed once no page used them.
- **Per dashboard, each on its own branch:** tile labels, card titles and status words as approved. The hover text comes from each dashboard's words file, and the same `label` and `info` are now in its `*.definitions.ts`. `info` replaces the old `sentence` only where that list is never sent in a response.
- **Colour** is used only for status. Non-status numbers and series are neutral, and no accent colour is left on any tile or chart.

**Checks**

| # | Check | Result |
|---|---|---|
| 1 | Full CI job "Typecheck, unit tests and builds", run locally in order on every branch against its PR base | **PASS** on all ten (table below) |
| 1 | CI on GitHub for #204 to #213 | **PASS.** All six checks on all ten PRs. On #213 the first run of "PostgreSQL integration tests" failed one existing smoke test (`test/integration/smoke.spec.ts`, "4. workday start creates visible event", not insights code and unchanged here; the same test passed on the other nine PRs). A re-run of that job passed. |
| 2 | Number, scope and database tests | **PASS.** No test file changed in the restyle (`git diff 118cb0a4 HEAD -- backend/test` is empty). PostgreSQL insights suites on the throwaway database, top branch: 15 suites, 111 of 111, the same count as before. Unit tests: 4552 to 4728 per branch, all pass. |
| 3 | `verify-*.mjs` and the boundary check / self-test | **PASS.** Same exit codes as `staging` (527f55eb) on all ten branches. `verify-attendance-exception-queue.mjs` exits 1 on staging too. |
| 4 | Diff against staging | **PASS.** Only the insights layer, its tests and docs, plus the three allowed edits (`app.module.ts`, sidebar, setting defaults). Nothing under `prisma/`, `frontend/components/attendance-v2/`, or the attendance console and report files. The restyle itself touched only `frontend/components/insights/**` and the ten `*.definitions.ts` files. |
| 5 | Each page: six tiles, at most six cards, no "%", no subtitle, a working "i" on every tile and card that also opens on keyboard focus | **PASS**, checked in the browser on all 13 pages (DOM count: 6 tiles, 6 cards (5 on My attendance), 12 "i" buttons (11 on My attendance), no "%"). Keyboard focus and tap checked on Attendance. |
| 6 | New light-theme screenshots of all 13 pages, plus one with a hover open | **PASS.** `docs/insights/screenshots/`, with the hover in `00-info-hover-open.jpg`. Taken locally against the throwaway database with synthetic data; switches were turned on there only and off again afterwards. Attendance shows the hand-worked test day (19 Nov); other pages show empty or small states. |
| 7 | All switches off; nothing merged | **PASS** |

**Local CI, per branch** (`ci-local.sh`; it now also clears `frontend/.next` before each run, because a CI checkout has no build output):

| Branch | Base | Whitespace | Install | Typecheck (backend / frontend) | Unit tests | Backend build | Frontend build |
|---|---|---|---|---|---|---|---|
| 01 attendance | staging | PASS | PASS | PASS / PASS | 4552 PASS | PASS | PASS on retry |
| 02 leave | 01 | PASS | PASS | PASS / PASS | 4569 PASS | PASS | PASS on retry |
| 10 data health | 02 | PASS | PASS | PASS / PASS | 4600 PASS | PASS | PASS on retry |
| 04 tickets | 10 | PASS | PASS | PASS / PASS | 4617 PASS | PASS | PASS on retry |
| 06 people | 04 | PASS | PASS | PASS / PASS | 4635 PASS | PASS | PASS on retry |
| 03 workday | 06 | PASS | PASS | PASS / PASS | 4653 PASS | PASS | PASS on retry |
| 05 projects | 03 | PASS | PASS | PASS / PASS | 4672 PASS | PASS | PASS on retry |
| 07 assets | 05 | PASS | PASS | PASS / PASS | 4691 PASS | PASS | PASS on retry |
| 08 sales | 07 | PASS | PASS | PASS / PASS | 4706 PASS | PASS | PASS on retry |
| 09 company | 08 | PASS | PASS | PASS / PASS | 4728 PASS | PASS | PASS on retry |

- **"PASS on retry":** `next build` compiles and generates every page, then stops with the Next.js 16.4.3 upgrade notice. Running it again passes. No upgrade was made.
- **01 frontend typecheck:** the first run on 01 failed on stale `.next/types` left from building a higher branch in the same scratch worktree. With `.next` cleared, as in CI, it passes.
- **09:** run again after the docs commit.

**For the owner to decide**
1. **05 Projects, "Planned vs actual hours":** projects record no hours. The card keeps the existing comparison with the planned end date and is titled "Planned vs actual end". Keep that title, or track project hours first?
2. **02 Leave:** the count of emergency leave past its document date used to be a tile sentence. It is no longer on screen; the server still sends it. Should it get a line in the Pending requests card?
3. **07 Assets:** "N of M marked paid" for rent is now only in the Rent tile's "i". Rule 9 is about units and is met (the value shows ₹), but this figure has no other place on the page.
4. **04 Tickets:** the tile says "In review" while the Open by status step says "Waiting for review", to match the ticket page. Rename one?
5. **09 Company today:** the "Pending approvals" card is the old "What is waiting" card. It also counts alerts and setup problems by age, and its "i" says so.

## CI fix, 20 Nov: PR #204 failed "Typecheck, unit tests and builds"

**Cause, from the job log:** step "Whitespace (git diff --check)" failed after 6 s with `frontend/components/insights/attendance/today-view.tsx:227: new blank line at EOF.` (exit 2). CI stops at the first failing step, so nothing after it ran. The file came in on branch 01. #205 to #213 passed, because each is compared with the branch below it, which already had the file.

**Fix:** removed the one extra blank line at the end of `today-view.tsx` on `feat/insights-attendance`, then merged up the stack with ordinary merges. The workflow and config are unchanged.

**Rule from now on:** a branch is reported as passing only after the **whole** CI job "Typecheck, unit tests and builds" (`.github/workflows/ci.yml`, job `checks`) has been run locally on it, every step in order, against the PR's base. The script lives in the session scratchpad (`ci-local.sh`). It runs in its own worktree at a path with no `src` folder, like CI's `/home/runner/work/apex-os/apex-os`, with `CI=true` set as GitHub Actions sets it. The steps:
1. `git diff --check <base> HEAD`
2. `npm ci`
3. backend typecheck
4. frontend typecheck
5. backend unit tests `--runInBand`
6. backend build
7. frontend build

The PostgreSQL job also runs locally: the insights suites on the throwaway database.

**Differences from CI that remain:**
- Local Node is 26 (CI uses 20).
- Under an agent session, Next.js 16.4.3 sometimes ends `next build` with a "SecurityFatalError" upgrade notice **after** the build has compiled and generated every page. A second run of the same command completes. Such a run is recorded below as passing on retry, never hidden. No upgrade was made.
- Under `C:\src\` the unit config's `**/src/**` pattern also picks up `test/integration/*` (those need a running API database), and one recovery test checks that a path contains no `\src\`. That is why the CI job runs from the scratchpad worktree.

**Local CI job results (base = the PR's base):**

| Branch | Whitespace | Install | Typecheck backend / frontend | Unit tests | Build backend | Build frontend |
|---|---|---|---|---|---|---|
| 01 before the fix | **FAIL** (same error as CI) | PASS | PASS / PASS | PASS 4552 | PASS | PASS |
| 01 `0bcdf0e3` | PASS | PASS | PASS / PASS | PASS 229 suites, 4552 tests | PASS | PASS |
| 02 | PASS | PASS | PASS / PASS | PASS 4569 | PASS | PASS on retry |
| 10 | PASS | PASS | PASS / PASS | PASS 4600 | PASS | PASS |
| 04 | PASS | PASS | PASS / PASS | PASS 4617 | PASS | PASS on retry |
| 06 | PASS | PASS | PASS / PASS | PASS 4635 | PASS | PASS |
| 03 | PASS | PASS | PASS / PASS | PASS 4653 | PASS | PASS on retry |
| 05 | PASS | PASS | PASS / PASS | PASS 4672 | PASS | PASS |
| 07 | PASS | PASS | PASS / PASS | PASS 4691 | PASS | PASS on retry |
| 08 | PASS | PASS | PASS / PASS | PASS 4706 | PASS | PASS |
| 09 `76471d14` (with this log) | PASS | PASS | PASS / PASS | PASS 239 suites, 4728 tests | PASS | PASS on retry |

The commit that filled in the 09 row changes only this file. The whitespace step was re-run on it.

## Follow-up, 20 Nov

**What changed**
- **B1, #213:** Company today checks each source dashboard's switch, never calls a switched-off source, and shows "—" with "Not switched on yet". See DECISIONS FU1.
- **B2, #205:** a parity test against the existing `LeaveBalanceService` passes for all seven cases. One extra case was found: legacy single-step approvals. For those people, leave left now shows "—" (FU2).
- **B3, #206 and #208:**
  - Data health counts and lists people whose sign-in is off and who have no end date.
  - People now uses the same shared rule.
  - A test proves both pages pick the same people (FU3).
- All fixes were carried up the stack with ordinary merges, so nothing was force-pushed.

**Part A: the two protected features are untouched**

"#204" is `feat/insights-attendance`; "final" is `feat/insights-09-company`.

| Check | #204 | Final | Evidence |
|---|---|---|---|
| A1: no file under `frontend/components/attendance-v2/`, `frontend/app/(dashboard)/attendance/`, `backend/src/modules/platform/attendance/` or `frontend/components/attendance/` | PASS | PASS | `git diff --name-only github/staging...<branch> -- <those paths>` is empty on **all ten** branches |
| A2: sidebar adds items only; "My Attendance" (label, `/attendance`, position) unchanged | PASS | PASS | The diff is 7 added lines and 0 removed, identical on every branch. `sidebar.tsx:73` is still `{ href: '/attendance', label: 'My Attendance', icon: CalendarCheck }` |
| A3: no route shadows or redirects `/attendance*` or `/api/attendance/*` | PASS | PASS | See the route list below this table |
| A4: existing guards and tests | PASS | PASS | Identical to a clean staging build. See the test list below this table |
| A5: same downloads and `/attendance/me/v2` with all switches off and all on | PASS | PASS | See the A5 notes below this table |
| A6: no existing service that writes is called | PASS | PASS | See the A6 list below this table |

**A3, every new route:**
- Pages, all under `/insights/*`: `/insights/attendance`, `/insights/attendance/me`, `/insights/leave`, `/insights/data-health`, `/insights/tickets`, `/insights/people`, `/insights/workday`, `/insights/projects`, `/insights/assets`, `/insights/sales`, `/insights/company`.
- Backend routes, all GET under `/api/insights/*`: `availability`, `attendance/today`, `attendance/month`, `attendance/year`, `attendance/me`, `leave`, `data-health`, `tickets`, `people`, `workday`, `projects`, `assets`, `sales`, `company`.
- No `next.config` change, middleware or redirect.
- The only link out is a plain "Ask for a fix" link to `/attendance` on the new My attendance overview, plus links to `/attendance/admin` from Today.

**A4, files run:**
- Verify scripts: `verify-my-attendance-v2.mjs`, `verify-attendance-register.mjs`, `verify-attendance-day-surface.mjs`, `verify-attendance-day-drawer.mjs` and `verify-attendance-import.mjs` all exit 0.
- Unit tests (418 of 418 pass):
  - `attendance-register-export.spec.ts`, `monthly-attendance-report.spec.ts`, `attendance-admin-export.spec.ts`, `attendance-console.spec.ts`
  - `payroll-aggregation.spec.ts`, `payroll-month-close.spec.ts`, `attendance-historical-offday.spec.ts`
  - `my-attendance-v2-contract.spec.ts`, `my-attendance-v2.today-route.spec.ts`, `my-attendance-corrections-and-fiscal-year.spec.ts`
- PostgreSQL tests (12 of 12 pass): `r2-monthly-attendance-export.int-spec.ts`, `c2-self-attendance.int-spec.ts`.
- API tests (47 of 47 pass), booting the whole app including the insights module: `p3.attendance-leave.spec.ts`, `smoke.spec.ts`.

**A5, how it was checked:**
- The backend was built and run locally on a throwaway database seeded by the `r2` test's synthetic company. August 2026 was downloaded as HR, and My Attendance v2 was loaded as a synthetic employee.
- Parsed contents were compared, not raw bytes: every sheet and cell of the `.xlsx`, and every file inside the `.zip`. The xlsx has Daily Attendance (313 rows) and Monthly Summary (13 rows); the zip has two CSVs.
- Each build was compared with every switch off and every switch on. The availability endpoint confirmed the switches really were on.
- The final branch with switches on is also identical to a clean build of **staging**.
- Raw bytes differ only because the files embed a timestamp.

**A6, existing services called** (each traced to the end of its call chain):

| Service | Method | Can it write? |
|---|---|---|
| SettingsService | `get` | No |
| AttendanceProcessingService | `mode` | No (it only reads settings) |
| BusinessCalendarService | `classifyMonth` | No |
| PolicyVersionService | `listVersions` (and the pure `resolveContinuousPolicy`) | No |
| CompOffService | `listAvailable` | No |
| LeaveBalanceService | `getDurationForRequest` | No: it reads settings, then `LeaveWorkingDayService.countWorkingDays` → `EmployeeTimelineService.resolveEmployeeOn` and `BusinessCalendarService.resolveBusinessDay`, all reads |
| OperationalHierarchyScopeService | `visibleUserIds` | No |
| AccessPolicyService | `projectWhereForUser` | No |
| TicketTimingService | `getSlaConfig`, `getTimingState` | No |

Never called: `LeaveBalanceService.getLeaveBalance` and `PolicyVersionService.resolveWithHealth` / `resolvePolicyOn`, which can write a policy-health issue.

**Checks**

| # | Check | Result |
|---|---|---|
| 1 | Part A, A1–A6, on #204 and the final branch | PASS |
| 2 | B1, B2, B3 tests | PASS |
| 3 | Typecheck, unit tests and database tests on the final branch | PASS. Typecheck passes for backend and frontend. Insights unit tests: 235 of 235. All insights PostgreSQL suites together: 104 of 104. The full backend unit run gives the same 7 path-only failures recorded in the baseline, and those API suites pass under their own runner. |
| 4 | `scripts/frontend/verify-*.mjs` the same as staging | PASS. Only `verify-attendance-exception-queue` exits 1, as on staging. The boundary check and self-test also pass. |
| 5 | Diff against staging is new files plus the three allowed edits; nothing under `prisma/` | PASS |
| 6 | All switches off; nothing merged | PASS. Code defaults are all `false`. The throwaway databases were set back to all off after A5. No pull request is merged. |

**Owner decision, later on 20 Nov: count every approved leave (FU5)**
- The Leave dashboard and "leave left" now count every APPROVED request, whatever its approval stage.
- Hand-worked changes in `i2`, all caused by R4 (ADM, approved at stage HR_REVIEW, 19 Nov):
  - on leave today goes from 1.5 to 2.5;
  - ADM appears on Thursday in "who is off this week" (Thursday total goes from 1.5 to 2.5);
  - planned leave goes from 5 to 6;
  - ADM's leave left goes from "—" to 12 of 14.
- `i2b` case 8 now matches the existing service (11 of 14).
- Re-checked on the final branch: typecheck PASS; insights unit tests 235 of 235; all 13 insights PostgreSQL suites together 104 of 104; guard scripts identical to staging.
- The change touches only files in the insights leave folder and its tests, so Part A is unaffected.

**Follow-up on FU5: Leave vs Attendance (FU6)**

| Step | Result |
|---|---|
| 1. Which leave the attendance evaluator treats as approved | **PASS (answered).** `status APPROVED` and `approvalStage COMPLETE` (`leave-facts.service.ts:50-51`); any funding state; plus a provisional emergency leave that the Attendance dashboard does not count. **Does not match FU5.** Details in DECISIONS FU6. |
| 2. Database test, same people and date | **PASS.** `i2c` (3 tests) runs the real evaluator. Leave names A, B, C, E; Attendance names A, E. The difference is exactly B (APPROVED, MANAGER_REVIEW) and C (APPROVED, HR_REVIEW), which is the Leave page note's count. Rules unchanged. Leave page note added; `i2` now also checks `approvedAtReviewStep` (admin 1, team lead 0). |
| 3. Data health count and fix-first line | **PASS.** `i10c` (4 tests): requests waiting 3, "Leave approved but review not finished" 2 (HR; Leave, Attendance), waits from the approval time, department B view 1. `i10` and `i10b` unchanged. |
| 4. Carried up the stack, checks on `feat/insights-09-company` | **PASS.** Ordinary merges 02 → 10 → 04 → 06 → 03 → 05 → 07 → 08 → 09, no conflicts, no force-push. Typecheck backend and frontend PASS; insights unit tests 236 of 236; 15 insights PostgreSQL suites 111 of 111; guard scripts identical to staging; outside the layer only the three allowed files. |

Not checked for FU6: the Leave page note in a browser (typecheck only).

**Not checked**
- The frontend in a browser after B1 (the "Not switched on yet" lines).
- B2 with the leave authority switch on **and** a real working calendar seeded.

---

## Morning report (2026-11-19)

**All ten dashboards are built, each on its own stacked branch with a draft pull request. Every switch is off, and nothing existing changed.** Outside the new insights layer, exactly three existing files were touched, all of them the allowed edits:
- `app.module.ts`, +2 lines: registers the module.
- `settings.service.ts`, +14 lines: ten switch defaults, all `false`.
- `sidebar.tsx`, +7 lines: shows the new items only when a switch is on.

Nothing under `prisma/` changed. No migration was written and no shared database was touched.

### Where each dashboard stands

| Dashboard | Branch | Draft PR (base) | Numbers | Visuals | Checks failed / not checked |
|---|---|---|---|---|---|
| Foundation + 01 Attendance | `feat/insights-attendance` | [#204](https://github.com/Techno-Apex-OS/apex-os/pull/204) (staging) | 6 of 6 (see note) | 6 of 6 | none |
| 02 Leave | `feat/insights-02-leave` | [#205](https://github.com/Techno-Apex-OS/apex-os/pull/205) (#204) | 6 of 6 | 6 of 6 | none |
| 10 Data health | `feat/insights-10-data-health` | [#206](https://github.com/Techno-Apex-OS/apex-os/pull/206) (#205) | 6 of 6 | 5 of 6 | none |
| 04 Tickets | `feat/insights-04-tickets` | [#207](https://github.com/Techno-Apex-OS/apex-os/pull/207) (#206) | 6 of 6 | 6 of 6 | none |
| 06 People | `feat/insights-06-people` | [#208](https://github.com/Techno-Apex-OS/apex-os/pull/208) (#207) | 6 of 6 | 5 of 6 | none |
| 03 Workday | `feat/insights-03-workday` | [#209](https://github.com/Techno-Apex-OS/apex-os/pull/209) (#208) | 6 of 6 | 6 of 6 | none |
| 05 Projects | `feat/insights-05-projects` | [#210](https://github.com/Techno-Apex-OS/apex-os/pull/210) (#209) | 5 of 6 | 6 of 6 | none |
| 07 Assets | `feat/insights-07-assets` | [#211](https://github.com/Techno-Apex-OS/apex-os/pull/211) (#210) | 6 of 6 | 6 of 6 | none |
| 08 Sales | `feat/insights-08-sales` | [#212](https://github.com/Techno-Apex-OS/apex-os/pull/212) (#211) | 2 of 6 | 5 of 6 | none |
| 09 Company today | `feat/insights-09-company` | [#213](https://github.com/Techno-Apex-OS/apex-os/pull/213) (#212) | 6 of 6 | 6 of 6 | none |

**Note on 01:** on its own branch, "leave left" on My attendance shows "—". From 02 onward it uses a read-only calculation (see the most important decision below).

**Checks across the whole stack, at the top branch:**
- Backend and frontend typecheck: PASS.
- Insights unit tests: 220 of 220 PASS.
- PostgreSQL integration tests on the throwaway local database: 74 of 74 PASS, all ten suites run together.
- `verify-*.mjs` and the boundary check / self-test: identical to the staging baseline. `verify-attendance-exception-queue.mjs` already fails on staging.
- No-writes test: PASS.

**Screenshots: PASS.** There are 13 light-theme page screenshots in `docs/insights/screenshots/`, at 800 px wide.
- They were taken from the top branch, running locally against the throwaway database with synthetic data. Every switch was turned on in that throwaway database only and switched off again afterwards.
- The attendance pages show the hand-worked test numbers, for example 3 of 5 in, 1 late and 6h 47m worked yesterday.
- The other pages show empty states, because each test suite clears the others' data.
- No browser console errors.

### What could not be built

1. **05, "Finished this year":** projects store no finish date, and `updatedAt` moves on any edit.
2. **06, "Whose probation ends soon?":** no probation end date is stored anywhere; `User.probationPeriod` is free text.
3. **10, "Are we fixing faster than new problems come?":** reopening a problem overwrites its resolved date, so history is unreliable. The card shows "Not tracked yet".
4. **08, follow-ups missed:** nothing can mark a follow-up as done.
5. **08, deals open / won / ₹ won and "Which deals are open?":** no screen creates deals, deals cannot be changed, and no won date is stored.

### Decisions for the owner to confirm, most important first

1. **Every number definition is proposed, not approved.** They are all in `DECISIONS.md`.
2. **A12 / L2: the existing `LeaveBalanceService.getLeaveBalance` can write.** It records a policy-health issue through `PolicyVersionService.resolveWithHealth`. The insights layer never calls it. "Leave left" is recalculated read-only by the same rule.
3. **F4 / F6, who each view counts:**
   - The HR/admin view counts everyone the subject applies to, including admins who mark attendance and people who have since left.
   - The team-lead/manager view comes from `visibleUserIds` and the reporting tree as it is today. It shows "Shows your team as it is today."
4. **P3: headcount leaves out people whose sign-in is off but who have no end date.** Archive leaves the employment period open. The real fix is for archive to close it.
5. **T3: "Finished" for tickets.** Every move to CLOSED stamps `cancelledAt`, so a CLOSED ticket counts as finished only if it was DONE first.
6. **W4: workday days closed by the system are left out of the averages.** They store minutes up to the cut-off time. W3 asks whether the company stop-time close counts as "forgot".
7. **Y2: Company today checks only its own switch**, so it shows the other dashboards' numbers even when their switches are off.
8. **H4: Data health "no manager"** counts admins and the top of the tree. Should admins be left out?
9. **C1: Sales leads may not be saved at all** while `NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED` is off, so the page would truthfully show 0.
10. **J1 (projects scope), S3 (asset holders matched only on exact ID or employee code), L5 / L8 (how leave waits and leave kinds are split), and H14 (who fixes each data problem)** are listed in `DECISIONS.md`.

### Things in existing code that look wrong or unsafe (reported only, nothing changed)

- **Possible leak:** any employee can read a same-department colleague's activity feed through `/dashboard/activity-feed?userId=` (`dashboard.service.ts:200-243`). This is from the earlier audit and is still open.
- **Leave balance:**
  - `getLeaveBalance` writes policy-health issues.
  - It subtracts approved leave only (`leave-balance.service.ts:334`).
  - It skips leave it cannot measure yet, so the balance it returns can be too high (`:314-326`).
- **Archive:** archive and deactivation leave `EmploymentPeriod` open (`employment-continuity.ts:28`), so any headcount built from those periods counts too many people.
- **Tickets:**
  - A refused creation approval closes the ticket with no closed or cancelled stamps (`tickets.service.ts:632-640`).
  - `cancelledAt` is stamped on every move to CLOSED (`:2165-2170`).
  - The Projects detail progress counts cancelled CLOSED tickets as done (`projects.service.ts:98-103`).
- **Workday:** sessions closed by the system store work minutes up to the cut-off. Any screen that adds up `totalWorkMinutes` without checking `autoClosed` over-counts. `totalLoggedMinutes` and `totalIdleMinutes` are never written.
- **Assets:**
  - Putting an item in repair keeps its assignment open, and completing the repair marks the item available while it is still assigned (`assets.service.ts:374`, `:450`).
  - Imported repairs are never closed (`asset-workbook.service.ts:425`).
  - Inventory matches holders by fuzzy name.
  - `AssetImportBatch.errorCount` is never written.
- **Sales:**
  - Lead endpoints take unvalidated `any` bodies.
  - Follow-up dates are free text.
  - Deleting a lead hard-deletes its follow-ups and deals.
- **Problem history:** reopening a setup or policy problem overwrites its resolved date (`user-setup-issues.service.ts:136`, `policy-version.service.ts:569`).
- **Exception queue script:** `verify-attendance-exception-queue.mjs` already fails on staging because of the `acknowledgedAt` column.

### How to switch one dashboard on in a test environment, and off again

The owner runs this against a **test** database only. Each key is one of `attendance`, `leave`, `workday`, `tickets`, `projects`, `people`, `assets`, `sales`, `company`, `dataHealth`. The example below uses `attendance`.

To switch it on:

```sql
INSERT INTO app_settings (id, key, value, "updatedAt") VALUES ('insights-switches', 'insights', '{"attendance": true}', now())
ON CONFLICT (key) DO UPDATE SET value = jsonb_set(app_settings.value, '{attendance}', 'true'), "updatedAt" = now();
```

To switch it off:

```sql
UPDATE app_settings SET value = jsonb_set(value, '{attendance}', 'false'), "updatedAt" = now() WHERE key = 'insights';
```

Both statements were proven on the throwaway database. The next page load picks up the change; no restart is needed.

**Attendance pages:** they show numbers only while attendance processing is in official mode. Otherwise they show one sentence: "Attendance processing is not switched on, so there are no numbers yet."

**Merge order:** the stack must merge in order, #204 → #213. Each pull request's base is the one before it.

**Known side effect while every switch is off:** the sidebar makes one small read-only request, `GET /api/insights/availability`, on each page load. Nothing renders from it.

**Speed:** Company today builds seven source pages per load (Y10). Watch its response time before switching it on.

---

Each dashboard below lists what was built and its checks (brief section 8), each marked PASS, FAIL or NOT CHECKED. Paths are relative to the repo root.

## Baseline (staging `6a7ecc35`, before any change)

Guard scripts, run from a clean copy of staging:

| Script | Exit |
|---|---|
| `scripts/frontend/verify-*.mjs` (11 scripts) | all 0, except `verify-attendance-exception-queue.mjs` = **1** (already failing on staging: "schema.prisma has a acknowledgedAt column") |
| `scripts/architecture/validate-boundaries.mjs` | 0 |
| `scripts/architecture/validate-boundaries.test.mjs` | 0 |

Backend unit suite (`jest.config.js`):
- In this worktree, 8 suites fail on paths only. The worktree sits under `C:\src\`, so the unit pattern `**/src/**/*.spec.ts` also collects `test/integration/*` (which needs a running app and database). `attendance-historical-recovery.spec.ts` asserts a path contains no `\src\`.
- Run from a clean staging copy outside `C:\src`, the two unit suites in question pass.
- These are artifacts of where the worktree sits, not caused by this change. CI runs on Linux under `/home/runner/work/...`, where none of this applies.

Throwaway test database: a new local PostgreSQL 18 cluster in the session scratch folder, listening on `127.0.0.1:55432` only, holding database `apex_os_attendance_integration`, schema applied with `prisma migrate deploy`. It was made exactly as `backend/test/integration-pg/README.md` describes, and it passes `db-guard.ts`. No shared database was touched.

---

## Foundation + 01 Attendance (`feat/insights-attendance`)

**Built**
- Backend module `backend/src/modules/platform/insights/`:
  - routes under `/api/insights`: `availability`, `attendance/today`, `attendance/month`, `attendance/year` and `attendance/me`. All are GET, with `JwtAuthGuard`.
  - helpers: scope (`insights-scope.service.ts`), period (`insights-period.ts`), the switches and dashboard registry (`insights-availability.service.ts`, `insights-dashboards.ts`), and the attendance definitions file.
- Frontend:
  - `frontend/components/insights/`: shared tiles, cards, lists, bar rows, chart wrapper, notes, formatting and the API client.
  - `frontend/app/(dashboard)/insights/attendance/`: Today, This month, This year.
  - `/insights/attendance/me`: My attendance.
- Allowed edits, and nothing else:
  - `backend/src/app.module.ts` (+2 lines) registers the module.
  - `settings.service.ts` (+14 lines) adds the `insights` defaults, ten flags, all `false`.
  - `frontend/components/layout/sidebar.tsx` (+7 lines) adds new items, shown only when a switch is on.

**Checks**

| # | Check | Result |
|---|---|---|
| 1 | Backend typecheck / frontend typecheck | PASS / PASS |
| 2 | Existing unit tests | PASS. Every suite gives the same result as staging (see Baseline). The one real break found, `phase3-policy-resolver-guard`, was caused by a direct `shiftPolicy` read; it is fixed and the guard now passes. New unit tests: 60 of 60 PASS. |
| 3 | Six numbers per page against known rows | PASS. `test/integration-pg/i1-insights-attendance.int-spec.ts` is 10 of 10 on the throwaway database. Every number on all four pages was worked out by hand. It covers a day with no record (MGR, E1 on 16 Nov) that is not counted as missed, and a late day with both punches (E1, 18 Nov) that is counted as late. |
| 4 | Scope per role | PASS. Unit `insights-scope.spec.ts` covers employee, intern, team lead, manager, HR flag, admin and super admin, the top-bar department, and inactive and system accounts. The integration test checks the company view with an admin who has records and a leaver kept in past periods, the team-lead view, and the department filter. |
| 5 | Guard scripts and boundary check the same as the baseline | PASS. One real break was found and fixed: a new file imported the legacy auth store, which raised the boundary self-test's consumer count to 8. It now uses `@apex/core-identity`. |
| 6 | Diff is only new files plus the three allowed edits; nothing under `prisma/` | PASS |
| 7 | No-writes test | PASS. `insights-no-writes.spec.ts` scans every module file for write calls and raw SQL, and checks that controllers have only GET routes. |
| 8 | One request per page, six numbers, at most six visuals, no "%", no listed jargon in UI text | PASS by code review and grep. Two backend rule texts used "finalised"; they now say "closed". |
| 9 | Switch off means no visible change | PASS by code. Availability returns all `false`, the sidebar renders no new items, and every route answers 404 / "Not available yet". The sidebar makes one extra small GET (`/api/insights/availability`) even when off; nothing renders from it. |
| 10 | Screenshots | NOT CHECKED (see the end of the log) |

**Skipped / notes**
- The Download buttons on the canvas are left out, as the brief says.
- Canvas "click a person / a day to see their day": no read-only per-person day endpoint exists in the new layer, so names link to the existing Attendance Console instead.
- Comp off shows "N days available". The canvas has "N of N", but only the available count is stored in a usable form.
- In the dark theme, the year heatmap's darker blue for "more" reads brighter. It uses the `--info-fill` token at five strengths.

## 02 Leave (`feat/insights-02-leave`)

Cut from `feat/insights-attendance`. Question the page answers: "Who is off, how much leave is left, and what is waiting?"

**What was built**
- Backend (new files only, in the layer): `backend/src/modules/platform/insights/leave/`
  - `leave.definitions.ts`: the six number texts and the pure rules (approved, covers a day, kind, waiting for, owes proof).
  - `leave-insights.service.ts`: `GET /api/insights/leave?date=yyyy-MM-dd` (default company today; future dates 400).
  - `leave-insights.types.ts`, `leave-insights.controller.ts` (its own controller under `/insights`, GET only, no-store, 404 while `insights.leave` is off, 403 for employees).
  - `insights.module.ts`: registers the controller and service.
- Frontend: `frontend/app/(dashboard)/insights/leave/page.tsx` and `frontend/components/insights/leave/*` (screen, types, API call, words). One request per page. One `ENTRIES` line in `insights-nav.ts`: "Leave overview", section `analytics`, audiences TEAM and COMPANY.
- Tests: `backend/test/unit/insights-leave.spec.ts` (rules, switch, roles, scope), `backend/test/integration-pg/i2-insights-leave.int-spec.ts` (every number by hand, real PostgreSQL).

**Numbers (6 of 6 working)**: are on leave today · requests need an answer (with "oldest has waited N days") · leave days this month · unpaid days this month · people off next week · still owe proof. The two "this month" numbers read day records and are "—" when attendance processing is not official or no past day of the month has a record.

**Visuals (6 of 6 working)**: who is off today and this week (person-by-weekday grid with people per day) · what is waiting (manager / HR / proof, each with the oldest wait) · when do people take leave (paid and unpaid per month of the year, from day records) · what kind of leave (planned, emergency, half days, comp off used, unpaid; in days) · leave left per person A to Z ("N of N days", taken, comp off left, unpaid days) · department short next week ("N of N").

**Checks**

| # | Check | Result |
|---|---|---|
| 1 | Backend typecheck / frontend typecheck | PASS / PASS |
| 2 | `npx jest --config jest.config.js test/unit/insights- test/unit/phase3-policy-resolver-guard.spec.ts` | PASS, 7 suites, 76 tests (11 new in `insights-leave.spec.ts`) |
| 3 | Each number against known rows | PASS. `i2-insights-leave.int-spec.ts` 10 of 10 on the throwaway database (`127.0.0.1:55432/apex_os_attendance_integration`). Edge cases: a half day counts half; leave stored at UTC midnight still covers the company day; a request marked APPROVED whose chain is not COMPLETE is not counted; pending leave never counts as off; the viewer's own pending request is not "waiting" for them but is for HR; system accounts never count; today's day record is not a past day; last year's rows are out; a file without the submitted stamp settles proof; rejected requests owe nothing; an approved emergency request can still owe proof; waits are counted to a past page date. |
| 4 | Scope per role | PASS. Unit: employee 403; team lead and manager limited to their people on every read; HR and admin see all non-system people; switch off gives 404 for every role. Integration: admin, HR and team-lead views. |
| 5 | Guard scripts and boundary checks | PASS: every `verify-*.mjs` exits 0 except `verify-attendance-exception-queue.mjs` = 1 (pre-existing); `validate-boundaries.mjs` 0; `validate-boundaries.test.mjs` 0. |
| 6 | `git diff --stat feat/insights-attendance` | PASS: only new layer files, `insights.module.ts`, `insights-nav.ts`, tests and these docs. Nothing under `prisma/`. |
| 7 | No-writes test | PASS (it scans the new leave files too). |
| 8 | One request, six numbers, at most six visuals, no "%", no banned words | PASS by code review and grep of the new frontend files and `leave.definitions.ts`. The canvas "Download" button is left out, and "Department" is used where the canvas says "Team". |
| 9 | Switch off means nothing new shows | PASS by code and unit test: the route answers 404, and the nav entry needs `dashboards.leave === true`. |
| 10 | Screenshots | NOT CHECKED (orchestrator) |

**Skipped / notes**
- The canvas "This month" and "All teams" pickers are replaced by one "Day" picker. The admin top-bar department narrows the page as it does on 01.
- "Taken this year" and "Leave left" do not call `LeaveBalanceService.getLeaveBalance`; see L2.

## 10 Data health (`feat/insights-10-data-health`)

Cut from `feat/insights-02-leave`. Question the page answers: "Can I trust the numbers on the other pages?"

**What was built**
- Backend (new files only, in the layer): `backend/src/modules/platform/insights/data-health/`
  - `data-health.definitions.ts`: the six number texts, the "fix first" list of problems, and the pure rules (missing details, reporting line, manager text, waiting buckets, upload outcome).
  - `data-health-insights.service.ts`: `GET /api/insights/data-health` (no parameters; company view only).
  - `data-health-insights.types.ts`, `data-health-insights.controller.ts` (own controller, GET only, no-store, 404 while `insights.dataHealth` is off, 403 for anyone but HR and admins).
  - `insights.module.ts`: registers the controller and service.
- Frontend: `frontend/app/(dashboard)/insights/data-health/page.tsx` and `frontend/components/insights/data-health/*` (screen, types, API call, words). One request per page. One `ENTRIES` line in `insights-nav.ts`: "Data health", section `analytics`, audience COMPANY.
- Tests: `backend/test/unit/insights-data-health.spec.ts` (rules, switch, roles, scope, department narrowing, processing off, calendar unresolved), `backend/test/integration-pg/i10-insights-data-health.int-spec.ts` (every number by hand, real PostgreSQL).

**Numbers (6 of 6 working)**: people have missing details · attendance days to check ("—" with a sentence when processing is not official or the calendar cannot be resolved) · requests wait for a decision · uploads had errors (last 90 days) · months not closed ("N of N" ended months) · setup problems.

**Visuals (5 of 6 working)**: what should we fix first (problem, how many, who fixes it, which pages) · how long have things been waiting (four age buckets) · who is missing what (A to Z, one column per detail; "Manager not found" never shows the typed text) · which months are final (twelve months, 01's states) · did the last uploads work (last 10, attendance and asset). **Not drawn**: "Are we fixing faster than new problems come?" shows "Not tracked yet": a problem that comes back has its old fix date cleared, so past weeks cannot be counted correctly (H12).

**Checks**

| # | Check | Result |
|---|---|---|
| 1 | Backend typecheck / frontend typecheck | PASS / PASS |
| 2 | `npx jest --config jest.config.js test/unit/insights- test/unit/phase3-policy-resolver-guard.spec.ts` | PASS, 8 suites, 96 tests (20 new in `insights-data-health.spec.ts`) |
| 3 | Each number against known rows | PASS. `i10-insights-data-health.int-spec.ts` 8 of 8 on the throwaway database (`127.0.0.1:55432/apex_os_attendance_integration`); `i1`, `i2` and `i10` together with `--runInBand`: 3 suites, 28 tests PASS. Edge cases: inactive and system people never in missing details; a typed manager matched by ID, email or name (other case) is found; an ended assignment, or one whose assignee has left, is no line; a future profile counts as set up but needs no shift; a leaver's days count only up to their last day; today's review day counts, last year's does not; decided, system-account and non-pending requests are out; a punch alert is not a request; a `REVIEW_REQUIRED` upload is not an error, a cancelled one with bad rows is; an upload older than 90 days is out of the number but still listed; the current and future months are not "not closed"; resolved issues and system-account issues are out; department B narrows per-person sources only. Final settlement changes are not seeded (they need an exit case and a settlement); they are read and narrowed exactly like legal holds. |
| 4 | Scope per role | PASS. Unit: switch off 404 for every role; employee, team lead and manager 403 with nothing read; HR and admin see all non-system people; admin top-bar department narrows every per-person read and not the company-level ones. Integration: admin, HR (same numbers), admin with department B, manager / employee / team lead refused. |
| 5 | Guard scripts and boundary checks | PASS: every `verify-*.mjs` exits 0 except `verify-attendance-exception-queue.mjs` = 1 (pre-existing); `validate-boundaries.mjs` 0; `validate-boundaries.test.mjs` 0. |
| 6 | `git diff --stat feat/insights-02-leave` | PASS: only new layer files, `insights.module.ts`, `insights-nav.ts`, tests and these docs. Nothing under `prisma/`. |
| 7 | No-writes test | PASS (it scans the new data-health files too). |
| 8 | One request, six numbers, at most six visuals, no "%", no banned words | PASS by code review, a unit test on the definitions text, and grep of the new frontend files. |
| 9 | Switch off means nothing new shows | PASS by code and unit test: the route answers 404, and the nav entry needs `dashboards.dataHealth === true` and audience COMPANY. |
| 10 | Screenshots | NOT CHECKED (orchestrator) |

**Skipped / notes**
- No existing service is called except `BusinessCalendarService.classifyMonth` (read-only; the same call 01 makes) and the availability and processing reads. `ReviewQueueService`, `UserSetupIssuesService` and `PolicyVersionService` are not called; their tables are read directly.
- Performance: the attendance part reads every day record of the year so far for the scope (four columns) and the calendar for each month so far. Fine for a small company; nothing is capped.

## 04 Tickets (`feat/insights-04-tickets`)

Cut from `feat/insights-10-data-health`. Question the page answers: "Is work getting done on time, and right the first time?"

**What was built**
- Backend (new files only, in the layer): `backend/src/modules/platform/insights/tickets/`
  - `tickets.definitions.ts`: the six number texts, step names, and the pure rules (open, finished, step, due today). Overdue is not redefined: it is `TicketTimingService.getTimingState` (read-only).
  - `tickets-insights.service.ts`: `GET /api/insights/tickets?date=yyyy-MM-dd` (team and company views).
  - `tickets-insights.types.ts`, `tickets-insights.controller.ts` (own controller, GET only, no-store, 404 while `insights.tickets` is off, 403 for employees).
  - `insights.module.ts`: registers the controller and service.
- Frontend: `frontend/app/(dashboard)/insights/tickets/page.tsx` and `frontend/components/insights/tickets/*` (screen, types, API call, words). One request per page. One `ENTRIES` line in `insights-nav.ts`: "Tickets overview", section `analytics`, audiences TEAM and COMPANY.
- Tests: `backend/test/unit/insights-tickets.spec.ts` (rules, switch, roles, scope, department narrowing, earlier day, empty data), `backend/test/integration-pg/i4-insights-tickets.int-spec.ts` (every number by hand, real PostgreSQL).

**Numbers (6 of 6 working)**: tickets are open · are due today · are overdue · finished this week · waiting for review · sent back this week. On an earlier day the four "right now" numbers are "—" (T12).

**Visuals (6 of 6 working)**: finishing as fast as it comes in (new and finished per day, 14 days) · where is work stuck (open by step, adds up to "open") · what is overdue (tickets, most overdue first, owner shown, searchable) · which department has too much on its plate ("N for N" people, plus a nobody-owned line) · does work take as long as we planned (planned and real hours by kind of work, finished tickets of 8 weeks; tickets without a plan or without recorded time counted aside) · how much work gets sent back (per week, 8 weeks).

**Checks**

| # | Check | Result |
|---|---|---|
| 1 | Backend typecheck / frontend typecheck | PASS / PASS |
| 2 | `npx jest --config jest.config.js test/unit/insights- test/unit/phase3-policy-resolver-guard.spec.ts` | PASS, 9 suites, 113 tests (13 new in `insights-tickets.spec.ts`, plus 4 no-writes cases for the four new backend files) |
| 3 | Each number against known rows | PASS. `i4-insights-tickets.int-spec.ts` 8 of 8 on the throwaway database (`127.0.0.1:55432/apex_os_attendance_integration`); `i1`, `i2`, `i4` and `i10` together with `--runInBand`: 4 suites, 36 tests PASS. Edge cases: waiting-for-approval ticket not open; blocked ticket not overdue and its own step; scheduled start still ahead is not "due today"; a review due today counts; a nobody-owned ticket counts for the company view and the admin's department only; system-account tickets never count; DONE then CLOSED is finished at the DONE time; CLOSED straight from work and a refused creation approval are not finished; DONE last week is not this week; a WITHDRAWN decision is not a send-back; a send-back last week is in last week's bar; reviewer time and non-work timer rows are not real time; a ticket with a running timer or no recorded time is not measured; an inactive person is not counted in department people. |
| 4 | Scope per role | PASS. Unit: switch off 404 for every role; employee 403 with nothing read; team lead and manager only their people's tickets, never nobody-owned ones; HR and admin non-system owners plus nobody-owned; admin top-bar department narrows owners and nobody-owned tickets. Integration: admin and HR (same numbers), manager, team lead, admin with department B, employee refused. |
| 5 | Guard scripts and boundary checks | PASS: every `verify-*.mjs` exits 0 except `verify-attendance-exception-queue.mjs` = 1 (pre-existing); `validate-boundaries.mjs` 0; `validate-boundaries.test.mjs` 0. |
| 6 | `git diff --stat feat/insights-10-data-health` | PASS: only new layer files, `insights.module.ts`, `insights-nav.ts`, tests and these docs. Nothing under `prisma/`. |
| 7 | No-writes test | PASS (it scans the new tickets files too). |
| 8 | One request, six numbers, at most six visuals, no "%", no banned words | PASS by code review, a unit test on the definitions text, and grep of the new frontend files (the only hits are a code comment and the `%` operator). |
| 9 | Switch off means nothing new shows | PASS by code and unit test: the route answers 404, and the nav entry needs `dashboards.tickets === true` and audience TEAM or COMPANY. |
| 10 | Screenshots | NOT CHECKED (orchestrator) |

**Skipped / notes**
- The only existing service called is `TicketTimingService` (`getSlaConfig`: one settings read; `getTimingState`: pure). Nothing from `backend/src/modules/platform/analytics` or the tickets module is imported.
- Seen in existing code (report only, not changed): a refused creation approval moves a ticket to CLOSED with no closed/cancelled stamps (`tickets.service.ts:632-640`, a direct `prisma.ticket.update`, outside `prepareUpdate`), so such tickets look different from every other closed ticket; and `cancelledAt` is stamped on every close, so the field cannot mark cancellation on its own.

## 06 People (`feat/insights-06-people`)

Cut from `feat/insights-04-tickets`. Question the page answers: "How many people do we have, who joined, who is leaving?"

**What was built**
- Backend (new files only, in the layer): `backend/src/modules/platform/insights/people/`
  - `people.definitions.ts`: the six number texts, step and final-pay words, and the pure rules (employment spans, works on a date, joined/left between, serving notice, exit not finished, clearance steps).
  - `people-insights.service.ts`: `GET /api/insights/people?date=yyyy-MM-dd` (company view only). Plain Prisma reads of `User`, `EmploymentPeriod`, `ExitCase` (+ clearance item statuses, settlement state), `DepartmentTransfer`, `Department`. No other service method is called.
  - `people-insights.types.ts`, `people-insights.controller.ts` (own controller, GET only, no-store, 404 while `insights.people` is off, 403 for anyone but HR and admins).
  - `insights.module.ts`: registers the controller and service.
- Frontend: `frontend/app/(dashboard)/insights/people/page.tsx` and `frontend/components/insights/people/*` (screen, types, API call, words). One request per page. One `ENTRIES` line in `insights-nav.ts`: "People overview", section `analytics`, audience COMPANY.
- Tests: `backend/test/unit/insights-people.spec.ts` (rules, switch, roles, scope, department narrowing, earlier day, empty data), `backend/test/integration-pg/i6-insights-people.int-spec.ts` (every number by hand, real PostgreSQL).

**Numbers (6 of 6 working)**: people work here today · joined this month · left this month · are serving notice · are on probation · exits not finished. On an earlier day the last three are "—" (P11). "People work here today" shows who is left out as its small line, e.g. "1 person left out: no dates · 2 sign-in off with no end date" (P1, P3).

**Visuals (5 of 6 working)**: growing or shrinking (people at each month end of the year, joined and left per month) · people in each department today · joining, leaving and moving in the next 30 days (A to Z) · where each exit is stuck (handover, assets returned, other checks, final pay; A to Z) · kinds of staff (employment type, counts). **Not working: "Whose probation ends soon?"**: no probation end date is stored anywhere (`User.probationPeriod` is free text); the card says so in one sentence and shows how many people working today have no probation status recorded (P8).

**Checks**

| # | Check | Result |
|---|---|---|
| 1 | Backend typecheck / frontend typecheck | PASS / PASS |
| 2 | `npx jest --config jest.config.js test/unit/insights- test/unit/phase3-policy-resolver-guard.spec.ts` | PASS, 10 suites, 131 tests (14 new in `insights-people.spec.ts`, plus no-writes cases for the four new backend files) |
| 3 | Each number against known rows | PASS. `i6-insights-people.int-spec.ts` 6 of 6 (after the P3 change) on the throwaway database (`127.0.0.1:55432/apex_os_attendance_integration`); `i1`, `i2`, `i4`, `i6`, `i10` together with `--runInBand`: 5 suites, 42 tests PASS. Edge cases: person with no period counted from the profile joining date; person with no dates left out and counted aside; system account never counted; joining today counts as working and joined; last working day today is still working, serving notice and not "left"; a last day on the month's last day counts in that month's people and its "left"; a rehire the day after an old period ended is neither a join nor a leave; a rehire after a gap is a leave and a join; a deactivated and an archived person with an open period are left out of today, every month end and departments and counted aside (P3); a person with sign-in off and a profile last working day counts up to that day and is "left" that month; an open period ends on a future profile last working day (shows as leaving); a withdrawn resignation is not serving notice and not in the exits list; a completed exit (final pay released) is not counted; a cleared exit with final pay ready to release is still "not finished"; cancelled clearance items are ignored; a scheduled move shows with the department moved to, a cancelled one does not; mixed spellings of an employment type are one kind. |
| 4 | Scope per role | PASS. Unit: switch off 404 for every role; employee, team lead and manager 403 with nothing read; HR and admin every non-system person (people, exit cases and moves all filtered); admin top-bar department narrows to the department's people, its managers and the admin. Integration: admin and HR (same numbers), admin with department B, employee / team lead / manager refused. |
| 5 | Guard scripts and boundary checks | PASS: every `verify-*.mjs` exits 0 except `verify-attendance-exception-queue.mjs` = 1 (pre-existing); `validate-boundaries.mjs` 0; `validate-boundaries.test.mjs` 0. |
| 6 | `git diff --stat feat/insights-04-tickets` | PASS: only new layer files, `insights.module.ts`, `insights-nav.ts`, tests and these docs. Nothing under `prisma/`. |
| 7 | No-writes test | PASS (it scans the new people files too). |
| 8 | One request, six numbers, at most six visuals, no "%", no banned words | PASS by code review, a unit test on the definitions text (also no "team", "salary", "F&F"), and grep of the new frontend files (the only hit is a code comment saying "Nothing here is an approved KPI"). No salary, pay amount, email, phone or document is read or sent (the integration test checks the response text). |
| 9 | Switch off means nothing new shows | PASS by code and unit test: the route answers 404, and the nav entry needs `dashboards.people === true` and audience COMPANY. |
| 10 | Screenshots | NOT CHECKED (orchestrator) |

**Skipped / notes**
- No existing service is called (not `ExitService`, not `FnfService`, whose `evaluate` writes, not `UsersService`). The tables are read directly.
- Performance: one read of every non-system person in scope with their employment periods (a few columns), open exit cases with their clearance statuses, and scheduled moves. Fine for a small company; nothing is capped.
- Seen in existing code (report only, not changed): ordinary deactivation and archive leave the `EmploymentPeriod` open (`employment-continuity.ts:28-49`; the archive path in `user-lifecycle.service.ts` never touches it), so by the employment record alone an archived person would still "work here"; this page leaves such people out and counts them aside (P3). There is no stored probation end date; `User.probationPeriod` is free text.

## 03 Workday (`feat/insights-03-workday`)

Cut from `feat/insights-06-people`. Question the page answers: "How did the working day go?"

**What was built**
- Backend (new files only, in the layer): `backend/src/modules/platform/insights/workday/`
  - `workday.definitions.ts`: the six number texts, break and "right now" labels, and the pure rules (`summarizeDay`, `nowStateOf`, system-closed and meeting rules).
  - `workday-insights.service.ts`: `GET /api/insights/workday?date=yyyy-MM-dd`. Plain Prisma reads of `WorkSession` with its `BreakLog` rows. No other service method is called.
  - `workday-insights.types.ts`, `workday-insights.controller.ts` (own controller, GET only, no-store, 404 while `insights.workday` is off, 403 for employees).
  - `insights.module.ts`: registers the controller and service.
- Frontend: `frontend/app/(dashboard)/insights/workday/page.tsx` and `frontend/components/insights/workday/*` (screen, types, API call, words). One request per page. One `ENTRIES` line in `insights-nav.ts`: "Workday overview", section `analytics`, audiences TEAM and COMPANY.
- Tests: `backend/test/unit/insights-workday.spec.ts` (rules, switch, roles, scope, department narrowing, earlier day, empty data), `backend/test/integration-pg/i3-insights-workday.int-spec.ts` (every number by hand, real PostgreSQL).

**Numbers (6 of 6 working)**: are working now · are on a break · worked yesterday (average per person, includes meetings) · break time yesterday (average per person) · forgot to end their day (this week) · in meetings this week (hours). On an earlier day the first two are "—" (W6). "Yesterday" is the last day anyone worked (W5).

**Visuals (6 of 6 working)**: what everyone is doing right now (working, in a meeting, on a break, away, done) · when people start and stop (per half hour, last full day) · where the day goes (average work, meetings, breaks per day this week) · which breaks run over (planned and real minutes by kind, "N of N ran over") · how long each person's day was (A to Z) · who forgot to end their day (A to Z, with date and how it was closed).

**Checks**

| # | Check | Result |
|---|---|---|
| 1 | Backend typecheck / frontend typecheck | PASS / PASS |
| 2 | `npx jest --config jest.config.js test/unit/insights- test/unit/phase3-policy-resolver-guard.spec.ts` | PASS, 11 suites, 149 tests (14 new in `insights-workday.spec.ts`, plus no-writes cases for the four new backend files) |
| 3 | Each number against known rows | PASS. `i3-insights-workday.int-spec.ts` 8 of 8 on the throwaway database (`127.0.0.1:55432/apex_os_attendance_integration`); `i1`, `i2`, `i3`, `i4`, `i6`, `i10` together with `--runInBand`: 6 suites, 50 tests PASS. Edge cases: two sessions in a day add up; a cancelled meeting is not meeting time; a day closed at the day boundary and one closed at the stop time are "forgot" and left out of averages; a system close followed by a resumed session is not "forgot" but still left out; an archived close is not "forgot"; a still-open day is left out of averages and stop times; a break with no planned length is counted aside; an unknown break kind shows as "Other"; running breaks and breaks in system-closed days are left out; a finished meeting in today's open session counts toward this week's meetings, a running one does not; an inactive person counts in the company view; a system account never counts; a session that never started work and a leave row are not workdays; last week's forgotten day is not this week's. |
| 4 | Scope per role | PASS. Unit: switch off 404 for every role; employee 403 with nothing read; team lead and manager only their people; HR and admin every non-system person; admin top-bar department narrows. Integration: admin and HR (same numbers), manager, team lead, admin with department B, employee refused. |
| 5 | Guard scripts and boundary checks | PASS: every `verify-*.mjs` exits 0 except `verify-attendance-exception-queue.mjs` = 1 (pre-existing); `validate-boundaries.mjs` 0; `validate-boundaries.test.mjs` 0. |
| 6 | `git diff --stat feat/insights-06-people` | PASS: only new layer files, `insights.module.ts`, `insights-nav.ts`, tests and these docs. Nothing under `prisma/`. |
| 7 | No-writes test | PASS (it scans the new workday files too). |
| 8 | One request, six numbers, at most six visuals, no "%", no banned words | PASS by code review, a unit test on the definitions text, and grep of the new frontend files (the only hit is a code comment mentioning "team leads"). |
| 9 | Switch off means nothing new shows | PASS by code and unit test: the route answers 404, and the nav entry needs `dashboards.workday === true` and audience TEAM or COMPANY. |
| 10 | Screenshots | NOT CHECKED (orchestrator) |

**Skipped / notes**
- No workday, meeting or scheduler service is called (several close or reconcile sessions while reading). The `Meeting` table is not read (W2).
- A stop time past midnight would land in an early-morning half hour; in practice the system closes such days and they are left out of stops (W7).
- Seen in existing code (report only, not changed): `WorkSession.totalLoggedMinutes` and `totalIdleMinutes` are never written; a system-closed session's work minutes run to the cut-off time (e.g. 23:59), so any screen that sums `totalWorkMinutes` without checking `autoClosed` over-counts those days.

## 05 Projects (`feat/insights-05-projects`)

Cut from `feat/insights-03-workday`. Question the page answers: "Which projects are on track, and which are stuck?"

**What was built**
- Backend (new files only, in the layer): `backend/src/modules/platform/insights/projects/`
  - `projects.definitions.ts`: the six number texts and the pure rules (running, end passed, behind, done and counted ticket, overdue, current stage). Ticket words are imported from `../tickets/tickets.definitions.ts` (dashboard 04).
  - `projects-insights.service.ts`: `GET /api/insights/projects`. Plain Prisma reads of `Project` (with stages and members) and `Ticket`, plus `AccessPolicyService.projectWhereForUser` (reads `managerDeptAccess` only) and `TicketTimingService.getSlaConfig`/`getTimingState` (read-only, as in dashboard 04).
  - `projects-insights.types.ts`, `projects-insights.controller.ts` (own controller, GET only, no-store, 404 while `insights.projects` is off, 403 for employees).
  - `insights.module.ts`: registers the controller and service.
- Frontend: `frontend/app/(dashboard)/insights/projects/page.tsx` and `frontend/components/insights/projects/*` (screen, types, API call, words). One request per page. One `ENTRIES` line in `insights-nav.ts`: "Projects overview", section `analytics`, audiences TEAM and COMPANY.
- Tests: `backend/test/unit/insights-projects.spec.ts` (rules, switch, roles, scope, department narrowing, empty data), `backend/test/integration-pg/i5-insights-projects.int-spec.ts` (every number by hand, real PostgreSQL).

**Numbers (5 of 6 working)**: projects are running · are on track · are behind · end this month · tickets still open. **Finished this year is "—"**: a project stores no finish date (J9).

**Visuals (6 of 6 working)**: how far along each project is ("N of N tickets done", A to Z) · what is due soon (next 30 days, by week) · which step each project is at (stage now, department, ends, state) · which projects have overdue work · are projects taking longer than planned (running projects past their planned end; finished ones cannot be compared, J14) · who is on which project (A to Z). Card 3 will mostly read "No stages set": stages have no screen (J12).

**Checks**

| # | Check | Result |
|---|---|---|
| 1 | Backend typecheck / frontend typecheck | PASS / PASS |
| 2 | `npx jest --config jest.config.js test/unit/insights- test/unit/phase3-policy-resolver-guard.spec.ts` | PASS, 12 suites, 168 tests (15 new in `insights-projects.spec.ts`, plus no-writes cases for the four new backend files) |
| 3 | Each number against known rows | PASS. `i5-insights-projects.int-spec.ts` 7 of 7 on the throwaway database (`127.0.0.1:55432/apex_os_attendance_integration`); `i1`, `i2`, `i3`, `i4`, `i5`, `i6`, `i10` together with `--runInBand`: 7 suites, 57 tests PASS. Edge cases: a start day of today is running, a start day ahead is not; on hold and cancelled are not counted; a passed end day makes a project behind with no overdue work; overdue work makes a project behind before its end; a blocked ticket past its due time is not overdue; a cancelled closed ticket and one waiting for approval are left out of "N of N" and counted; a DONE ticket with no time is done; a system-account ticket is never counted; a project with no tickets is "0 of 0"; an end day earlier this month counts in "end this month"; a member who left is not shown and is counted; finished this year is null. |
| 4 | Scope per role | PASS. Unit: switch off 404 for every role; employee 403 with nothing read; team lead (own department + member), manager (headed departments + own + member), HR and admin (all), admin top-bar department (department + member). Integration: admin and HR (same numbers), manager, team lead, admin with department B, employee refused. |
| 5 | Guard scripts and boundary checks | PASS: every `verify-*.mjs` exits 0 except `verify-attendance-exception-queue.mjs` = 1 (pre-existing); `validate-boundaries.mjs` 0; `validate-boundaries.test.mjs` 0. |
| 6 | `git diff --stat feat/insights-03-workday` | PASS: only new layer files, `insights.module.ts`, `insights-nav.ts`, tests and these docs. Nothing under `prisma/`. |
| 7 | No-writes test | PASS (it scans the new projects files too). |
| 8 | One request, six numbers, at most six visuals, no "%", no banned words | PASS by code review, a unit test on the definitions text, and grep of the new frontend files and definitions (the only hit is the code comment "not an approved KPI"). |
| 9 | Switch off means nothing new shows | PASS by code and unit test: the route answers 404, and the nav entry needs `dashboards.projects === true` and audience TEAM or COMPANY. |
| 10 | Screenshots | NOT CHECKED (orchestrator) |

**Skipped / notes**
- No projects service method is called; only `projectWhereForUser` (a where-clause builder that reads `managerDeptAccess`).
- Seen in existing code (report only, not changed): the Projects detail progress counts every CLOSED ticket as done, cancelled and refused ones included, and divides by all linked tickets including ones waiting for approval (`projects.service.ts:98-103`); a project has no finish date and the edit form always resends `status`, so when a project was finished cannot be recovered; stages have API routes but no screen, and `Ticket.projectStageId` is never written; HR without an admin role sees only their own projects on the Projects screen (`projectWhereForUser` treats HR as an employee).

## 07 Assets (`feat/insights-07-assets`)

Cut from `feat/insights-05-projects`. Question the page answers: "Who has which laptop or phone, and what is it costing?"

**What was built**
- Backend (new files only, in the layer): `backend/src/modules/platform/insights/assets/`
  - `assets.definitions.ts`: the six number texts, the check words and the pure rules (item state, holder link, holder has left, open repair, paise, kind and request words).
  - `assets-insights.service.ts`: `GET /api/insights/assets?month=yyyy-MM`. Plain Prisma reads of `CompanyAsset` (with open hand-outs), `AssetRequest`, `AssetRepair`, `AssetRentalPayment` and `User`. No other service is called.
  - `assets-insights.types.ts`, `assets-insights.controller.ts` (own controller, GET only, no-store, 404 while `insights.assets` is off, 403 for anyone but HR and admins).
  - `insights.module.ts`: registers the controller and service.
- Frontend: `frontend/app/(dashboard)/insights/assets/page.tsx` and `frontend/components/insights/assets/*` (screen, types, API call, words). One request per page. One `ENTRIES` line in `insights-nav.ts`: "Assets overview", section `analytics`, audience COMPANY.
- Tests: `backend/test/unit/insights-assets.spec.ts` (rules, switch, roles, scope, department narrowing, empty data), `backend/test/integration-pg/i7-insights-assets.int-spec.ts` (every number by hand, real PostgreSQL).

**Numbers (6 of 6 working)**: items we have · are with people · are spare · are in repair (with "longest has been N days") · requests waiting · ₹ rent this month ("N of N marked paid"; "—" when no rent is recorded for the month). Under an admin's top-bar department, items, spare, in repair and rent are "—" (whole company only, S4).

**Visuals (6 of 6 working)**: what do we have (by kind: with people, spare, in repair) · what are people asking for (waiting requests by type, oldest first) · who has what (A to Z, typed names shown as typed and marked) · what is in repair and for how long · what are we paying in rent (per month, this financial year) · what needs a check (eight kinds with counts). Repairs and rent are whole-company only.

**Checks**

| # | Check | Result |
|---|---|---|
| 1 | Backend typecheck / frontend typecheck | PASS / PASS |
| 2 | `npx jest --config jest.config.js test/unit/insights- test/unit/phase3-policy-resolver-guard.spec.ts` | PASS, 15 suites (incl. home and team insights), 216 tests (15 new in `insights-assets.spec.ts`, plus no-writes cases for the four new backend files) |
| 3 | Each number against known rows | PASS. `i7-insights-assets.int-spec.ts` 6 of 6 on the throwaway database (`127.0.0.1:55432/apex_os_attendance_integration`); `i1` to `i7` and `i10` together with `--runInBand`: 8 suites, 63 tests PASS. Edge cases: scrapped item not counted; item in repair while still assigned counts as in repair (holder list marks it); ALLOCATED with no hand-out and RESERVED are unclear; RETURN_PENDING with a holder counts as with people; link by employee code and by user id; typed name and unknown ID shown as typed; holder with sign-in off and holder past last working day; two open repairs on one item use the earliest date; item in repair with no record shows "—" days; repair on a spare item and repair with no item counted aside; completed repair ignored; approved and rejected requests not counted; a request raised 00:30 IST on 1 Nov is dated 1 Nov; rent ₹1,500.50 + ₹999.50 = ₹2,500 with 1 of 2 paid; months with no rent "—"; an earlier month's rent and year; costs never sent. |
| 4 | Scope per role | PASS. Unit: switch off 404 for every role; employee, team lead, manager 403 with nothing read; HR and admin whole company; admin top-bar department (scope helper's where, unlinked counted aside). Integration: admin and HR (same numbers), admin with department A and with B, employee / team lead / manager refused. |
| 5 | Guard scripts and boundary checks | PASS: every `verify-*.mjs` exits 0 except `verify-attendance-exception-queue.mjs` = 1 (pre-existing); `validate-boundaries.mjs` 0; `validate-boundaries.test.mjs` 0. |
| 6 | `git diff --stat feat/insights-05-projects` | PASS: only new layer files, `insights.module.ts`, `insights-nav.ts`, tests and these docs. Nothing under `prisma/`. |
| 7 | No-writes test | PASS (it scans the new assets files too). |
| 8 | One request, six numbers, at most six visuals, no "%", no banned words | PASS by code review, a unit test on the definitions text (also bans "cost" and "purchase"), and grep of the new frontend files and definitions (no hits). |
| 9 | Switch off means nothing new shows | PASS by code and unit test: the route answers 404, and the nav entry needs `dashboards.assets === true` and audience COMPANY. |
| 10 | Screenshots | NOT CHECKED (orchestrator) |

**Skipped / notes**
- Mobile SIM subscriptions and recharges are not read (recharge amounts are not to be shown; phones as items come from `CompanyAsset`).
- Seen in existing code (report only, not changed): logging a repair sets the item IN_REPAIR without closing its hand-out, and marking the repair COMPLETED sets the item AVAILABLE while the hand-out stays open, so the item reads "available" yet held (`assets.service.ts:374`, `:450`); imported repairs get the import day as their report date (`asset-workbook.service.ts:425`); requests store an employee code or a user id in the same field (`assets.service.ts:395`); Inventory and profiles link holders by fuzzy name match (`asset-allocation-user-match.ts`), which can attach an item to the wrong person when names are close; rent records have no paid date or due date.

## 08 Sales (`feat/insights-08-sales`)

Cut from `feat/insights-07-assets`. Question the page answers: "How many leads, how many follow-ups due, how many deals won?"

**What was built**
- Backend (new files only, in the layer): `backend/src/modules/platform/insights/sales/`
  - `sales.definitions.ts`: the six number texts, the lead step list, "not available" reasons and the pure rules (lead step, strict follow-up date and time, source label).
  - `sales-insights.service.ts`: `GET /api/insights/sales`. Two plain Prisma reads (`Lead` with owner, waiting `FollowUp` with lead). No other service is called; `Deal` is never read.
  - `sales-insights.types.ts`, `sales-insights.controller.ts` (own controller, GET only, no-store, 404 while `insights.sales` is off, 403 for anyone but admins, HR included).
  - `insights.module.ts`: registers the controller and service.
- Frontend: `frontend/app/(dashboard)/insights/sales/page.tsx` and `frontend/components/insights/sales/*` (screen, types, API call, words). One request per page. One `ENTRIES` line in `insights-nav.ts`: "Sales overview", section `analytics`, audience COMPANY (availability gives HR false).
- Tests: `backend/test/unit/insights-sales.spec.ts` (rules, switch, roles, availability flag, scope, department narrowing, counting, empty data), `backend/test/integration-pg/i8-insights-sales.int-spec.ts` (every number by hand, real PostgreSQL).

**Numbers (2 of 6 working)**: new leads this month · follow-ups due today. "Not available yet" (null + reason): follow-ups missed (a follow-up cannot be marked done, C5) · deals open · deals won this month · ₹ won this month (no screen saves deals, no deal can be changed, no won date, C6).

**Visuals (5 of 6 working)**: how many leads make it to a deal (leads per stored step, unknown steps as "Other", counted; which leads became deals cannot be shown) · who needs a call today (today's follow-ups by time; bad dates counted aside) · where do our leads come from (this month, by source) · are we getting more leads (per week, last 8 weeks) · how many leads does each person look after (A to Z). Not available: which deals are open (C6).

**Checks**

| # | Check | Result |
|---|---|---|
| 1 | Backend typecheck / frontend typecheck | PASS / PASS |
| 2 | `npx jest --config jest.config.js test/unit/insights- test/unit/phase3-policy-resolver-guard.spec.ts` | PASS, 14 suites, 202 tests (11 new in `insights-sales.spec.ts`, plus no-writes cases for the four new backend files) |
| 3 | Each number against known rows | PASS. `i8-insights-sales.int-spec.ts` 5 tests on the throwaway database (`127.0.0.1:55432/apex_os_attendance_integration`); all `i*-insights-*.int-spec.ts` together with `--runInBand`: 9 suites, 68 tests PASS. Edge cases: lead created 00:30 IST on 1 Nov counts this month, 23:30 IST on 31 Oct does not; step from the second list ("Qualification") goes to Other; empty source = Not set; follow-up dated yesterday not counted (missed is "—"); follow-up "19/11/2026" left out and counted aside; follow-up marked "Done" for today not counted; tomorrow not counted; no time sorts last; owner with sign-in off marked; a stored "Won" deal of ₹50,000 shows nowhere; contact names and emails never sent. The four deal/missed numbers are null by construction (unit + integration). |
| 4 | Scope per role | PASS. Unit: switch off 404 for every role; employee, team lead, manager, HR (employee and manager role) 403 with nothing read; admin and super admin whole company, no filter; admin top-bar department (owner in the scope helper's where); `mayRead` false for HR. Integration: admin whole company, admin with department A and B (admin's own lead stays in view), HR and employee refused. |
| 5 | Guard scripts and boundary checks | PASS: every `verify-*.mjs` exits 0 except `verify-attendance-exception-queue.mjs` = 1 (pre-existing); `validate-boundaries.mjs` 0; `validate-boundaries.test.mjs` 0. |
| 6 | `git diff --stat feat/insights-07-assets` | PASS: only new layer files, `insights.module.ts`, `insights-nav.ts`, tests and these docs. Nothing under `prisma/`. |
| 7 | No-writes test | PASS (it scans the new sales files too). |
| 8 | One request, six numbers, at most six visuals, no "%", no banned words | PASS by code review, a unit test on the definitions text, and grep of the new frontend files and definitions (no hits; no import from `platforms/business/sales-crm`). |
| 9 | Switch off means nothing new shows | PASS by code and unit test: the route answers 404, and the nav entry needs `dashboards.sales === true` and audience COMPANY. |
| 10 | Screenshots | NOT CHECKED (orchestrator) |

**Skipped / notes**
- With the Leads backend flag off in an environment, nothing is stored and the page shows 0 leads; the page says only leads saved in Apex count.
- Seen in existing code (report only, not changed): lead endpoints take `any` bodies with no DTO validation; lead stage is never checked against a list (bulk update and activities store any text) and two different stage lists exist in the settings store; `followupDate` is accepted as any text and `status` can be set by the caller, but no endpoint can ever complete a follow-up; `addDeal` stores `body.value ?? 0` unchecked into a Float, has no caller and no update path; `Lead.departmentId` is copied from the owner and goes stale when the owner moves department; the follow-up tab adds follow-ups to its local list even when the backend is off; deleting a lead hard-deletes its activities, follow-ups and deals (cascade).

## 09 Company today (`feat/insights-09-company`)

Cut from `feat/insights-08-sales`. Question the page answers: "Is the company healthy today, in one look?" Departments only: no person's name or id anywhere in the response or the page.

**What was built**
- Backend (new files only, in the layer): `backend/src/modules/platform/insights/company/`
  - `company.definitions.ts`: the six number texts, the "not official" sentence, and three pure helpers that only add up other dashboards' answers (`ticketWeeks`: days by reporting week; `departmentRows`: one row per department; `leaveShare`).
  - `company-insights.service.ts`: `GET /api/insights/company`. Counts nothing itself and reads no table. Calls, with the same viewer, `AttendanceInsightsService.today` and `.month`, `LeaveInsightsService.overview`, `TicketsInsightsService.overview`, `ProjectsInsightsService.overview`, `PeopleInsightsService.overview`, `DataHealthInsightsService.overview`, each in its own try/catch (one failed source makes only its numbers null). Person rows the sources return are added up by department and dropped.
  - `company-insights.types.ts`, `company-insights.controller.ts` (own controller, GET only, no-store, 404 while `insights.company` is off, 403 for anyone but admins, HR included).
  - `insights.module.ts`: registers the controller and service. No existing insights service or controller got a new constructor parameter.
- Frontend: `frontend/app/(dashboard)/insights/company/page.tsx` and `frontend/components/insights/company/*` (screen, types, API call, words). One request per page. One `ENTRIES` line in `insights-nav.ts`: "Company today", section `analytics`, audience COMPANY (availability gives HR `company: false`, readers ADMIN).
- Tests: `backend/test/unit/insights-company.spec.ts` (rules, assembly, a failed source, all sources failed, processing off, same viewer passed to every source, admins only, controller switch, no names or ids in the JSON), `backend/test/integration-pg/i9-insights-company.int-spec.ts` (every number and visual by hand on real PostgreSQL with all six real source services, plus "equals the source dashboard's own number", top-bar department, processing SHADOW, distinctive seeded names absent from the JSON).

**Numbers (6 of 6 working)**: N of N people are in today (01) · on leave today (02) · tickets overdue (04) · projects behind (05) · "+N −N" joined and left this month (06) · things wait for a decision (10, requests waiting). Attendance "in today" is "— of —" with one sentence while processing is not OFFICIAL.

**Visuals (6 of 6 working)**: is today a normal day (01 today's where-everyone-is-now bar, plus "on a usual day this month: N of N in" from 01 month) · which department needs help (in of expected today, on leave, overdue tickets, people with missing details) · what is waiting and for how long (10's age buckets) · is work keeping up (04's new and finished per day, added up by reporting week) · how are the projects doing (running, on track, behind, plus on hold and not started) · can I trust these numbers (10's people with missing details and attendance days to check, link to /insights/data-health).

**Checks**

| # | Check | Result |
|---|---|---|
| 1 | Backend typecheck / frontend typecheck | PASS / PASS |
| 2 | `npx jest --config jest.config.js test/unit/insights- test/unit/phase3-policy-resolver-guard.spec.ts` | PASS, 15 suites, 220 tests (14 new in `insights-company.spec.ts`, plus no-writes cases for the four new backend files) |
| 3 | Each number against known rows | PASS. `i9-insights-company.int-spec.ts` 6 tests on the throwaway database (`127.0.0.1:55432/apex_os_attendance_integration`); all `i*-insights-*.int-spec.ts` together with `--runInBand`: 10 suites, 74 tests PASS. Edge cases: half-day leave counts half (1.5 on leave); system account's day and ticket never counted; blocked overdue ticket not counted; unowned overdue ticket counted under its own department; a week only partly inside the 14 days left out of "keeping up"; joiner on 5 Nov and leaver on 10 Nov counted; pending leave 9 days old in "more than a week", fix request 1 day old in "1 to 3 days"; every other dashboard switch OFF and the page still answers; processing SHADOW blanks only the attendance parts. |
| 4 | Scope per role | PASS. Unit: HR (employee role), team lead, employee refused (403); admin and super admin answered; the same viewer object (with top-bar department) reaches every source; controller 404 with the switch off even when other switches are on; `mayRead` false for HR and team lead. Integration: admin whole company; admin with top-bar department B gets 1 of 3 in and every number equal to its source for the same narrowed viewer; HR and employee refused. |
| 5 | Guard scripts and boundary checks | PASS: every `verify-*.mjs` exits 0 except `verify-attendance-exception-queue.mjs` = 1 (pre-existing); `validate-boundaries.mjs` 0; `validate-boundaries.test.mjs` 0. |
| 6 | `git diff --stat feat/insights-08-sales` | PASS: only new layer files, `insights.module.ts`, `insights-nav.ts`, tests and these docs. Nothing under `prisma/`. |
| 7 | No-writes test | PASS (it scans the new company files too; the service has no Prisma call at all). |
| 8 | One request, six numbers, at most six visuals, no "%", no banned words | PASS by code review, a unit test on the definitions text, and grep of the new frontend files and definitions (only hit: the modulo operator in `mondayOf`, code not text). The canvas "Download" button is left out. |
| 9 | Switch off means nothing new shows | PASS by code and unit test: the route answers 404, and the nav entry needs `dashboards.company === true` and audience COMPANY. |
| 10 | Screenshots | NOT CHECKED (orchestrator) |

**Skipped / notes**
- Each page load runs seven full source builds (01 today and month, 02, 04, 05, 06, 10). Correct but heavier than any single dashboard; see Y10.
- "Waiting for a decision" and "days to check" per department are not shown: Data health does not give them by department (Y6).
---

## Night Blue redesign: kit + 01 Attendance (`feat/insights-attendance`, 21 Nov 2026)

**Built**
- Backend:
  - `GET /insights/attendance/dashboard` (`period`, `date`, `month`, `fy`, `departmentId`, `personId`, `view=me`). It returns six KPIs, six chart series, server-side flags and the filter choices.
  - The counting is in `attendance/attendance-dashboard.ts` and reuses `classifyDay`.
  - Flag rules are in `attendance.definitions.ts` (`ATTENDANCE_FLAG_RULES`, proposed).
  - `InsightsScopeService.narrow` applies the Department and Person filters and never widens the scope.
  - The older endpoints are unchanged.
- Frontend:
  - The old kit is replaced by the Night Blue kit (`docs/insights/NIGHT_BLUE_KIT.md`).
  - New `app/(dashboard)/insights/layout.tsx` with the insights-only dashboard switcher.
  - Attendance is on the six-and-six layout. The Today, month and year pages are folded into the Period filter, and My attendance uses the same layout about the reader.
- Docs: `NOT_AVAILABLE.md` (ten sections, stack order), `NIGHT_BLUE_KIT.md`, decisions N1 to N11.

**Checks**

| Check | Result |
|---|---|
| Backend / frontend typecheck | PASS / PASS |
| Unit `test/unit/insights*` | PASS, 76 of 76. New: `insights-attendance-dashboard.spec.ts` (payload, flag rules, scope narrowing). |
| PostgreSQL `i1` + `i1n` | PASS, 68 of 68. `i1n` compares every KPI with a count-only SQL query: company, team lead, manager and employee views, across Today, week, month and year. It also checks scope (a manager sees only reports, an employee only self, filters never widen) and that nothing is written. |
| Six KPI cards and six chart cards per dashboard | PASS by `scripts/frontend/verify-insights-night-blue.mjs`, 31 of 31 (there is no frontend test runner). |
| Other `scripts/frontend/verify-*.mjs` | Same as the baseline: all 0 except `verify-attendance-exception-queue.mjs` = 1, which already fails on staging. |
| Architecture boundaries + self-test | PASS |
| Lint (insights files) | PASS. The full `npm run lint` fails with 67 errors and 20 warnings in files outside insights, none in insights files. |
| `next build` | PASS on the retry. The first run stops on a Next.js upgrade notice. |
| `git diff --check 0c42ecbd HEAD` | clean |
| My Attendance, Attendance Console, monthly report, prisma, app module, sidebar, settings | untouched by this change |
| Screenshot | `docs/insights/screenshots/night-blue/01-attendance.png`. It was taken at 1440px from the local build, on a throwaway database, with synthetic people and records. |

## Night Blue: 09 Business Overview (`feat/insights-09-company`, 21 Nov 2026)

- New `GET /insights/company/dashboard` (`company/company-insights.service.ts` `dashboard`, pure counting in `company/company-dashboard.ts`, words and flag rules appended to `company/company.definitions.ts`). The older `GET /insights/company` is kept and is now unused by any page.
- Page `components/insights/company/company-dashboard-screen.tsx` on `NightBlueDashboard`; `company-today-screen.tsx` and `company-words.ts` removed; `company-types.ts` / `company-api.ts` rewritten for the new payload. Route `/insights/company` and switch key `company` unchanged; switcher label "Business Overview".
- `insights-notes.tsx`: `NotSwitchedOn` restyled with kit tokens (no page uses it after this change).
- Computable: Active Projects, Total Hours (with the long-running-timer rule), Pending Approval, Pending Approval by Department. Not available: Businesses, Active Accounts, Outputs Delivered, charts 1 to 5.
- Tests: `test/unit/insights-company-dashboard.spec.ts`, `test/integration-pg/i9n-insights-company-dashboard.int-spec.ts` (throwaway Postgres on 127.0.0.1:55480).
## Night Blue: 08 Sales (`feat/insights-08-sales`, 21 Nov 2026)

- **Data source checked first.** The sales backend reads only stored rows: `prisma.lead.findMany` and `prisma.followUp.findMany` (`sales-insights.service.ts:109-121`, overview `:215-228`). No sample data is read; the sample leads/deals of the Sales screens are never imported. The `deal` table is never read (unit tests assert it). Stored leads exist only when the Leads screen runs with `NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED=true` (DECISIONS 08 C1); otherwise the page shows 0, never sample numbers.
- **New endpoint** `GET /insights/sales/dashboard` (`sales-insights.controller.ts`): period (today, week, month, year; default month), Department and Person filters that narrow through `InsightsScopeService.narrow`/`userFilter`. Admins only, like the overview. The old `GET /insights/sales` is kept; no screen calls it any more.
- **Pure builder** `sales/sales-dashboard.ts`: six KPIs, six chart payloads, `flags` from `salesFlags` in `sales.definitions.ts`.
- **Shown from stored rows**: New Leads, Follow-ups Due, Leads by Month (April to March), Leads by Source ("No source" kept), Leads and Deals Won by Owner (Leads series only; "No owner" kept in code).
- **"—" / Not available yet**: Follow-ups Missed, Open Deals, Deals Won, Value Won; chart 3's Deals Won series; charts 4, 5, 6. Listed in `NOT_AVAILABLE.md`.
- **Frontend**: `sales/sales-dashboard-screen.tsx` on `NightBlueDashboard`; old `sales-insights-screen.tsx` and `sales-words.ts` removed (they used the old kit).
- **Tests**: `test/unit/insights-sales-dashboard.spec.ts`, `test/integration-pg/i8n-insights-sales-dashboard.int-spec.ts` (throwaway Postgres, port 55479).
## Night Blue: 07 Assets (`feat/insights-07-assets`, 21 Nov 2026)

**Built**
- Backend:
  - `GET /insights/assets/dashboard` (`month`, `departmentId` incl. `none` = No department, `personId`): six KPIs, six chart series, server-side flags, filter choices. Own controller, GET only, `assertAvailable('assets')` (HR and admins).
  - Counting in `assets/assets-dashboard.ts` (pure), reusing `itemState`, `holderLink`, `holderHasLeft`, `repairIsOpen`, `toPaise`. Population through `InsightsScopeService` (`resolve`, `narrow`, `userFilter`).
  - Definitions, chart rules and flag rules in `assets.definitions.ts` (`DASHBOARD_NUMBERS`, `DASHBOARD_CHARTS`, `ASSET_GROUP_LABEL`, `ASSETS_FLAG_RULES`, all proposed). Decisions AN1 to AN8.
  - The older `GET /insights/assets` is unchanged but no longer used by any page.
- Frontend: `assets/assets-dashboard-screen.tsx` on `NightBlueDashboard`; the old screen and words file are removed; types and API call now cover the dashboard only. `insights-nav.ts` already had the entry (unchanged).
- Not available: nothing (rent is stored in `AssetRentalPayment.monthlyRent`).
## Night Blue: 05 Accounts and Projects (`feat/insights-05-projects`, 21 Nov 2026)

**Built**
- Backend: `GET /insights/projects/dashboard` (own controller, GET only, no-store, 404 while `projects` is off). Counting in `projects/projects-dashboard.ts`; reads, scope and filters in `projects-insights.service.ts` (`dashboard`); words, flag rules and not-available reasons in `projects.definitions.ts`. The older `GET /insights/projects` is unchanged and no longer called by a page.
- Frontend: `components/insights/projects/projects-dashboard-screen.tsx` on `NightBlueDashboard` (six KPIs, six charts). Old `projects-insights-screen.tsx` and `projects-words.ts` removed. Switcher label "Accounts and Projects" (route and key unchanged).
- Decisions P1 to P12; `NOT_AVAILABLE.md` section 05.
## Night Blue: Workday (`feat/insights-03-workday`, 23 Nov 2026)

**Built**
- Backend: `GET /insights/workday/dashboard` (`period`, `date`, `month`, `fy`, `departmentId` incl. `__none__` = "No department", `personId`). Six KPIs, six chart series, server-side flags, filter choices. Counting in `workday/workday-dashboard.ts`; rules, labels and flag rules in `workday.definitions.ts` (decisions WN1 to WN11, proposed). Tracked = ticket hours (ASSIGNEE, countsAsWork, running to now); the shared long-running timer rule flags Avg Hours Tracked. The older `GET /insights/workday` is kept (tested) but no longer called by the page.
- Frontend: `components/insights/workday/workday-dashboard-screen.tsx` on `NightBlueDashboard`; the old screen and words file are removed; the route page is a thin adapter.
- Docs: `NOT_AVAILABLE.md` (03: Business, Account filters), `DECISIONS.md` (Night Blue: Workday).
## Night Blue: 06 People (`feat/insights-06-people`, 21 Nov 2026)

**Built**
- Backend: `GET /insights/people/dashboard` (own controller). Counting in `people/people-dashboard.ts` (pure), reusing the P1 to P12 rules; flag rules and the new labels in `people.definitions.ts` (`PEOPLE_DASHBOARD_WORDS`, `PEOPLE_FLAG_RULES`, proposed). The older `GET /insights/people` is unchanged but no longer used by the page.
- Frontend: `components/insights/people/people-dashboard-screen.tsx` on `NightBlueDashboard` (six KPIs, six charts); old screen and words file removed; `people-api.ts` / `people-types.ts` now describe the dashboard. Route `/insights/people` and switch key `people` unchanged; the switcher entry already existed.
- Not available: People on 3+ Accounts, Accounts vs Hours by Person, Probation Ending by Department (`NOT_AVAILABLE.md`).
- Decisions NP1 to NP8 and two open questions in `DECISIONS.md`.
## Night Blue: Work and Output (`feat/insights-04-tickets`, 21 Nov 2026)

Dashboard 04 is renamed on screen from "Tickets" to "Work and Output" (hero title, switcher entry and sidebar item). The route `/insights/tickets` and the switch key `tickets` are unchanged.

**Built**
- Backend:
  - `GET /insights/tickets/dashboard` returns six KPIs, six chart series, server-side flags, the not-available list and the filter choices. The counting is in `tickets/tickets-dashboard.ts`; the rules, flags and words are in `tickets.definitions.ts`. Decisions W1 to W12 are in `DECISIONS.md`.
  - The older `GET /insights/tickets` is unchanged and still tested. No page calls it now.
- Frontend:
  - `tickets/tickets-dashboard-screen.tsx` uses `NightBlueDashboard`.
  - The old screen and its word list are removed (`tickets-insights-screen.tsx`, `tickets-words.ts`). No old kit import remains in this folder.
- Not available: 3 KPIs and the outputs part of 4 charts (`NOT_AVAILABLE.md`, section 04).
## Night Blue: 10 Data Health (`feat/insights-10-data-health`, 21-23 Nov 2026)

**Built**
- Backend: `GET /insights/data-health/dashboard` (six KPIs, six chart series, server flags, filter choices). Counting in `data-health/data-health-dashboard.ts` (pure); rules and flag thresholds in `data-health.definitions.ts` (proposed). The old `GET /insights/data-health` is kept; nothing calls it now.
- Frontend: `data-health/data-health-dashboard-screen.tsx` on `NightBlueDashboard`; old screen and words file removed. Switcher label "Data Health".
- Docs: NOT_AVAILABLE (10), DECISIONS HN1-HN9.
## Night Blue: 02 Leave (`feat/insights-02-leave`, 21 Nov 2026)

**Built**
- Backend: `GET /insights/leave/dashboard` (`period` week/month/year, `date`, `month`, `fy`, `departmentId` incl. `no-department`, `personId`) in `leave/leave-insights.controller.ts`. Counting in `leave/leave-dashboard.ts` (pure); reads in `LeaveInsightsService.dashboard`, all through `InsightsScopeService` (`resolve`, `narrow`, `rowUserFilter`, `userFilter`). Flag rules `LEAVE_FLAG_RULES` and the new Avg Approval Time definition in `leave.definitions.ts` (proposed). Empty department group from `insights-shared.definitions.ts`. Older `GET /insights/leave` unchanged; no page calls it now.
- Frontend: `components/insights/leave/leave-dashboard-screen.tsx` on `NightBlueDashboard` (six KPIs, six charts). Old `leave-insights-screen.tsx` and `leave-words.ts` removed; `leave-types.ts` and `leave-api.ts` rewritten. Route page is a thin adapter.
- Docs: decisions LN1 to LN12, `NOT_AVAILABLE.md` 02 section.

**Checks**

| Check | Result |
|---|---|
| Backend typecheck | PASS |
| Frontend typecheck | No errors in assets. Errors remain only in the old screens of dashboards not yet redesigned on this branch (leave, people, projects, tickets, workday, data-health). |
| Unit `test/unit/insights*` | PASS, 235 of 235. New: `insights-assets-dashboard.spec.ts` (payload, empty groups, type folding, narrowing, every flag boundary). |
| PostgreSQL `i7` + `i7n` | PASS, 18 of 18. `i7n` compares every KPI with a count-only SQL query (whole company, top-bar department, Department filter, No department filter, manager, employee), checks the empty groups, flags, and scope. |
| `verify-insights-night-blue.mjs` | Assets: 6 KPI, 6 charts, flags from payload, page registered: PASS. One unrelated FAIL ("no green or amber status colours") from the old leave and data-health screens. |
| Lint (assets files) | 0 errors (backend: 6 existing-style warnings on constructor parameter properties). |
| Frontend typecheck | PASS for 05. Errors remain only in other dashboards not yet redesigned (data-health, leave, people, tickets, workday). |
| Unit `test/unit/insights` | PASS, 14 suites, 220 tests (new `insights-projects-dashboard.spec.ts`). |
| PostgreSQL `i5` + `i5n` | PASS, 58 of 58 (throwaway DB on port 55477). `i5n` compares every numeric KPI with count-only SQL for company, team lead, manager and employee across Today, week, month and year; seeds a 15.5 h running timer, "No project" and "No department" rows; scope and never-writes. |
| `verify-insights-night-blue.mjs` | 05 checks PASS. One failure outside 05: "no green or amber status colours" (data-health and leave screens, not yet redesigned). |
| ESLint (changed files) | 0 errors (backend: existing constructor-parameter warnings only). |
| Frontend typecheck | errors only in not-yet-redesigned folders (data-health, leave, people, tickets); none in workday |
| Unit `test/unit/insights*` | PASS, 199 of 199 (new `insights-workday-dashboard.spec.ts`: payload, flag boundaries, 10-hour boundary, "No department", scope and filters) |
| PostgreSQL `i3` + `i3n` (throwaway, port 55476) | PASS, 54 of 54. `i3n` compares every number KPI with count-only SQL across nine scope/period cases, the 10-hour boundary, "No department", manager/team lead/employee scope, and no writes |
| `verify-insights-night-blue.mjs` | workday checks PASS (6 KPI, 6 charts, flags from payload, page). One overall FAIL, "no green or amber status colours", comes from `leave/` and `data-health/` old screens, not workday |
| ESLint (changed files) | 0 errors; backend warnings are the existing constructor-parameter `no-unused-vars` false positives |
| `git diff --check 753c0952 HEAD` | clean |
| Frontend typecheck | errors only in `insights/data-health`, `insights/leave`, `insights/tickets` (not yet redesigned on this branch) |
| Unit `test/unit/insights` | PASS, 12 suites, 180 tests (new: `insights-people-dashboard.spec.ts`) |
| PostgreSQL `i6`, `i6b`, `i6n` (throwaway DB, port 55475) | PASS, 3 suites, 66 tests. `i6n` compares every numeric KPI with a count-only SQL query for 8 scope/period cases, proves the "No department" / "No type" groups, and the refusals for manager, team lead and employee. |
| `verify-insights-night-blue.mjs` | People: 6 KPIs, 6 charts, flags from the payload: PASS. One failure outside People: `--success-`/`--warning-` colours in the not-yet-redesigned data-health and leave screens. |
| Frontend typecheck | Errors only in `leave/` and `data-health/`, which other branches have not redesigned yet. None in `tickets/`. |
| Unit `test/unit/insights*` | PASS, 164 of 164. New: `insights-tickets-dashboard.spec.ts`, 20 tests: payload, empty groups, the 10-hour boundary, every flag boundary, and scope. |
| PostgreSQL `i4` + `i4n` (throwaway DB, port 55474) | PASS, 54 of 54. `i4n` has 46 tests: every number KPI against a count-only SQL query (company month, week and year; the "No department" and Beta filters; manager; employee), hand-worked numbers, the long-running timer, empty groups, scope, and a check that nothing is written. |
| `verify-insights-night-blue.mjs` | Every tickets check passes: 6 KPIs, 6 charts, flags from the payload, route, NOT_AVAILABLE order. The one FAIL ("no green or amber status colours") comes from `leave/` and `data-health/`, which are not redesigned yet. |
| ESLint (changed files) | 0 errors |
| `git diff --check` | clean |
| Frontend typecheck | Only `components/insights/leave/leave-insights-screen.tsx` (02, not yet redesigned) fails |
| Unit `test/unit/insights*` | PASS, 10 suites, 148 tests (new `insights-data-health-dashboard.spec.ts`) |
| PostgreSQL `i10`, `i10b`, `i10c`, `i10n` | PASS, 4 suites, 23 tests (new `i10n`: each KPI vs count-only SQL, "No department", long timer boundary, scope) |
| `verify-insights-night-blue.mjs` | Data health checks PASS; one FAIL "no green or amber status colours" from 02's leave screen |
| ESLint (changed files) | 0 errors |
| Backend / frontend typecheck | PASS / PASS |
| Unit `test/unit/insights*` | PASS, 120 of 120. New: `insights-leave-dashboard.spec.ts` (payload, every flag boundary, empty group, scope and filters). |
| PostgreSQL `i2`, `i2b`, `i2c`, `i2n` (throwaway port 55472) | PASS, 71 of 71. `i2n` compares all six KPIs with count-only SQL for company, HR, team lead and manager views across week, month, last month and year; proves the "No department" group and its filter; scope (manager sees only reports; employee refused; filters never widen); no writes. |
| `scripts/frontend/verify-insights-night-blue.mjs` | PASS, 35 of 35 (leave screen discovered). |
| ESLint on changed files | 0 errors (backend: the repo's usual `no-unused-vars` warnings on constructor parameters and type signatures). |

## Review fixes: 09 Business Overview

Review findings 4, 5, 8, 9 and 10 (`feat/insights-09-company`, 23 Nov 2026).

| Finding | Change | Proof |
|---|---|---|
| 4 Active Projects | 09 now uses 05's selection: `ProjectsInsightsService.projectWhere` plus 05's Department, "No department" and Person rules (`company-insights.service.ts` `activeProjects`). DECISIONS NB9-10. | `i9n`: 33 parity cases (11 readers x Today, This month, This year) 09 = 05, including "a project in Beta with a member from Alpha" under Department Alpha. |
| 8 parity and top bar | Tests only. | `i9n`: Total Hours 09 = 04 = 05 and Pending Approval 09 = 04 in the same 33 cases; admin with top-bar Alpha: Department Beta and Person EB show nobody; "No department" under Alpha is only Alpha's no-department manager. |
| shared timers | `company-dashboard.ts` counts with the shared `countLongRunningTimers` over the period's rows. | Existing unit boundary tests and `i9n` count-vs-SQL. |
| 5 percentages | Nothing to change: 09 shows no percentage. | n/a |
| 9 dead code | Deleted `GET /insights/company`, `overview()`, its fan-out to six other services, `CompanyData`, the old definitions, `insights-company.spec.ts`, `i9-insights-company.int-spec.ts`, and the kit's unused `NotSwitchedOn` / `NOT_SWITCHED_ON`. The admins-only controller check moved to the dashboard route. | `insights-company-dashboard.spec.ts` controller test. |
| 10 "No department" | Shared `NO_DEPARTMENT_FILTER`, added with `AND` (as 04); `withEmptyDepartment` and `NO_DEPARTMENT_ID` deleted, backend and frontend. DECISIONS NB9-11. | `i9n` "No department" tests. |

Active Projects rule (owner, 23 Nov 2026, "revert to the old rule"): 05's `activeProjectsWhere` now selects projects with a member among the people in view (05 DECISIONS P13); 09 calls it unchanged, so NB9-10 now names that rule. `company.definitions.ts` rule text and the `activeProjects` comment updated. The `i9n` 09 = 05 parity block calls 05 and needs no change; its project SQL and three hand-worked counts move with the rule once 05's commit is merged in.
## Review fixes: 08 Sales (`feat/insights-08-sales`, 23 Nov 2026)
- #7 year start: the dashboard year comes from `TVAService.financialYearBounds` (FINANCIAL_YEAR_START_MONTH), like People, instead of a hard-coded April. The payload sends `charts.leadsByMonth.from`/`to`; the page prints that span and no longer says "April". Unit test with a December start.
- #6 follow-ups: only follow-ups whose stored date equals today are read (`followupDate` is indexed), not every waiting follow-up ever made. The "N with no clear date" count is dropped: it needs every waiting follow-up ever made and cannot be bounded. A date stored in any other form (spaces around it included) is no longer read; before it was trimmed.
- #5 percentages: `shares.noSource` (`percentOf`) is sent and shown on Leads by Source next to its flag. The donut legend keeps its own share of the donut total.
- #8 tests: admin with a top-bar department plus an outside Department, an outside Person and both; "No department" under a top-bar department (i8n).
- #9 dead code: removed `GET /insights/sales` (it still returned prospect company names), `overview()`/`build()`, its types and unused definitions (lead steps, follow-up time, notes, `SALES_DEFINITIONS`), `test/unit/insights-sales.spec.ts` and `test/integration-pg/i8-insights-sales.int-spec.ts`. Checks still true for the new endpoint (date rules, admins-only flag) moved to the dashboard unit spec.
- #10 "No department": the shared `NO_DEPARTMENT_FILTER` is offered (last) when an owner in scope has no department; it adds "owner has no department" with `AND` on top of the scope.
## Review fixes: 07 Assets (`feat/insights-07-assets`, 23 Nov 2026)

- #11: `AssetsInsightsService.dashboard()` now refuses anyone outside the company view (ForbiddenException) before it reads anything, as the old overview did. Unit and integration tests cover employees, team leads and managers.
- #5: Assigned and Spare percentages are sent by the server (`assignedPercent`, `sparePercent`, shared `percentOf`, one decimal). The page no longer works them out.
- #8: integration cases for an admin with a top-bar department plus a Department outside it, a Person outside it, and "No department" under the top-bar department (only people with no department inside the top-bar view).
- #9: removed the old `GET /insights/assets` overview (route, `overview()`/`build()`, `AssetsData` and its row types, the definitions only it used, `i7-insights-assets.int-spec.ts`, `insights-assets.spec.ts`). Rule tests still true for the dashboard and the earlier-month and refusal checks were moved into the dashboard suites.
- #10: the shared `NO_DEPARTMENT_FILTER` is used on both sides; "No department" is added on top of the reader's scope with `AND`.
## Review fixes: 05 Accounts and Projects (`feat/insights-05-projects`, 23 Nov 2026)

Review findings 4, 5, 6, 8, 9, 10 and the shared long-running timer count. Read-only, GET only; nothing written.

- **Long-running timers:** Total Hours counts them with the shared `countLongRunningTimers`, over the period's rows only (the timer rows now carry `endedAt`).
- **#6 slow queries:** the overdue-ticket read asks only for open tickets (`status in OPEN_STATUSES`, the list `isOpen` checks), so finished and cancelled tickets are never loaded. Chart 1's month buckets append rows instead of copying the list each time. Results unchanged.
- **#4 one Active Projects selection:** `ProjectsInsightsService.activeProjectsWhere(viewer, base, scope, noDepartment?)` returns the Project where clause (reader's project view, ACTIVE, Department/Person filters), or null when the Person filter is outside the reader's scope. Active Projects = the selected projects running today (`isRunning`). Business Overview (09) can call it so both dashboards give the same number.
- **#5 percentages from the server:** `kpis.projectsBehind.percent` and `kpis.unassignedHours.percent` (`percentOf`, one decimal, null when nothing to divide by). The page no longer computes a percentage.
- **#10 "No department":** the Department filter offers `NO_DEPARTMENT_FILTER` ('none', last) when someone in scope has no department. Hours: people with no department, added with AND on top of the scope. Projects: projects with no department, on top of the reader's project view.
- **#9 removed:** `GET /insights/projects` (the old overview), `overview()`/`build()`, `ProjectsData` and its row types, and definitions only it used (`PROJECT_NUMBERS`, finished/due-soon/stage words and rules, `countsForProgress`, `isTicketDone`, `PROJECT_DEFINITIONS`). The old `i5` integration suite is deleted; what still holds for the dashboard (top-bar admin's projects, 404 while off, employees refused) is ported to `i5n` and the role clauses to `test/unit/insights-projects.spec.ts`. DECISIONS J7-J17 and P1 describe the removed overview and are left as history.
- **#8 tests:** `i5n` adds count-only SQL cases for an admin with top-bar department B alone, plus Department A, plus a Person in A, plus "No department", and the company "No department"; and hand-worked checks that nobody from outside the top-bar view is counted.
- **Active Projects rule reverted to the old Business Overview rule (owner, 23 Nov 2026; DECISIONS P13).** `activeProjectsWhere` (same name and signature) now selects ACTIVE projects with a member among the people in view (`InsightsScopeService.userFilter`, so `visibleUserIds` for team leads and managers); company readers: every project with nothing chosen, or a member in view or the chosen/top-bar department's projects; Person filter: that person's projects; "No department" still only narrows (AND). `projectWhere` (which called `AccessPolicyService.projectWhereForUser`) is replaced by the private `projectsInView`; `AccessPolicyService` stays injected but unread, so the 05 and 09 test constructors stay unchanged. Tests: the unit selection cases rewritten; `i5n` count SQL rewritten from the new definition (team lead 2 to 1, admin top-bar B 2 to 3, top-bar B "No department" 0 to 1, company Department B 1 to 2) and a new "manager example" block (X in the manager's own department, not below him: his project not counted; Y in B reporting to him: his project counted; old `projectWhereForUser` shown to give the opposite).
## Review fixes: Workday (`feat/insights-03-workday`, 23 Nov 2026)
- #1 Long-running timers: counted with the shared `countLongRunningTimers` only among the tracked rows behind Avg Hours Tracked (ASSIGNEE work timers started on a counted day of the period's hours span). The separate "every running timer in scope" count query is gone. `i3n` counts it in SQL from the same counted days; new tests: a timer started today never flags Last month (unit and `i3n`).
- #5 Untracked Hours sub-label: the share comes from the server (`untrackedHours.percentOfPresent`, `percentOf`); the screen no longer computes percentages (the donut legend's share stays in the chart).
- #8 `i3n`: an admin with top-bar department B who picks Department A or a Person outside B sees nobody from outside; "No department" under B keeps only people with no department inside B's view (a new synthetic person NDB who manages B, one October day).
- #9 Removed the old `GET /insights/workday` overview: route, `overview`/`build`/`startStop`/`breaks` service methods, their response types, the definitions only they used (`WORKDAY_NUMBERS`, `NOW_LABELS`, `BREAK_LABELS`, `breakLabel`, `breakKey`, `isFinishedBreak`, `WORKDAY_DEFINITIONS`, unused `WORKDAY_FLAG_TEXT`), `i3-insights-workday.int-spec.ts` and the overview part of `insights-workday.spec.ts` (the per-day rule tests stay). Its top-bar department check is now in `i3n`.
- #10 Department filter "No department" uses the shared `NO_DEPARTMENT_FILTER` (`'none'`) on both sides; it still narrows with an extra AND on top of the scope.
## Review fixes: 06 People (`feat/insights-06-people`, 23 Nov 2026)

Owner-approved findings from the 23 Nov code review: #5, #8, #9, #10.

- #5 Percentages from the server: `kpis.servingNoticePercent` (`percentOf(servingNotice, headcount)`, one decimal, null when not known) is sent in the payload; the page's own `pct()` is gone and the Serving Notice sub-label shows the server's number. The donut legend's share of its own total stays in the kit.
- #8 Tests: `i6n` now covers an admin with a top-bar department who also picks a Department outside it (only the admin, who is in their own view), a Person outside it (nobody), and "No department" under a top-bar department (only no-department people inside that view: OLGA, given manager access to Alpha, is counted under top-bar Alpha and not under top-bar Beta). Each also runs through the count-only SQL comparison.
- #9 Dead code removed: the old `GET /insights/people` route, `PeopleInsightsService.overview` / `build`, the `PeopleData` family of types, and definitions only it used (exit steps, final pay, the 30-day "coming" list, `PEOPLE_NUMBERS`, word tables, unreferenced `PEOPLE_FLAG_TEXT` / `PEOPLE_DEFINITIONS` / `spanOn`). Deleted `i6-insights-people.int-spec.ts` (overview only) and the overview/exit-step parts of `insights-people.spec.ts`; the employment-span and serving-notice rule tests stay. `i6b` (People and Data Health agree on "sign-in off, no end date") now reads People's dashboard (`kpis.headcount.leftOutSignInOff`, Today). NP1 in DECISIONS.md ("the older endpoint stays") is superseded by this removal.
- #10 "No department": the local `'no-department'` value is replaced by the shared `NO_DEPARTMENT_FILTER` (`'none'`), and it is added to the scope with `AND: [scope, { departmentId: null }]` instead of a spread. The Department filter already offered "No department" when someone in scope has none.

| Check | Result |
|---|---|
| Backend / frontend typecheck | PASS / PASS |
| Unit `test/unit/insights*` | PASS, 412 of 412 (24 suites) |
| PostgreSQL `i9n` (throwaway port 55490) | PASS, 67 of 67 |
| `scripts/frontend/verify-insights-night-blue.mjs` | PASS, 67 of 67 |
| ESLint on changed files | 0 errors (the repo's usual `no-unused-vars` warnings on constructor parameters) |
| Unit `test/unit/insights` | PASS, 241 of 241 |
| PostgreSQL `i6b`, `i6n` (throwaway port 55495) | PASS, 86 of 86 |
| `scripts/frontend/verify-insights-night-blue.mjs` | PASS, 47 of 47 |
| ESLint on changed files | 0 errors (the usual `no-unused-vars` warnings on type signatures) |
## Review fixes: Work and Output (`feat/insights-04-tickets`, 23 Nov 2026)

- #6 queries: the timer rows (with the ticket and task type joins) are read for the chosen period only. Hours by Month uses one database total per month reached (closed rows, `durationSeconds`) plus the year's running rows, so Today no longer loads a year of rows. The `i4n` count-vs-SQL tests pass unchanged.
- Long-running timers: the shared `countLongRunningTimers` on the period's rows replaces the local count.
- #5: Rework Rate `percent` comes from the shared `percentOf` (one decimal). The page shows the server value.
- #8: `i4n` covers an admin with a top-bar department who also picks a Department or a Person outside it (nobody), and "No department" under a top-bar department (only people with no department inside that view).
- #9: removed `GET /insights/tickets`, `TicketsInsightsService.overview` and its helpers, the old types, the old rules only it used, `WORK_FLAG_TEXT`, `TICKET_DEFINITIONS`, and the tests that existed only for it (`insights-tickets.spec.ts`, `i4-insights-tickets.int-spec.ts`). The switch and role checks (404 off, 403 employee) and the `finishedAt` rule tests moved to `insights-tickets-dashboard.spec.ts`. `TicketTimingService` is no longer injected.
- #10: the shared `NO_DEPARTMENT_FILTER` on both sides; the filter-choices query combines scope and `isActive` with `AND`.
## Review fixes: 10 Data Health (`feat/insights-10-data-health`, 23 Nov 2026)

Fixes for review findings #2, #5, #6, #8, #9 and #10 (`claude/night-blue/REVIEW.md`). No definition or flag rule changed.

| Finding | Change | Proof |
|---|---|---|
| #2 March point of a past year | Month ends now come from the pure helpers `nextMonth` / `monthEndPoints` (`data-health-dashboard.ts`): March is measured at 1 April 00:00 company time, not 1 January of the next year. | Unit `month-end points use calendar maths`; `i10n` "a past year: the March point is measured at 1 April 00:00" (count-only SQL at that instant; fails with the old formula). |
| #6 every reviewed ticket loaded | The self-approval query reads only tickets with a review cycle dated in the chosen year (review end, else start, else created); the latest-cycle check stays in code. | Unit `self-approvals: only tickets with a review cycle dated in the chosen year are read`; the `i10n` count-vs-SQL checks pass unchanged. |
| #5 percentages | The payload sends `percents.ticketsMissingFields` (shared `percentOf`, one decimal); the screen shows it and no longer computes a share. | Unit `201 of 2,000 is 10.1%`; `i10n` "No department under top-bar Beta" (100). |
| #8 top-bar department tests | `i10n`: admin with top-bar Beta plus Department Alpha / a Person outside / "No department" (count-only SQL using the view-scope rule). | `i10n` "with people outside the main seed". |
| #9 old overview | Removed `GET /insights/data-health`, `overview()` and everything only it used (requests, setup, uploads, attendance-day sources; `DataHealthData`, `FixFirstRow`, `UploadRow`; the old six numbers, problem list, statuses, age buckets, upload rules; the calendar dependency) and the suites `i10`, `i10b`, `i10c` and the old unit cases. The sign-in-off check of `i10b` is ported to `i10n`. | `git grep` finds no reference left. |
| #10 "No department" | Uses the shared `NO_DEPARTMENT_FILTER` (backend `insights-shared.definitions.ts`, frontend `insights-types.ts`); the local copies are gone. Still added with `AND` on top of the scope; the choice is offered when someone in scope has no department. | Unit `"No department" (the shared NO_DEPARTMENT_FILTER)`; `i10n` cases above. |
## Review fixes: Leave (`feat/insights-02-leave`, 23 Nov 2026)

Findings 5, 6, 8, 9 and 10 of the 23 Nov code review.

- **#6 slower than needed.** Day records: only rows that carry leave are loaded (an approved-leave `calculationReason` on a non-off status, the only rows where `classifyDay` gives paid or unpaid leave). The other expected days only decide 0 versus "—", so they are counted per date in the database (`groupBy` on `date`) and never loaded. Unsettled requests: each distinct (person, start, end, half day) is measured once through `LeaveBalanceService.getDurationForRequest`, at most 4 at a time (`MEASURE_AT_ONCE`). The leave services have no batched measure, and settings are still read inside that call (reading them once would need a new constructor argument or a change in the leave module). Results unchanged: the count-vs-SQL cases in `i2n` pass as they were.
- **#5 percentages.** The payload now has `percents.onLeaveToday` and `percents.unpaidOfLeaveDays` (`percentOf`, one decimal). The screen shows them and no longer works out percentages.
- **#10 "No department".** The shared `NO_DEPARTMENT_FILTER` (`'none'`) replaces the local `'no-department'` on both sides; it is added with `AND` on top of the reader's scope instead of being spread into it.
- **#8 tests.** `i2n`: an admin with a top-bar department (Beta) who also picks Department Alpha, a Person outside the view, or "No department".
- **#9 old endpoint removed.** `GET /insights/leave` (the pre-Night Blue overview), its service methods (`overview`, `build`, `peopleInScope`, `kinds`, `balances`), its response types, `LEAVE_NUMBERS`, `isApprovedAtReviewStep`, and the unused `LEAVE_FLAG_TEXT` and `LEAVE_DEFINITIONS` are gone. `leaveLeftFor` (read by My attendance on dashboard 01) stays, still proven against `getLeaveBalance` in `i2b`. `i2-insights-leave.int-spec.ts` (overview only) is deleted. The Leave-vs-Attendance parity check in `i2c` now reads the dashboard's On Leave Today. DECISIONS LN12's last sentence ("still computed by `GET /insights/leave`") no longer holds.
- **`leaveLeftFor` removed (owner, 23 Nov).** Nothing in the app calls it any more (My attendance no longer reads it). Gone with it: the allocation lookup it alone used (`allocations`, `newestGoverning`), the `PolicyVersionService` constructor argument, `PAID_POOL_TYPES`, the `paid` part of `durations`, and `i2b-insights-leave-left-parity.int-spec.ts`. `i2b` held no check for the dashboard (its no-writes assertion was about `leaveLeftFor`'s policy lookup), so nothing was ported to `i2n`. DECISIONS A12, L2 and LN1 still describe `leaveLeftFor`; they are history now. No file in the leave module (`operations/leave/**`) changed.
- **Leave settings per request: left as is (owner: do not edit the leave module).** `getDurationForRequest` reads `leave_policy` itself and takes no settings argument. Its public `calculateLeaveDuration` does take the working-days value, but it still reads `attendance_v2` on every call (`v2AuthorityEnabled`), so settings cannot be read once in the insights service without changing the leave module.
- **Year span.** The screen passes the payload's `fy` (`from`/`to` from `TVAService.financialYearBounds`) to the kit's `formatYearSpan`, which now reads the months off those dates instead of printing "April … – March …". `i2n` checks the span.

## Review fixes: 01 Attendance (`feat/insights-attendance`, 23 Nov 2026)

Fixes for review findings 3, 5, 6, 8, 9 and 10 (`claude/night-blue/REVIEW.md`).

- #3 Expected now includes past working days with no stored record (DECISIONS N14): Present "of", the department totals and the day's donut ("To review"). The KPI carries `noResultDays`; the card sub-label adds "N with no record".
- #5 Present and Late percentages are sent by the server (`percentOf`); the page no longer computes them (N15).
- #6 Day records are read without holiday and weekly-off rows (`status notIn OFF_STATUSES`). A stored off on a company working day is looked up only for the people attendance applies to, so no-record counting is unchanged.
- #8 New tests: an admin with a top-bar department plus a Department outside it, a Person outside it, and "No department"; a unit test that the top-bar `OR` survives every page filter.
- #9 Removed the old `today`, `month`, `year` and `me` routes, their builders, types and the `i1` suite (its parity checks for days with no record and the top-bar view moved into `i1n`); removed `ATTENDANCE_DEFINITIONS`, `ATTENDANCE_FLAG_TEXT`, the four old number lists and the approved/rejected fix-request lists. `CLOSED_MONTH_STATUSES`, `NumberDefinition` and `DateQuery` stay: later dashboards import them.
- #10 "No department" in the Department filter (`NO_DEPARTMENT_FILTER`), joined with AND (N17).

The Present count test in `i1n` changed with #3: its SQL now adds the days with no record. The other count tests are unchanged.

## Switches screen (`feat/insights-11-switches`, 23 Nov 2026)

Owner-approved admin screen to turn each insights dashboard on or off (DECISIONS SW1–SW6, `docs/insights/SWITCHES.md`). Tier 3; built test-first.

- **Backend:** `insights/switches/` — `InsightsSwitchesModule`, controller (`GET /api/insights/switches`, `PATCH /api/insights/switches/:dashboard`, both `@Roles(SUPER_ADMIN)`), service (role check, one Serializable transaction for the setting upsert and the `INSIGHTS_SWITCH_CHANGED` audit entry, retry then 409, in-process queue), DTOs. Registered in `app.module.ts`.
- **Frontend:** `/insights/switches` page and `components/insights/switches/` (screen, API client); "Insights switches" in the sidebar's Admin section for Super Admin only (`INSIGHTS_SWITCHES_NAV_ITEM`). Ten rows, On/Off, switch, last change or "Never changed (default Off)", confirmation dialog with a required reason that names who will see data when turning on. The shell's side column hides itself when empty (SW6).
- **Tests:** unit `insights-switches.spec.ts`; `insights-no-writes.spec.ts` now skips `switches/` and checks it separately (only the upsert and the audit insert, no raw SQL, not imported by `InsightsModule`); HTTP `test/integration/insights-switches.spec.ts` (whole AppModule, main.ts pipe options); PostgreSQL `i11-insights-switches.int-spec.ts` (audit content, atomic rollback, next-read effect, concurrency). Rendered: `verify-insights-switches-ui.mjs` (new) and `verify-insights-layout.mjs ... switches`.
- **Found while testing:** two servers changing switches at the same moment retried in lockstep and ran out of attempts (409) with the plain three-try loop; a short random pause before each retry and a fourth try fixed it (i11 "two separate connections").
- **Not changed:** settings module, roles guard, event logger, Prisma schema, migrations, seeds. No switch turned on anywhere outside throwaway test databases.
