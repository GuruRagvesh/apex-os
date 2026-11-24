# WP-17 Sales CRM Analytics: pre-commit report

Date: 17 November 2026  
Baseline: `fb6fe5e2` (`feat(sales-crm): activate server imports and master exports`)  
State: implementation complete; nothing staged or committed; nothing pushed or deployed; no shared database touched.

## 1. Outcome

WP-17 replaces the mounted Analytics mock surface with the real Sales CRM Analytics workspace while leaving the older mock components in the repository unmounted. The implementation ports the standalone CRM formulas and UI patterns, adapts access to Apex entitlements and cuid identifiers, uses exact Decimal deal values, and reuses the WP-15 export audit/download pattern.

There is no Prisma schema change, migration, dependency change or lockfile change.

## 2. Approved decisions implemented

1. Every Analytics route requires Sales CRM workspace access and `analytics.view`; role names are not authorization inputs.
2. Managers can use every view, limited by their evaluated entitlement scope.
3. Existing mock screens remain in the repository but are no longer mounted.
4. Export JSON strips internal record identifiers; authorized API responses retain the identifiers required for drilldown.
5. Both `Created` and `Lead Created` identify lead creation. System activities are excluded from engagement calculations.
6. Deal money reads `value_next`. A figure containing money the caller cannot view is `null`, rendered as `Hidden`; it is never a misleading partial total.
7. Drilldown uses the shared accessible dialog behavior rather than the source side drawer.
8. Period boundaries use the caller's time zone with `Asia/Kolkata` fallback and an inclusive end date.

## 3. Backend contract

All routes are read-only except that export records its required export log and audit event.

| Method and path | Purpose |
|---|---|
| `GET /api/sales-crm/analytics/filter-options` | Accessible users, teams and filter choices |
| `GET /api/sales-crm/analytics/overview` | Overview cards, funnels, activity and outcome analysis |
| `GET /api/sales-crm/analytics/managers` | Manager and owner performance |
| `GET /api/sales-crm/analytics/lifecycle` | Lead lifecycle, ageing and transition analysis |
| `GET /api/sales-crm/analytics/drilldown` | Scope-checked records behind a selected metric |
| `GET /api/sales-crm/analytics/export` | Server-built, audited JSON attachment |

The service uses the existing Sales CRM scope resolver. Former-owner read grants do not enlarge Analytics totals. Duplicate attempts follow the existing `crm.audit.view` rule: callers without that action see their own attempts only. Legacy and Apex duplicate-attempt records are each counted once because the stores have no stable cross-store key; no time-proximity heuristic is used.

The export response is `private, no-store`, `nosniff`, exposes only the attachment filename header, and contains no internal ids. Exactly one export log and one audit event are written per successful export.

## 4. Frontend

- The live Analytics route now loads the server workspace instead of mock calculations.
- Views: Overview, Manager analysis and Lead lifecycle.
- Filters, loading, empty, denied and error states are server-driven.
- Drilldowns use the accessible dialog with focus trap, Escape close and trigger-focus return.
- Export uses an accessible dialog and the typed API client.
- Money redaction renders `Hidden`, never zero.
- Existing mock Analytics files remain present but unmounted, as approved.

## 5. Source parity

The standalone CRM Analytics calculations were run byte-identically against the same controlled dataset as Apex.

- Comparisons: **63,625**
- Equal: **63,625**
- Unexplained differences: **0**

Adaptations were limited to the approved Apex contracts: entitlement scope, cuid-compatible validation, `Created` activity naming, exact Decimal values, money redaction and system-activity exclusion.

## 6. Performance

Dataset: 5,000 leads, 50,195 activities and 15,160 follow-ups.

- Target: p95 no greater than 1.5 seconds.
- Worst measured p95: **959 ms** (`company / year / managers`).
- Company/month overview: 944 ms.
- Company/month managers: 563 ms.
- Company/year overview: 838 ms.
- Department/year managers: 711 ms.
- Own/year managers: 167 ms.

The first implementation exceeded the target because every view loaded broad datasets. Loaders were narrowed to only the rows and columns used by each view, and independent queries were parallelized. Parity remained 63,625/63,625 after the optimization.

## 7. Browser verification

Run against the real local backend on a disposable PostgreSQL schema; no outbound integration was used.

- Analytics loaded real Overview, Manager analysis and Lifecycle data.
- 375, 768 and 1280 px: no horizontal page overflow.
- Mobile Export and Refresh controls measured 44 px high.
- Drilldown focus entered the dialog; Escape closed it and returned focus to the trigger.
- Export completed as a local attachment through the real API flow.
- A money-denied manager with department scope saw `Hidden`.
- Mid-session removal of the Analytics function was refused on the next refresh with the access-change message.
- Account switching did not retain the previous account's Analytics result.

The disposable entitlement changes and schemas were removed afterwards. QA servers and exact process trees started for this run were stopped.

## 8. Validation

| Gate | Result |
|---|---|
| WP-17 unit tests | 3 suites, 47 passed |
| Real PostgreSQL WP-17 matrix | 15 passed; disposable schema dropped |
| Source parity | 63,625/63,625 equal |
| Sales CRM backend | 61 suites, 1,552 passed |
| Full backend regression | 270 suites, 5,905 passed across four shards |
| Frontend | 55 suites, 548 passed |
| Backend typecheck and emit/build | clean |
| Frontend typecheck and production build | clean |
| Prisma validate | valid |
| Architecture test/check | 308/308; no boundary violations |
| Frontend changed-file lint | 0 errors, 0 warnings |
| Backend changed-file lint | 0 errors; 8 existing Nest constructor-parameter false positives |
| `git diff --check` | clean |

## 9. Scope

WP-17 consists of 36 application/test paths: 28 new and 8 modified.

### Backend calculations and contracts

- `backend/src/modules/business/sales-crm/analytics/analytics.constants.ts`
- `backend/src/modules/business/sales-crm/analytics/analytics.types.ts`
- `backend/src/modules/business/sales-crm/analytics/analytics-time.ts`
- `backend/src/modules/business/sales-crm/analytics/analytics-metrics.ts`
- `backend/src/modules/business/sales-crm/analytics/analytics-overview.ts`
- `backend/src/modules/business/sales-crm/analytics/analytics-managers.ts`
- `backend/src/modules/business/sales-crm/analytics/analytics-lifecycle.ts`
- `backend/src/modules/business/sales-crm/analytics/dto/analytics-query.dto.ts`

### Backend routes and export

- `backend/src/modules/business/sales-crm/analytics/analytics.service.ts`
- `backend/src/modules/business/sales-crm/analytics/analytics.controller.ts`
- `backend/src/modules/business/sales-crm/analytics/analytics-export.service.ts`
- `backend/src/modules/business/sales-crm/sales-crm.module.ts`
- `backend/src/common/services/sales-access.service.ts`

### Backend tests

- `backend/test/unit/sales-crm-wp17-metrics.spec.ts`
- `backend/test/unit/sales-crm-wp17-analytics.spec.ts`
- `backend/test/unit/sales-crm-wp17-export.spec.ts`
- `backend/test/unit/sales-crm-frontend-gating.spec.ts`

### Frontend workspace and shared contract

- New Analytics workspace components, tests, view helper and production stylesheet under `platforms/business/sales-crm/analytics/frontend/`.
- Typed Analytics API client and test under `platforms/business/sales-crm/shared/frontend/api/`.
- Shared Analytics response types and index exports.
- Analytics route activation and route tests.
- `SalesCrmAnalytics.tsx` reduced to the thin live-workspace entry point.

Existing untracked phase plans/reports, `WP-11A-EXACT-DIFF.patch` and `outputs/` are outside WP-17 and remain untouched.

## 10. Proposed local commits

After approval, create four local commits by explicit-path staging. Shared files such as `sales-crm.module.ts` will be written/staged in the required cumulative variant so every exported commit state builds and tests independently.

1. `feat(sales-crm): add analytics calculations`
   - constants, types, time, metrics, overview, manager and lifecycle calculations; calculation tests.
2. `feat(sales-crm): add analytics read endpoints`
   - query DTO, scope helpers, service, controller registration and read-route tests.
3. `feat(sales-crm): add analytics export`
   - export service, WP-15 audit/download integration and export tests.
4. `feat(sales-crm): activate analytics workspace`
   - API client/types, production workspace, accessible dialogs, route activation and frontend tests.

Before each commit: export that exact cumulative state, run its relevant typecheck/tests/build, inspect the staged file list and diff, and stop on the first failing gate.

## 11. Stop gate

WP-17 is implemented and verified but **not committed**. Approval is required before creating the four local commits. Push, deployment and any shared-database action remain separately prohibited without explicit approval.
