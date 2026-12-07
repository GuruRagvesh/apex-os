# WP-16 Dashboard parity: pre-commit report (final, after the approved correction)

**Status: both local commits are made (section 12).** The statements below that say "nothing is staged or committed" describe the state at the time the work was validated, before the two approved commits.

Nothing is staged or committed. No push, fetch, PR, merge or deployment. No production or staging access. Cloudinary and every other external service untouched. No Prisma schema change, no migration, no dependency or lockfile change. WP-17 Analytics not started. The `theme.tsx` lint error, the 38px shared-dialog buttons and the clean-export `.env` test dependence were not touched.

## 1. Git status
- **Baseline:** branch `feat/sales-crm-access-foundation`, HEAD `2fc03255` (WP-14 Deals), nothing staged. **Final:** HEAD `867b81c6`, no tracked changes, nothing staged.
- **Tracked changes:** 22 files modified or deleted (+568 / -1,082; most of the deletion is the removed mock calculation file).
- **New files:** 12, about 1,380 lines (the backend dashboard module of 539 lines, two spec files, the types, the API client, one view helper). Plus this report.
- **Untouched untracked files:** the seven plan documents and patch under `docs/sales-crm-migration/phase-2/` and `outputs/`.

## 2. Source-to-target reuse map
| Source (read-only) | Apex | How |
|---|---|---|
| `dashboard.controller.ts` (4 GET routes, `lead.basic.view`) | `sales-crm/dashboard/dashboard.controller.ts` | same four routes under `/api/sales-crm/dashboard/*`, `crm.workspace.open` plus workspace access |
| `dto/dashboard-query.dto.ts` | `dashboard/dto/dashboard-query.dto.ts` | same `mode` (personal, team) and `dateRange` (today, week, month, all) with the same defaults; unknown fields now 400 |
| `dashboard.service.ts` (510 lines: D01 to D13) | `dashboard-formulas.ts` (pure formulas) + `dashboard.service.ts` (bounded loaders) | formulas ported unchanged; the source's "load every lead with every child" became six bounded queries |
| `lead-scope.service.ts` (role scope) | the existing `SalesAccessService` (entitlement scope) | scope now comes from the Sales CRM entitlement, never from a role or department claim |
| `followup-logic.ts` | the already-ported `followups/followup-logic.ts` | reused as is (five-minute overdue grace) |
| `dashboard.service.spec.ts` ideas | `sales-crm-wp16-dashboard.spec.ts` (54 tests) | every formula, boundary and rule re-proved |
| Apex `dashboard` package (10 components) | same package, extended | all ten components kept and adapted; no second Dashboard |
| `shared/.../dashboard-calculations.ts` (mock calculations) | deleted | the Dashboard no longer imports MOCK_LEADS, MOCK_USERS or any mock calculation; `MOCK_LEADS` stays in the shared constants because Database and Analytics still use it |

## 3. Exact D01 to D13 formula comparison
Parity was proven (and re-proven after the approved audit correction) by running the **source's own `DashboardService` and `LeadScopeService`, byte-identical (sha256 verified)**, against the same controlled dataset as Apex, for the five mapped actors, both modes, the four periods and the four endpoints (160 responses per side), with the clock fixed (Wednesday 18 Nov 2026, 10:30 IST) and the same time zone. The source ran through an in-memory stand-in for its database layer; Apex ran on real PostgreSQL. Nothing touched production.
Actors mapped: Super Admin, Admin, Manager (department scope), Team Lead (team scope), Employee (own scope), with the matching audit visibility on both sides.

**D12 dataset, matching the approved architecture:** migrated history lives only in the legacy audit table (before cutover) and new events only in the Apex activity log (after it), with no row in both. The source system held all of them in one audit table, so the source side sees their union. The dataset includes two legitimate attempts by the same person one second apart in each store. Counts: e1 = 5, e2 = 4, e4 = 1 (month: 4, 1, none). No two-second merging exists anywhere; rows are never combined by time or user.

| Code | Formula (unchanged) | Fields compared | Equal | Explained differences | Unexplained |
|---|---|---|---|---|---|
| D01 | totalLeads: scoped, non-archived leads created in range | 40 | 40 | 0 | **0** |
| D02 | activeLeads (stage not Closed, Invalid, Hold) and rounded percentage, 0 when empty | 80 | 80 | 0 | **0** |
| D03 | newLeads: created in the last rolling seven days (ignores the selected range, applied to the loaded leads exactly as the source) | 40 | 40 | 0 | **0** |
| D04 | conversionRate: leads with a Won deal over all leads, rounded | 40 | 40 | 0 | **0** |
| D05 | opportunityPipeline: active deals (stage not Won, Lost, Closed, Cancelled) | 80 | 80 | 0 | **0** |
| D06 | opportunityValue and activeDeals.value | 80 | 68 | 12 (float noise) | **0** |
| D07 | revenue: Won deals, range applies to lead creation, not win date | 40 | 34 | 6 (float noise) | **0** |
| D08 | requirementsCaptured.total: leads with a requirement or at Level 4(A) | 40 | 40 | 0 | **0** |
| D09 | new / inProgress / converted; Requirement Received counts as in progress (TQ-12) | 120 | 120 | 0 | **0** |
| D10 | seven funnel groups, names, meanings, colours, counts, bottleneck | 1,400 | 1,400 | 0 | **0** |
| D11 | action board summary, work list and overdue list (fields, order) | 2,172 | 2,164 | 8 (scope) | **0** |
| D12 | owner performance rows, risk, duplicate attempts (each legacy row and each Apex row once) | 880 | 880 | 0 | **0** |
| D13 | needs attention (categories, order, limit of 20) | 1,344 | 1,340 | 4 (scope) | **0** |
| **Total** | | **6,356** | **6,326** | **30** | **0** |

**The 30 explained differences, with evidence:**
1. **Exact Decimal versus float (18).** The source added deal values as JavaScript floats, for example `8150.650000000001` and `12900.449999999999`; Apex sums `value_next` in Decimal and returns `8150.65` and `12900.45`. This is the intended money fix (the brief requires `value_next`), and the differences are below half a paisa.
2. **Authored work outside the caller's scope is not counted (12).** In personal mode the source also reached leads where the person had only written a follow-up or requirement, even if the lead belonged to someone outside their scope. In the dataset, Eve (own scope) wrote follow-up F4 on Tara's lead L4; the source counts it in her work list and overdue alerts, Apex does not (follow-ups due 3 instead of 4 on her board). This is required by the brief ("counts and record identities never escape the caller's effective scope"), but it is a deliberate departure from the source, so **I need your approval** (decision 2 below).

**Not a difference but a rule:** deal money for a person who cannot see all of it. The source silently added 0 for each hidden deal; Apex returns `null`, shown as "Hidden", whenever any deal inside a figure is hidden. None of the five parity actors falls in that case (admins, managers and team leads hold `deals.amount.view`; the employee's scope is their own leads, so everything in it is theirs), so parity shows no difference; the case is proven separately in section 5.

## 4. Endpoint and response contracts
All four are `GET`, read-only, behind workspace access and `crm.workspace.open`, with `?mode=personal|team&dateRange=today|week|month|all` (defaults `personal`, `all`); an unknown value or field is 400; no role, department, team or owner is taken from the request. They write no audit, activity, event or notification (proven in section 7).
- **`/summary`**: `totalLeads, activeLeads, activeLeadsPercentage, newLeads, conversionRate, opportunityPipeline, opportunityValue, revenue, requirementsCaptured{total,new,inProgress,converted}, activeDeals{count,value}, leadFunnel[7]`, plus additive `convertedLeads` (the exact count behind D04), `moneyHidden`, and `meta{mode,dateRange,timezone,rangeStart}`. Money fields are a number or `null`.
- **`/action-board`**: `summary{callsDue,followupsOverdue,followupsDue,meetingsToday,requirementsPending}`, `overdueFollowups[]`, `workList[]` (time in the actor's zone, status Pending or Overdue), `meta`.
- **`/owner-performance`**: rows `{ownerId,ownerName,leads,followups,requirements,deals,risk,duplicateAttempts}`.
- **`/needs-attention`**: at most 20 items `{id,title,instruction,type,leadId}`, in a fixed order.
- **Time:** the actor's zone, falling back to Asia/Kolkata (Apex users carry no zone today, so it is Asia/Kolkata); today is a half-open local day; weeks start Monday; month starts on the 1st; proven at the Monday boundary to the second.
- **Never in a response:** password, migration columns, legacy Float, storage references, email or phone, archived leads. Duplicate-attempt counts add every valid imported source audit row (legacy table, historical events) and every valid Apex activity-log row (events since cutover), each once. They are different events with no shared stable identifier, so nothing is merged by time, user or any other guess; a duplicate created by the migration would be fixed in the migration mapping, not in Dashboard calculations.

## 5. RBAC, scope and money matrix (real entitlement service, real PostgreSQL, hand-counted expectations)
Fixed dataset: 19 leads (2 archived) over two departments and two teams, with leads exactly at the period boundaries, 13 deals, 14 follow-ups, 7 requirements and 8 audit rows.
| Actor | Team-mode leads | Personal | Money | Notes |
|---|---|---|---|---|
| Super Admin / Admin | 17 (everything, archived excluded) | own only | all numbers | counts match the hand count: 14 active, 82%, 9 new, 18% conversion, 6 pipeline = 17,227.30, revenue 12,900.45 |
| Manager (department scope) | 16 (not department B) | own only | all numbers | audit rows only for their department |
| Team Lead (team scope) | 14 (their team) | own only | all numbers | |
| Employee (own scope) | 8 (own leads) | own | own deals: 12,000.40 revenue, 5,075.85 pipeline | another person's deals never counted |
| Employee with a department scope override | the department | | | widened to the department and no further |
| Manager with `deals.amount.view` denied | department | | revenue, pipeline and active-deal value are `null` (counts real) | explicit denial takes effect |
| No CRM access, expired grant, not-yet-started grant, inactive user | 0 (the guard returns 403 or 401 first) | | | proven at the guard, the entitlement and the service |
Scope isolation: for every actor and period, every lead id on the work list, overdue list and alerts is inside their scope, and the personal-mode "authored work" never reaches a lead outside it. Periods (Super Admin): today 2, week 5 (the lead created exactly at the Monday boundary is in, one second earlier is out), month 12, all 17.

## 6. Frontend state and navigation matrix
- **Pages:** `/sales-crm` and `/sales-crm/dashboard` show the real Dashboard; the Dashboard menu item is no longer "pending". Direct URL and refresh work.
- **Widgets:** KPI strip, funnel with bottleneck, action board, owner performance (new Duplicates column), needs attention, and the four dashboard views (Sales, Lead, Deals, Activity) from one server payload.
- **States:** loading skeleton, empty ("no leads in this view yet"), retryable error, forbidden or access-revoked panel.
- **Refetch:** changing the Personal/Team switch or the period refetches all four endpoints; the switch appears only when the entitlement scope reaches beyond the person's own leads, never from a role name; a saved "team" choice is ignored for an own-scope person.
- **Account switch** remounts the Dashboard and drops the previous person's results. **Revocation** closes every dialog at once and shows the existing "Sales CRM access is turned off" gate with a way back to Apex OS Home.
- **Records:** work-list and alert rows are real links to `/sales-crm/leads?leadId=...`, KPI cards link to Leads, Requirements or Deals only where the person holds the action; otherwise plain text.
- **Quick Add** hands off to the existing Leads workflow (add lead needs `leads.create`; log activity needs `leads.activity.create` and `leads.view`, with the person's own scoped lead list from the server), and a double click navigates once.
- **Export and Share** package the server's payload only: hidden amounts are the word "Hidden", there are no role claims; verified in the unit tests and on the real share file.
- **Money:** "Hidden", never ₹0, where a figure is hidden; a person with nothing hidden and no deals sees a real zero.
- **Dialogs:** Quick Add, Export and Share (and the shared Export dialog used by Analytics) now run on the shared accessible dialog: focus trap, Escape, focus return, closes on revocation.
- **Removed fabricated content** the mock Dashboard carried: a hard-coded "up 12 percent vs last week", a quarterly revenue split made by multiplying revenue by 0.2, 0.3, 0.4 and 0.1, and a Converted count estimated from the rate (now the server's exact count).

## 7. Tests and real-PostgreSQL results
| Gate | Result |
|---|---|
| New backend unit and API spec | 1 suite, 59 passed (DTO matrix, guard actions, no workspace access 403, unknown fields 400, every formula and boundary, Monday week, month, today, three time zones, zero data, money rule, ordering and the limit of 20, read-only, and the audit cases: two attempts within two seconds are two in each store, a legacy row and a current row at equal or near-equal timestamps (0, 1, 600, 1999, 2000, 2001 ms) stay separate, wrong-action and non-FAILURE rows do not count, and the heuristic no longer exists in the source) |
| Real PostgreSQL, Dashboard matrix | 26 passed (two new: same-instant legacy and current rows are separate, wrong-action rows do not count): hand-counted dataset, 5 actors by 4 periods, scope isolation, hidden money, archived leads, duplicate-attempt reconciliation, requirement-status edge cases, Decimal precision, expired / future / inactive / no-access fail-closed, bounded queries, **every endpoint for every actor, mode and period leaves every table and every updatedAt untouched** |
| Real PostgreSQL, other suites | 13 / 9 / 7 / 18 / 39 / 11 / 16 passed (WP-12, owner picker and WP-14 included); schemas dropped |
| Source-to-Apex parity (rerun after the correction) | 6,356 field comparisons, 6,326 equal, 30 explained, **0 unexplained** (section 3) |
| Frontend | 50 suites, 519 passed (was 489): 28 Dashboard tests, API client tests, shell and route updates |
| WP-12 / WP-09 / WP-13 backend | 206 / 161 / 340 passed (WP-14 inside the Sales CRM suite) |
| Sales CRM backend | 57 suites, 1,479 passed |
| Full backend, 4 shards | 67/67/66/66 suites; 1,487 + 1,409 + 1,351 + 1,585 passed, 0 failed |
| Prisma validate, backend typecheck and emit, frontend typecheck, production build | valid, clean, clean, clean, rc 0 |
| Architecture | 308/308, check OK |
| Lint (changed files) | 0 errors in changed code (the same pre-existing `theme.tsx` error is the only one; backend shows 5 unused-parameter warnings on constructor parameters, as elsewhere) |

## 8. Performance (real PostgreSQL, disposable schema)
Volume: **5,019 leads, 47,074 activities, 15,014 follow-ups, about 3,350 deals** (every 17th lead has no activity), real entitlement and scope services, 12 timed runs per endpoint after a warm-up. Target: p95 under 1.5 s.
| View | Endpoint | Queries | p50 ms | p95 ms |
|---|---|---|---|---|
| Super Admin, team (all 5,019 leads) | summary | 6 | 147 | 573 |
| | action-board | 6 | 534 | 687 |
| | owner-performance | 14 | 400 | 535 |
| | needs-attention | 10 | 447 | 492 |
| Manager, team | summary / action board / owners / attention | 6 / 6 / 14 / 10 | 132 / 412 / 315 / 352 | 183 / 664 / 387 / 420 |
| Employee, team | same | 6 / 6 / 13 / 10 | 23 / 86 / 66 / 61 | 33 / 108 / 74 / 104 |
| Super Admin, personal | same | 3 / 3 / 9 / 6 | 4 / 5 / 7 / 14 | 5 / 8 / 8 / 23 |
Worst p95 is 687 ms, so the target is met without any optimisation beyond the bounded query design; the query count is fixed (at most 14) however many leads there are, and parity was proven before and after.

## 9. Browser evidence (disposable database, fake storage, no outbound calls)
- **1280:** manager (company scope): Personal/Team switch, Team shows 10 leads and money; periods today 5, week 5, month 10, all 10; keyboard Tab reaches the KPI links with a solid 2px focus outline; Quick Add opens by Enter, Tab stays trapped inside, Escape closes it and focus returns to the Quick Add button; a double click on "Continue to Add Lead" navigated once to the existing add-lead flow; no horizontal overflow.
- **375:** no horizontal overflow, every control at least 44px (after a CSS fix: the header buttons and selects were 26 to 37px), the owner table scrolls inside its own card, Quick Add, Export and Share fit the screen.
- **768:** no overflow, controls at least 44px, 600px dialogs fit.
- **Money:** the deal-closing user with amounts denied sees "Hidden" in Team mode and real zeros in Personal (no deals of their own); their share package contains `"revenue":"Hidden"`, no amounts and no role.
- **Employee:** no scope switch, six own leads, work list times in Indian time, an attention row opens the right lead.
- **Revocation:** with Quick Add open, denying the person's CRM access and refreshing closed the dialog and showed "Sales CRM access is turned off" with the way back to Apex OS Home. **Account switch:** signing out and in as another person showed that person's own data only. **Inactive user:** the next dashboard call returned 401, 200 again once reactivated. Direct URL and reload worked at every width.
- **API access by person:** admin and manager see 10 leads in Team mode; sales users see only their own; a user with no CRM access gets 403; bad queries are 400.

## 10. Exact changed and new files
**Modified (22):** `backend/src/modules/business/sales-crm/sales-crm.module.ts`; `backend/test/unit/sales-crm-frontend-gating.spec.ts`; Dashboard package: `docs/README.md`, `DashboardHeader.tsx`, `LeadFunnel.tsx`, `NeedsAttention.tsx`, `OwnerPerformance.tsx`, `QuickAdd.tsx`, `SalesCrmDashboard.tsx`, `SalesDashboard.tsx`, `ShareModal.tsx`, `TodayActionBoard.tsx`, `TopKpiStrip.tsx`; shared: `api/index.ts`, `components/ExportModal.tsx`, `styles/dashboard.module.css`, `shared/index.ts`; shell: `components/Topbar.tsx`, `lib/crm-routes.ts`, `__tests__/crm-routes.test.ts`, `__tests__/PipelineRedirect.test.tsx`. **Deleted:** `shared/frontend/lib/dashboard-calculations.ts`.
**New (12):** backend `dashboard/` (`dashboard.constants.ts`, `dashboard-time.ts`, `dashboard-formulas.ts`, `dashboard.service.ts`, `dashboard.controller.ts`, `dto/dashboard-query.dto.ts`) and `test/unit/sales-crm-wp16-dashboard.spec.ts`; frontend `dashboard/frontend/lib/dashboard-view.ts`, `dashboard/frontend/__tests__/Dashboard.test.tsx`, `shared/shared/types/dashboard.ts`, `shared/frontend/api/sales-crm-dashboard-api.ts`, `shared/frontend/api/__tests__/dashboard-api.test.ts`.

## 11. Decisions (all approved) and remaining notes
1. Hidden money is `null` and shown as "Hidden", never a partial sum or zero; counts stay visible. Approved.
2. Personal-mode authored work never reveals or counts a lead outside the caller's effective scope; the 12 scope differences from the source are approved security corrections. Approved.
3. Former-owner read grants do not make leads part of Dashboard totals. Approved.
4. Duplicate-attempt audit visibility follows the existing `crm.audit.view` rule (own attempts only without it), never role names. Approved.
5. **Correction applied:** the two-second reconciliation (`DUPLICATE_ATTEMPT_DEDUPE_MS` and timestamp-proximity merging) is removed. Each valid legacy row and each valid current row counts once; no exact-key reconciliation exists because the current activity log carries no key shared with the legacy table. Regression tests added (59 unit and 26 real-PostgreSQL), and D12 parity rerun on a dataset that keeps history legacy-only and new events current-only.
6. The live Dashboard is the default landing page for every user with workspace access and `crm.workspace.open`, and the Pipeline fallback. Approved.
7. Ownerless leads are "Unassigned"; creatorless follow-ups count against the lead's owner; follow-ups without a due time are excluded. Approved.
8. Deterministic order: creation time, then id. Approved.
9. The shared accessible Export dialog is the baseline WP-17 Analytics must reuse. Approved and recorded here.
10. Share packages only the server-redacted payload the person can see (no hidden amounts, role claims, out-of-scope identifiers, contact details or mock Analytics profiles). Approved.
11. Time zone: the user's if it ever exists, otherwise Asia/Kolkata. Approved.
12. The parity harness (verbatim source files and in-memory database) is not committed and has been deleted. The WP-16 formula tests, the real-PostgreSQL tests and the field-by-field results in this report remain. A sanitised golden-fixture harness can be planned separately.
13. The fabricated "up 12%" trend, the quarterly revenue split and the rate-based conversion estimate stay removed. Approved.
- **Pre-existing, not touched:** `theme.tsx` lint error, 38px shared-dialog buttons (WP-20), `.env` test dependence.
- **Note:** the real-PostgreSQL test files live in the session scratch folder (as for every earlier work package), not in the repository.

## 12. Commits (made locally, explicit paths, each independently built and tested before committing)
| # | Hash | Message | Files | Lines |
|---|---|---|---|---|
| 1 | `965b56cd` | feat(sales-crm): add dashboard backend | 8 | +866 / -2 |
| 2 | `867b81c6` | feat(sales-crm): activate dashboard on real data | 26 | +1,111 / -1,080 |
Total over `2fc03255`: 34 files, +1,977 / -1,082.
- **Commit 1:** `backend/src/modules/business/sales-crm/dashboard/` (`dashboard.constants.ts`, `dashboard-time.ts`, `dashboard-formulas.ts`, `dashboard.service.ts`, `dashboard.controller.ts`, `dto/dashboard-query.dto.ts`), `sales-crm.module.ts`, `backend/test/unit/sales-crm-wp16-dashboard.spec.ts`. State verified alone: backend typecheck clean, Sales CRM backend 57 suites / 1,479 passed, frontend typecheck clean.
- **Commit 2:** `sales-crm-frontend-gating.spec.ts`; Dashboard package `docs/README.md`, ten components (`DashboardHeader`, `LeadFunnel`, `NeedsAttention`, `OwnerPerformance`, `QuickAdd`, `SalesCrmDashboard`, `SalesDashboard`, `ShareModal`, `TodayActionBoard`, `TopKpiStrip`), `lib/dashboard-view.ts`, `__tests__/Dashboard.test.tsx`; shared `api/index.ts`, `api/sales-crm-dashboard-api.ts`, `api/__tests__/dashboard-api.test.ts`, `components/ExportModal.tsx`, `styles/dashboard.module.css`, `shared/index.ts`, `types/dashboard.ts`, deletion of `lib/dashboard-calculations.ts`; shell `Topbar.tsx`, `crm-routes.ts`, `crm-routes.test.ts`, `PipelineRedirect.test.tsx`. State verified: frontend 50 suites / 519 passed, frontend typecheck clean, webpack compile succeeded.
- **Not committed:** this report, the seven older plan documents and patch, `outputs/`.

## 13. Final validation, cleanup and confirmations
- Final run on the committed content: Prisma validate valid; backend typecheck and emit clean; frontend typecheck clean and production build rc 0; architecture 308/308 and check OK; WP-12 206, WP-09 161, WP-13 340, WP-14 and WP-16 inside the Sales CRM suite (1,479); full backend 4 shards all green; real PostgreSQL 13 / 9 / 7 / 18 / 39 / 11 / 16 / 26 passed; frontend 519 passed; lint 0 errors in changed code (backend shows 5 unused-parameter warnings on constructor parameters); the only lint error anywhere is the pre-existing `theme.tsx` one.
- **Final HEAD** `867b81c6`, tracked tree clean, nothing staged; the only untracked paths are the seven older plan documents and patch, `outputs/`, and this report.
- Nothing was pushed, fetched, merged, deployed or applied to a shared database; no schema, migration, dependency or lockfile change; the source repository was only read; no production or staging access; Cloudinary untouched.
- All disposable schemas dropped, QA servers (3100, 3101) stopped, scratch exports, compiled output, build folders and the parity harness deleted.
