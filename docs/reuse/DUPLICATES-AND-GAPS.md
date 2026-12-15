# Duplicates, copies and gaps

Verified against staging `9113a5b9b` (2026-12-11). Companion to [CATALOGUE.md](CATALOGUE.md). Nothing listed here has been merged or edited: this file records where the copies are and which one to use.

## 1. Checks that do not run in CI

`.github/workflows/ci.yml` runs the docs-only filter, the backend and frontend typechecks, the backend unit tests, both builds, and (on a real throwaway database) `db:migrate:deploy`, `test:int` and `test:api`. `architecture-boundaries.yml` runs the architecture check and its self-tests.

**Not run in CI:**

- **Frontend Jest tests.** `npm test --workspace frontend`: 174 test files under `frontend/` and `platforms/` (110 of them in `platforms/`), configured in `frontend/jest.config.js`.
- **Lint.** `npm run lint --workspace frontend` and `npm run lint --workspace backend`.
- **Every `scripts/frontend/verify-*.mjs` check**, listed below.
- **Others.** `scripts/frontend/pixel-diff.mjs` and the Playwright suite in `e2e/`.

### verify-*.mjs results on staging 9113a5b9b

Each static check was run from the repository root with `node scripts/frontend/<file>`, after `npm ci --ignore-scripts`. They only read source files. The three rendered checks need a running app, Chrome and sign-in accounts, so they were not run.

| Script | npm script | Kind | Result on staging |
|---|---|---|---|
| verify-api-response-contract.mjs | `frontend:verify-api-contract` | static | PASS: 132 files use the shared client, none read `.data` twice |
| verify-attendance-day-drawer.mjs | none | static | PASS: 10 checks |
| verify-attendance-day-surface.mjs | `frontend:verify-attendance-surface` | static | **FAIL**: "The profile route does not render `<AttendanceLeaveSummary>`." |
| verify-attendance-exception-queue.mjs | `frontend:verify-exception-queue` | static | **FAIL**: "schema.prisma has a acknowledgedAt column. An exception must disappear because the record was corrected, not because somebody dismissed it." |
| verify-attendance-import.mjs | `frontend:verify-import` | static | PASS: 27 checks |
| verify-attendance-register.mjs | `frontend:verify-register` | static | PASS |
| verify-camera-mirror.mjs | `frontend:verify-camera-mirror` | static | PASS |
| verify-employee-transitions.mjs | `frontend:verify-employee-transitions` | static | PASS |
| verify-insights-night-blue.mjs | none | static | PASS: 94 checks (Insights is retired) |
| verify-leave-management-reliability.mjs | none | static | PASS: 11 checks |
| verify-my-attendance-v2.mjs | none | static | PASS: 10 rules |
| verify-phone-workday-prompt.mjs | `frontend:verify-phone-workday-prompt` | static | PASS |
| verify-punch-capture-paths.mjs | `frontend:verify-capture-paths` | static | PASS once dependencies are installed (it fails closed without `node_modules`) |
| verify-single-workday-surface.mjs | `frontend:verify-workday-surface` | static | PASS |
| verify-insights-layout.mjs | none | rendered | Not run: needs a running app, Chrome and sign-in accounts |
| verify-insights-tabs.mjs | none | rendered | Not run: same reason |
| verify-insights-switches-ui.mjs | none | rendered | Not run: same reason |

The two failures are pre-existing on staging. This PR does not look into them or change them.

## 2. Duplicate families: which one to use

### KPI cards

**Use:** `KpiCard`, `KpiGroup` and `Count` in `frontend/components/work-analytics/tickets/tickets-ui.tsx:39`, `:53` and `:28` ([kpi-card](CATALOGUE.md#kpi-card)).

**Why:** it is the live HR-style card the design calls for, and it is the only exported copy. The HR tabs keep private, line-for-line identical copies that cannot be imported. The other candidates are retired (Insights), unused (KpiCapsule) or a different job (TicketsHero is the KPI strip for operations list pages).

| Copy | Location | Status |
|---|---|---|
| Card / Count / Group | `frontend/components/hr-management/attendance/attendance-kpis.tsx:13`, `:27`, `:32` | private copy |
| Card / Count / Group | `frontend/components/hr-management/assets/assets-kpis.tsx:12`, `:26`, `:31` | private copy |
| Card / Count | `frontend/components/hr-management/people/people-kpis.tsx:16`, `:29` | private copy |
| KpiCard | `frontend/components/insights/kpi-card.tsx:32` | retired |
| Kpi | `frontend/components/attendance/analytics/AnalyticsUi.tsx:9` | retired |
| KpiCapsule / KpiCapsuleStrip | `shared/ui/frontend/components/KpiCapsule.tsx:17` | unused |
| KpiCard | `platforms/business/sales-crm/analytics/frontend/components/AnalyticsCommon.tsx:18` | 0 importers |
| KpiStrip / KpiCards | `platforms/business/sales-crm/dashboard/frontend/components/analytics-ui.tsx:28` | CRM only |

**Mini visuals** are all private. Copy them ([kpi-mini-visuals](CATALOGUE.md#kpi-mini-visuals)) and record each copy here.
- Ring: `assets-kpis.tsx:40`, and inline at `attendance-kpis.tsx:95`.
- Dots: `assets-kpis.tsx:49`, and inline in `attendance-kpis.tsx` and `tickets-kpis.tsx`.
- Mini bars: `assets-kpis.tsx:53`, and inline at `tickets-kpis.tsx:61`.
- Sparkline: `Spark` at `tickets-kpis.tsx:21`, and inline at `attendance-kpis.tsx:135`.
- Split bar: inline at `tickets-kpis.tsx:80`, `assets-kpis.tsx:91`, and in `people-kpis.tsx`.

### addDays (backend)

**Use:** `addDays` in `backend/src/modules/platform/insights/insights-period.ts:17` ([period-helpers](CATALOGUE.md#period-helpers)).

**Why:**
- It is the most imported copy (15 files).
- It has its own unit test (`backend/test/unit/insights-period.spec.ts`).
- It works on the same `YYYY-MM-DD` business dates TVAService produces.
- It sits next to the week, month and financial-year period helpers that HR Management and Work and Productivity already import.

It lives in the Insights module, but that backend code is live: the HR and Work services depend on it.

| Copy | Location |
|---|---|
| exported | `backend/src/modules/platform/analytics/analytics-period.ts:28` (retired module, not mounted) |
| exported, byte-identical file to the one above | `backend/src/modules/platform/dashboard/analytics-period.ts:28` |
| exported | `backend/src/modules/core/users/transitions/transitions-codes.ts:158` |
| private | `backend/src/modules/platform/attendance/policy/policy-continuity.ts:63` |
| private | `backend/src/modules/platform/attendance/recovery/safety-window.ts:33` |
| private | `backend/src/modules/platform/workday/productivity-timeline.service.ts:69` |
| private | `backend/src/modules/platform/workday/productivity-timeline-v2.service.ts:35` |
| private | `backend/src/modules/platform/dashboard/team-insights.service.ts:36` |
| private | `backend/src/modules/operations/leave/leave-rules.ts:40` |

The frontend has its own day and month adders: `frontend/components/hr-management/attendance/attendance-ui.tsx:38` (`addDays`) and `frontend/components/hr-management/people/people-range.ts:17` (`addMonths`).

### Financial year

**Use:**
- `TVAService.financialYear()` and `financialYearBounds()` at `backend/src/common/services/tva.service.ts:155` and `:171` ([tva-service](CATALOGUE.md#tva-service)) for "which FY is this date in" and its bounds.
- `financialYearPeriod(tva, fy?)` at `backend/src/modules/platform/insights/insights-period.ts:145` ([period-helpers](CATALOGUE.md#period-helpers)) for an FY reporting period.

**Why:** TVAService is the one place the company FY start month is read (`financialYearStartMonth()`), and both of these go through it. The other implementations either hard-code April or take the start month as an argument.

| Copy | Location |
|---|---|
| financialYearStart, financialQuarterStart (CRM date presets) | `backend/src/modules/business/sales-crm/dashboard/crm-date-presets.ts:92`, `:99` |
| fiscalYearContext (defaults to April) | `backend/src/modules/platform/attendance/reports/attendance-admin-export.ts:162` |
| financialYearV2 (the caller passes TVA's start month) | `backend/src/modules/platform/attendance/v2/my-attendance-v2.contract.ts:609` |
| private financialYearStart | `backend/src/modules/platform/work-analytics/tickets/tickets-analytics.service.ts:63` |

Frontend: `fyStartOf` (`frontend/components/hr-management/people/people-range.ts:22`) and `fyStartMonthOf` (`frontend/components/work-analytics/tickets/tickets-query.ts:56`). Both take the start month from the server response.

### 'Asia/Kolkata' literals

**Use:**
- TVAService for any date or time decision.
- `COMPANY_CRON_TIMEZONE` (`backend/src/common/constants/company-time.constants.ts:19`) for `@Cron` jobs.
- `frontend/lib/company-date.ts` on the frontend.

**Why:** the timezone is configuration. These read it once, with Asia/Kolkata as the default, so a test or another deployment can change it in one place.

The zone name is written in 17 non-test backend files (22 occurrences). Four of them are the time helpers themselves and are expected:
- tva.service.ts
- company-time.constants.ts
- company-date.service.ts
- timezone.util.ts

The other 13 write it directly:

- `backend/src/modules/platform/attendance/reports/finance-handoff.ts`
- `backend/src/modules/platform/workday/workday.policy.helper.ts`
- `backend/src/modules/platform/settings/settings.service.ts`
- `backend/src/modules/platform/settings/policy-center.service.ts`
- `backend/src/modules/platform/work-analytics/work-analytics.definitions.ts`
- `backend/src/modules/business/sales-crm/access/sales-crm-access-messages.ts`
- `backend/src/modules/business/sales-crm/common/sales-crm-errors.ts` (`SALES_CRM_TIMEZONE`)
- `backend/src/modules/business/sales-crm/dashboard/dashboard-overview.ts`
- `backend/src/modules/operations/assets/asset-forms.service.ts`
- `backend/src/modules/operations/assets/asset-form-reminders.ts`
- `backend/src/modules/operations/notifications/notification-event.service.ts`
- `backend/src/modules/core/users/users.service.ts`
- `backend/src/modules/core/auth/auth.service.ts`

It also appears in 24 non-test files under `frontend/`, `platforms/` and `shared/`. `frontend/lib/company-date.ts:10` (`COMPANY_TIMEZONE`) is the one to import there.

### Testing-department exclusion

**Use:** `notExcludedDepartmentWhere()` and `EXCLUDED_DEPARTMENT_NAMES` in `backend/src/common/analytics/excluded-departments.ts:12` and `:9` ([testing-exclusion](CATALOGUE.md#testing-exclusion)).

**Why:** the file says it is "the one place to change" until a proper test-account flag exists. `HrScopeService` already applies it for HR Management and for Work and Productivity people scope.

**The copy.** `backend/src/modules/platform/work-analytics/tickets/tickets-analytics.service.ts:88-89` (`excludedTicketDepartment`) rebuilds the same OR clause for tickets. It does use `EXCLUDED_DEPARTMENT_NAMES`, but the helper only returns a *user* filter (`Prisma.UserWhereInput`), and tickets need a *ticket* filter. A ticket variant of the helper is listed under gaps.

## 3. Copies made during the Work and Productivity and Team builds

Each row is a copy and its original. Only `tickets-types.ts` is marked as a copy in the code. Line numbers were checked against the files.

**Frontend**

| Copy | Original | Difference |
|---|---|---|
| `tx`: `frontend/components/work-analytics/tickets/tickets-ui.tsx:19` | `cx`: `frontend/components/hr-management/attendance/attendance-ui.tsx:15` | joins three CSS modules instead of two |
| `Count`, `KpiCard`, `KpiGroup`: `tickets-ui.tsx:28`, `:39`, `:53` | private `Count`, `Card`, `Group`: `hr-management/attendance/attendance-kpis.tsx:27`, `:13`, `:32` (also assets-kpis.tsx) | renamed and exported; same markup |
| `Sec`: `tickets-ui.tsx:63` | `Sec`: `hr-management/attendance/attendance-charts.tsx:363` (also assets-analytics.tsx:26) | `right` is a ReactNode |
| `Empty`: `tickets-ui.tsx:34` | `Empty`: `hr-management/attendance/attendance-ui.tsx:71` (also assets-ui.tsx:151) | default text; no `wide` prop |
| `initials`: `tickets-ui.tsx:73` | `initials`: `hr-management/attendance/attendance-ui.tsx:61` | byte-identical |
| `ColsT`: `work-analytics/tickets/tickets-charts.tsx:37` | `Cols`: `hr-management/assets/assets-ui.tsx:234` | adds a reference line and a provisional bar |
| `Hb`: `tickets-charts.tsx:122` | `HBars`: `hr-management/assets/assets-ui.tsx:179` | tuple rows, right labels, row colours |
| `delay`: `tickets-charts.tsx:14` | `delay`: `hr-management/attendance/attendance-charts.tsx:15` (also people-charts.tsx:21) | identical |
| `DASH`, `IN`: `work-analytics/tickets/tickets-query.ts:27`, `:30` | `DASH`, `IN`: `hr-management/attendance/attendance-ui.tsx:23`, `:51` (also assets-ui.tsx:24, :27) | identical |
| `longMonth`: `tickets-query.ts:53` | `monthLabel`: `hr-management/people/people-range.ts:53` | identical expression |
| `axisMonth`: `tickets-query.ts:47` | `monthLabel`: `hr-management/people/people-kpis.tsx:145` | adds the year on the first month and on January |
| `pct`: `tickets-query.ts:38` | `pct`: `hr-management/people/people-format.ts:5` | **same name, different scale**: 0–100 here, 0–1 there |
| `dayMonth`: `tickets-query.ts:73` | `dayMonth`: `hr-management/attendance/attendance-ui.tsx:33` and `people/people-range.ts:68` | takes an ISO instant and a time zone |
| `ticketsParams`: `tickets-query.ts:96` | `peopleParams`: `hr-management/people/people-api.ts:14` | fixed key order |
| inline `downloadCsv`: `work-analytics/tickets/tickets-tab.tsx:109` | `downloadCsv`: `hr-management/people/people-api.ts:24` | adds busy and error state |
| inline mini bars and dots: `work-analytics/tickets/tickets-kpis.tsx:61`, `:98` | `Bars`, `Dots`: `hr-management/assets/assets-kpis.tsx:53`, `:49` | inlined |
| `Spark`: `tickets-kpis.tsx:21` | inline sparkline: `hr-management/attendance/attendance-kpis.tsx:72-83` | made into a component |
| `WorkShellView`, `WpHero` + `HeroSlot`: `work-analytics/work-shell.tsx:32`, `:23-29` | `HrShellView`, `HrHero` + `HeroSlot`: `hr-management/hr-shell.tsx:61`, `:52-58` | crumb, title and label passed in |
| `FRAME` + fixture frame: `work-analytics/fixtures.tsx:23` | `FRAME`: `frontend/app/dev/hr-attendance-fixture/attendance-fixture-page.tsx:18` (also people and assets fixture pages) | byte-identical CSS string; now four copies |
| `tickets-types.ts`: `work-analytics/tickets/tickets-types.ts:1` | `backend/src/modules/platform/work-analytics/tickets/tickets-analytics.types.ts:1` | marked "COPY of"; the two must change together |
| `.afb` rule: `work-analytics/tickets/tickets.module.css:109` | `.as .afb`: `hr-management/assets/assets.module.css:1582` | radius 8 vs 7 |
| test header: `work-analytics/__tests__/tickets-page.test.tsx:1-5`, `team/__tests__/department-filter.test.tsx:1-5` | `hr-management/__tests__/people-list.test.tsx:1-5` | comment says "same as people-list.test.tsx" |

**Backend** (paths under `backend/src/modules/platform/`)

| Copy | Original | Difference |
|---|---|---|
| `roleOf`: `work-analytics/work-access.service.ts:39` | `roleOf`: `hr-analytics/hr-scope.service.ts:17` (also insights-scope.service.ts:43, insights-dashboards.ts:39, common/services/view-scope.ts:21) | byte-identical |
| `kindOf` / `resolve`: `work-access.service.ts:73`, `:108` | `HrScopeService.kindOf` / `resolve`: `hr-analytics/hr-scope.service.ts:47`, `:54` | takes an area; throws 403 instead of returning NONE |
| `ticketsPeopleCsv`: `work-analytics/work-analytics.controller.ts:42` | `peopleCsv`: `hr-analytics/hr-analytics.controller.ts:68` | different service call |
| `addMonths`, `monthsBetween`: `work-analytics/tickets/tickets-analytics.service.ts:25`, `:31` | `addMonths`, `monthsFromTo`: `hr-analytics/people/hr-people.compute.ts:119`, `:126` | integer maths instead of Date.UTC |
| `financialYearStart`: `tickets-analytics.service.ts:63` | `TVAService.financialYear`: `backend/src/common/services/tva.service.ts:155` | returns a month key |
| `excludedTicketDepartment`: `tickets-analytics.service.ts:88` | `notExcludedDepartmentWhere`: `backend/src/common/analytics/excluded-departments.ts:12` | ticket filter instead of user filter |
| `MONTH` regex and from/to validators: `work-analytics/tickets/tickets-analytics.dto.ts:3-13` | `hr-analytics/people/hr-people.dto.ts:5-17` | identical |
| `round1`: `work-analytics/tickets/tickets-analytics.build.ts:112` | `round1`: `hr-analytics/people/hr-people.compute.ts:134` | identical |
| `needsReview`: `work-analytics/work-analytics.definitions.ts:214` | inline rule: `workday/workday.service.ts:168` | made pure; adds the open past session |
| `isSelfApproved`: `work-analytics.definitions.ts:136` | `isSelfApproval`: `insights/data-health/data-health.definitions.ts:205` | requires APPROVED |
| `REVIEW_OVERDUE_HOURS`, `isReviewOverTwoDays`: `work-analytics.definitions.ts:98`, `:122` | `REVIEW_WAIT_DAYS`, `isSlowReview`: `insights/data-health/data-health.definitions.ts:163`, `:211` | 48 h vs 2 days |
| `isLongTimer`: `work-analytics.definitions.ts:175` | `isLongRunningTimer`: `insights/insights-shared.definitions.ts:23` | also handles finished rows |
| `trackedSeconds`: `work-analytics.definitions.ts:165` | `trackedSecondsOf`: `insights/workday/workday.definitions.ts:191` | a running timer counts 0 |
| `rateOf`: `work-analytics.definitions.ts:246` | `percentOf`: `insights/insights-shared.definitions.ts:81` | returns `{ value, num, den }`, not rounded |
| `ENDED_SESSION_STATUSES`, `MEETING_BREAK_TYPE`: `work-analytics.definitions.ts:198`, `:195` | `CLOSED_STATUSES`, `MEETING`: `insights/workday/workday.definitions.ts:27`, `:25` | renamed |
| `isAutoClosed`: `work-analytics.definitions.ts:207` | `isSystemClosed`: `insights/workday/workday.definitions.ts:58` | adds AUTO_LOGOUT_INACTIVE |
| `KpiCard`: `frontend/components/work-analytics/productivity/productivity-kpis.tsx:20` | `KpiCard` (not exported): `frontend/components/work-analytics/workday/workday-kpis.tsx:18` | identical; issue #344 |
| `ProductivityTab`: `frontend/components/work-analytics/productivity/productivity-tab.tsx:55` | `WorkdayTab`: `frontend/components/work-analytics/workday/workday-tab.tsx:53` | views, gaps paging, wording; issue #344 |
| `productivity-types.ts`: `frontend/components/work-analytics/productivity/productivity-types.ts` | `backend/src/modules/platform/work-analytics/productivity/productivity-analytics.types.ts` | frontend mirror of the API types, as for Tickets and Workday |
| `team-approvals-types.ts`: `frontend/components/work-analytics/team/team-approvals-types.ts` | `backend/src/modules/platform/work-analytics/team/team-approvals.types.ts` | frontend mirror of the Approvals API types (#373); issue #344 |
| `useIsAdmin`: `frontend/components/work-analytics/team/team-tab.tsx` | `useIsAdmin` (not exported): `frontend/components/layout/DefaultDepartment.tsx:61` | same rule (ADMIN, SUPER_ADMIN), for Team's department line; issue #344 |

**Team build.**
- `frontend/app/(dashboard)/analytics/team/page.tsx` is a `TeamShell` + `BeingBuilt` placeholder and copies nothing.
- `frontend/components/team/department-filter.tsx:11` removed a duplicate rather than adding one: it replaced two inline department selects in the My Team page.
- The same select pattern is still inline in `frontend/app/(dashboard)/(operations)/tickets/page.tsx:283-293` and `platforms/operations/tickets/lifecycle/frontend/screens/KanbanScreen.tsx:600-612`.

## 4. Other duplicates (preferred one first)

| Job | Use | Other copies |
|---|---|---|
| Modal portal | `ModalPortal` in `shared/ui/frontend/components/modal-policy.ts:14` | `frontend/components/ui/ModalPortal.tsx:27` (wrapper, same behaviour); `platforms/intelligence/dashboard/overview/frontend/components/ModalPortal.tsx:6` (no nested scroll lock) |
| Modal shell | `PeoplePopup` in `shared/ui/frontend/components/people-ui.tsx:77`; `CrmDialog` inside the CRM | assets `Dialog` (`hr-management/assets/assets-ui.tsx:103`), `AttendanceDialog` (`frontend/components/attendance-v2/AttendanceDialog.tsx:8`) |
| Confirm | `useConfirmDialog` in `shared/ui/frontend/components/ticket-ui.tsx:106` | CRM `ConfirmModal` (`platforms/business/sales-crm/shared/frontend/components/ConfirmModal.tsx:24`) |
| Multi-select | `MultiSelect` in `shared/ui/frontend/components/multi-select.tsx:36` | CRM `MultiSelect` (`platforms/business/sales-crm/shared/frontend/components/MultiSelect.tsx:22`) and its wrapper in `dashboard/frontend/components/lead-reports/MultiSelect.tsx` |
| Bar and column charts | `HBars` / `Cols` in `hr-management/assets/assets-ui.tsx:179`, `:234` | `Hb` / `ColsT` (Work and Productivity copies); CRM `HorizontalBars`, `BarList`, `StageBars`, `PersonColumns`; retired Insights recharts wrappers |
| Legend | `Legend` in `hr-management/people/people-charts.tsx:48` | assets-ui `Lg` :159, attendance-charts `TermLegend` :354, CRM ReportCharts :217 and AnalyticsCommon :68; retired Insights and AnalyticsUi |
| Chart card | `ChartCard` in `hr-management/people/people-charts.tsx:36` | assets-ui `Card` :164, CRM analytics-ui `Card` :59; retired Insights `ChartCard` and AnalyticsUi `Card` |
| Responsive width | `useBoxWidth` in `hr-management/people/people-ui.tsx:159` | CRM `useSize` (`dashboard/frontend/components/LeadsFollowupCharts.tsx:18`) |
| Axis rounding | `nice` in `hr-management/attendance/attendance-ui.tsx:80` | CRM `axisTicks` (`dashboard/frontend/components/DashboardCharts.tsx:7`) |
| Month-range picker | HR `DatePicker` in `hr-management/people/people-tab.tsx:41` | CRM `DateRangePicker`, `DatePresetCalendar`, `StageRangePicker` (one more per CRM report) |
| CSV cell escaping (backend) | `toCsv` / `safeCsvCell` in `backend/src/common/analytics/safe-csv.ts` | `csvCell` in `attendance/console/export/report-csv.ts:45`, `attendance/console/register-report.ts:156`, `sales-crm/dashboard/dashboard-section-payloads.ts:363` and `operations/tickets/tickets.service.ts:137` |
| CSV download (frontend) | none shared; copy `downloadCsv` in `hr-management/people/people-api.ts:24` | `tickets-tab.tsx:109`, `leave-balances-api.ts:160`, `assets-api.ts:267`, `LeadReportPage.tsx:157` |
| Hours "8h 05m" | `hm` in `hr-management/attendance/attendance-ui.tsx:46` (tested) | `attendance-status.ts:133`, `attendance/register-month.ts:93`, `attendance/analytics/analytics-data.ts:66`, `attendance-v2/status-presentation.ts:237`, `intelligence home-ui.tsx:32` |
| Rupees, Indian grouping | `inr` / `inrShort` in `hr-management/assets/assets-ui.tsx:29`, `:31` | CRM `formatMoney`; retired Insights `formatRupees` / `formatNumber`; inline `toLocaleString('en-IN')` / `Intl.NumberFormat('en-IN')` in 18 files |
| Initials | `getInitials` in `shared/utilities/text.ts:5` (or `UserAvatar`) | about 15 local copies, e.g. `attendance-ui.tsx:61`, CRM `initialsOf` |
| Class join | `cn` in `shared/utilities/class-names.ts:10` | `cx` (attendance-ui, assets-ui) and `tx` (tickets-ui): plain joins for CSS modules |
| Today in IST (frontend) | `frontend/lib/company-date.ts` | `assets-ui.tsx:41` `todayIso` (manual +5:30), CRM `localToday` / `istInstant`, retired Insights `companyToday` |
| Company time (backend) | `TVAService` | `CompanyDateService` (injected nowhere), `TimezoneUtil` (2 users) |
| Range parsing (backend) | `insights-period.ts` | `analytics-period.ts` in `platform/analytics` and `platform/dashboard` (byte-identical files) |
| Scope and access | `HrScopeService` + `OperationalHierarchyScopeService` for analytics; `view-scope.ts` for the admin view department | `AccessPolicyService`, `SalesAccessService`, `SalesCrmAccessGuard`, Insights `DASHBOARDS`/`mayRead`, `HrAccessService`/`WorkAccessService`, `LeaveAccessService`, `TicketAccessService`: eight systems with overlapping rules |
| Admin check | `AccessPolicyService.isAdmin` | `isAdminRole` (view-scope.ts:50), `ROLE_RANK` (hierarchy-approval.service.ts:8) |
| Safe user fields | `AccessPolicyService.safeUser` | `toAuthUser` (core/auth/auth-user.ts:20), `USER_ROW_SELECT` (common/prisma/user-row-select.ts:22) |
| File storage | `PrivateFileStorage` subclasses for private uploads | `UploadsService` (tickets and CRM) |
| Theme | `shared/utilities/use-theme.ts` + `appearance-preferences.ts` | CRM `shell/frontend/lib/theme.tsx`, and the inline script in `frontend/app/layout.tsx` |
| Test select helpers | `shared/ui/frontend/testing/select-helpers.ts` | `platforms/business/sales-crm/leads/frontend/__tests__/select-helpers.ts` (adds multi-select) |
| CRM test utils | none shared | `renderWithQuery` and the `make*` factories repeated in the leads, clients, requirements and trainers `__tests__/test-utils.tsx` |

## 5. Unused exports (no importers)

These are catalogued as DO NOT USE, or listed here only. They are kept as they are.
- `shared/ui`: `KpiCapsule`, `KpiCapsuleStrip`, `StatusBadge`, `PriorityBadge`, `CommandModal`, `CommandCard`, `AnnouncementBroadcast`.
- frontend: `frontend/components/ui/QuickActionDock.tsx`, `frontend/hooks/useWorkdayReminders.ts`, `frontend/hooks/useApprovalReminders.ts`.
- Platforms:
  - CRM `Toast`, `Badge` (PriorityBadge), `Card` / `StatCard`, `ExportDialog` and `lib/dashboard-export.ts`.
  - Intelligence `MetricCards` and `TeamPressurePanel`.
- Backend:
  - `EVENTS` (shared/constants/events.ts) and the `UserPayload` interface.
  - `preventDestructiveOperation` (common/safety/destructive-operation-guard.ts).
  - `kolkataDayRange` (common/services/sales-access.service.ts:37) and `weeksOfMonth` (insights-period.ts:96).
  - `CompanyDateService`: provided, never injected.

## 6. Gaps

- **A committed publish-scan script.** Nothing in the repository checks added files for names, email addresses, ID numbers, phone numbers, salaries or hostnames before a push, and there are no git hooks. This PR was checked with a scan run outside the repository.
- **Frontend tests, lint and verify-*.mjs in CI.** See section 1.
- **pixel-diff.mjs is not wired up.** It has no npm script and is not in CI. It depends on `pngjs`, which no `package.json` declares; it arrives only through another package.
- **No shared sortable or paged table.** The only reusable pager is the CRM `Pager`. Sorting exists once, inline.
- **No shared CSV download on the frontend.** There are five copies of the blob-download block.
- **No shared error-state component outside the CRM.** The CRM has `StatePanels`.
- **No switch or toggle primitive.** `@radix-ui/react-switch` is a dependency but is not imported. Toggles are hand-written `role="switch"` buttons.
- **No shared search box or reset button.** They are written inline in each filter bar.
- **No shared en-IN number, lakh or hours formatter in `shared/utilities`.**
- **No ticket variant of the Testing exclusion helper.** It only returns a user filter (section 2).
- **No PDF or letterhead utility.** No PDF library is used anywhere. `EmailService` builds HTML inline, with no template module.
- **Backend: no shared pagination DTO or helper.** About 20 non-test files page by hand with `skip:`/`take:`.
- **Backend: no shared date-range query DTO or custom validation pipe.**
- **No page-permission registry.** Access is decided separately per area: Insights `DASHBOARDS`, HR and Work tabs behind switches, CRM entitlements, and role names in `@Roles`.
- **Stale docs.** `platforms/README.md:6` and every `platforms/*/README.md` still say "Phase 0 — empty scaffold", although the platform slices are live. `docs/work-productivity/02-design-review.md:12` says the page fixtures use their own made-up department names, but `frontend/components/work-analytics/tickets/tickets-design-fixture.ts:24` uses the design's department names.

## 7. Not verified

- **Whether Insights and the Attendance Console are retired in production.** They are hidden and redirected only when the `analytics.hrManagement` switch is on (`frontend/components/hr-management/hr-nav.ts:80`). Its live value is data, not code. It is treated as retired here, as asked.
- **Whether the old `/analytics` page still works.** Its frontend still calls `/analytics/*`, but `AnalyticsModule` is imported nowhere, so nothing in this code serves those routes.
- **The three rendered Insights checks** (section 1).
- **Indirect test coverage.** Where an entry says "covered indirectly", the test renders a parent. It was not checked that the test opens the view containing the part.
