# 01 — Frontend Inventory (source CRM → Apex Sales CRM workspace)

Source root: `Pre_Sales_CRM/frontend/src` (Next.js App Router). Target root: `apex-os/frontend/app/(workspaces)/sales-crm` (routes) and `apex-os/platforms/business/sales-crm/*` (screens).

Status vocabulary for the target column: LIVE, PARTIAL, MOCK, LOCAL_STORAGE, PLACEHOLDER, MISSING, CONFLICTING, NOT_APPLICABLE. Target status was decided by opening the target screen and checking where its data comes from, not by the presence of a route.

## 1. Counts

| Item | Count |
| --- | --- |
| Source `page.tsx` routes | 17 (15 under `(protected)`, plus `/` and `/login`) |
| Source Next server API routes (`route.ts`) | 7 |
| Source layouts | 2 (`app/layout.tsx` root, `app/(protected)/layout.tsx` protected CRM shell) |
| Mapped frontend surfaces (rows F01–F18) | 18 = 17 page routes + 1 protected CRM shell layout (F18 is a layout, not a page route) |
| Apex CRM target routes | 8 (`/sales-crm`, `/dashboard`, `/leads`, `/requirements-sourcing`, `/deals`, `/database`, `/analytics`, `/settings`) |
| Apex target routes LIVE | 0 by default; 1 (Leads) only when `NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED=true` |
| Apex target routes PARTIAL | 1 (Leads) |
| Apex target routes MOCK / LOCAL_STORAGE | 5 (`/sales-crm`, Dashboard, Database, Analytics, Settings) |
| Apex target routes PLACEHOLDER | 2 (Requirements & Sourcing, Deals) |
| Source routes with no Apex route (MISSING) | 7 (clients list/detail, trainers list/detail, fulfilled list/detail, requirement detail) |

## 2. Source navigation and frontend gating

`components/layout/Sidebar.tsx:28-41` lists Dashboard, Leads, Requirement Sourcing, Pipeline (child: Clients), Trainer, Deals, Database, Analytics, Settings. Visibility comes from `lib/access.ts`:

| Gate | Rule (source) | Evidence |
| --- | --- | --- |
| `canViewDatabase`, `canViewAnalytics` | role SUPER_ADMIN, ADMIN or MANAGER | `lib/access.ts:3-10` |
| `canViewLeads` | SA/Admin/Manager, or function PRE_SALES, SALES, LEADERSHIP, FOLLOW_UP, DEAL_CLOSING | `lib/access.ts:12-30` |
| `canViewSourcing`, `canViewPipelineAndTrainers` | SA/Admin/Manager, or function SOURCING, SALES, LEADERSHIP | `lib/access.ts:32-53` |
| `canViewDeals` | SA/Admin/Manager, or DEAL_CLOSING, SALES, SOURCING, LEADERSHIP | `lib/access.ts:55-73` |
| Dashboard, Settings | any signed-in user | `lib/access.ts:85-86` |

Known mismatch: the Deals page loads `GET /leads`, which the backend guards with functions PRE_SALES/SALES/LEADERSHIP/FOLLOW_UP/DEAL_CLOSING (`backend/src/leads/leads.controller.ts:58`). A SOURCING-only user sees the Deals menu and gets 403. The Apex target must derive the menu from the same action the API enforces.

Session tokens are kept in `sessionStorage` (`lib/api.ts:33-58`); Apex replaces this with its own login (approved decision 2–3), so no source token handling migrates.

## 3. Source route inventory

Rows F01–F17 are the 17 page routes; F18 is the protected CRM shell layout. Each row: route → component → purpose and actions → APIs → models → permission → local storage / mock → Apex target → target status → gap.

| # | Source route | Page / main components | Purpose and user actions | APIs used | Models | Source gate | Local storage / mock / integrations | Apex target route | Target status | Gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F01 | `/` | `app/page.tsx` | Redirect to dashboard or login | `GET /auth/me` | User | none | — | `/sales-crm` (Apex login + workspace selector replaces it) | NOT_APPLICABLE | Apex owns entry |
| F02 | `/login` | `app/login/page.tsx`, `components/auth/LoginForm.tsx` | Email/password login, forced password change | `POST /auth/login`, `/auth/refresh`, `/auth/change-password` | User, Session | public | tokens in `sessionStorage` | Apex `/login` | NOT_APPLICABLE | Approved: Apex is the only login; CRM passwords/sessions not migrated |
| F03 | `/dashboard` | `dashboard/page.tsx`, `SalesDashboard`, `TopKpiStrip`, `TodayActionBoard`, `OwnerPerformance`, `NeedsAttention`, `LeadFunnel`, `QuickAdd`, `DashboardHeader`, `ExportModal`, `ShareModal` | KPI strip, today's work list, overdue follow-ups, owner performance, needs-attention alerts, funnel; personal/team toggle; date range today/week/month/all; quick add lead; export/share of dashboard | `GET /dashboard/summary`, `/action-board`, `/owner-performance`, `/needs-attention`; SSE `/events/stream` refresh | Lead, Followup, Requirement, Deal, LeadActivity, AuditLog | any signed-in; backend `lead.basic.view` | `localStorage.salescrm_default_dashboard` (`dashboard/page.tsx:40,66`); Export/Share use `analytics-store` sample data | `/sales-crm/dashboard` and `/sales-crm` | MOCK | Target computes from `MOCK_*` via `dashboard-calculations` (`SalesCrmDashboard.tsx:10`); needs the 4 dashboard APIs |
| F04 | `/leads` | `leads/page.tsx` (900 lines), `LeadList`, `LeadFilters`, `ColumnManager`, `LeadStats`, `LeadCreate`, `LeadDetail`, `LeadInfoPanel`, `LeadTabs`, `ActivityTab`, `ActivityModal`, `FollowupTab`, `RequirementTab`, `OwnershipPipeline`, `CallActionModal`, `MessageComposer` | List with search, owner/stage/source/date filters, personal scope, overdue-only, sort, paging, column chooser; create (standard/LinkedIn) with identity check and company autocomplete; edit; stage change with stage forms (follow-up required for Cold–Level 2, requirement capture at Level 3(A)/4(A)); activities incl. call logs; follow-ups add/edit/complete/delete; requirement and deal add; owner change, owner-transfer request/approve/reject; archive; call/email/WhatsApp/Teams actions | `GET/POST/PATCH/DELETE /leads*`, `/leads/columns`, `/leads/identity-check`, `/leads/:id/stage-change`, `/owner-change`, `/owner-request`, `/ownership-requests*`, `/users/assignable/lead-owners`, `/companies/search`, `/companies/cache`, Next `/api/integrations/*`, `/api/companies/external-suggestions` | Lead, LeadPhone, LeadActivity, Followup, LeadNote, Requirement, Deal, LeadAccessGrant, OwnershipTransfer*, LeadOwnershipHistory, LeadColumnPreference, ClientMaster | `canViewLeads`; backend functions + permissions per endpoint | `localStorage` activity-tab layout (`ActivityTab.tsx:43-85`); company cache (`lib/company/company-repository.ts:18`); communication templates/messages (`lib/communication-store.ts`) | `/sales-crm/leads` | PARTIAL | Apex backend has 11 lead endpoints only; missing stage-change service, identity check, follow-up complete/edit/delete, activity edit/delete, call logs, notes, columns, ownership requests, import; FollowUp date is a string; delete is hard delete; flag-gated |
| F05 | `/requirements-sourcing` | `requirements-sourcing/page.tsx`, `RequirementPipelineTable`, `TrainerSelectionModal`, `PoUploadModal` | Sourcing queue of requirements; select trainers (single/bulk), review (approve/reject with rate), register PO links, transfer to fulfilment | `GET /requirements/sourcing`, `GET /trainers`, `POST /requirements/:id/trainers(/bulk)`, `PATCH /requirements/:id/trainers/:mappingId`, `POST /requirements/:id/document-links`, `POST /requirements/:id/transfer` | Requirement, RequirementTrainer, TrainerMaster, RequirementDocument, FileMetadata | `canViewSourcing`; backend `lead.requirement.manage` | — | `/sales-crm/requirements-sourcing` | PLACEHOLDER | `PlannedPane` only (`requirements-sourcing/page.tsx`); no backend |
| F06 | `/requirements-sourcing/[id]` | `RequirementDetail` | Requirement detail: core fields, budgets (redacted by access), trainer matches (top 10) and recalculation view, trainer mappings, documents, activities, notes, owner change, sourcing-lead change | `GET/PATCH /requirements/:id`, `/trainer-matches`, `/activities`, `/notes`, `/owner`, `/document-links`, `DELETE /documents/:documentId` | Requirement*, RequirementTrainerMatch, RequirementDocument, RequirementOwnershipHistory | backend `lead.requirement.manage` + `PipelineAccessService` | — | `/sales-crm/requirements-sourcing/[id]` | MISSING | No route, no API |
| F07 | `/pipeline` | `pipeline/page.tsx` | Redirect to `/pipeline/clients` | — | — | `canViewPipelineAndTrainers` | — | `/sales-crm/clients` (redirect) | MISSING | Route not present |
| F08 | `/pipeline/clients` | `pipeline/clients/page.tsx` (488 lines) | Client list, search, create client | `GET/POST /pipeline/clients` | ClientMaster, ContactMaster | `canViewPipelineAndTrainers`; backend `database.view`/`database.create` | — | `/sales-crm/clients` | MISSING | Route, API, model extension |
| F09 | `/pipeline/clients/[id]` | `pipeline/clients/[id]/page.tsx` (1,224 lines), `RequirementFormModal` | Client detail: profile edit, contacts, linked leads/requirements, activities, notes, follow-ups, direct requirement creation | `GET/PATCH /pipeline/clients/:id`, `POST /activities`, `/notes`, `/followups`, `POST /pipeline/fulfilled-requirements` | ClientMaster, ContactMaster, ClientActivity, ClientNote, ClientFollowup, Requirement, ClientTrainer | backend `database.*`, `lead.activity.create`, `lead.followup.manage` | — | `/sales-crm/clients/[id]` | MISSING | Route, API, 4 models |
| F10 | `/pipeline/fulfilled-requirements` | `fulfilled-requirements/page.tsx`, `RequirementFormModal` | Fulfilled (post-transfer) requirement list; create direct-pipeline requirement | `GET/POST /pipeline/fulfilled-requirements` | Requirement | backend `lead.requirement.manage` | — | `/sales-crm/requirements-sourcing?view=fulfilled` (or `/fulfilled`) | MISSING | Route + API |
| F11 | `/pipeline/fulfilled-requirements/[id]` | `RequirementDetail` | Fulfilment status changes (Fulfillment → Scheduled → In Progress → Completed / On Hold / Cancelled) | `PATCH /pipeline/fulfilled-requirements/:id/status` + F06 APIs | Requirement, Lead, LeadActivity | backend `lead.requirement.manage` | — | `/sales-crm/requirements-sourcing/[id]` | MISSING | Route + API |
| F12 | `/trainers` | `trainers/page.tsx` (394 lines) | Trainer list, filters, create trainer | `GET/POST /trainers` | TrainerMaster | `canViewPipelineAndTrainers`; backend `database.view`/`database.create` | — | `/sales-crm/trainers` | MISSING | Route, API, model |
| F13 | `/trainers/[id]` | `trainers/[id]/page.tsx` (1,420 lines) | Trainer profile edit, activities, document links, assign to sourcing requirement | `GET/PATCH /trainers/:id`, `POST /activities`, `/document-links`, `GET /requirements/sourcing`, `POST /requirements/:id/trainers` | TrainerMaster, TrainerActivity, TrainerDocument, FileMetadata, RequirementTrainer | backend `database.*` | — | `/sales-crm/trainers/[id]` | MISSING | Feedback UI not present in source (endpoint unused) |
| F14 | `/deals` | `deals/page.tsx` (42 lines) | Read-only deal table built from `listAllLeads()`; link to lead | `GET /leads` (all pages), 15 s poll + SSE | Deal, Lead | `canViewDeals` (gate conflicts with backend) | — | `/sales-crm/deals` | PLACEHOLDER | `PlannedPane`; needs scoped deals API |
| F15 | `/database` | `database/page.tsx` (531 lines), `DatabaseSection`, `DatabaseModal`, `DuplicateModal`, `ImportDataModal` | Master data for clients, contacts, trainers, vendors, service lines, leads-master: list, create, edit, archive, duplicate check, import (.csv/.xlsx/.xls parsed in browser and posted row by row) | `GET/POST/PATCH /database/:collection(/:id)`, `POST /database/:collection/:id/archive` | ClientMaster, ContactMaster, TrainerMaster, VendorMaster, ServiceLineMaster, LeadMasterRecord | `canViewDatabase`; backend `database.*` | xlsx parsing client-side; no ImportBatch written (`database/page.tsx:293-309`) | `/sales-crm/database` | MOCK | Target uses `MOCK_CLIENTS` etc. (`SalesCrmDatabase.tsx:6`) |
| F16 | `/analytics` | `analytics/page.tsx` → `components/production/AnalyticsWorkspace.tsx` | Overview KPIs, stage distribution, company analysis, manager analysis, lead lifecycle, drill-down, JSON export | `GET /analytics/filter-options`, `/overview`, `/managers`, `/lifecycle`, `/drilldown`, `/export` | Lead, LeadActivity, Followup, Requirement, Deal, User, Team | `canViewAnalytics`; backend role checks in service | download `crm-analytics-{from}-to-{to}.json` (`AnalyticsWorkspace.tsx:1857`) | `/sales-crm/analytics` | MOCK | Apex ported the older unused in-memory screens (`AnalyticsHome`, `ReportsView`, `ScheduledReports`) instead of `AnalyticsWorkspace` |
| F17 | `/settings` | `settings/page.tsx` + `components/settings/*` | Tabs: Profile (company profile, change password), User Management (list, create, status), Role Permissions (role matrix), Activity Logs (audit), Integrations (status + local config), Backup & Restore (local JSON), Import Data (link to Database), Advanced Configuration (CRM config), Communication Templates (local) | `GET/PATCH /settings/company-profile`, `/settings/crm-config`, `/users*`, `/organization/*`, `/rbac/*`, `/audit`, Next `/api/integrations/status` | CompanyProfile, CrmConfiguration, User, Role, Permission, RolePermission, AuditLog | Settings tab visible to everyone; backend enforces per endpoint | `settings-store.ts`, `integration-store.ts`, `communication-store.ts`, `audit-log.ts` in localStorage | `/sales-crm/settings` | LOCAL_STORAGE | Target settings use `settings-store` + mock users; user/role management must move to Apex identity |
| F18 | `(protected)/layout.tsx` — **layout, not a page route** | `ProtectedRoute`, `Sidebar`, `Topbar`, `AppLocationTracker` | Shell: route guard, sidebar collapse, top bar search, notifications bell (list/read/read-all), lead CSV import, quick links, location tracker | `GET /notifications`, `PATCH /notifications/:id/read`, `POST /notifications/read-all`, `POST /leads/import`, SSE | Notification, Lead | signed-in | `localStorage` sidebar collapse (`layout.tsx:22,33`), user location store | Apex `SalesCrmShell` (`shell/frontend/components`) | PARTIAL | Shell exists; notifications, lead import, location tracker missing |

Next server API routes (part of the source frontend, run on the Next server):

| # | Route | Purpose | Target | Status | Gap |
| --- | --- | --- | --- | --- | --- |
| N01 | `POST /api/integrations/email` | Send email via Microsoft Graph (`lib/server/integration-providers.ts:132-160`) | Apex backend `sales-crm/communications/email` using `modules/platform/email` | MISSING | Source trusts `actor` from request body (`route.ts:9`) — must become JWT-derived |
| N02 | `POST /api/integrations/teams` | Post to Teams incoming webhook (`integration-providers.ts:202`) | Apex backend adapter | MISSING | same actor issue |
| N03 | `POST /api/integrations/whatsapp` | WhatsApp Cloud API message (`integration-providers.ts:236`) | Apex backend adapter | MISSING | same |
| N04 | `POST /api/integrations/phone` | Twilio click-to-call (`integration-providers.ts:284`) | Apex backend adapter | MISSING | same |
| N05 | `POST /api/integrations/location` | Forward location check-in to webhook (`integration-providers.ts:326`) | Apex backend adapter (or drop — see TQ-09) | MISSING | same |
| N06 | `GET /api/integrations/status` | Report which providers are configured | Apex backend status endpoint | MISSING | — |
| N07 | `GET /api/companies/external-suggestions` | Clearbit autocomplete proxy, behind `NEXT_PUBLIC_COMPANY_EXTERNAL_AUTOCOMPLETE_ENABLED` | Apex backend proxy | MISSING | — |

## 4. Target pages contract (summary)

The full per-page contract (functions, actions, scopes, states, acceptance scenarios) is in `04-RBAC-AND-SCOPE-MAPPING.md` §6 and `10-PHASE-2-SCHEMA-INPUT.md` §5. UI gaps that apply to every target page:

1. Replace every `MOCK_*`, `analytics-store`, `database-data`, `settings-store` and `localStorage` data source with Apex API calls (`platforms/business/sales-crm/shared/frontend/lib/*`, `shared/shared/constants/mock-data.ts`).
2. Each page needs loading, empty, error and forbidden (403 `SALES_CRM_*` code) states; the shell already renders the no-access state (`frontend/app/(workspaces)/sales-crm/layout.tsx:81-124`).
3. Keep CRM menus inside `SalesCrmShell`; nothing is added to the ordinary Apex sidebar (`frontend/components/layout/sidebar.tsx` only links into the workspace).
4. Responsive behaviour: source uses a collapsible sidebar and stacked cards; target shell already has `shell.module.css`; tables must keep the horizontal-scroll container pattern (`ui-table-container`).
5. The `migrated` flag in `crm-routes.ts` must flip per page only when that page reads Apex data.
6. Per-user UI preferences that the source keeps in localStorage (dashboard mode, activity tabs, sidebar collapse) may stay client-side; business data (templates, messages, integration config, audit) must move to the backend.

## 5. Dead or unused source UI pieces

| Item | Evidence | Treatment |
| --- | --- | --- |
| `analytics/components/AnalyticsHome.tsx`, `DashboardGrid`, `ReportsView`, `ReportManagement`, `ScheduledReports`, `ScheduleModal`, `ShareModal`, `ProfileModal` (and copies under `dashboard/components`) | Import `mock-data`/`analytics-store`; the routed page renders only `AnalyticsWorkspace` (`analytics/page.tsx`) | Do not reproduce as live features; Apex's copies must be replaced by `AnalyticsWorkspace` parity |
| `components/ui/PlaceholderPage.tsx` | not routed | NOT_APPLICABLE |
| Backup & Restore tab | builds a JSON of localStorage settings (`BackupRestore.tsx:43`); backend `/settings/backup-history` is never called | Replace with Apex `backup-vault` view; see TQ-10 |
