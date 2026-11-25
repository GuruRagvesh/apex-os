# WP-17 Sales CRM Analytics: implementation plan (planning only)

Status: **plan for approval. Nothing is implemented, staged or committed.** Date: 16 November 2026.

## 1. Baseline
- Branch `feat/sales-crm-access-foundation`, HEAD `fb6fe5e2` (WP-15 complete). No tracked changes; nothing staged. Untracked: older plans, patch, WP-15 and WP-16 reports, `outputs/`.
- Source (read only): `Pre_Sales_CRM/backend/src/analytics/` (`analytics.service.ts` 1,493 lines, `analytics-metrics.ts`, `analytics.constants.ts`, controller, DTO, 2 specs) and `frontend/src/app/(protected)/analytics/components/production/AnalyticsWorkspace.tsx` (2,434 lines, its CSS 1,861 lines, 719-line test).
- Apex today: `/sales-crm/analytics` is `migrated: false`. The package holds only mock-data screens (`AnalyticsHome`, `DashboardGrid`, `ReportsView`, `ReportManagement`, `ScheduledReports`, `ScheduleModal`, `ProfileModal`) backed by `analytics-store`. No analytics backend exists. The action `analytics.view` already exists (LEADERSHIP function, manager baseline, Admin).
- Reusable from WP-15/16: `SalesCrmExportsService.recordGeneratedExport` (JSON supported, atomic log + audit), the `transformResponse` filename pattern with exposed `Content-Disposition`, `CrmDialog` focus/Escape/revocation behaviour, `ImportWorkflowDialog` conventions, and from the Dashboard: `dashboard-time.ts` (actor time zone, Monday weeks), `visibleSum` / `canViewDealMoney` money redaction, `buildLeadWhereForUser` scope (grants excluded), the parity method and the real-PostgreSQL fixtures.

## 2. Source-to-target reuse map
| Source | Apex target | Treatment |
|---|---|---|
| `analytics-metrics.ts`, `analytics.constants.ts` | `sales-crm/analytics/analytics-metrics.ts`, `analytics.constants.ts` | Port as-is, plus Apex vocabulary additions (see 4) |
| `analytics.service.ts` (A01-A13) | `SalesCrmAnalyticsService` | Port formulas unchanged; swap Prisma names, scope, money and time zone; split into per-view files (overview, managers, lifecycle, drilldown, filters) |
| controller + DTO | `SalesCrmAnalyticsController` + DTO | `@IsCrmId` instead of `@IsUUID`; entitlement guards |
| `analytics-access.spec`, `analytics-metrics.spec` | `backend/test/unit/sales-crm-wp17-*.spec.ts` | Port the cases, extend |
| `AnalyticsWorkspace.tsx` + CSS + test | `analytics/frontend/components/*` | Port, split into files under ~400 lines each; replace `@/lib/*` with the shared API client; no new dependency (the source charts are plain SVG/CSS) |
| source `ExportModal` (unused) and client-side JSON blob | WP-15 export foundation | Server logs the export and returns the attachment |
| mock screens, `analytics-store`, `report-output`, `mock-data` | left in place, unmounted | Removal needs your approval (doc 10) |

## 3. Endpoints (all behind workspace access + `analytics.view`)
| Route | Returns | Source |
|---|---|---|
| `GET /api/sales-crm/analytics/filter-options` | owners, departments, sources, stages, employees allowed for the actor (A13) | E001 |
| `GET .../overview` | KPIs A01-A07, stages A08, business comparison and company tables A09 | E002 |
| `GET .../managers` | per-person performance, follow-up classes, recent pattern, leaders, attention counts (A10) | E003 |
| `GET .../lifecycle` | stage transitions and ages (A11) | E004 |
| `GET .../drilldown?kind=&key=` | record lists behind any metric (A12) | E005 |
| `GET .../export` | JSON attachment of the three views, logged | E006 |
Query: `from`, `to` (dates), optional `ownerId`, `departmentId`, `leadSource`, `employeeId`, `stages[]` (17 stages). Unknown fields 400.

## 4. Formulas (ported exactly; Apex adaptations in bold)
- **A01** newClientsAdded = leads created in period. **A02** newClientsApproached = engagement activities in period on those leads (activity type not in the system set). **A03** pipelineValue = sum of active deals on leads now at Level 5/6 (active = stage and status not Won/Lost/Closed/Cancelled). **A04** requirementsAdded = all requirements on scoped leads, no period. **A05** leadInformationRatio = mean per-lead completeness over 23 fields ("-", "n/a", "na", "unknown" empty), 1 decimal. **A06** revenueAdded = Won deals with `wonAt` in period. **A07** conversionRate = leads now at Level 5/6 or ever moved there / all scoped leads, 1 decimal.
- **A08** per stage (17): count, % of total, requirements, mean stage age (days since the last Status Changed into the current stage, else creation).
- **A09** new vs repeat business, company analysis, requirement contributors, company-wise leads; company key = `companyId` or normalized name.
- **A10** per person: new leads, calls, connected calls (outcome not "not answered"/"busy"/"invalid number"), engagement activities, stage changes, conversions, information added, follow-ups on time (completed within 5-minute grace), completed late, pending, overdue (≥5 min), missed (≥24 h), pipeline owned, revenue, portfolio; plus timeline buckets (day/week/month by period length) and leaders.
- **A11** lifecycle transitions between the 17 stages with counts and ages. **A12** drilldown kinds: attention.overdue / missed / pending / no-task / high-score / information, manager, company, stage-movement. **A13** filter options.
- **Adaptations:**
  1. Apex records lead creation as activity `Created` (source `Lead Created`). The "new lead" counters and the system-activity set accept both vocabularies; I will audit every `activityType` Apex writes and add the system ones to the exclusion set so they never count as engagement.
  2. `Lead.stage`→`leadStage`, `source`→`leadSource` (comma-separated, split as in the source), `fullName`→`name`, user status → active user, role code → role name, `Followup`→`FollowUp` (`dueAt`, `completedAt`), deal money from `valueNext` (Decimal), not the Float.
  3. Time zone: the actor's, else Asia/Kolkata (Dashboard rule); `from`/`to` are whole local days, `to` inclusive.
  4. Date inputs and ids: ids validated with the CRM id validator (Apex ids are not UUIDs).

## 5. RBAC and scope
- Authority is the entitlement, never a role name (WP-16 rule). Record scope = `buildLeadWhereForUser` from the entitlement (COMPANY for admins, DEPARTMENT/TEAM/OWN otherwise), former-owner grants excluded, so a view can never widen access. `employeeId` outside scope is 403, as in the source.
- Gates: `analytics.view` for every route; no per-role view lists in code.
- Non-admin people lists (filter options, manager table) are limited to the actor's scope.
- Source gating for reference (TQ-06): overview Super Admin + Admin; managers/lifecycle Super Admin + Manager (Manager needs a department). See decision D1.

## 6. Redaction
- Money (A03, A06, A09 pipeline/revenue/openPipeline/wonRevenue, `pipelineOwned`, `revenueGenerated`) follows WP-14/16: visible only with `deals.amount.view` or when every deal in the figure belongs to a lead the actor currently owns; otherwise `null`, shown as "Hidden", never a partial sum or zero. Counts stay visible.
- Drilldown rows carry company, contact name, owner name and stage only: no phone or email.
- The export is the same redacted payload (see D4).

## 7. Export
`GET /analytics/export` builds the three views allowed for the actor, writes one `SalesCrmExportLog` row (`collection: analytics`, format `json`, safe filters, row count, filename, actor) and the audit event through `recordGeneratedExport`, then returns the JSON as an attachment named `crm-analytics-{from}-to-{to}.json` with `Content-Disposition` exposed. A failed build writes no log. The browser saves only that response (no client-side JSON assembly).

## 8. Frontend
Replace the mock home with the ported workspace: view tabs (Overview, Manager analysis, Lead lifecycle) from the allowed views, filter bar (timeline presets today/week/month/quarter/custom, owner, department, source, employee, stages), numbers/graphs toggle, KPI cards, stage chart, business comparison, company tables, follow-up chart, recent-pattern chart, manager chart and table, lifecycle grid and transition matrix, drilldown, Export. Added states: loading skeletons, empty, error with retry, forbidden, "Hidden" money, per-user query keys with remount on account switch, close-on-revocation for dialogs. The drilldown becomes an accessible dialog (focus trap, Escape, focus return) instead of a bare drawer. Export uses the WP-15 download pattern inside the shared dialog shell. 375/768/1280: no page overflow, tables scroll inside their own box, 44px controls.

## 9. Tests
- Unit: all of A01-A13 pure functions (every boundary: period edges, 5-minute grace, 24 h missed, Monday week, time zones, zero data), ported source specs, system-activity vocabulary, money redaction, DTO matrix, guards.
- Real PostgreSQL (disposable schema): per-view results on a controlled dataset, scope per actor (company/department/team/own), employee outside scope 403, redaction, deleted leads excluded, export log and audit, failed export leaves no log.
- Parity: source `AnalyticsService` code run unchanged against the same dataset through an in-memory Prisma stand-in versus Apex on PostgreSQL, 5 actors x 4 periods, field by field, with an explained-differences list (money Decimal, scope-safe grants, Admin views). Target 0 unexplained.
- Performance: 5,000 leads / 50,000 activities / 15,000 follow-ups and one year of range, p95 under 1.5 s per endpoint.
- Frontend: component tests per surface and state, accessibility (dialog, tab order, labels), browser matrix at 375/768/1280 on a disposable schema with fake storage.
- Regression: WP-08/09/14/15/16, full Sales CRM backend, four backend shards, frontend, architecture, builds, lint on changed files.

## 10. Decisions I need from you
1. **D1 Gating.** Recommended: gate every view by the `analytics.view` entitlement and take scope from it (company/department/team/own), so Admin sees all three views (TQ-06 intended difference), Manager sees all three within the department, and a LEADERSHIP holder sees their scope. Alternative: keep the source role lists 1:1 (overview Admin only, managers/lifecycle Super Admin/Manager) with Admin added.
2. **D2** Manager overview: allowed under D1 (recommended) or excluded as in the source.
3. **D3** Mock screens: leave in place but unmounted until you approve removal (per doc 10), or remove now.
4. **D4** Export content: keep the source payload but remove internal ids (person, company, lead) from the file (recommended, consistent with WP-15), or keep them.
5. **D5** Activity vocabulary: count Apex `Created` as a lead creation and treat system types as non-engagement (recommended). If migrated history will carry the source names, both are accepted.
6. **D6** Money: the WP-14/16 rule (null / "Hidden") (recommended).
7. **D7** Drilldown as an accessible dialog instead of a side drawer (recommended).
8. **D8** Period semantics: source behaviour (calendar days in the actor's zone, `to` inclusive); no change.

## 11. Proposed local commits
1. `feat(sales-crm): add analytics calculations` (constants, pure metrics, time helpers, unit specs).
2. `feat(sales-crm): add analytics read endpoints` (service, controller, DTO, module registration, tests).
3. `feat(sales-crm): add analytics export` (export route using the WP-15 logger, tests).
4. `feat(sales-crm): activate analytics workspace` (API client, types, ported components and CSS, route activation, frontend tests, boundaries entry).
Each commit is built and tested in a clean export before it is made; staging by explicit paths; nothing pushed.

## 12. Safety
No schema, migration, dependency or lockfile change, no shared database, no outbound service. The source CRM is read only. Disposable schemas and scratch copies are removed afterwards. Nothing is staged or committed until the pre-commit report is approved.
