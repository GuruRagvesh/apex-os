# Insights: build log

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

## Review fixes: 01 Attendance (`feat/insights-attendance`, 23 Nov 2026)

Fixes for review findings 3, 5, 6, 8, 9 and 10 (`claude/night-blue/REVIEW.md`).

- #3 Expected now includes past working days with no stored record (DECISIONS N14): Present "of", the department totals and the day's donut ("To review"). The KPI carries `noResultDays`; the card sub-label adds "N with no record".
- #5 Present and Late percentages are sent by the server (`percentOf`); the page no longer computes them (N15).
- #6 Day records are read without holiday and weekly-off rows (`status notIn OFF_STATUSES`). A stored off on a company working day is looked up only for the people attendance applies to, so no-record counting is unchanged.
- #8 New tests: an admin with a top-bar department plus a Department outside it, a Person outside it, and "No department"; a unit test that the top-bar `OR` survives every page filter.
- #9 Removed the old `today`, `month`, `year` and `me` routes, their builders, types and the `i1` suite (its parity checks for days with no record and the top-bar view moved into `i1n`); removed `ATTENDANCE_DEFINITIONS`, `ATTENDANCE_FLAG_TEXT`, the four old number lists and the approved/rejected fix-request lists. `CLOSED_MONTH_STATUSES`, `NumberDefinition` and `DateQuery` stay: later dashboards import them.
- #10 "No department" in the Department filter (`NO_DEPARTMENT_FILTER`), joined with AND (N17).

The Present count test in `i1n` changed with #3: its SQL now adds the days with no record. The other count tests are unchanged.
