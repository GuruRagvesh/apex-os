# Step 0 · Read-only discovery for Analytics → HR Management + My assets

3 Dec 2026 · code: `staging` at **`21f448e5`** (checkout `C:\src\apex-dashboards`, branch `feat/dashboards`, no commits). Read-only: no code, setting or data changed, no database queried. Evidence is `path:line` (paths relative to the repo). Supporting detail: `00-design-inventory.md`, `_notes-nav-roles.md`, `_notes-people-attendance.md`, `_notes-assets.md`.

**Inputs:** the four HTML designs are present (Downloads). `asset-forms.html` (older, reference only) is not on this machine. **None of the `claude/*.md` specs are on this machine** (`hr-people-report-final.md`, `hr-attendance-three-views.md`, `hr-attendance-v1-rework.md`, `hr-assets-report.md` v8, `asset-forms-generator.md` v5, `asset-requests-employee.md`, `hr-management-design-guide.md`): this report follows the HTML only.

## What stops the plan as written (decisions needed before PR 1)

1. **Work from home does not exist anywhere.** No status, request type, flag or location (`backend/src/modules/operations/leave/leave-rules.ts:49`: "No WFH/WFO classification exists"). The Attendance design uses it in the Attendance % rule, a daily tile, the **W** day code, the "of which WFH" column and the WFH requests. Building WFH would mean changing the attendance module (rule 2). Recommendation: **leave WFH out of v1** and show "—" with a DATA GAP note.
2. **The Attendance Console's review queue handles more than attendance.** Besides leave and corrections, it approves or forwards **punch-evidence alerts, department/role transfers, retention, legal holds, final-settlement adjustments and Sales CRM access requests** (`backend/src/modules/platform/review-queue/review-queue.service.ts:218, 244-274`). The design's Requests view covers only leave, corrections and WFH. Per rule 6.4, these items have **no home in the design**; the console cannot be removed until you choose one (recommendation: keep a "Reviews" queue page for them, linked from Settings or Admin).
3. **Section name.** Your designs label the sidebar section **"Dashboards"** (and D1 approved "Dashboards"). This brief says **"Analytics"**. Which one?
4. **No "Accounts" role or flag exists.** There are six roles (SUPER_ADMIN, ADMIN, MANAGER, TEAM_LEAD, EMPLOYEE, INTERN; `backend/src/shared/constants/roles.ts:1-8`) plus flags `isHR` and `isAttendanceDataOperator`. "Accounts sees the monthly register" needs a new flag (a schema change) or is dropped for now.
5. **No test-account marker exists** (no flag; no "Testing" department in code). On staging there is a "Testing" department with six test users. Excluding them needs a rule, for example "department named Testing" or a new flag.
6. **No reusable feature-switch mechanism.** Settings are key + JSON rows (`backend/prisma/schema.prisma:816-824`; `backend/src/modules/platform/settings/settings.service.ts:73-89` returns stored JSON with no default merge). The sidebar reads no flags. Proposal (no schema change): a small `FeatureFlagsService` over one `AppSetting` key `feature_flags`, where a missing key means OFF. `GET /feature-flags` (signed-in user, booleans only) feeds the sidebar. `PUT` is Super Admin only, with a reason, and audited, copying the existing `TransitionCapabilitiesService` pattern (`backend/src/modules/core/users/transitions/capabilities.service.ts:16-109`). Server guards return 404 when off.

## A · Navigation and roles

- **Sidebar:** `frontend/components/layout/sidebar.tsx`.
  - Items are hard-coded arrays: `BASE_NAV` 65-76, `TEAMLEAD_NAV` 78-80, `MANAGER_NAV` 81-84 (Analytics and Attendance Console), `ADMIN_NAV` 85-89.
  - Sections are inline JSX: Main 470, Team 475, Analytics 483, Admin 491, HR 499, Workday 507, Settings 515.
  - Visibility is worked out in the browser from the saved login user (221-228). The console shows for team lead and above (238), although the comment at 482 says managers. An HR-flagged employee gets no console link.
  - Insights is added through `GET /insights/access` (144, 472).
- **Roles on the backend:**
  - `JwtStrategy` loads the user with role and department. It rejects inactive and system accounts, ended access, and revoked sessions (`backend/src/modules/core/auth/strategies/jwt.strategy.ts:26-51`).
  - `RolesGuard` checks only `role.name` (`backend/src/shared/guards/roles.guard.ts:16-17`), so the HR flag must be checked in services.
  - `AccessPolicyService.managedDepartmentIds` gives **employees and interns their own department** (`backend/src/common/services/access-policy.service.ts:100`). Unsafe for HR Management scope.
- **Roles on the frontend:** the Zustand store `frontend/store/auth.store.ts:4-18` is persisted from login, so role and `isHR` are stale until the next login and `isHR` is untyped. The sidebar should take HR Management visibility from a server call, as Insights does.
- **Scope helper:** `OperationalHierarchyScopeService.visibleUserIds` (`backend/src/common/services/operational-hierarchy-scope.service.ts`).
  - Admin, Super Admin and the HR flag see all managers, team leads, employees and interns, excluding admins and the viewer (54-69, 236).
  - Employees and interns see nobody (71-73).
  - Team leads see their home-department employees and interns, plus HierarchyAssignment, led Teams and OrganizationReportingLine (84-190).
  - Managers see the same plus ManagerDeptAccess, never other managers (195-202).
  - It uses the typed links, not the `reportingManager` text, and filters `isActive` and `!isSystemAccount` (234-235).
  - **It is the right base for the one helper**, with three adjustments:
    - company views need leavers (inactive people) for People history;
    - admins are excluded;
    - the schema calls OrganizationReportingLine "org chart only" (`schema.prisma:4002-4003`), yet it grants access here.
  - Today three scope rules disagree:
    - Insights company scope includes inactive people (`backend/src/modules/platform/insights/insights-scope.service.ts:55-111`);
    - the console uses the `reportingManager` text plus whole departments, with no system-account filter (`backend/src/modules/platform/attendance/console/attendance-console.service.ts:124-169`);
    - `visibleUserIds` is as above.

    One helper will change some numbers compared with the console.

## B · Pages being replaced

**Insights:**
- 11 routes under `frontend/app/(dashboard)/insights/` and 11 GET endpoints (`backend/src/modules/platform/insights/*`), all checked by `InsightsAccessService.assertMayRead` (`insights-access.service.ts:19-20`).
- The module exports nothing (`insights.module.ts:45-50`) and only `app.module.ts:58,122` imports it.
- Internal links: `LeaveInsightsService` uses `AttendanceInsightsService.coverage` (`leave/leave-insights.service.ts:272-273`); Company uses `ProjectsInsightsService.activeProjectsWhere` (`company/company-insights.service.ts:162`).
- The switches page was removed by #227. `scripts/frontend/verify-insights-switches-ui.mjs` still checks it, is out of date, and would fail.
- Checks: `verify-insights-night-blue.mjs`, `verify-insights-layout.mjs`, `verify-insights-tabs.mjs`; none are in CI.
- No scheduled jobs.

**Analytics (/analytics):**
- `platforms/intelligence/analytics/overview/frontend/screens/AnalyticsScreen.tsx` calls `/analytics/*` (`backend/src/modules/platform/analytics/analytics.controller.ts:14-56`), `/dashboard/{overview,ticket-trend,tickets-by-category,workload}` and `/tickets`.
- **Home calls none of these** (only `/home/*`).
- Keep:
  - `analytics/analytics-period.ts`, imported by Home's `dashboard.service.ts:13` and `home-insights.service.ts:6`;
  - `/dashboard/activity-feed`, used by `/users/[id]` and `/profile`;
  - `DashboardService`, which serves `/home/summary`.
- Other links: HRMS workspace `frontend/app/(workspaces)/hrms/page.tsx:322`, breadcrumb, and the intern e2e test `e2e/tests/wf7-intern-minimal.spec.ts:12`.

**Attendance Console (/attendance/admin), every function:**

| Function | Endpoint | Permission |
|---|---|---|
| Access probe | GET /attendance/console/access | never refuses |
| Analytics Daily | GET /attendance/console/summary, /roster | console scope |
| Analytics Monthly / Yearly / Overall | GET /attendance/console/register (one per month) | console scope |
| Person day panel | GET /attendance/console/detail/:userId/:date, register/employee/:userId | console scope |
| Reviews: counts, list, detail | GET /review-queue/counts, /review-queue?scope=, /:type/:id | queue scope |
| Approve / reject leave and corrections | PATCH /review-queue/:type/:id/decision → `CorrectionDecisionService.decide` / `LeaveService.approve\|reject` | correction authority |
| Punch-evidence alerts | same PATCH → `PunchReviewService.resolve` | HR/Admin |
| Transfers, retention, legal hold, final-settlement adjustments, Sales CRM access | same PATCH | Admin, not the requester |
| Forward / transfer | GET /review-queue/:type/:id/forward-candidates, PATCH …/forward | eligible target |
| Team Attendance register | GET /attendance/console/register | console scope |
| Per-person days drawer | GET register/employee/:userId | console scope |
| **Monthly report download** | **GET /attendance/console/register/export.xlsx and export.zip** (`attendance-console.controller.ts:133-155`) | console scope |
| Legacy CSV / device CSV (no screen) | export.csv (kept for an external integration, `:157-160`), devices.csv | console scope / HR |
| Import: manual recovery | POST /attendance/regularization/manual-recovery | HR/Admin or approver |
| Import: bulk import, history | /attendance/import/* (template, upload, preview, approve, apply, resume, re-preview, errors.xlsx) | HR/Admin or data operator; approve and apply HR |
| Import: data health | GET /attendance/data-manager/health | HR/Admin |
| Month close (separate page /attendance/payroll; no sidebar link, by rule) | GET preview, status/:month, download; POST finalize, send; GET/POST recipient | HR/Admin |
| Not on screen | POST console/evaluate, console/finalize; console/punch-reviews; unreported-absence; /attendance/exceptions | HR / HR-Admin |

- **Work-from-home requests:** do not exist.
- **Guard-rail scripts:**
  - `verify-attendance-register.mjs` (exactly three tabs; 12 columns; both downloads as blobs; `AttendanceExceptionQueue.tsx` and `PayrollMonthClose.tsx` must exist);
  - `verify-attendance-import.mjs` (three tabs; import is an action, not a tab);
  - `verify-employee-transitions.mjs` (no payroll link in the sidebar);
  - `verify-attendance-exception-queue.mjs`.
- **Links in:** notifications point to `/attendance/reviews?scope=…` (`correction-decision.service.ts:689`, `sales-crm-access-requests.service.ts:298,304`); `SalesCrmAccessPanel.tsx:459`.

## C · Data behind each design element (summary; full tables in the notes files)

| Area | Builds from existing data | DATA GAPs |
|---|---|---|
| **People** | Headcount on a date and joined/left (`insights/shared/sign-in-off.ts:46-96`, `people/people.definitions.ts:60-102`); department (current only); gender (`User.gender`: Female/Male/Non-binary/Prefer not to say); date of birth; joining date; exits (`ExitCase`, `EmploymentPeriod`); upcoming joiners (`employmentState=SCHEDULED_TO_JOIN`); birthdays and anniversaries (derived) | **Probation end date** (only free-text `User.probationPeriod`); probation status mostly empty (written only at exit, `transitions/exit/exit.service.ts:46-62`); employment type is free text with Part-time / Contract / Consultant and no bucket; no "why people left" (only RESIGNATION and OTHER are written); department on a past date; serving notice on past dates |
| **Attendance** | Paid / Unpaid / No-show mapping from the monthly-report rules (`console/export/report-assembler.ts:941-966`); late (`lateMinutes`); sessions; missing punches (`exceptionFlags`); corrections by type (`policyCorrectionType ?? requestType`); leave per person; unresolved; decisions waiting; month close; holidays and weekly offs (`BusinessCalendarService.classifyMonth`); paid leave left (`LeaveBalanceService`); monthly register and report (existing endpoint) | **Work from home**; **payable days** (computed nowhere); **second shift 10:30–19:30** (production has one 09:30 shift with 60 min grace); "Home" location; leave reasons are free text (only the type is structured) |
| **Assets** | Types, IDs, owned/rented, vendor, price, rent, allocations from–to, repairs (free text), rent by month, requests, asset forms, audit trail, CHECK_WITH_HR banner (set only by workbook import) | **Damaged and Missing statuses**; no stock check; **no retire/delete with reason**; specs are free text, brand and model combined; no serial or warranty on the asset; no category; no legal entity (the forms' "VRN / Dot & Dash" is the rental owner, not a letterhead); rent rows created only by import, no rent dates; repairs have no category or "logged by"; no issued-by / taken-back-by; holder link unreliable (`employeeId` mixes codes and ids); phones/SIMs not linked; no role → spec mapping; no quantity create; no letterhead print or signed scans |

**Fill rates:** NOT CHECKED. They need read-only counts on staging, which need your approval; the queries are listed in the notes files.

**Rules that conflict with today's system:**
- The **9-hour mark**: official = presence span including breaks (`evaluation/daily-attendance-evaluator.service.ts:715-746`); design = worked time of all sessions added.
- **Late**: one shift with 60 min grace; LATE_EXEMPTED is still counted as late.
- **Ready for salary**: FINALIZED days come only from OFFICIAL mode or manual finalize.
- **Attendance %**: the report leaves it blank while any day is unresolved.
- **No-show**: should an unplanned half day count?
- **Partly funded leave**: neither paid nor unpaid.
- **Employment mix buckets.**
- **Gender**: buckets for "prefer not to say" and empty.
- **Rehire tenure.**
- **Paid leave left**: buckets, and whether pending requests are subtracted.

## D · Request flows today

- **Assets:**
  - "Asset tickets" under Help: NEW / RETURN / REPLACE. SUBMITTED → ACCEPTED / PARTIALLY_ACCEPTED / REJECTED → COMPLETED (`operations/assets/asset-tickets.service.ts:21,153,186`).
  - Approvers are admins or the emails in `assets.ticketHandlers`, not the HR flag (`:397-401`).
  - Notifications: the team lead and manager get an FYI email; HR gets in-app and daily reminders (at most 3); the employee hears on decision.
  - **No manager approval, no "ready to collect", no cancel, no photo or signature**; kinds missing: Repair, Give to a colleague, Lost or stolen.
  - Self reads exist: `/assets/users/:id/allocations`, `/asset-history`, `/asset-tickets/users/:id`.
- **Leave:**
  - PENDING / APPROVED / REJECTED / CANCELLED; stages MANAGER_REVIEW / HR_REVIEW / COMPLETE.
  - One routed approver: team lead → department team lead → manager → company manager → HR → admin (`operations/leave/leave-routing.service.ts:9-31`).
  - **Risk:** through the review queue, any eligible reviewer (including HR or admin) can approve by silently rerouting (`review-queue.service.ts:238-242`).
- **Corrections:** any one eligible reviewer (team lead, reporting manager, HR, admin) (`attendance/regularization/correction-authority.service.ts:6-23`).
- **Forwarding:** writes `ReviewQueueAssignment` and sends **no notification** to the new reviewer.

## E · Reusable Inventory Management endpoints

| Design action | Existing endpoint |
|---|---|
| Issue | `POST /assets/allocations` (Admin) |
| Return | `POST /assets/allocations/:id/return` (Admin; `needsRepair` also logs a repair) |
| Repair | `POST /assets/repairs`, `PATCH /assets/repairs/:id` (Admin) |
| Add asset (one) | `POST /assets/registry` (Admin) or `POST /asset-registry` (HR) |
| Next ID | `GET /asset-registry/next-code` |
| New type | `POST /assets/types` |
| Edit | `PATCH /asset-registry/:id` |
| CHECK_WITH_HR resolve | `POST /asset-registry/allocations/:id/resolve` |
| Register | `GET /asset-registry`, `GET /assets?section=` |
| Excel | `GET /assets/export.xlsx` |
| Movements | `GET /assets/audit` |
| Asset forms | `GET/POST /asset-forms`, builder reads, review / verify / resend / cancel |
| Employee raises a request | `POST /asset-tickets` |
| HR approve / reject | `POST /asset-tickets/:id/decide` |
| My requests | `GET /asset-tickets/users/:id` |
| What I have | `GET /assets/users/:id/allocations` |

**No endpoint yet:**
- retire with reason;
- create in quantity;
- manager approve, ready to collect, handed over (as stages), employee cancel;
- the three missing request kinds;
- photo / signed-scan / admin-signature upload;
- letterhead print;
- create a rent row;
- repair category;
- stock check.

## F · Open branches and PRs that overlap

| PR / branch | Overlap |
|---|---|
| #232 (Insights attendance, on hold) | Superseded by the new Attendance tab |
| #235 (memory fix) | Tests not finished, not pushed |
| #236 (D13 thresholds doc) | Docs only |
| **#246** (another author: popup/modal policy) | Touches asset dialogs, the review-queue modal, the top bar and `MyAttendanceInsights.tsx` |
| Unmerged stale branches | `feat/attendance-trust-indicators`, `fix/analytics-list-truncation`, `integration/p0-analytics` (6 commits), `feat/hr-asset-picker-vercel-fix` |

## G · Plan

**PRs:** as in Part 9, each from staging, one draft PR each, no merge without your "go".

1. **PR 1 – Shell, nav, flags, scope:**
   - `FeatureFlagsService` and `GET /feature-flags` (no schema change);
   - `HrScopeService`, wrapping `visibleUserIds` with company / team / self rules and per-role tests;
   - the sidebar section and placeholders behind flags;
   - "My assets" placeholder.
   - Edits to existing files: `sidebar.tsx`, `app.module.ts`, one sidebar test or check.
2. **PR 2 – People** (data-gap cards show "—").
3. **PR 3 – Attendance:**
   - analytics, daily register and monthly register reuse the report assembler and the existing export endpoint unchanged;
   - Requests reuse `/review-queue` decisions and forward;
   - no WFH (pending your answer);
   - parity checklist.
4. **PR 4 – Assets read-only.**
5. **PR 5 – Assets actions** (after the schema proposal).
6. **PR 6 – Forms builder** (after the schema proposal).
7. **PR 7 – My assets** (after the schema proposal).
8. **PR 8 – Switch-over** (after your sign-off on staging).

**New folders:**
- `backend/src/modules/platform/hr-analytics/` (people, attendance, assets, scope);
- `backend/src/modules/platform/feature-flags/`;
- `frontend/app/(dashboard)/analytics/hr/{people,attendance,assets}` (or `/dashboards/hr/…`, per decision 3);
- `frontend/app/(dashboard)/my-assets`;
- `frontend/components/hr-management/`.

**Schema proposal (PR 5–7 only; all new optional fields or tables, nothing existing changed):**
- **AssetType:** `category`, `hasSpecs`.
- **CompanyAsset:** `brand`, `model`, `serialNumber`, `processor`, `generation`, `ramGb`, `storageGb`, `os`, `warrantyEndDate`, `legalEntity`, `rentStartDate`, `rentEndDate`, `condition`, `retiredAt`, `retiredReason`, `retiredById`, `retiredNote`; new status values MISSING and RETIRED.
- **AssetAllocation:** `issuedById`, `returnedToId`.
- **AssetRepair:** `problemCategory`, `loggedById`.
- **AssetRentalPayment:** `paidAt`.
- **AssetRequest:** `managerApprovedById/At`, `readyAt`, `handedOverAt`, `cancelledAt/ById`, `targetEmployeeId`, `photoStorageKey`, `signatureStorageKey`; kinds REPAIR, TRANSFER, LOST.
- **AssetForm:** `letterheadEntity`, `signedScanStorageKey`, `adminSignedById/At`.
- **New tables:** `AssetStockCheck`; `AssetRoleSpec` (optional).
- **Admin signature:** a private-storage key on the user, or a new `UserSignature` table.

Each is written as a separate proposal at its PR. **Nothing is proposed for People or Attendance**: their gaps show "—".

**Tests:**
- per-role scope unit tests (employee 403, manager own team only, HR company);
- contract tests per endpoint;
- a "never writes" test for the read endpoints;
- byte-identical monthly report files before and after;
- layout checks at the five widths.

## Other risks found

- `/auth/me` and the login response return the full user row (including bank, PAN and salary columns) to the user themselves (`backend/src/modules/core/auth/auth.service.ts:99,148-157`). Not part of this work; worth a separate security fix.
- Asset request `employeeId` is inconsistent: an employee code on the older path, a user id on tickets. "My assets" must handle both.
