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
