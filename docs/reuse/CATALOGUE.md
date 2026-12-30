# Reusable parts catalogue

Verified against staging `9113a5b9b` (2026-12-11). Tracker: `node scripts/reuse-catalogue.mjs`. Duplicates, copies and gaps: [DUPLICATES-AND-GAPS.md](DUPLICATES-AND-GAPS.md). Machine-readable: [catalogue.json](catalogue.json).

**Reuse levels.** IMPORT: import it. COPY: copy it, then record the copy in DUPLICATES-AND-GAPS.md. RETIRED: read and copy only, never import. DO NOT USE: use the part it names instead.

Counts are files outside tests that import the part (the highest count among an entry's exports). Paths are from the repository root; line numbers are the export line.

## Index by need

**Pick from a list, filter by date, search**

- [select](#select) — Dropdown that replaces the native select; SearchableSelect adds a search box. `IMPORT`, used by 81
- [multi-select](#multi-select) — Accessible multi-select list box with a search box. `IMPORT`, used by 3
- [created-range-filter](#created-range-filter) — Pop-up picker for one or more date ranges with presets, plus URL (de)serialisers. `IMPORT`, used by 2
- [use-debounce](#use-debounce) — Debounces a value; used behind search boxes. `IMPORT`, used by 12
- [hr-month-range](#hr-month-range) — Month-range quick picks (this month, last 3, this FY…) that respect the company FY start. `IMPORT`, used by 6
- [hr-date-picker](#hr-date-picker) — Month-range picker with presets used by every HR tab and the Tickets tab. `IMPORT`, used by 3

**Show a number (KPI cards and their mini visuals)**

- [tickets-hero](#tickets-hero) — Operations page hero: title, actions, filters slot and a row of clickable KPI count tiles. `IMPORT`, used by 7
- [kpi-capsule-unused](#kpi-capsule-unused) — Clickable KPI capsule with preview items (and KpiCapsuleStrip beside it). `DO NOT USE`, used by 1
- [kpi-card](#kpi-card) — HR-style KPI card (label, tip, value, mini-visual slot, sub line, warning flag), group header, animated count, section and empty block. `IMPORT`, used by 1
- [kpi-card-private-copies](#kpi-card-private-copies) — Private Card / Count / Group copies inside attendance-kpis.tsx (lines 13, 27, 32), assets-kpis.tsx (12, 26, 31) and people-kpis.tsx (16, 29). `DO NOT USE`
- [kpi-mini-visuals](#kpi-mini-visuals) — Mini visuals for KPI cards: Ring (line 40), Dots (49), mini Bars (53) and a split bar (91); a sparkline is Spark in work-analytics/tickets/tickets-kpis.tsx:21. `COPY`

**Draw a chart (bars, columns, tooltips, legends)**

- [hr-tooltip](#hr-tooltip) — Portal tooltip that follows the pointer and works on keyboard focus; TipBody/tipText render its content; Info is an "i" icon with a tip. `IMPORT`, used by 12
- [hr-chart-kit](#hr-chart-kit) — Chart card (title, info, right slot), colour legend, width-aware SVG wrapper and a screen-reader table behind a chart. `IMPORT`, used by 4
- [hr-bars-columns](#hr-bars-columns) — Stacked horizontal bars (totals, click) and column chart (stack option), with legend and card. `IMPORT`, used by 2
- [wp-ticket-charts](#wp-ticket-charts) — Column chart with a reference line and provisional bar (ColsT) and stacked horizontal bars with a right label (Hb). `COPY`

**Show a table or export CSV**

- [person-day-panel](#person-day-panel) — Drawer showing one person-day of attendance. `IMPORT`, used by 2
- [wp-tickets-people-table](#wp-tickets-people-table) — Person table with avatar initials, numeric columns, totals row and CSV button; attention tiles; reviews list. `COPY`, used by 1
- [crm-report-table](#crm-report-table) — Column-config table with a footer (totals) slot, and the only reusable offset pager. `IMPORT`, used by 3
- [safe-csv](#safe-csv) — CSV with protection against spreadsheet formula injection. `IMPORT`, used by 1

**Open a dialog or confirm**

- [modal-portal](#modal-portal) — Portal to document.body with nested scroll lock, plus the rules for closing a modal on backdrop or Escape and a focus trap. `IMPORT`, used by 3
- [modal-portal-intelligence-copy](#modal-portal-intelligence-copy) — Separate portal and scroll lock written for the home dashboard. `DO NOT USE`, used by 2
- [people-popup](#people-popup) — Standard Apex modal shell: title, icon, footer, dismiss policy, busy state. `IMPORT`, used by 14
- [confirm-dialog](#confirm-dialog) — In-app replacement for window.confirm that returns a promise. `IMPORT`, used by 13
- [crm-dialog](#crm-dialog) — CRM modal shell of kind info, form or confirm. `IMPORT`, used by 36
- [leave-record-dialog](#leave-record-dialog) — One person's leave record for a year: leave given, every cut with its rule, and HR's changes. `IMPORT`, used by 2

**Pills, avatars, loading, empty and error states**

- [ticket-pills](#ticket-pills) — Ticket status, priority and tag pills. `IMPORT`, used by 6
- [pill-role-badge](#pill-role-badge) — Tone pill, role badge, icon button and button class presets. `IMPORT`, used by 15
- [user-avatar](#user-avatar) — Avatar from photo, or initials on a colour background, in sm/md/lg. `IMPORT`, used by 3
- [skeletons](#skeletons) — Pulse placeholders for loading tables, stat cards, cards and ticket rows. `IMPORT`, used by 3
- [empty-state](#empty-state) — Icon, title, description and optional action for an empty list. `IMPORT`
- [crm-errors](#crm-errors) — Maps a CRM API error to a kind (forbidden, not found, stale, …) and a message. `IMPORT`, used by 54
- [crm-state-panels](#crm-state-panels) — Loading, error, forbidden and not-found panels. `IMPORT`, used by 22

**Page frame, navigation, breadcrumbs**

- [hr-shell](#hr-shell) — HR Management page frame: hero portal slot, tabs, breadcrumb, not-available state. `IMPORT`, used by 3
- [hr-nav](#hr-nav) — HR tab list, which tabs a user may open, and where retired pages redirect when the HR switch is on. `IMPORT`, used by 2
- [wp-shell](#wp-shell) — Work and Productivity and Team page frames, and the "being built" placeholder. `IMPORT`, used by 3

**Fetch data, auth and access on the frontend**

- [api-client](#api-client) — Signed-in axios client: view-scope header, sign-out on 401; the interceptor already returns response.data. `IMPORT`, used by 94
- [auth-store](#auth-store) — Persisted Zustand store for the signed-in user and token; strips unsafe user fields. `IMPORT`, used by 76
- [view-department-hooks](#view-department-hooks) — Reads the department chosen in the top bar so a page can narrow to it. `IMPORT`, used by 11
- [hr-access-hook](#hr-access-hook) — Reads the HR tab and view access for the signed-in user. `IMPORT`, used by 6
- [hr-api](#hr-api) — HR analytics endpoints and React Query keys. `IMPORT`, used by 3
- [wp-access-api](#wp-access-api) — Work analytics endpoints and React Query keys. `IMPORT`, used by 3

**Format dates, numbers, money and hours**

- [cn](#cn) — clsx plus tailwind-merge for Tailwind class strings. `IMPORT`, used by 23
- [date-utils](#date-utils) — en-IN "dd MMM yyyy" date and "5m ago" relative time. `IMPORT`, used by 7
- [company-date](#company-date) — Company-timezone (IST) now, day start and date formatting on the frontend. `IMPORT`, used by 7
- [hr-money-format](#hr-money-format) — Rupees with Indian grouping (₹12,34,567), lakh short form (₹1.25L), the "—" placeholder, a day formatter and the asset state pill. `IMPORT`, used by 6
- [hr-attendance-ui](#hr-attendance-ui) — HR attendance helpers: CSS-module class join, dates, "8h 05m" hours, initials, empty block, "nice" axis rounding, glossary tooltips. `IMPORT`, used by 12
- [wp-ticket-format](#wp-ticket-format) — Ticket tab formatters and query-string builder. `COPY`, used by 2
- [crm-format](#crm-format) — CRM formatters: ₹ with Indian grouping ("Hidden" for null), dates, initials. `IMPORT`, used by 12
- [day-amount](#day-amount) — A part of a day as text: 0.5 is "1/2", 8.666… is "8 2/3". `IMPORT`, used by 8

**Backend: who may see what (scope, roles, guards, Testing exclusion)**

- [testing-exclusion](#testing-exclusion) — Keeps the Testing department out of every analytics count. `IMPORT`, used by 1
- [view-scope](#view-scope) — Admin's chosen view department (null for the whole company) and a Prisma where for its people. `IMPORT`, used by 26
- [hierarchy-scope](#hierarchy-scope) — User ids a viewer may see through the reporting and department hierarchy. `IMPORT`, used by 8
- [hr-scope-service](#hr-scope-service) — COMPANY / TEAM / NONE scope for analytics, Testing excluded, as a Prisma user where. `IMPORT`, used by 6
- [hr-access-service](#hr-access-service) — Which HR tabs a user may open, from feature switches and scope. `IMPORT`, used by 5
- [access-policy](#access-policy) — Role checks, payroll and document permissions, and safe user masking. `IMPORT`, used by 39
- [jwt-auth-guard](#jwt-auth-guard) — Requires a valid JWT on a controller or route. `IMPORT`, used by 64
- [roles-guard](#roles-guard) — Checks @Roles metadata against the user role name. `IMPORT`, used by 17
- [current-user](#current-user) — Controller parameter decorator returning req.user. `IMPORT`, used by 75

**Backend: company time, dates and financial year**

- [tva-service](#tva-service) — The single source of company time: today, business date, day start/end, instant at a wall-clock time, financial year. `IMPORT`, used by 94
- [company-cron-timezone](#company-cron-timezone) — Timezone for @Cron jobs, from config with an Asia/Kolkata default. `IMPORT`, used by 18
- [company-date-service](#company-date-service) — Older day start helper. `DO NOT USE`, used by 1
- [employed-from](#employed-from) — The first day a person worked here, internship included. `IMPORT`, used by 9
- [timezone-util](#timezone-util) — Older static company-today / isLate helper. `DO NOT USE`, used by 2
- [period-helpers](#period-helpers) — Business-date maths on YYYY-MM-DD strings and week, month and financial-year periods. `IMPORT`, used by 15
- [analytics-period-dashboard-copy](#analytics-period-dashboard-copy) — Byte-identical copy of the retired analytics-period.ts, kept for the home dashboard. `DO NOT USE`, used by 2

**Backend: dashboard numbers and metric rules**

- [shared-definitions](#shared-definitions) — Metric rules shared by the dashboards: percent (null when the denominator is 0), long-running timers, tracked hours, group labels. `IMPORT`, used by 12
- [attendance-day](#attendance-day) — Classifies a stored attendance day (present, absent, leave, holiday…). `IMPORT`, used by 3
- [ticket-due](#ticket-due) — The one rule for late, stale, no due date, due this week and accepted tickets. `IMPORT`, used by 2
- [work-definitions](#work-definitions) — Work and Productivity metric rules: counted tickets, buckets, tracked seconds, rates, review flags. `IMPORT`, used by 1
- [attendance-rules](#attendance-rules) — The dated attendance and leave rules, and the leave balance worked out from the days (leave-ledger.service.ts). `IMPORT`, used by 8

**Backend: audit log, feature switches, notifications, files, email, database**

- [event-logger](#event-logger) — Writes the audit log (OperationalEvent rows) and reads timelines; never throws. `IMPORT`, used by 36
- [feature-switches](#feature-switches) — Feature switches stored in one setting row; every change is audited. `IMPORT`, used by 4
- [notification-events](#notification-events) — Sends a notification by popup, push or email according to preferences and quiet hours. `IMPORT`, used by 27
- [private-file-storage](#private-file-storage) — Base class for private, authenticated file uploads, with image/PDF magic-byte checks and safe stored names. `IMPORT`, used by 4
- [email-service](#email-service) — Transactional email. `IMPORT`, used by 11
- [prisma-service](#prisma-service) — Prisma client with system-account filtering, read retry on dropped connections and pool defaults. `IMPORT`, used by 187

**Tests, fixtures and checks**

- [select-test-helpers](#select-test-helpers) — Jest helpers that drive Select and SearchableSelect. `IMPORT`
- [wp-fixtures](#wp-fixtures) — Dev-only fixture page that renders a tab with design data inside the design frame, for pixel diffs. `IMPORT`, used by 1
- [test-env-guard](#test-env-guard) — Runs before every backend Jest run: refuses real provider variables, blanks .env values, blocks non-local network. `IMPORT`
- [db-guard](#db-guard) — Refuses any database except the local isolated integration database, then asks the server who it is. `IMPORT`
- [int-harness](#int-harness) — Real-database test harness: real Nest modules on real Prisma, with storage and mail faked; synthetic company seeders. `IMPORT`
- [backend-test-helpers](#backend-test-helpers) — Synthetic test users and bearer tokens for API tests (createTestApp lives in app.helper.ts:20). `IMPORT`
- [pixel-diff](#pixel-diff) — Screenshots a design HTML and a fixture page in headless Chrome at several widths and reports the % of pixels that differ. `IMPORT`
- [verify-scripts](#verify-scripts) — Pattern for a source-level guard: read files, apply rules, print failures, exit 1. `COPY`
- [architecture-check](#architecture-check) — Checks imports in apps/, platforms/, database/ and shared/ against architecture-boundaries.json. `IMPORT`

**Retired (read and copy only)**

- [insights-kpi-card](#insights-kpi-card) — Night Blue icon KPI tile (Insights). `RETIRED`, used by 1
- [insights-charts](#insights-charts) — recharts wrappers with tooltip styling and wrapped ticks (Insights). `RETIRED`, used by 9
- [insights-format](#insights-format) — Number, rupee, minutes and date formatters for Insights. `RETIRED`, used by 11
- [attendance-console-analytics-ui](#attendance-console-analytics-ui) — Old Attendance Console analytics kit: KPI tile, card, person row, bars, badge. `RETIRED`, used by 2
- [old-analytics-screen](#old-analytics-screen) — Client for the old /analytics page (recharts trend and category charts, productivity panel). `RETIRED`, used by 2
- [analytics-period-retired](#analytics-period-retired) — Range parsing for the old /analytics service. `RETIRED`, used by 1

### Which one to use (duplicate families)

| Family | Use | Not these |
|---|---|---|
| KPI cards | [kpi-card](#kpi-card) | [kpi-card-private-copies](#kpi-card-private-copies), [insights-kpi-card](#insights-kpi-card) (retired), [kpi-capsule-unused](#kpi-capsule-unused), attendance AnalyticsUi `Kpi` (retired). TicketsHero stays the KPI strip for operations list pages. |
| `addDays` (backend) | [period-helpers](#period-helpers) `addDays` | eight other copies, listed in DUPLICATES-AND-GAPS.md |
| Financial year (backend) | [tva-service](#tva-service) `financialYear` / `financialYearBounds`; [period-helpers](#period-helpers) `financialYearPeriod` for a reporting period | four other implementations, listed in DUPLICATES-AND-GAPS.md |
| `'Asia/Kolkata'` literals | [tva-service](#tva-service) for dates and times, [company-cron-timezone](#company-cron-timezone) for `@Cron`; [company-date](#company-date) on the frontend | writing the zone name in code |
| Testing-department exclusion | [testing-exclusion](#testing-exclusion) `notExcludedDepartmentWhere()` | rebuilding the clause by hand (tickets-analytics.service.ts:88) |

### Not yet catalogued

These areas have reused exports (imported by 2+ files) without a full entry. The tracker lists each one in catalogue.json under `notYetCatalogued` and reports any new one as NEW.

| Area | Exported parts | Reused (2+ importers) | Full entries | Not yet catalogued |
|---|---|---|---|---|
| Shared UI (shared/ui) | 71 | 27 | 14 | 6 |
| Shared utilities and auth (shared/) | 84 | 24 | 4 | 16 |
| frontend/components/ui | 2 | 1 | 0 | 1 |
| App shell (frontend/components/layout) | 20 | 2 | 1 | 0 |
| Feature components (frontend/components) | 942 | 269 | 25 | 209 |
| frontend/hooks | 6 | 2 | 0 | 2 |
| frontend/lib and store | 31 | 13 | 2 | 8 |
| frontend/app | 212 | 18 | 0 | 18 |
| Platform slices (platforms/) | 990 | 216 | 7 | 201 |
| Backend shared code (backend/src/common, backend/src/shared) | 142 | 39 | 15 | 22 |
| Backend modules (backend/src/modules) | 2056 | 585 | 11 | 567 |
| Backend test tooling | 74 | 0 | 4 | 0 |
| Scripts | 4 | 0 | 3 | 0 |

## Entries by area

### Shared UI (shared/ui)

<a id="select"></a>
#### select: Select, SearchableSelect

- **What:** Dropdown that replaces the native select; SearchableSelect adds a search box.
- **Where:** `shared/ui/frontend/components/searchable-select.tsx:229`; exports `Select`, `SearchableSelect`
- **How to use:** `import { Select, SearchableSelect } from '@apex/shared-ui'` then `<Select value={v} onChange={(e) => setV(e.target.value)}><option value="a">A</option></Select>`. Props: value, onChange (event-like), searchable, align, searchPlaceholder, aria-*.
- **Used by:** 80 files, e.g. `frontend/app/(dashboard)/(operations)/tickets/[id]/asset-ticket-panel.tsx`, `frontend/app/(dashboard)/(operations)/tickets/[id]/page.tsx`, `frontend/app/(dashboard)/(operations)/tickets/new/page.tsx`
- **Reuse level:** IMPORT
- **Tests:** `frontend/components/workday/__tests__/note-tickets.test.tsx`, `platforms/business/sales-crm/leads/frontend/screens/__tests__/SalesCrmLeads.test.tsx`, `platforms/business/sales-crm/leads/frontend/components/__tests__/LeadFilters.test.tsx`, … and 3 more
- **Limits and duplicates:** The canonical select; native <select> was replaced everywhere. Test helpers: entry select-test-helpers.

<a id="multi-select"></a>
#### multi-select: MultiSelect

- **What:** Accessible multi-select list box with a search box.
- **Where:** `shared/ui/frontend/components/multi-select.tsx:36`; exports `MultiSelect`
- **How to use:** `<MultiSelect options={[{value,label}]} value={ids} onChange={setIds} placeholder="All" />`.
- **Used by:** 3 files, e.g. `frontend/app/(dashboard)/(operations)/tickets/new/page.tsx`, `frontend/components/workday/NoteTickets.tsx`, `platforms/operations/tickets/lifecycle/frontend/components/quick-ticket-tags.tsx`
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/quick-ticket-tags-ui.spec.ts`
- **Limits and duplicates:** Duplicate: Sales CRM MultiSelect (platforms/business/sales-crm/shared/frontend/components/MultiSelect.tsx:22) adds an "All" summary label; use it only inside the CRM.

<a id="created-range-filter"></a>
#### created-range-filter: CreatedRangeFilter, parseDateRanges, serializeDateRanges

- **What:** Pop-up picker for one or more date ranges with presets, plus URL (de)serialisers.
- **Where:** `shared/ui/frontend/components/date-ranges-picker.tsx:98`; exports `CreatedRangeFilter`, `parseDateRanges`, `serializeDateRanges`
- **How to use:** `<CreatedRangeFilter ranges={r} onApply={setR} label="Created" presets={...} />`; keep state in the URL with serializeDateRanges / parseDateRanges.
- **Used by:** 2 files, e.g. `frontend/app/(dashboard)/(operations)/tickets/page.tsx`, `platforms/system/audit/frontend/screens/ActivityLogScreen.tsx`
- **Reuse level:** IMPORT
- **Tests:** No direct tests; covered indirectly by scripts/architecture/validate-boundaries.test.mjs
- **Limits and duplicates:** Day ranges, not month ranges. Dashboards use the HR month-range DatePicker (entry hr-date-picker) instead. Four other date pickers exist in the Sales CRM dashboard.

<a id="modal-portal"></a>
#### modal-portal: ModalPortal, useModalDismissPolicy, useModalFocusTrap, canDismissModal

- **What:** Portal to document.body with nested scroll lock, plus the rules for closing a modal on backdrop or Escape and a focus trap.
- **Where:** `shared/ui/frontend/components/modal-policy.ts:14`; exports `ModalPortal`, `useModalDismissPolicy`, `useModalFocusTrap`, `canDismissModal`
- **How to use:** `import { ModalPortal } from '@apex/shared-ui'`; wrap any fixed overlay. `useModalDismissPolicy({ policy: 'data-entry', busy, onClose })` (policies: informational, data-entry, confirmation, blocking).
- **Used by:** 3 files, e.g. `frontend/components/ui/ModalPortal.tsx`, `platforms/operations/projects/project-management/frontend/screens/project-ui.tsx`, `shared/ui/frontend/components/people-ui.tsx`
- **Reuse level:** IMPORT
- **Tests:** No direct tests; covered indirectly by frontend/components/workday/__tests__/meeting-chooser.test.tsx
- **Limits and duplicates:** Preferred portal. frontend/components/ui/ModalPortal.tsx:27 is a thin wrapper over this one (same behaviour; existing imports may stay, new code imports from @apex/shared-ui); the intelligence copy is a real duplicate (entry modal-portal-intelligence-copy).

<a id="people-popup"></a>
#### people-popup: PeoplePopup

- **What:** Standard Apex modal shell: title, icon, footer, dismiss policy, busy state.
- **Where:** `shared/ui/frontend/components/people-ui.tsx:77`; exports `PeoplePopup`
- **How to use:** `<PeoplePopup title="Edit" onClose={close} footer={<button…/>} dismissPolicy="data-entry">…</PeoplePopup>`.
- **Used by:** 14 files, e.g. `frontend/components/transitions/ExitPanel.tsx`, `frontend/components/transitions/TransferHistory.tsx`, `frontend/components/transitions/TransferImpactModal.tsx`
- **Reuse level:** IMPORT
- **Tests:** No direct tests; covered indirectly by frontend/components/workday/__tests__/note-tickets.test.tsx, frontend/components/workday/__tests__/meeting-notes-panel.test.tsx
- **Limits and duplicates:** Overlaps CrmDialog (CRM only), the HR assets Dialog and AttendanceDialog. Use PeoplePopup outside the CRM.

<a id="confirm-dialog"></a>
#### confirm-dialog: useConfirmDialog

- **What:** In-app replacement for window.confirm that returns a promise.
- **Where:** `shared/ui/frontend/components/ticket-ui.tsx:106`; exports `useConfirmDialog`
- **How to use:** `const { confirm, dialog } = useConfirmDialog(); if (await confirm({ title, message, confirmLabel, tone: 'danger' })) …; return <>{dialog}…</>`.
- **Used by:** 13 files, e.g. `frontend/app/(dashboard)/(operations)/assets/page.tsx`, `frontend/app/(dashboard)/(operations)/assets/waiting-form-dialog.tsx`, `frontend/app/(dashboard)/(operations)/tickets/[id]/page.tsx`
- **Reuse level:** IMPORT
- **Tests:** No direct tests; covered indirectly by frontend/app/(dashboard)/(operations)/assets/__tests__/asset-form-statuses.test.tsx, frontend/app/(dashboard)/(operations)/tickets/[id]/__tests__/asset-ticket-panel-kinds.test.ts
- **Limits and duplicates:** Duplicate: CRM ConfirmModal (platforms/business/sales-crm/shared/frontend/components/ConfirmModal.tsx:24) for CRM screens.

<a id="tickets-hero"></a>
#### tickets-hero: TicketsHero, TICKET_STATUS_TONE

- **What:** Operations page hero: title, actions, filters slot and a row of clickable KPI count tiles.
- **Where:** `shared/ui/frontend/components/ticket-ui.tsx:211`; exports `TicketsHero`, `TICKET_STATUS_TONE`
- **How to use:** `<TicketsHero title="Tickets" actions={…} filters={…} kpis={[{ key: 'OPEN', count: 12, active, onClick }]} kpiLabel="Tickets by stage" kpiColumns={6} />`; tile colours come from `tones` (default TICKET_STATUS_TONE).
- **Used by:** 7 files, e.g. `frontend/app/(dashboard)/(operations)/assets/page.tsx`, `frontend/app/(dashboard)/(operations)/tickets/page.tsx`, `platforms/core/organization/departments/frontend/screens/DepartmentsScreen.tsx`
- **Reuse level:** IMPORT
- **Tests:** No direct tests; covered indirectly by scripts/architecture/validate-boundaries.test.mjs
- **Limits and duplicates:** For operations list pages (tickets, assets). Analytics pages use the HR-style KPI card (entry kpi-card).

<a id="ticket-pills"></a>
#### ticket-pills: TicketStatus, TicketPriority, TicketTag, TicketStatusBadge

- **What:** Ticket status, priority and tag pills.
- **Where:** `shared/ui/frontend/components/ticket-ui.tsx:45`; exports `TicketStatus`, `TicketPriority`, `TicketTag`, `TicketStatusBadge`
- **How to use:** `<TicketStatus status={t.status} blocked={t.blocked} />`, `<TicketPriority priority={t.priority} />`.
- **Used by:** 6 files, e.g. `frontend/app/(dashboard)/(operations)/tickets/[id]/asset-ticket-panel.tsx`, `frontend/app/(dashboard)/(operations)/tickets/[id]/page.tsx`, `frontend/app/(dashboard)/(operations)/tickets/new/page.tsx`
- **Reuse level:** IMPORT
- **Tests:** No direct tests; covered indirectly by scripts/architecture/validate-boundaries.test.mjs, frontend/app/(dashboard)/(operations)/tickets/[id]/__tests__/asset-ticket-panel-kinds.test.ts
- **Limits and duplicates:** Replaces StatusBadge / PriorityBadge (shared/ui/frontend/components/status-badge.tsx), which have no importers.

<a id="pill-role-badge"></a>
#### pill-role-badge: Pill, RoleBadge, IconAction, peopleBtn

- **What:** Tone pill, role badge, icon button and button class presets.
- **Where:** `shared/ui/frontend/components/people-ui.tsx:49`; exports `Pill`, `RoleBadge`, `IconAction`, `peopleBtn`
- **How to use:** `<Pill tone="green">Active</Pill>`, `<RoleBadge role={u.role} isHR={u.isHR} />`, `className={peopleBtn.primary}` (also outline, danger, small).
- **Used by:** 15 files, e.g. `frontend/components/transitions/ExitPanel.tsx`, `frontend/components/transitions/TransferHistory.tsx`, `frontend/components/transitions/TransferImpactModal.tsx`
- **Reuse level:** IMPORT
- **Tests:** No direct tests; covered indirectly by scripts/architecture/validate-boundaries.test.mjs, platforms/core/users/profiles/frontend/__tests__/employment-end-dates.test.tsx
- **Limits and duplicates:** Feature copies: assets StatePill (hr-management/assets/assets-ui.tsx:90), attendance AnalyticsUi StatusBadge (retired).

<a id="user-avatar"></a>
#### user-avatar: UserAvatar, avatarBackground

- **What:** Avatar from photo, or initials on a colour background, in sm/md/lg.
- **Where:** `shared/ui/frontend/components/user-avatar.tsx:21`; exports `UserAvatar`, `avatarBackground`
- **How to use:** `<UserAvatar name={u.name} avatar={u.avatarColor} photoUrl={u.photoUrl} size="sm" />`.
- **Used by:** 3 files, e.g. `frontend/components/layout/sidebar.tsx`, `frontend/components/settings/OrganizationHierarchySection.tsx`, `frontend/components/settings/SettingsCenter.tsx`
- **Reuse level:** IMPORT
- **Tests:** `frontend/components/layout/__tests__/sidebar-render.test.tsx`
- **Limits and duplicates:** About 15 files compute initials themselves (for example hr-management/attendance/attendance-ui.tsx:61). Use getInitials (shared/utilities/text.ts:5) when only the letters are needed.

<a id="skeletons"></a>
#### skeletons: Skeleton, TableRowSkeletons, SkeletonStatCards, CardSkeleton, SkeletonTicketRows

- **What:** Pulse placeholders for loading tables, stat cards, cards and ticket rows.
- **Where:** `shared/ui/frontend/components/skeleton.tsx:5`; exports `Skeleton`, `TableRowSkeletons`, `SkeletonStatCards`, `CardSkeleton`, `SkeletonTicketRows`
- **How to use:** `{isLoading ? <TableRowSkeletons count={8} cols={5} /> : rows}`.
- **Used by:** 3 files, e.g. `platforms/core/users/profiles/frontend/screens/ProfileScreen.tsx`, `platforms/intelligence/analytics/overview/frontend/components/productivity-panel.tsx`, `platforms/intelligence/analytics/overview/frontend/screens/AnalyticsScreen.tsx`
- **Reuse level:** IMPORT
- **Tests:** `scripts/architecture/validate-boundaries.test.mjs`
- **Limits and duplicates:** Feature copies: CRM LoadingSkeleton (entry crm-state-panels), attendance AnalyticsUi Skeleton (retired).

<a id="empty-state"></a>
#### empty-state: EmptyState

- **What:** Icon, title, description and optional action for an empty list.
- **Where:** `shared/ui/frontend/components/empty-state.tsx:9`; exports `EmptyState`
- **How to use:** `<EmptyState icon="📭" title="No tickets" description="…" actionLabel="New" onAction={…} />`.
- **Used by:** 0 files
- **Reuse level:** IMPORT
- **Tests:** `scripts/architecture/validate-boundaries.test.mjs`
- **Limits and duplicates:** Little used. HR pages use their own small Empty (hr-management/attendance/attendance-ui.tsx:71); there is no shared error state outside the CRM (see DUPLICATES-AND-GAPS.md).

<a id="kpi-capsule-unused"></a>
#### kpi-capsule-unused: KpiCapsule

- **What:** Clickable KPI capsule with preview items (and KpiCapsuleStrip beside it).
- **Where:** `shared/ui/frontend/components/KpiCapsule.tsx:17`; exports `KpiCapsule`
- **How to use:** Do not import. Use entry kpi-card for analytics pages or TicketsHero for operations pages.
- **Used by:** 1 file, e.g. `shared/ui/frontend/components/KpiCapsuleStrip.tsx`
- **Reuse level:** DO NOT USE — use [kpi-card](#kpi-card) instead
- **Tests:** No tests
- **Limits and duplicates:** Exported from the shared-ui barrel but imported by nothing except its own strip; no tests.

<a id="select-test-helpers"></a>
#### select-test-helpers: getSelect, chooseOption, optionLabels

- **What:** Jest helpers that drive Select and SearchableSelect.
- **Where:** `shared/ui/frontend/testing/select-helpers.ts:20`; exports `getSelect`, `chooseOption`, `optionLabels`
- **How to use:** `import { chooseOption } from '@apex/shared-ui/testing/select-helpers'; await chooseOption('Department', 'Sales')`.
- **Used by:** 0 files (plus 7 test files)
- **Reuse level:** IMPORT
- **Tests:** `frontend/components/hr-management/__tests__/my-assets.test.tsx`, `frontend/components/hr-management/__tests__/assets-bulk-add.test.tsx`, `frontend/components/hr-management/__tests__/assets-statuses.test.tsx`, … and 28 more
- **Limits and duplicates:** Duplicate: platforms/business/sales-crm/leads/frontend/__tests__/select-helpers.ts adds multi-select helpers.

### Shared utilities and auth (shared/)

<a id="cn"></a>
#### cn: cn

- **What:** clsx plus tailwind-merge for Tailwind class strings.
- **Where:** `shared/utilities/class-names.ts:10`; exports `cn`
- **How to use:** `cn('px-2', active && 'bg-accent', className)`.
- **Used by:** 23 files, e.g. `frontend/app/(dashboard)/(operations)/team/page.tsx`, `frontend/app/(dashboard)/(operations)/tickets/[id]/page.tsx`, `frontend/app/(dashboard)/(operations)/tickets/[id]/ticket-detail-ui.tsx`
- **Reuse level:** IMPORT
- **Tests:** `scripts/architecture/validate-boundaries.test.mjs`
- **Limits and duplicates:** HR CSS-module pages use their own cx/tx joiners (no tailwind-merge needed there); see DUPLICATES-AND-GAPS.md.

<a id="use-debounce"></a>
#### use-debounce: useDebounce

- **What:** Debounces a value; used behind search boxes.
- **Where:** `shared/utilities/use-debounce.ts:3`; exports `useDebounce`
- **How to use:** `const q = useDebounce(search, 300)`.
- **Used by:** 12 files, e.g. `frontend/app/(dashboard)/(operations)/tickets/page.tsx`, `platforms/business/sales-crm/clients/frontend/components/ClientRequirementsTab.tsx`, `platforms/business/sales-crm/clients/frontend/screens/ClientList.tsx`
- **Reuse level:** IMPORT
- **Tests:** `platforms/business/sales-crm/deals/frontend/__tests__/DealsPage.test.tsx`, `platforms/business/sales-crm/clients/frontend/__tests__/ClientList.test.tsx`, `platforms/business/sales-crm/requirements/frontend/__tests__/Queues.test.tsx`, … and 13 more
- **Limits and duplicates:** There is no shared search-box or reset-button component; search inputs are written inline.

<a id="date-utils"></a>
#### date-utils: formatDate, formatRelativeTime

- **What:** en-IN "dd MMM yyyy" date and "5m ago" relative time.
- **Where:** `shared/utilities/date.ts:8`; exports `formatDate`, `formatRelativeTime`
- **How to use:** `formatDate(iso)`, `formatRelativeTime(createdAt)`.
- **Used by:** 7 files, e.g. `frontend/app/(dashboard)/(operations)/tickets/[id]/page.tsx`, `frontend/app/(workspaces)/hrms/page.tsx`, `frontend/components/layout/topbar.tsx`
- **Reuse level:** IMPORT
- **Tests:** `frontend/__tests__/notification-bell.test.tsx`, `scripts/architecture/validate-boundaries.test.mjs`, `frontend/__tests__/notification-bell-status.test.tsx`, … and 2 more
- **Limits and duplicates:** Not company-timezone aware; for IST day boundaries use entry company-date. Several feature copies exist (see DUPLICATES-AND-GAPS.md).

<a id="api-client"></a>
#### api-client: api, unwrap, shouldRetryTransientQuery, transientQueryRetryDelay

- **What:** Signed-in axios client: view-scope header, sign-out on 401; the interceptor already returns response.data.
- **Where:** `shared/auth/frontend/authenticated-api-client.ts:52`; exports `api`, `unwrap`, `shouldRetryTransientQuery`, `transientQueryRetryDelay`
- **How to use:** `import { api, unwrap as r } from '@apex/shared-auth'; const rows = await r<Row[]>(api.get('/hr-analytics/people'))`.
- **Used by:** 94 files, e.g. `frontend/app/(dashboard)/(operations)/asset-forms/[id]/asset-picker.tsx`, `frontend/app/(dashboard)/(operations)/asset-forms/[id]/page.tsx`, `frontend/app/(dashboard)/(operations)/asset-forms/page.tsx`
- **Reuse level:** IMPORT
- **Tests:** `frontend/__tests__/notification-bell.test.tsx`, `frontend/__tests__/topbar-shared-bell.test.tsx`, `backend/test/unit/sales-crm-access-store.spec.ts`, … and 42 more
- **Limits and duplicates:** Never read .data again (scripts/frontend/verify-api-response-contract.mjs checks this).

<a id="day-amount"></a>
#### day-amount: dayAmount

- **What:** A part of a day as text: 0.5 is "1/2", 8.666… is "8 2/3".
- **Where:** `shared/utilities/day-amount.ts:5`; exports `dayAmount`
- **How to use:** `import { dayAmount } from '@apex/shared-utilities'`, then `dayAmount(balance.balance)`.
- **Used by:** 8 files, e.g. `frontend/components/attendance-v2/AttendanceSideBoxes.tsx`, `frontend/components/attendance-v2/home/HomeCalendarPanel.tsx`, `frontend/components/attendance/AttendanceDayDetail.tsx`
- **Reuse level:** IMPORT
- **Tests:** frontend/components/attendance/__tests__/day-amount.test.ts
- **Limits and duplicates:** For leave and salary-cut amounts. The backend writes the same text from exact units with unitsText() (entry attendance-rules).

### App shell (frontend/components/layout)

<a id="view-department-hooks"></a>
#### view-department-hooks: useActiveViewDepartmentName, useActiveViewDepartment

- **What:** Reads the department chosen in the top bar so a page can narrow to it.
- **Where:** `frontend/components/layout/DefaultDepartment.tsx:103`; exports `useActiveViewDepartmentName`, `useActiveViewDepartment`
- **How to use:** `const dept = useActiveViewDepartment()`.
- **Used by:** 11 files, e.g. `frontend/app/(dashboard)/(operations)/tickets/page.tsx`, `frontend/components/insights/assets/assets-dashboard-screen.tsx`, `frontend/components/insights/attendance/attendance-dashboard-screen.tsx`
- **Reuse level:** IMPORT
- **Tests:** No tests
- **Limits and duplicates:** Backend side: entry view-scope.

### Feature components (frontend/components)

<a id="hr-tooltip"></a>
#### hr-tooltip: useTip, TipProvider, TipBody, tipText, Info

- **What:** Portal tooltip that follows the pointer and works on keyboard focus; TipBody/tipText render its content; Info is an "i" icon with a tip.
- **Where:** `frontend/components/hr-management/people/people-ui.tsx:51`; exports `useTip`, `TipProvider`, `TipBody`, `tipText`, `Info`
- **How to use:** Wrap the tab in `<TipProvider>`; on any SVG mark `<rect {...useTip(<TipBody label="Mar" rows={[[12, 'Joined', '#2f6']]} />)} />`.
- **Used by:** 12 files, e.g. `frontend/components/hr-management/assets/assets-analytics.tsx`, `frontend/components/hr-management/assets/assets-kpis.tsx`, `frontend/components/hr-management/assets/assets-ui.tsx`
- **Reuse level:** IMPORT
- **Tests:** No direct tests; covered indirectly by frontend/components/hr-management/__tests__/assets-kpis.test.tsx, frontend/components/hr-management/__tests__/people-kpis.test.tsx
- **Limits and duplicates:** The only shared tooltip. Lives in a feature folder.

<a id="hr-chart-kit"></a>
#### hr-chart-kit: ChartCard, Legend, Chart, HiddenTable

- **What:** Chart card (title, info, right slot), colour legend, width-aware SVG wrapper and a screen-reader table behind a chart.
- **Where:** `frontend/components/hr-management/people/people-charts.tsx:36`; exports `ChartCard`, `Legend`, `Chart`, `HiddenTable`
- **How to use:** `<ChartCard title="Joined and left" info="…"><Chart label="…">{(W) => <svg width={W}>…</svg>}</Chart><Legend items={[['Joined', c1]]} /></ChartCard>`.
- **Used by:** 4 files, e.g. `frontend/components/hr-management/assets/assets-analytics.tsx`, `frontend/components/hr-management/assets/assets-ui.tsx`, `frontend/components/hr-management/attendance/attendance-charts.tsx`
- **Reuse level:** IMPORT
- **Tests:** No direct tests; covered indirectly by frontend/components/work-analytics/__tests__/tickets-query.test.ts, frontend/components/hr-management/__tests__/assets-next30.test.tsx
- **Limits and duplicates:** Seven legend copies and five chart-card copies exist; these are the preferred live ones.

<a id="hr-bars-columns"></a>
#### hr-bars-columns: HBars, Cols, Lg, Card

- **What:** Stacked horizontal bars (totals, click) and column chart (stack option), with legend and card.
- **Where:** `frontend/components/hr-management/assets/assets-ui.tsx:179`; exports `HBars`, `Cols`, `Lg`, `Card`
- **How to use:** `<HBars label="By department" rows={rows} colors={c} names={n} fmt={inr} onPick={open} />`, `<Cols label="By month" cols={months} series={[a, b]} colors={c} names={n} stack />`.
- **Used by:** 2 files, e.g. `frontend/components/hr-management/assets/assets-analytics.tsx`, `frontend/components/hr-management/assets/assets-health.tsx`
- **Reuse level:** IMPORT
- **Tests:** No direct tests; covered indirectly by frontend/components/hr-management/__tests__/assets-next30.test.tsx, frontend/components/hr-management/__tests__/assets-health-cards.test.tsx
- **Limits and duplicates:** Preferred bar and column charts. Work and Productivity copied them as Hb / ColsT (entry wp-ticket-charts).

<a id="hr-money-format"></a>
#### hr-money-format: inr, inrShort, DASH, day, StatePill

- **What:** Rupees with Indian grouping (₹12,34,567), lakh short form (₹1.25L), the "—" placeholder, a day formatter and the asset state pill.
- **Where:** `frontend/components/hr-management/assets/assets-ui.tsx:29`; exports `inr`, `inrShort`, `DASH`, `day`, `StatePill`
- **How to use:** `inr(125000) // ₹1,25,000`, `inrShort(125000) // ₹1.25L`.
- **Used by:** 6 files, e.g. `frontend/components/hr-management/assets/assets-analytics.tsx`, `frontend/components/hr-management/assets/assets-dialogs.tsx`, `frontend/components/hr-management/assets/assets-health.tsx`
- **Reuse level:** IMPORT
- **Tests:** No direct tests; covered indirectly by frontend/components/hr-management/__tests__/assets-kpis.test.tsx, frontend/components/hr-management/__tests__/assets-views.test.tsx
- **Limits and duplicates:** The only lakh formatter. 18 files call toLocaleString("en-IN") or Intl.NumberFormat("en-IN") inline instead (see DUPLICATES-AND-GAPS.md).

<a id="hr-attendance-ui"></a>
#### hr-attendance-ui: cx, fullDate, dayMonth, hm, initials, Empty, nice, useTermProps

- **What:** HR attendance helpers: CSS-module class join, dates, "8h 05m" hours, initials, empty block, "nice" axis rounding, glossary tooltips.
- **Where:** `frontend/components/hr-management/attendance/attendance-ui.tsx:15`; exports `cx`, `fullDate`, `dayMonth`, `hm`, `initials`, `Empty`, `nice`, `useTermProps`
- **How to use:** `hm(485) // "8h 05m"`, `nice(max)` for an axis top, `<Empty>No data</Empty>`.
- **Used by:** 12 files, e.g. `frontend/components/hr-management/attendance/attendance-charts.tsx`, `frontend/components/hr-management/attendance/attendance-daily.tsx`, `frontend/components/hr-management/attendance/attendance-import-dialog.tsx`
- **Reuse level:** IMPORT
- **Tests:** `frontend/components/hr-management/__tests__/attendance-hm.test.ts`
- **Limits and duplicates:** cx duplicates cn without tailwind-merge (fine for CSS modules). hm is one of six hours formatters; it is the tested one (__tests__/attendance-hm.test.ts).

<a id="hr-month-range"></a>
#### hr-month-range: quickRange, pickOf, rangeLabel, addMonths, fyStartOf, monthLabel, dayMonth, QUICK_PICKS

- **What:** Month-range quick picks (this month, last 3, this FY…) that respect the company FY start.
- **Where:** `frontend/components/hr-management/people/people-range.ts:28`; exports `quickRange`, `pickOf`, `rangeLabel`, `addMonths`, `fyStartOf`, `monthLabel`, `dayMonth`, `QUICK_PICKS`
- **How to use:** `quickRange('thisFy', thisMonth, fyStartMonth)`, `rangeLabel(from, to)`.
- **Used by:** 6 files, e.g. `frontend/components/hr-management/assets/assets-analytics.tsx`, `frontend/components/hr-management/attendance/attendance-charts.tsx`, `frontend/components/hr-management/people/people-charts.tsx` (plus 1 test file)
- **Reuse level:** IMPORT
- **Tests:** `frontend/components/hr-management/__tests__/people-range.test.ts`
- **Limits and duplicates:** Most reused date-range logic in HR; Work and Productivity copied monthLabel and addMonths (see DUPLICATES-AND-GAPS.md).

<a id="hr-date-picker"></a>
#### hr-date-picker: DatePicker

- **What:** Month-range picker with presets used by every HR tab and the Tickets tab.
- **Where:** `frontend/components/hr-management/people/people-tab.tsx:41`; exports `DatePicker`
- **How to use:** `<DatePicker data={data.range} value={range} preset={preset} onApply={setRange} maxMonths={24} />`.
- **Used by:** 3 files, e.g. `frontend/components/hr-management/assets/assets-tab.tsx`, `frontend/components/hr-management/attendance/attendance-tab.tsx`, `frontend/components/work-analytics/tickets/tickets-tab.tsx` (plus 1 test file)
- **Reuse level:** IMPORT
- **Tests:** `frontend/components/hr-management/__tests__/attendance-views.test.tsx`
- **Limits and duplicates:** Lives inside a tab file; importing it pulls the People tab module.

<a id="hr-shell"></a>
#### hr-shell: HrShellView, HrHero, HrNotAvailable

- **What:** HR Management page frame: hero portal slot, tabs, breadcrumb, not-available state.
- **Where:** `frontend/components/hr-management/hr-shell.tsx:61`; exports `HrShellView`, `HrHero`, `HrNotAvailable`
- **How to use:** `<HrShellView tabs={allowedTabs(access)} current={tabForPath(pathname)}><PeopleTab /></HrShellView>`; a tab renders its filters into `<HrHero>`.
- **Used by:** 3 files, e.g. `frontend/app/dev/hr-assets-fixture/assets-fixture-page.tsx`, `frontend/app/dev/hr-attendance-fixture/attendance-fixture-page.tsx`, `frontend/app/dev/hr-people-fixture/people-fixture-page.tsx`
- **Reuse level:** IMPORT
- **Tests:** `frontend/components/hr-management/__tests__/assets-filters-url.test.tsx`, `frontend/components/hr-management/__tests__/assets-hero-every-filter.test.tsx`
- **Limits and duplicates:** Work and Productivity copied it as WorkShellView (entry wp-shell).

<a id="hr-nav"></a>
#### hr-nav: HR_TABS, allowedTabs, retiredRedirectTarget, retiringInventory, HR_BASE

- **What:** HR tab list, which tabs a user may open, and where retired pages redirect when the HR switch is on.
- **Where:** `frontend/components/hr-management/hr-nav.ts:19`; exports `HR_TABS`, `allowedTabs`, `retiredRedirectTarget`, `retiringInventory`, `HR_BASE`
- **How to use:** `allowedTabs(access)`, `retiredRedirectTarget(pathname, search, access)` (null when no redirect).
- **Used by:** 2 files, e.g. `frontend/components/hr-management/hr-shell.tsx`, `frontend/components/hr-management/reviews-hand-off.ts`
- **Reuse level:** IMPORT
- **Tests:** `frontend/components/hr-management/__tests__/hr-nav.test.ts`, `frontend/components/hr-management/__tests__/hr-retire.test.ts`, `frontend/components/work-analytics/__tests__/work-nav.test.ts`
- **Limits and duplicates:** RETIRED_HREFS (line 80) is the list of pages hidden when analytics.hrManagement is on.

<a id="hr-access-hook"></a>
#### hr-access-hook: useHrAccess

- **What:** Reads the HR tab and view access for the signed-in user.
- **Where:** `frontend/components/hr-management/use-hr-access.ts:14`; exports `useHrAccess`
- **How to use:** `const { data: access } = useHrAccess()` (a React Query result).
- **Used by:** 6 files, e.g. `frontend/app/(dashboard)/(operations)/asset-forms/page.tsx`, `frontend/app/(dashboard)/my-assets/page.tsx`, `frontend/components/hr-management/hr-shell.tsx`
- **Reuse level:** IMPORT
- **Tests:** `frontend/components/layout/__tests__/sidebar-render.test.tsx`
- **Limits and duplicates:** Backend side: entry hr-access-service.

<a id="hr-api"></a>
#### hr-api: hrApi, hrKeys

- **What:** HR analytics endpoints and React Query keys.
- **Where:** `frontend/components/hr-management/hr-api.ts:45`; exports `hrApi`, `hrKeys`
- **How to use:** `useQuery({ queryKey: hrKeys.tab('people'), queryFn: () => hrApi.getTab('people') })`.
- **Used by:** 3 files, e.g. `frontend/components/hr-management/FeatureSwitchesSettings.tsx`, `frontend/components/hr-management/hr-tab-placeholder.tsx`, `frontend/components/hr-management/use-hr-access.ts`
- **Reuse level:** IMPORT
- **Tests:** No direct tests; covered indirectly by frontend/components/layout/__tests__/sidebar-render.test.tsx, frontend/components/hr-management/__tests__/my-assets-waiting-count.test.tsx
- **Limits and duplicates:** None found.

<a id="person-day-panel"></a>
#### person-day-panel: PersonDayPanel

- **What:** Drawer showing one person-day of attendance.
- **Where:** `frontend/components/attendance/analytics/PersonDayPanel.tsx:55`; exports `PersonDayPanel`
- **How to use:** `<PersonDayPanel person={{ id, name, department, employeeId }} date="2026-12-01" isHr onClose={close} onOpenReviews={open} />`. Pass `loadDay={attendanceApi.personDay}` to show the punch photos in the HR Daily register's scope.
- **Used by:** 2 files, e.g. `frontend/components/attendance/analytics/DailyAnalytics.tsx`, `frontend/components/hr-management/attendance/attendance-tab.tsx`
- **Reuse level:** IMPORT
- **Tests:** `frontend/components/hr-management/__tests__/day-evidence.test.tsx`
- **Limits and duplicates:** Sits in the retired attendance/analytics folder but is used by the live HR attendance tab. Keep it when that folder is removed.

<a id="kpi-card"></a>
#### kpi-card: KpiCard, KpiGroup, Count, Sec, Empty

- **What:** HR-style KPI card (label, tip, value, mini-visual slot, sub line, warning flag), group header, animated count, section and empty block.
- **Where:** `frontend/components/work-analytics/tickets/tickets-ui.tsx:39`; exports `KpiCard`, `KpiGroup`, `Count`, `Sec`, `Empty`
- **How to use:** `<KpiGroup title="Open work" d={0}><KpiCard label="Open" tip="…" value={<Count value={n} format={IN} />} viz={<svg …/>} sub="vs last month" bad={n > 0} /></KpiGroup>`; `d` staggers the entry animation.
- **Used by:** 1 file, e.g. `frontend/components/work-analytics/tickets/tickets-kpis.tsx`
- **Reuse level:** IMPORT
- **Tests:** No direct tests; covered indirectly by frontend/components/work-analytics/__tests__/tickets-page.test.tsx
- **Limits and duplicates:** The one to use for KPI cards. HR attendance, assets and people keep private copies (entry kpi-card-private-copies).

<a id="kpi-card-private-copies"></a>
#### kpi-card-private-copies: attendance-kpis.tsx

- **What:** Private Card / Count / Group copies inside attendance-kpis.tsx (lines 13, 27, 32), assets-kpis.tsx (12, 26, 31) and people-kpis.tsx (16, 29).
- **Where:** `frontend/components/hr-management/attendance/attendance-kpis.tsx:13`
- **How to use:** Do not copy these again. Use KpiCard / KpiGroup / Count (entry kpi-card).
- **Used by:** 0 files
- **Reuse level:** DO NOT USE — use [kpi-card](#kpi-card) instead
- **Tests:** `frontend/components/hr-management/__tests__/attendance-views.test.tsx`
- **Limits and duplicates:** Not exported, so they cannot be imported; they are identical to entry kpi-card.

<a id="kpi-mini-visuals"></a>
#### kpi-mini-visuals: assets-kpis.tsx

- **What:** Mini visuals for KPI cards: Ring (line 40), Dots (49), mini Bars (53) and a split bar (91); a sparkline is Spark in work-analytics/tickets/tickets-kpis.tsx:21.
- **Where:** `frontend/components/hr-management/assets/assets-kpis.tsx:40`
- **How to use:** Copy the function into your KPI file and record the copy in DUPLICATES-AND-GAPS.md. Pass its output as KpiCard `viz`.
- **Used by:** 0 files
- **Reuse level:** COPY
- **Tests:** `frontend/components/hr-management/__tests__/assets-kpis.test.tsx`, `frontend/components/hr-management/__tests__/assets-statuses.test.tsx`
- **Limits and duplicates:** All private. Inline copies also sit in attendance-kpis.tsx (ring :95, sparkline :135) and tickets-kpis.tsx (bars :61, split bar :80).

<a id="wp-shell"></a>
#### wp-shell: WpShell, TeamShell, BeingBuilt, WorkShellView, WpHero

- **What:** Work and Productivity and Team page frames, and the "being built" placeholder.
- **Where:** `frontend/components/work-analytics/work-shell.tsx:61`; exports `WpShell`, `TeamShell`, `BeingBuilt`, `WorkShellView`, `WpHero`
- **How to use:** `<WpShell><TicketsTab /></WpShell>`; `<BeingBuilt tab="workday" view="overview" />` for an unbuilt tab.
- **Used by:** 3 files, e.g. `frontend/app/(dashboard)/analytics/team/page.tsx`, `frontend/app/(dashboard)/analytics/work/productivity/page.tsx`, `frontend/app/(dashboard)/analytics/work/workday/page.tsx`
- **Reuse level:** IMPORT
- **Tests:** No direct tests; covered indirectly by frontend/__tests__/sales-crm-layout-session.test.tsx, frontend/__tests__/sales-crm-workspace-bell.test.tsx
- **Limits and duplicates:** WorkShellView / WpHero are copies of HrShellView / HrHero (recorded in DUPLICATES-AND-GAPS.md).

<a id="wp-access-api"></a>
#### wp-access-api: workApi, workKeys

- **What:** Work analytics endpoints and React Query keys.
- **Where:** `frontend/components/work-analytics/work-api.ts:38`; exports `workApi`, `workKeys`
- **How to use:** `useQuery({ queryKey: [...workKeys.wpView('tickets', view)], queryFn: () => workApi.getTicketsView(view, query) })`.
- **Used by:** 3 files, e.g. `frontend/components/work-analytics/tickets/tickets-tab.tsx`, `frontend/components/work-analytics/use-work-access.ts`, `frontend/components/work-analytics/work-shell.tsx`
- **Reuse level:** IMPORT
- **Tests:** No tests
- **Limits and duplicates:** Access hook: useWorkAccess in work-analytics/use-work-access.ts.

<a id="wp-ticket-charts"></a>
#### wp-ticket-charts: ColsT, Hb

- **What:** Column chart with a reference line and provisional bar (ColsT) and stacked horizontal bars with a right label (Hb).
- **Where:** `frontend/components/work-analytics/tickets/tickets-charts.tsx:37`; exports `ColsT`, `Hb`
- **How to use:** Use HBars / Cols (entry hr-bars-columns) first. Copy ColsT only if you need the reference line or provisional bar, and record the copy.
- **Used by:** 0 files
- **Reuse level:** COPY
- **Tests:** No direct tests; TicketsTab renders it and frontend/components/work-analytics/__tests__/tickets-page.test.tsx renders TicketsTab through FixturePage. Not verified that the test opens this view.
- **Limits and duplicates:** Copies of assets-ui Cols / HBars; not imported outside their own file.

<a id="wp-tickets-people-table"></a>
#### wp-tickets-people-table: TicketsPeople, TicketsAttention, TicketsReviews

- **What:** Person table with avatar initials, numeric columns, totals row and CSV button; attention tiles; reviews list.
- **Where:** `frontend/components/work-analytics/tickets/tickets-views.tsx:132`; exports `TicketsPeople`, `TicketsAttention`, `TicketsReviews`
- **How to use:** Copy the table layout (totals row `tot`, CSV button with busy and error state) for a new person table and record the copy.
- **Used by:** 1 file, e.g. `frontend/components/work-analytics/tickets/tickets-tab.tsx`
- **Reuse level:** COPY
- **Tests:** No direct tests; TicketsTab renders it and frontend/components/work-analytics/__tests__/tickets-page.test.tsx renders TicketsTab through FixturePage. Not verified that the test opens this view.
- **Limits and duplicates:** There is no shared sortable or paged table (see DUPLICATES-AND-GAPS.md). The CSV download (busy and error state) is the `useCsvDownload` hook in `frontend/components/work-analytics/use-csv-download.ts`, used by Tickets, Workday and Productivity.

<a id="wp-ticket-format"></a>
#### wp-ticket-format: axisMonth, ticketsParams, dash, STATUS_LABEL

- **What:** Ticket tab formatters and query-string builder.
- **Where:** `frontend/components/work-analytics/tickets/tickets-query.ts:47`; exports `axisMonth`, `ticketsParams`, `dash`, `STATUS_LABEL`
- **How to use:** Prefer people-range / attendance-ui helpers; copy only what is ticket-specific.
- **Used by:** 2 files, e.g. `frontend/components/work-analytics/tickets/tickets-kpis.tsx`, `frontend/components/work-analytics/tickets/tickets-views.tsx` (plus 1 test file)
- **Reuse level:** COPY
- **Tests:** `frontend/components/work-analytics/__tests__/tickets-query.test.ts`
- **Limits and duplicates:** pct here takes 0–100 while people-format pct takes 0–1. DASH, IN, longMonth and dayMonth are copies (see DUPLICATES-AND-GAPS.md).

<a id="wp-fixtures"></a>
#### wp-fixtures: FixturePage, FIXTURES

- **What:** Dev-only fixture page that renders a tab with design data inside the design frame, for pixel diffs.
- **Where:** `frontend/components/work-analytics/fixtures.tsx:31`; exports `FixturePage`, `FIXTURES`
- **How to use:** Add your tab to FIXTURES with `fixture={MY_DESIGN_FIXTURE}`; open /dev/wp-fixture/<tab>; compare with entry pixel-diff.
- **Used by:** 1 file, e.g. `frontend/app/dev/wp-fixture/[tab]/page.tsx` (plus 1 test file)
- **Reuse level:** IMPORT
- **Tests:** `frontend/components/work-analytics/__tests__/tickets-page.test.tsx`
- **Limits and duplicates:** The FRAME CSS string is repeated in four fixture pages under frontend/app/dev/. Routes 404 in production.

<a id="insights-kpi-card"></a>
#### insights-kpi-card: KpiCard

- **What:** Night Blue icon KPI tile (Insights).
- **Where:** `frontend/components/insights/kpi-card.tsx:32`; exports `KpiCard`
- **How to use:** Read and copy only. New pages use entry kpi-card.
- **Used by:** 1 file, e.g. `frontend/components/insights/dashboard-layout.tsx`
- **Reuse level:** RETIRED — use [kpi-card](#kpi-card) instead
- **Tests:** No tests
- **Limits and duplicates:** Insights pages are hidden and redirected when analytics.hrManagement is on (hr-nav.ts:80); the code is still mounted.

<a id="insights-charts"></a>
#### insights-charts: ColumnChart, DonutChart, LineChart, HorizontalBarChart, ScatterChart

- **What:** recharts wrappers with tooltip styling and wrapped ticks (Insights).
- **Where:** `frontend/components/insights/charts.tsx:214`; exports `ColumnChart`, `DonutChart`, `LineChart`, `HorizontalBarChart`, `ScatterChart`
- **How to use:** Read and copy only. Live pages draw SVG (entries hr-chart-kit, hr-bars-columns).
- **Used by:** 9 files, e.g. `frontend/components/insights/assets/assets-dashboard-screen.tsx`, `frontend/components/insights/attendance/attendance-dashboard-screen.tsx`, `frontend/components/insights/data-health/data-health-dashboard-screen.tsx`
- **Reuse level:** RETIRED — use [hr-bars-columns](#hr-bars-columns) instead
- **Tests:** No tests
- **Limits and duplicates:** The only recharts layer; recharts is used only by retired areas.

<a id="insights-format"></a>
#### insights-format: formatNumber, formatRupees, formatMinutes, formatDate, formatMonthShort

- **What:** Number, rupee, minutes and date formatters for Insights.
- **Where:** `frontend/components/insights/format.ts:25`; exports `formatNumber`, `formatRupees`, `formatMinutes`, `formatDate`, `formatMonthShort`
- **How to use:** Read and copy only. Use hr-money-format, hr-attendance-ui, company-date.
- **Used by:** 11 files, e.g. `frontend/components/insights/assets/assets-dashboard-screen.tsx`, `frontend/components/insights/attendance/attendance-dashboard-screen.tsx`, `frontend/components/insights/charts.tsx`
- **Reuse level:** RETIRED — use [hr-money-format](#hr-money-format) instead
- **Tests:** `platforms/business/sales-crm/shared/frontend/lib/__tests__/crm-format.test.ts`
- **Limits and duplicates:** Most complete en-IN formatter set, but only Insights imports it.

<a id="attendance-console-analytics-ui"></a>
#### attendance-console-analytics-ui: Kpi, Card, Person, HBars, StatusBadge

- **What:** Old Attendance Console analytics kit: KPI tile, card, person row, bars, badge.
- **Where:** `frontend/components/attendance/analytics/AnalyticsUi.tsx:9`; exports `Kpi`, `Card`, `Person`, `HBars`, `StatusBadge`
- **How to use:** Read and copy only. Use entries kpi-card, hr-chart-kit, user-avatar.
- **Used by:** 2 files, e.g. `frontend/components/attendance/analytics/DailyAnalytics.tsx`, `frontend/components/attendance/analytics/PeriodAnalytics.tsx`
- **Reuse level:** RETIRED — use [kpi-card](#kpi-card) instead
- **Tests:** No tests
- **Limits and duplicates:** Attendance Console (/attendance/admin) is hidden when analytics.hrManagement is on. PersonDayPanel in the same folder is live.

<a id="leave-record-dialog"></a>
#### leave-record-dialog: LeaveRecordDialog

- **What:** One person's leave record for a year: leave given, every cut with its rule, and HR's changes.
- **Where:** `frontend/components/hr-management/attendance/leave-record.tsx:19`; exports `LeaveRecordDialog`
- **How to use:** `<LeaveRecordDialog userId={id} name={name} year={2026} canAdjust={isAdmin} onClose={close} />`.
- **Used by:** 2 files, e.g. `frontend/components/attendance-v2/AttendanceSideBoxes.tsx`, `frontend/components/hr-management/attendance/leave-balances.tsx`
- **Reuse level:** IMPORT
- **Tests:** Backend figures: backend/test/integration-pg/a2-attendance-leave-rules.int-spec.ts
- **Limits and duplicates:** The server allows the person themselves, HR and admins; only admins can change leave.

### frontend/lib and store

<a id="auth-store"></a>
#### auth-store: useAuthStore

- **What:** Persisted Zustand store for the signed-in user and token; strips unsafe user fields.
- **Where:** `frontend/store/auth.store.ts:53`; exports `useAuthStore`
- **How to use:** `const user = useAuthStore((s) => s.user)`; import from '@apex/core-identity' (a pure re-export).
- **Used by:** 76 files, e.g. `frontend/app/(auth)/change-password/page.tsx`, `frontend/app/(auth)/login/page.tsx`, `frontend/app/(auth)/welcome/page.tsx` (plus 11 test files)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/sales-crm-access-store.spec.ts`, `scripts/architecture/validate-boundaries.test.mjs`, `frontend/components/layout/__tests__/sidebar-render.test.tsx`
- **Limits and duplicates:** The CRM wraps it in useAuth (platforms/business/sales-crm/shared/frontend/api/auth-adapter.ts:67).

<a id="company-date"></a>
#### company-date: getCompanyNow, getCompanyTodayStart, formatCompanyDate, getCompanyStartOfDay

- **What:** Company-timezone (IST) now, day start and date formatting on the frontend.
- **Where:** `frontend/lib/company-date.ts:12`; exports `getCompanyNow`, `getCompanyTodayStart`, `formatCompanyDate`, `getCompanyStartOfDay`
- **How to use:** `formatCompanyDate(new Date(iso), 'dd MMM')` (default format yyyy-MM-dd), `getCompanyTodayStart()`.
- **Used by:** 7 files, e.g. `frontend/app/(dashboard)/(operations)/asset-forms/[id]/page.tsx`, `frontend/app/(dashboard)/(operations)/assets/asset-form-shared.tsx`, `frontend/components/attendance-v2/home/HomeCalendarPanel.tsx`
- **Reuse level:** IMPORT
- **Tests:** `scripts/architecture/validate-boundaries.test.mjs`
- **Limits and duplicates:** Frontend counterpart of TVAService. Copies: insights/format.ts:16 companyToday (retired), assets-ui.tsx:41 todayIso (manual +5:30), CRM crm-format localToday.

### Platform slices (platforms/)

<a id="modal-portal-intelligence-copy"></a>
#### modal-portal-intelligence-copy: ModalPortal

- **What:** Separate portal and scroll lock written for the home dashboard.
- **Where:** `platforms/intelligence/dashboard/overview/frontend/components/ModalPortal.tsx:6`; exports `ModalPortal`
- **How to use:** Do not import. Use ModalPortal from @apex/shared-ui (entry modal-portal).
- **Used by:** 2 files, e.g. `platforms/intelligence/dashboard/overview/frontend/screens/PersonalHighlightsSection.tsx`, `platforms/intelligence/dashboard/overview/frontend/screens/QuickAccessTopbar.tsx`
- **Reuse level:** DO NOT USE — use [modal-portal](#modal-portal) instead
- **Tests:** `frontend/components/workday/__tests__/meeting-chooser.test.tsx`
- **Limits and duplicates:** Does not count nested modals, so closing an inner modal can unlock scrolling behind an outer one.

<a id="crm-errors"></a>
#### crm-errors: classifyCrmError, crmErrorMessage

- **What:** Maps a CRM API error to a kind (forbidden, not found, stale, …) and a message.
- **Where:** `platforms/business/sales-crm/shared/frontend/lib/crm-errors.ts:89`; exports `classifyCrmError`, `crmErrorMessage`
- **How to use:** `const e = classifyCrmError(err); if (e.kind === 'forbidden') return <ForbiddenPanel />; toast.error(e.message)`.
- **Used by:** 54 files, e.g. `platforms/business/sales-crm/clients/frontend/components/ClientActivityDialog.tsx`, `platforms/business/sales-crm/clients/frontend/components/ClientEditDialog.tsx`, `platforms/business/sales-crm/clients/frontend/components/ClientFollowupCompleteDialog.tsx` (plus 2 test files)
- **Reuse level:** IMPORT
- **Tests:** `platforms/business/sales-crm/shared/frontend/lib/__tests__/crm-errors.test.ts`, `platforms/business/sales-crm/shared/frontend/api/__tests__/communications-api.test.ts`
- **Limits and duplicates:** CRM only.

<a id="crm-dialog"></a>
#### crm-dialog: CrmDialog

- **What:** CRM modal shell of kind info, form or confirm.
- **Where:** `platforms/business/sales-crm/shared/frontend/components/CrmDialog.tsx:42`; exports `CrmDialog`
- **How to use:** `<CrmDialog id="edit-lead" title="Edit lead" kind="form" onClose={close} busy={saving}>…</CrmDialog>`.
- **Used by:** 36 files, e.g. `platforms/business/sales-crm/clients/frontend/components/ClientActivityDialog.tsx`, `platforms/business/sales-crm/clients/frontend/components/ClientEditDialog.tsx`, `platforms/business/sales-crm/clients/frontend/components/ClientFollowupCompleteDialog.tsx` (plus 1 test file)
- **Reuse level:** IMPORT
- **Tests:** `platforms/business/sales-crm/shared/frontend/components/__tests__/CrmDialog.test.tsx`
- **Limits and duplicates:** CRM only; outside the CRM use PeoplePopup.

<a id="crm-state-panels"></a>
#### crm-state-panels: LoadingSkeleton, ErrorPanel, ForbiddenPanel, NotFoundPanel

- **What:** Loading, error, forbidden and not-found panels.
- **Where:** `platforms/business/sales-crm/shared/frontend/components/StatePanels.tsx:23`; exports `LoadingSkeleton`, `ErrorPanel`, `ForbiddenPanel`, `NotFoundPanel`
- **How to use:** `if (error) return <ErrorPanel message={…} onRetry={refetch} />`.
- **Used by:** 22 files, e.g. `platforms/business/sales-crm/clients/frontend/screens/ClientDetail.tsx`, `platforms/business/sales-crm/clients/frontend/screens/ClientList.tsx`, `platforms/business/sales-crm/dashboard/frontend/components/AnalyticsCatalogue.tsx`
- **Reuse level:** IMPORT
- **Tests:** No direct tests; covered indirectly by platforms/business/sales-crm/clients/frontend/__tests__/ClientList.test.tsx, platforms/business/sales-crm/clients/frontend/__tests__/ClientDetail.test.tsx
- **Limits and duplicates:** The only shared error-state component; it lives in the CRM. See the gap in DUPLICATES-AND-GAPS.md.

<a id="crm-format"></a>
#### crm-format: formatMoney, formatDate, formatDateTime, initialsOf

- **What:** CRM formatters: ₹ with Indian grouping ("Hidden" for null), dates, initials.
- **Where:** `platforms/business/sales-crm/shared/frontend/lib/crm-format.ts:52`; exports `formatMoney`, `formatDate`, `formatDateTime`, `initialsOf`
- **How to use:** `formatMoney(lead.value)`.
- **Used by:** 12 files, e.g. `platforms/business/sales-crm/clients/frontend/components/ClientRequirementsTab.tsx`, `platforms/business/sales-crm/clients/frontend/screens/ClientDetail.tsx`, `platforms/business/sales-crm/clients/frontend/screens/ClientList.tsx` (plus 1 test file)
- **Reuse level:** IMPORT
- **Tests:** `platforms/business/sales-crm/shared/frontend/lib/__tests__/crm-format.test.ts`
- **Limits and duplicates:** CRM only. Duplicates shared formatDate and getInitials.

<a id="crm-report-table"></a>
#### crm-report-table: ReportTable, Pager

- **What:** Column-config table with a footer (totals) slot, and the only reusable offset pager.
- **Where:** `platforms/business/sales-crm/dashboard/frontend/components/lead-reports/ReportTable.tsx:15`; exports `ReportTable`, `Pager`
- **How to use:** `<ReportTable caption="…" columns={cols} rows={rows} rowKey={(r) => r.id} footer={totals} />`, `<Pager total={n} offset={o} pageSize={50} onOffset={setO} label="Leads" />`.
- **Used by:** 3 files, e.g. `platforms/business/sales-crm/dashboard/frontend/components/lead-reports/DuplicateGroupDialog.tsx`, `platforms/business/sales-crm/dashboard/frontend/components/lead-reports/LeadReportPage.tsx`, `platforms/business/sales-crm/dashboard/frontend/components/lead-reports/RecordsDialog.tsx`
- **Reuse level:** IMPORT
- **Tests:** No tests
- **Limits and duplicates:** No sorting. Inline prev/next copies exist in TeamRecordsDialog.tsx:62 and ReportPage.tsx:169.

<a id="old-analytics-screen"></a>
#### old-analytics-screen: analyticsApi

- **What:** Client for the old /analytics page (recharts trend and category charts, productivity panel).
- **Where:** `platforms/intelligence/analytics/overview/frontend/api/analytics-api.ts:27`; exports `analyticsApi`
- **How to use:** Read and copy only.
- **Used by:** 2 files, e.g. `platforms/intelligence/analytics/overview/frontend/components/productivity-panel.tsx`, `platforms/intelligence/analytics/overview/frontend/screens/AnalyticsScreen.tsx`
- **Reuse level:** RETIRED — nothing replaces it
- **Tests:** No tests
- **Limits and duplicates:** Its backend module is not mounted (backend/src/modules/platform/analytics/analytics.module.ts is imported nowhere), so these calls have no server.

### Backend shared code (backend/src/common, backend/src/shared)

<a id="tva-service"></a>
#### tva-service: TVAService

- **What:** The single source of company time: today, business date, day start/end, instant at a wall-clock time, financial year.
- **Where:** `backend/src/common/services/tva.service.ts:42`; exports `TVAService`
- **How to use:** Inject `TVAService`; `tva.companyToday()`, `tva.companyDayStart(date?)`, `tva.companyInstantAt('2026-12-01', '09:30')`, `tva.financialYear(date?)`, `tva.financialYearBounds()`.
- **Used by:** 94 files, e.g. `backend/scripts/bootstrap-staging-attendance-e2e.ts`, `backend/scripts/sales-crm-access-profile-reconcile.ts`, `backend/scripts/sales-crm-membership-reconcile.ts` (plus 95 test files)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/comp-off.spec.ts`, `backend/test/unit/analytics.spec.ts`, `backend/test/unit/leave.rules.spec.ts`, … and 92 more
- **Limits and duplicates:** The one to use for time and financial year. Older helpers: entries company-date-service, timezone-util.

<a id="company-cron-timezone"></a>
#### company-cron-timezone: COMPANY_CRON_TIMEZONE

- **What:** Timezone for @Cron jobs, from config with an Asia/Kolkata default.
- **Where:** `backend/src/common/constants/company-time.constants.ts:19`; exports `COMPANY_CRON_TIMEZONE`
- **How to use:** `@Cron('0 9 * * *', { timeZone: COMPANY_CRON_TIMEZONE })`.
- **Used by:** 18 files, e.g. `backend/src/common/services/hierarchy-approval.service.ts`, `backend/src/common/services/ticket-access.service.ts`, `backend/src/modules/business/sales-crm/access/sales-crm-access-reconciler.service.ts` (plus 1 test file)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/attendance-scheduler-shadow.spec.ts`
- **Limits and duplicates:** The one to use instead of writing 'Asia/Kolkata' in a @Cron. 13 backend files outside the time helpers still write the zone name (list in DUPLICATES-AND-GAPS.md).

<a id="company-date-service"></a>
#### company-date-service: CompanyDateService

- **What:** Older day start helper.
- **Where:** `backend/src/common/services/company-date.service.ts:7`; exports `CompanyDateService`
- **How to use:** Do not inject. Use TVAService.companyDayStart / companyDayEnd.
- **Used by:** 1 file, e.g. `backend/src/common/common.module.ts` (plus 6 test files)
- **Reuse level:** DO NOT USE — use [tva-service](#tva-service) instead
- **Tests:** `backend/test/unit/analytics.spec.ts`, `backend/test/unit/p1.leave-balance.spec.ts`, `backend/test/unit/scheduler.service.spec.ts`, … and 3 more
- **Limits and duplicates:** Provided in common.module.ts but injected nowhere.

<a id="employed-from"></a>
#### employed-from: employedFrom

- **What:** The first day a person worked here: the internship start if they were an intern first, else the joining date.
- **Where:** `backend/src/common/utils/employed-from.ts:6`; exports `employedFrom`
- **How to use:** `const start = employedFrom(user)`; select both `joiningDate` and `internshipStartedOn`.
- **Used by:** 9 files, e.g. `backend/src/modules/platform/attendance/timeline/employee-timeline.service.ts`, `backend/src/modules/platform/attendance/import/attendance-import.service.ts`, `backend/src/modules/platform/attendance/console/export/monthly-attendance-report.service.ts`
- **Reuse level:** IMPORT
- **Tests:** backend/test/unit/employed-from.spec.ts
- **Limits and duplicates:** `joiningDate` alone is the day they became an employee: use it only for the leave of an employee and to show it.

<a id="timezone-util"></a>
#### timezone-util: TimezoneUtil

- **What:** Older static company-today / isLate helper.
- **Where:** `backend/src/common/utils/timezone.util.ts:5`; exports `TimezoneUtil`
- **How to use:** Do not use in new code. Use TVAService.
- **Used by:** 2 files, e.g. `backend/src/modules/platform/scheduler/scheduler.service.ts`, `backend/src/modules/platform/workday/workday.service.ts` (plus 1 test file)
- **Reuse level:** DO NOT USE — use [tva-service](#tva-service) instead
- **Tests:** `backend/test/unit/tva-attendance-authority.spec.ts`
- **Limits and duplicates:** Still used by workday.service.ts and scheduler.service.ts.

<a id="testing-exclusion"></a>
#### testing-exclusion: EXCLUDED_DEPARTMENT_NAMES, notExcludedDepartmentWhere

- **What:** Keeps the Testing department out of every analytics count.
- **Where:** `backend/src/common/analytics/excluded-departments.ts:9`; exports `EXCLUDED_DEPARTMENT_NAMES`, `notExcludedDepartmentWhere`
- **How to use:** `prisma.user.findMany({ where: { AND: [scopeWhere, notExcludedDepartmentWhere()] } })`.
- **Used by:** 1 file, e.g. `backend/src/modules/platform/work-analytics/tickets/tickets-analytics.service.ts` (plus 2 test files)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/safe-csv.spec.ts`
- **Limits and duplicates:** The one to use. tickets-analytics.service.ts:88 rebuilds the same clause for tickets by hand.

<a id="view-scope"></a>
#### view-scope: viewDepartmentOf, viewDepartmentPeopleWhere, isAdminRole

- **What:** Admin's chosen view department (null for the whole company) and a Prisma where for its people.
- **Where:** `backend/src/common/services/view-scope.ts:27`; exports `viewDepartmentOf`, `viewDepartmentPeopleWhere`, `isAdminRole`
- **How to use:** `const dept = viewDepartmentOf(req.user); if (dept) where.AND.push(viewDepartmentPeopleWhere(dept, user.id))`.
- **Used by:** 26 files, e.g. `backend/src/common/services/access-policy.service.ts`, `backend/src/common/services/leave-access.service.ts`, `backend/src/common/services/operational-hierarchy-scope.service.ts` (plus 1 test file)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/view-scope.spec.ts`, `backend/test/unit/insights-attendance-dashboard.spec.ts`
- **Limits and duplicates:** Admins only. isAdminRole duplicates AccessPolicyService.isAdmin.

<a id="hierarchy-scope"></a>
#### hierarchy-scope: OperationalHierarchyScopeService

- **What:** User ids a viewer may see through the reporting and department hierarchy.
- **Where:** `backend/src/common/services/operational-hierarchy-scope.service.ts:37`; exports `OperationalHierarchyScopeService`
- **How to use:** `await scope.visibleUserIds(viewer, { includeSelf: true, departmentId })`.
- **Used by:** 8 files, e.g. `backend/src/common/common.module.ts`, `backend/src/modules/platform/dashboard/team-insights.service.ts`, `backend/src/modules/platform/hr-analytics/attendance/hr-attendance.service.ts` (plus 26 test files)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/insights-scope.spec.ts`, `backend/test/unit/view-scope.global-filter.spec.ts`, `backend/test/unit/insights-tickets-dashboard.spec.ts`, … and 23 more
- **Limits and duplicates:** HrScopeService builds on it; eight access/scope implementations exist (see DUPLICATES-AND-GAPS.md).

<a id="access-policy"></a>
#### access-policy: AccessPolicyService

- **What:** Role checks, payroll and document permissions, and safe user masking.
- **Where:** `backend/src/common/services/access-policy.service.ts:36`; exports `AccessPolicyService`
- **How to use:** `policy.assertAllowed(policy.isAdmin(user), 'Only admins can do this')`, `await policy.canViewUser(user, target)`, `policy.safeUser(row)`.
- **Used by:** 39 files, e.g. `backend/scripts/sales-crm-reactivate-runner.ts`, `backend/src/common/common.module.ts`, `backend/src/common/services/leave-access.service.ts` (plus 70 test files)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/analytics.spec.ts`, `backend/test/unit/view-scope.spec.ts`, `backend/test/unit/leave.rules.spec.ts`, … and 64 more
- **Limits and duplicates:** Area-specific policies exist for sales, leave, tickets, insights, HR and work.

<a id="jwt-auth-guard"></a>
#### jwt-auth-guard: JwtAuthGuard

- **What:** Requires a valid JWT on a controller or route.
- **Where:** `backend/src/shared/guards/jwt-auth.guard.ts:5`; exports `JwtAuthGuard`
- **How to use:** `@UseGuards(JwtAuthGuard, RolesGuard)` on the controller.
- **Used by:** 64 files, e.g. `backend/src/modules/ai/ai.controller.ts`, `backend/src/modules/business/sales-crm/access/sales-crm-access.controller.ts`, `backend/src/modules/business/sales-crm/access/sales-crm-access.guard.ts` (plus 27 test files)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/feature-flags.spec.ts`, `backend/test/unit/hr-assets-statuses.spec.ts`, `backend/test/unit/sales-crm-wp09-api.spec.ts`, … and 24 more
- **Limits and duplicates:** Applied per controller, not globally.

<a id="roles-guard"></a>
#### roles-guard: RolesGuard

- **What:** Checks @Roles metadata against the user role name.
- **Where:** `backend/src/shared/guards/roles.guard.ts:6`; exports `RolesGuard`
- **How to use:** `@Roles(ROLES.ADMIN, ROLES.HR)` with `@UseGuards(JwtAuthGuard, RolesGuard)`.
- **Used by:** 17 files, e.g. `backend/src/modules/ai/ai.controller.ts`, `backend/src/modules/core/auth/auth.controller.ts`, `backend/src/modules/core/departments/departments.controller.ts` (plus 3 test files)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/roles.guard.spec.ts`, `backend/test/unit/feature-flags.spec.ts`, `backend/test/unit/assets-hr-actions.spec.ts`
- **Limits and duplicates:** Exact name match, no hierarchy; no @Roles means allowed. There is no page-permission registry (see gaps).

<a id="current-user"></a>
#### current-user: CurrentUser

- **What:** Controller parameter decorator returning req.user.
- **Where:** `backend/src/shared/decorators/current-user.decorator.ts:3`; exports `CurrentUser`
- **How to use:** `list(@CurrentUser() user) {…}`.
- **Used by:** 75 files, e.g. `backend/src/modules/business/sales-crm/access/sales-crm-access.controller.ts`, `backend/src/modules/business/sales-crm/audit/audit.controller.ts`, `backend/src/modules/business/sales-crm/clients/clients.controller.ts`
- **Reuse level:** IMPORT
- **Tests:** No direct tests; covered indirectly by backend/test/unit/sales-crm-wp19-api.spec.ts, backend/test/unit/sales-crm-access-guard.spec.ts
- **Limits and duplicates:** Untyped; the UserPayload interface (shared/interfaces/user-payload.interface.ts) is unused.

<a id="event-logger"></a>
#### event-logger: EventLoggerService, OperationalAction

- **What:** Writes the audit log (OperationalEvent rows) and reads timelines; never throws.
- **Where:** `backend/src/common/services/event-logger.service.ts:129`; exports `EventLoggerService`, `OperationalAction`
- **How to use:** `await events.log({ actorId, entityType: 'Ticket', entityId, action: OperationalAction.X, fromState, toState, metadata })`.
- **Used by:** 36 files, e.g. `backend/scripts/sales-crm-reactivate-runner.ts`, `backend/src/common/common.module.ts`, `backend/src/modules/business/sales-crm/access/sales-crm-department-access.service.ts` (plus 22 test files)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/auth.otp.spec.ts`, `backend/test/unit/leave.rules.spec.ts`, `backend/test/unit/users.profile.spec.ts`, … and 21 more
- **Limits and duplicates:** Write failures are only logged to the console. The CRM has its own audit module.

<a id="safe-csv"></a>
#### safe-csv: toCsv, safeCsvCell

- **What:** CSV with protection against spreadsheet formula injection.
- **Where:** `backend/src/common/analytics/safe-csv.ts:16`; exports `toCsv`, `safeCsvCell`
- **How to use:** `res.send(toCsv(['Name', 'Hours'], rows))`.
- **Used by:** 1 file, e.g. `backend/src/modules/platform/work-analytics/work-analytics.service.ts` (plus 1 test file)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/safe-csv.spec.ts`
- **Limits and duplicates:** Only Work and Productivity uses it; at least four other csvCell copies exist (see DUPLICATES-AND-GAPS.md).

<a id="private-file-storage"></a>
#### private-file-storage: PrivateFileStorage, sniffImageOrPdf, safeStoredFileName

- **What:** Base class for private, authenticated file uploads, with image/PDF magic-byte checks and safe stored names.
- **Where:** `backend/src/shared/storage/private-file.storage.ts:35`; exports `PrivateFileStorage`, `sniffImageOrPdf`, `safeStoredFileName`
- **How to use:** `class MyStorage extends PrivateFileStorage { constructor(config: ConfigService) { super(config, { folder: 'my-files', unconfiguredMessage: '…' }); } }`, then `upload(userId, buffer, mime)`, `read(key)`, `remove(key)`.
- **Used by:** 4 files, e.g. `backend/src/modules/operations/assets/asset-form-files.service.ts`, `backend/src/modules/operations/assets/asset-forms.service.ts`, `backend/src/modules/operations/assets/asset-request-photos.service.ts` (plus 1 test file)
- **Reuse level:** IMPORT
- **Tests:** `backend/src/shared/storage/private-file.storage.spec.ts`
- **Limits and duplicates:** Overlaps UploadsService (modules/platform/uploads/uploads.service.ts:11), which serves tickets and the CRM.

<a id="prisma-service"></a>
#### prisma-service: PrismaService

- **What:** Prisma client with system-account filtering, read retry on dropped connections and pool defaults.
- **Where:** `backend/src/prisma/prisma.service.ts:102`; exports `PrismaService`
- **How to use:** Inject `PrismaService`.
- **Used by:** 187 files, e.g. `backend/scripts/attendance/phase3-attendance-reconcile.ts`, `backend/scripts/attendance/phase3-correction-reconcile.ts`, `backend/scripts/audit-workday-sessions.ts` (plus 87 test files)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/auth.otp.spec.ts`, `backend/test/unit/analytics.spec.ts`, `backend/test/unit/leave.rules.spec.ts`, … and 84 more
- **Limits and duplicates:** System accounts are filtered from findMany only, not findUnique / findFirst.

### Backend modules (backend/src/modules)

<a id="period-helpers"></a>
#### period-helpers: addDays, businessDateOf, assertBusinessDate, monthPeriod, financialYearPeriod, reportingWeek, daysBetween

- **What:** Business-date maths on YYYY-MM-DD strings and week, month and financial-year periods.
- **Where:** `backend/src/modules/platform/insights/insights-period.ts:17`; exports `addDays`, `businessDateOf`, `assertBusinessDate`, `monthPeriod`, `financialYearPeriod`, `reportingWeek`, `daysBetween`
- **How to use:** `financialYearPeriod(tva, fy?)`, `monthPeriod(tva, '2026-11')`, `addDays('2026-12-01', 7)`.
- **Used by:** 15 files, e.g. `backend/src/modules/platform/hr-analytics/attendance/hr-attendance.compute.ts`, `backend/src/modules/platform/hr-analytics/attendance/hr-attendance.service.ts`, `backend/src/modules/platform/hr-analytics/people/hr-people.compute.ts` (plus 1 test file)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/insights-period.spec.ts`
- **Limits and duplicates:** The one to use for addDays and FY periods. It sits in the Insights module but HR Management and Work and Productivity depend on it, so it is live code.

<a id="analytics-period-retired"></a>
#### analytics-period-retired: resolveRange, periodStart, secondsByDay

- **What:** Range parsing for the old /analytics service.
- **Where:** `backend/src/modules/platform/analytics/analytics-period.ts:38`; exports `resolveRange`, `periodStart`, `secondsByDay`
- **How to use:** Read and copy only. Use period-helpers.
- **Used by:** 1 file, e.g. `backend/src/modules/platform/analytics/analytics.service.ts`
- **Reuse level:** RETIRED — use [period-helpers](#period-helpers) instead
- **Tests:** `backend/test/unit/phase6e-analytics-range.spec.ts`
- **Limits and duplicates:** Its module is not mounted. backend/src/modules/platform/dashboard/analytics-period.ts is a byte-identical copy (entry analytics-period-dashboard-copy).

<a id="analytics-period-dashboard-copy"></a>
#### analytics-period-dashboard-copy: addDays, resolveRange

- **What:** Byte-identical copy of the retired analytics-period.ts, kept for the home dashboard.
- **Where:** `backend/src/modules/platform/dashboard/analytics-period.ts:28`; exports `addDays`, `resolveRange`
- **How to use:** Do not import in new code. Use period-helpers.
- **Used by:** 2 files, e.g. `backend/src/modules/platform/dashboard/dashboard.service.ts`, `backend/src/modules/platform/dashboard/home-insights.service.ts`
- **Reuse level:** DO NOT USE — use [period-helpers](#period-helpers) instead
- **Tests:** `backend/test/unit/phase6e-analytics-range.spec.ts`
- **Limits and duplicates:** Its addDays is one of nine addDays copies.

<a id="shared-definitions"></a>
#### shared-definitions: percentOf, isLongRunningTimer, formatTrackedHours, NO_DEPARTMENT_FILTER, EMPTY_GROUP_LABEL

- **What:** Metric rules shared by the dashboards: percent (null when the denominator is 0), long-running timers, tracked hours, group labels.
- **Where:** `backend/src/modules/platform/insights/insights-shared.definitions.ts:81`; exports `percentOf`, `isLongRunningTimer`, `formatTrackedHours`, `NO_DEPARTMENT_FILTER`, `EMPTY_GROUP_LABEL`
- **How to use:** `percentOf(present, expected) // null when expected is 0`.
- **Used by:** 12 files, e.g. `backend/src/modules/platform/insights/assets/assets-dashboard.ts`, `backend/src/modules/platform/insights/assets/assets-insights.service.ts`, `backend/src/modules/platform/insights/leave/leave-dashboard.ts` (plus 3 test files)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/insights-projects.spec.ts`, `backend/test/unit/insights-leave-dashboard.spec.ts`, `backend/test/unit/insights-sales-dashboard.spec.ts`, … and 14 more
- **Limits and duplicates:** work-analytics rateOf (work-analytics.definitions.ts:246) re-implements percentOf with num/den.

<a id="hr-scope-service"></a>
#### hr-scope-service: HrScopeService

- **What:** COMPANY / TEAM / NONE scope for analytics, Testing excluded, as a Prisma user where.
- **Where:** `backend/src/modules/platform/hr-analytics/hr-scope.service.ts:44`; exports `HrScopeService`
- **How to use:** `const s = await hrScope.resolve(viewer); prisma.user.findMany({ where: hrScope.userWhere(s) })`.
- **Used by:** 6 files, e.g. `backend/src/modules/platform/hr-analytics/assets/hr-assets.service.ts`, `backend/src/modules/platform/hr-analytics/attendance/hr-attendance.service.ts`, `backend/src/modules/platform/hr-analytics/hr-access.service.ts` (plus 11 test files)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/hr-people-service.spec.ts`, `backend/test/unit/hr-analytics-access.spec.ts`, `backend/test/unit/work-analytics-access.spec.ts`, … and 8 more
- **Limits and duplicates:** Used by HR Management and Work and Productivity. WorkAccessService copies its kindOf/resolve branches.

<a id="hr-access-service"></a>
#### hr-access-service: HrAccessService

- **What:** Which HR tabs a user may open, from feature switches and scope.
- **Where:** `backend/src/modules/platform/hr-analytics/hr-access.service.ts:56`; exports `HrAccessService`
- **How to use:** `const view = await hrAccess.access(user)`; `await hrAccess.assertTab(user, 'people')` returns the scope or throws.
- **Used by:** 5 files, e.g. `backend/src/modules/platform/hr-analytics/assets/hr-assets.service.ts`, `backend/src/modules/platform/hr-analytics/attendance/hr-attendance.service.ts`, `backend/src/modules/platform/hr-analytics/hr-analytics.controller.ts` (plus 8 test files)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/hr-people-service.spec.ts`, `backend/test/unit/hr-analytics-access.spec.ts`, `backend/test/integration-pg/hr2-hr-people-tab.int-spec.ts`, … and 5 more
- **Limits and duplicates:** Work and Productivity has the same pattern in WorkAccessService (work-analytics/work-access.service.ts).

<a id="feature-switches"></a>
#### feature-switches: FeatureFlagsService

- **What:** Feature switches stored in one setting row; every change is audited.
- **Where:** `backend/src/modules/platform/feature-flags/feature-flags.service.ts:57`; exports `FeatureFlagsService`
- **How to use:** `await flags.isOn('analytics.hrManagement')`.
- **Used by:** 4 files, e.g. `backend/src/modules/platform/feature-flags/feature-flags.controller.ts`, `backend/src/modules/platform/feature-flags/feature-flags.module.ts`, `backend/src/modules/platform/hr-analytics/hr-access.service.ts` (plus 9 test files)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/feature-flags.spec.ts`, `backend/test/integration-pg/hr2-hr-people-tab.int-spec.ts`, `backend/test/integration-pg/hr4-hr-assets-tab.int-spec.ts`, … and 6 more
- **Limits and duplicates:** Switch names are a fixed list in feature-flags.definitions.ts:10 (FEATURE_FLAGS); nothing stored means off.

<a id="notification-events"></a>
#### notification-events: NotificationEventService

- **What:** Sends a notification by popup, push or email according to preferences and quiet hours.
- **Where:** `backend/src/modules/operations/notifications/notification-event.service.ts:38`; exports `NotificationEventService`
- **How to use:** `await notify.sendNotification(userId, 'ticket.assigned', { title, message, type, link })`.
- **Used by:** 27 files, e.g. `backend/src/modules/business/sales-crm/common/sales-crm-notification.service.ts`, `backend/src/modules/core/users/change-requests.service.ts`, `backend/src/modules/core/users/department-change-requests.service.ts` (plus 14 test files)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/leave.rules.spec.ts`, `backend/test/unit/blocked-ticket.spec.ts`, `backend/test/unit/workday.history.spec.ts`, … and 11 more
- **Limits and duplicates:** Writes 'Asia/Kolkata' literally for quiet hours.

<a id="email-service"></a>
#### email-service: EmailService

- **What:** Transactional email.
- **Where:** `backend/src/modules/platform/email/email.service.ts:31`; exports `EmailService`
- **How to use:** `await email.sendEmail(to, subject, html)`.
- **Used by:** 11 files, e.g. `backend/scripts/sales-crm-access-profile-reconcile.ts`, `backend/scripts/sales-crm-reactivate-runner.ts`, `backend/src/modules/business/sales-crm/access/sales-crm-authorization.service.ts` (plus 14 test files)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/auth.otp.spec.ts`, `backend/test/unit/leave.rules.spec.ts`, `backend/test/unit/users.profile.spec.ts`, … and 11 more
- **Limits and duplicates:** HTML is built inline in each method; there is no template, PDF or letterhead module (see gaps).

<a id="attendance-day"></a>
#### attendance-day: classifyDay

- **What:** Classifies a stored attendance day (present, absent, leave, holiday…).
- **Where:** `backend/src/modules/platform/insights/attendance/attendance-day.ts:70`; exports `classifyDay`
- **How to use:** `classifyDay(storedDay)`.
- **Used by:** 3 files, e.g. `backend/src/modules/platform/hr-analytics/attendance/hr-attendance.compute.ts`, `backend/src/modules/platform/insights/attendance/attendance-insights.service.ts`, `backend/src/modules/platform/insights/leave/leave-insights.service.ts` (plus 3 test files)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/insights-attendance-day.spec.ts`, `backend/test/unit/insights-attendance-dashboard.spec.ts`, `backend/test/integration-pg/i2c-insights-leave-attendance-parity.int-spec.ts`
- **Limits and duplicates:** Used by HR attendance and Insights. hr-attendance.compute.ts has its own dayCodeOf and dailyStatus.

<a id="ticket-due"></a>
#### ticket-due: dueState, isLate, isDueThisWeek, isAccepted, companyDay

- **What:** The one rule for late, stale, no due date, due this week and accepted tickets.
- **Where:** `backend/src/common/tickets/ticket-due.ts:33`; exports `dueState`, `isLate`, `isDueThisWeek`, `isAccepted`, `companyDay`
- **How to use:** `dueState({ status, dueDate, isBlocked, lastActivityAt }, now).state`, `isLate(state)`, `isDueThisWeek(ticket, now)`, `isAccepted(ticket)`.
- **Used by:** 2 files, `backend/src/modules/operations/tickets/my-work/my-work.service.ts`, `backend/src/modules/operations/tickets/my-work/my-work.rules.ts` (plus 1 test file)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/ticket-due.spec.ts`
- **Limits and duplicates:** Uses the due date, never the running deadline. TicketTimingService answers isOverdue from it for the ticket list, dashboards and analytics; never write a second rule.

<a id="work-definitions"></a>
#### work-definitions: isCountedTicket, ticketBucket, trackedSeconds, rateOf, needsReview

- **What:** Work and Productivity metric rules: counted tickets, buckets, tracked seconds, rates, review flags.
- **Where:** `backend/src/modules/platform/work-analytics/work-analytics.definitions.ts:39`; exports `isCountedTicket`, `ticketBucket`, `trackedSeconds`, `rateOf`, `needsReview`
- **How to use:** `ticketBucket(row)`, `rateOf(numerator, denominator)`, `needsReview({ workMinutes, hasOpenPastSession })`.
- **Used by:** 1 file, e.g. `backend/src/modules/platform/work-analytics/tickets/tickets-analytics.build.ts` (plus 1 test file)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/work-analytics-definitions.spec.ts`
- **Limits and duplicates:** Several rules re-implement Insights rules (see DUPLICATES-AND-GAPS.md); it already imports finishedAt and LONG_RUNNING_TIMER_HOURS from Insights.

<a id="attendance-rules"></a>
#### attendance-rules: AttendanceRulesService, LeaveLedgerService

- **What:** The dated attendance and leave rules, and the leave balance worked out from the days (leave-ledger.service.ts).
- **Where:** `backend/src/modules/platform/attendance/rules/attendance-rules.service.ts:25`; exports `AttendanceRulesService`
- **How to use:** Import AttendanceRulesModule. `rules.rulesOn(date)` is the version for a day (null = rules not started); `ledger.personYear(userId, 2026)` is a balance; `ledger.sync(userId, year, tx)` after changing a day.
- **Used by:** 8 files, e.g. `backend/src/modules/operations/leave/balances/leave-balances.service.ts`, `backend/src/modules/operations/leave/leave-balance.service.ts`, `backend/src/modules/platform/attendance/evaluation/daily-attendance-evaluator.service.ts`
- **Reuse level:** IMPORT
- **Tests:** backend/test/unit/attendance-rules.spec.ts, backend/test/integration-pg/a2-attendance-leave-rules.int-spec.ts
- **Limits and duplicates:** Amounts are whole numbers of 1/3600 day, so thirds stay exact: use the helpers in attendance-rules.ts, never add floats. No rule version saved means everything works as before.

### Backend test tooling

<a id="test-env-guard"></a>
#### test-env-guard: installTestEnvironmentGuard

- **What:** Runs before every backend Jest run: refuses real provider variables, blanks .env values, blocks non-local network.
- **Where:** `backend/test/test-environment-guard.ts:146`; exports `installTestEnvironmentGuard`
- **How to use:** Automatic through backend/test/jest.env.ts. Unset AWS_* and other provider variables before running tests.
- **Used by:** 0 files (plus 1 test file)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/unit/test-environment-guard.spec.ts`
- **Limits and duplicates:** TEST_ENV_ALLOWED is the only allow-list.

<a id="db-guard"></a>
#### db-guard: assertIsolatedDatabase, assertServerIdentity

- **What:** Refuses any database except the local isolated integration database, then asks the server who it is.
- **Where:** `backend/test/integration-pg/db-guard.ts:52`; exports `assertIsolatedDatabase`, `assertServerIdentity`
- **How to use:** Call both before any write; harness.ts and the API global setup already do.
- **Used by:** 0 files (plus 50 test files)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/integration-pg/a0-identity.int-spec.ts`, `backend/test/integration-pg/t14-idle-runtime.int-spec.ts`, `backend/test/integration-pg/hr2-hr-people-tab.int-spec.ts`, … and 50 more
- **Limits and duplicates:** Does not pin the port.

<a id="int-harness"></a>
#### int-harness: buildHarness, seedCompany, givenAttendance, givenApprovedLeave, resetFixtures, csvFile

- **What:** Real-database test harness: real Nest modules on real Prisma, with storage and mail faked; synthetic company seeders.
- **Where:** `backend/test/integration-pg/harness.ts:56`; exports `buildHarness`, `seedCompany`, `givenAttendance`, `givenApprovedLeave`, `resetFixtures`, `csvFile`
- **How to use:** `const h = await buildHarness(); await resetFixtures(h.prisma); const seed = await seedCompany(h.prisma); await givenAttendance(…)`; run with `npm run test:int --workspace backend` against the local test database.
- **Used by:** 0 files (plus 19 test files)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/integration-pg/d1-apply.int-spec.ts`, `backend/test/integration-pg/h1-scale.int-spec.ts`, `backend/test/integration-pg/a0-identity.int-spec.ts`, … and 24 more
- **Limits and duplicates:** Attendance-centred. Setup steps: backend/test/integration-pg/README.md. Never db push or migrate reset.

<a id="backend-test-helpers"></a>
#### backend-test-helpers: TEST_USERS, loginAs, bearerFor

- **What:** Synthetic test users and bearer tokens for API tests (createTestApp lives in app.helper.ts:20).
- **Where:** `backend/test/helpers/auth.helper.ts:10`; exports `TEST_USERS`, `loginAs`, `bearerFor`
- **How to use:** `const { app, close } = await createTestApp(); const auth = await bearerFor(app, 'admin')` (roles: superadmin, admin, manager, teamlead, employee, intern).
- **Used by:** 0 files (plus 1 test file)
- **Reuse level:** IMPORT
- **Tests:** `backend/test/integration/smoke.spec.ts`, `backend/test/integration/task-types.spec.ts`, `backend/test/integration/p3.attendance-leave.spec.ts`, … and 3 more
- **Limits and duplicates:** Fixture builders for the CRM sit beside it in backend/test/helpers/sales-crm-*-fixtures.ts.

### Scripts

<a id="pixel-diff"></a>
#### pixel-diff: pixel-diff.mjs

- **What:** Screenshots a design HTML and a fixture page in headless Chrome at several widths and reports the % of pixels that differ.
- **Where:** `scripts/frontend/pixel-diff.mjs:44`
- **How to use:** `node scripts/frontend/pixel-diff.mjs --design=docs/design/<file>.html --page=http://localhost:3000/dev/wp-fixture/tickets`. Options (lines 44–60): --widths (1680,1280,1024,820,390), --max 2 (%, exit 1 at or over), --tolerance 24, --design-crop-left, --page-crop-left, --design-crop-top, --design-hide, --height 5000, --wait 1500, --out, --frame-dir (needed below 500px).
- **Used by:** 0 files
- **Reuse level:** IMPORT
- **Tests:** No tests
- **Limits and duplicates:** Not in CI and no npm script. Needs Chrome (CHROME_PATH). Uses pngjs, which is only a transitive dependency.

<a id="verify-scripts"></a>
#### verify-scripts: verify-api-response-contract.mjs

- **What:** Pattern for a source-level guard: read files, apply rules, print failures, exit 1.
- **Where:** `scripts/frontend/verify-api-response-contract.mjs:1`
- **How to use:** Copy one of the static verify-*.mjs scripts for a new guard; add an npm script in the root package.json.
- **Used by:** 0 files
- **Reuse level:** COPY
- **Tests:** No tests
- **Limits and duplicates:** None of them run in CI. Results on current staging are listed at the top of DUPLICATES-AND-GAPS.md.

<a id="architecture-check"></a>
#### architecture-check: validate-boundaries.mjs

- **What:** Checks imports in apps/, platforms/, database/ and shared/ against architecture-boundaries.json.
- **Where:** `scripts/architecture/validate-boundaries.mjs:1`
- **How to use:** `npm run architecture:check` (self-tests: `npm run architecture:test`). Runs in CI (architecture-boundaries.yml).
- **Used by:** 0 files
- **Reuse level:** IMPORT
- **Tests:** `scripts/architecture/validate-boundaries.test.mjs`
- **Limits and duplicates:** Does not scan frontend/ or backend/.
