# WP-08 pre-commit report: master data and Database page

Date: 2026-11-04. Local-only work. Nothing was committed or pushed, no remote command ran, and no database or migration was changed.

## Baseline

- Branch: `feat/sales-crm-access-foundation`
- Starting HEAD: `22f28bc18bb1bfce44ff7c7da664df0ef2cbe4fe`
- Starting tree: clean
- Standalone CRM and supporting folders were read only.

## Implemented

- Added the six-collection master-data controller/service for clients, contacts, trainers, vendors, service lines and lead-master records.
- Added company search/cache endpoints using only Apex data; no external company provider is called.
- Applied the central Sales CRM workspace guard and the approved `database.view`, `database.manage`, `database.archive` and `leads.create` actions.
- Applied the existing `SalesAccessService.buildMasterMutationCheck` to changes; request bodies cannot supply authority.
- Mutations and their audit entries share one database transaction.
- Added a source-compatible snake-case API adapter over the Apex Prisma models.
- Replaced the Database page's mock state, role-only gates and local mutation/audit logic with real Apex API calls and backend entitlement actions.
- Import is visibly deferred to WP-15 and cannot change local state.
- Database is marked `migrated: true`; the mock data file remains untouched but is no longer imported by the page.

## Routes

| Method | Route | Action |
| --- | --- | --- |
| GET | `/api/sales-crm/database/:collection` | `database.view` |
| POST | `/api/sales-crm/database/:collection` | `database.manage` |
| PATCH | `/api/sales-crm/database/:collection/:id` | `database.manage` |
| POST | `/api/sales-crm/database/:collection/:id/archive` | `database.archive` |
| GET | `/api/sales-crm/companies/search` | `leads.create` |
| POST | `/api/sales-crm/companies/cache` | `leads.create` |

## Validation

- Focused WP-08 tests: 8/8 passed.
- Sales CRM tests: 300/300 passed (10 suites).
- Full backend tests: 4,647/4,647 passed (218 suites).
- Backend typecheck: passed.
- Frontend typecheck: passed.
- Backend TypeScript build: passed (`npx tsc -p tsconfig.json`).
- Frontend production build: passed (50 routes).
- Prisma validate: passed.
- Architecture check: passed, no boundary violations.
- Backend lint: 0 errors, 918 pre-existing warnings (unchanged baseline).
- `git diff --check`: passed.

## Environment-only findings and remaining gates

- `prisma generate` is temporarily blocked by Windows holding `node_modules/.prisma/client/query_engine-windows.dll.node`; WP-08 changes no Prisma schema, the existing generated client typechecks, and `prisma validate` passes. Several Node processes are active; none was stopped without approval.
- Full frontend lint has a pre-existing baseline of 60 errors and 17 warnings, mainly React hook/ref rules outside WP-08. The production build and frontend typecheck pass. Platform files are outside that ESLint base and are ignored by a targeted invocation.
- No integration database was modified or used. The ported service/controller behaviour is covered by unit tests, but the local integration-DB and authenticated browser matrices remain to be run before commit approval if credentials and a disposable database are available.
- Import/export remains WP-15. Dedicated Clients/Trainers pages and their child records remain WP-13.

## Proposed local commit

After the remaining environment gates are accepted or completed, stage only the files listed by `git status` for WP-08 and propose:

`feat(sales-crm): master data`

Do not push.
