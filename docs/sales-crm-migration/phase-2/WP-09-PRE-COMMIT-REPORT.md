# WP-09 pre-commit report: leads backend parity

Date: 2026-11-04. Baseline: `3d3808dc feat(sales-crm): master data` (branch `feat/sales-crm-access-foundation`). **Nothing is committed, staged or pushed. No remote command was run.** WP-09 is backend and backend tests only: no schema, migration or frontend change.

## 1. Exact files changed

**New backend source (29)**

- `followups/` (5): `followup-lifecycle.service.ts`, `followup-logic.ts`, `followup-recalculate.ts`, `followup-time.ts`, `stage-followup-mapping.ts`
- `leads/` (12): `lead.constants.ts`, `lead-identity.ts`, `lead-access.policy.ts`, `lead-activity-clock.ts`, `lead-includes.ts`, `lead-response.mapper.ts`, `lead-ownership.recorder.ts`, `lead-stage.service.ts`, `lead-activity.service.ts`, `lead-call-log.service.ts`, `lead-notes.service.ts`, `lead-columns.service.ts`
- `leads/dto/` (12): `crm-id.decorator.ts`, `date-time.constants.ts`, `create-lead`, `update-lead`, `lead-list-query`, `check-lead-identity`, `stage-change`, `create-activity`, `update-activity`, `create-call-log`, `create-note`, `update-columns`

(all under `backend/src/modules/business/sales-crm/`)

**Changed backend source (7)**

- `sales-crm/leads.controller.ts`, `sales-crm/leads.service.ts`, `sales-crm/sales-crm.module.ts`
- `sales-crm/common/sales-crm-lifecycle-events.ts` (complete catalogue), `sales-crm/common/sales-crm-errors.ts` (2 codes)
- `backend/src/common/services/sales-access.service.ts` (live grants, archived-lead exclusion, read-only grant access, user-aware search/filters)
- `backend/src/modules/core/users/lifecycle/user-lifecycle.service.ts` (one line: archived leads no longer count as open)

**Tests**: 10 new specs and 1 helper (`backend/test/helpers/sales-crm-wp09-fixtures.ts`); 3 existing specs updated (fixtures and new route cases only, no assertion removed): `sales-crm-access-guard.spec.ts`, `sales-crm-wp02-access.spec.ts`, `sales-crm-wp07-common.spec.ts`.

**Docs**: `03-BACKEND-MODULE-AND-API-PLAN.md`, `05-RBAC-FUNCTION-ACTION-SCOPE-PLAN.md`, `06-WORKFLOW-IMPLEMENTATION-PLAN.md`, `10-IMPLEMENTATION-SEQUENCE.md`. The four untracked planning documents were updated with the approved decisions (and two plan errors corrected, see section 5). They stay unstaged.

## 2. Source-to-target reuse report

| Source | Target | Category | Adapter made |
| --- | --- | --- | --- |
| `lead.constants.ts` | `leads/lead.constants.ts` | REUSE_AS_IS | + capture-stage list, redaction marker |
| `stage-followup-mapping.ts` | `followups/stage-followup-mapping.ts` | REUSE_AS_IS | none |
| `followup-logic.ts` | `followups/followup-logic.ts` | REUSE_AS_IS | none |
| `lead-identity.ts` | `leads/lead-identity.ts` | PORT | Nest exceptions kept; `phoneRows` and a text normaliser added |
| `followup-recalculate.ts` | `followups/followup-recalculate.ts` | PORT | `followUp` model, ignores rows with no `dueAt` |
| `followup-lifecycle.service.ts` | `followups/followup-lifecycle.service.ts` | PORT | `SalesCrmEventsService`; dual-writes the Kolkata date/time strings |
| `lead-access.service.ts` | `leads/lead-access.policy.ts` + `SalesAccessService` | EXTEND | Admin edit (C-5); contact rule (section 4); real grant query |
| `lead-scope.service.ts` | not ported | EXTEND | Apex entitlement scope already provides it |
| `leads.service.ts` list/detail/create/update/remove | `leads.service.ts` | EXTEND/PORT | Apex field names; phones via `SalesCrmLeadPhone`; soft delete |
| `leads.service.ts` `changeStage` | `leads/lead-stage.service.ts` | PORT | idempotency via `SalesCrmIdempotencyService`; compare-and-set; 501 gate |
| `leads.service.ts` activity methods | `leads/lead-activity.service.ts` | PORT | legacy Apex body kept |
| `leads.service.ts` `addCallLog` + DTO | `leads/lead-call-log.service.ts` | PORT | per-user idempotency key; phones from phone rows |
| `leads.service.ts` `addNote`, columns | `lead-notes.service.ts`, `lead-columns.service.ts` | PORT | note stored in `SalesCrmLeadNote` |
| lead response mappers | `leads/lead-response.mapper.ts` | PORT | Apex names, `null` redaction |
| 11 lead DTOs | `leads/dto/*` | PORT | `@IsUUID` replaced by `@IsCrmId` (cuid); Apex field names |
| `leads.controller.ts` | `leads.controller.ts` | EXTEND | actions per route, static routes before `:id` |

Not ported (out of scope): follow-up, requirement and deal service methods (WP-11/12/14), `lead-import.service.ts` (WP-15).

## 3. Behaviour implemented

- **Routes**: 9 new (`GET/PUT /leads/columns`, `POST /leads/identity-check`, `PATCH /leads/:id` alias, `POST /:id/stage-change`, `GET /:id/activities`, `POST /:id/call-logs`, `PATCH`/`DELETE /:id/activities/:activityId`, `POST /:id/notes`) and 6 extended (list, detail, create, update, archive, add activity). Existing owner, bulk, follow-up, requirement and deal routes keep their paths and free-form bodies.
- **List (D09-1)**: legacy array unless `page`/`pageSize` is sent, then `{ items, total, page, pageSize }`; sort, filters, `scope=personal`, `overdueOnly`; contact search only where the caller may see the data.
- **Response (D09-2)**: Apex field names kept; `access` block and new fields added; internal columns hidden.
- **Create/update**: LinkedIn leads without phone; phones in `SalesCrmLeadPhone`; admin-only owner assignment kept; tags dual-written to both columns; company link checked; unknown fields rejected.
- **Duplicates (D09-3)**: a normalised-phone match is a 409 (also against the legacy phone columns, see section 4); email and company+contact matches create an OPEN duplicate candidate, return a warning and never block. Recording is idempotent under a transaction advisory lock.
- **Stage change (D09-5/6/11)**: needs `leads.update` only; Level 3(A)/4(A) with a requirement title returns `501 SALES_CRM_REQUIREMENT_CAPTURE_PENDING` after authorisation and before any read of the idempotency key, transaction or write; idempotent retry; wrong follow-up type/date rejected; stage compare-and-set returns `409 SALES_CRM_STAGE_CONFLICT`.
- **Archive (D09-8)**: admins only; stamps `deletedAt`; children kept; every query, the user-lifecycle open-leads check and the former-owner grants ignore archived leads; permanent user deletion still reassigns them. No restore.
- **Owner change and bulk reassign (D09-9)**: compare-and-set, ownership history, former-owner grant and an "Owner Changed" activity in one transaction; bulk ignores grants when choosing leads and skips leads already with that owner.
- **Former-owner access**: read-only everywhere (writes through `findAccessibleLead` refuse a grant-only caller with 403).
- **Activities, call logs, notes, columns**: sensitive text flagged and redacted; edit/delete need `leads.sensitive.edit` (admin-only); call-log idempotency per user and key; follow-up completion guarded.
- **Events (D09-10)**: 19 notifying codes unchanged; 27 new audit-only codes (46 total).
- **Existing follow-up route**: same body, now also stores `dueAt` and refreshes the lead's next follow-up.

## 4. Points that need your confirmation

1. **Contact visibility (D09-7).** The approved rule said `leads.contact.view` plus owner/Admin/former-owner eligibility. Read literally as "action AND relationship", **no ordinary owner would see their own leads' contacts**, because no function baseline grants `leads.contact.view` (verified in `FUNCTION_ACTIONS`) and the source rule has no permission check. Implemented: Admin, the owner and a former owner always see contact data; `leads.contact.view` additionally reveals it on in-scope leads when explicitly granted. Docs 05 updated to say so.
2. **Redacted fields**: email, phone, alternate phone (doc 05 §6). The source also hides several company fields; widening is a one-line change.
3. **Company duplicate = same company and same contact name** (a company alone would flag every second contact at a company).
4. **Phone rows for older leads**: leads created before WP-05 have no `SalesCrmLeadPhone` rows, so the duplicate check also compares the legacy raw phone columns. A backfill is a data task for the migration engine, not WP-09.
5. **Activity name**: new leads keep Apex's "Created" opening activity (the source calls it "Lead Created").
6. **Create idempotency header**: the source supports one on lead creation; not in the approved plan, not added.

## 5. Test commands and exact results

| Command | Result |
| --- | --- |
| `npm run test:unit` (full backend, config includes `src` specs) | **228 suites / 4,850 tests passed** (was 218 / 4,647 at WP-08) |
| `npx jest test/unit/sales-crm` | 20 suites / 503 tests passed |
| New WP-09 specs only | 10 suites / 162 tests: logic 13, DTO 15, redaction 10, scope 13, stage 27, leads 36, activity 23, concurrency 5, lifecycle 10, API 10 |
| Existing guard spec | 40 new route cases (new routes: 401, 403, 403 without action, allowed for ADMIN); no assertion removed |
| `npx tsc --noEmit -p tsconfig.json` (backend) | passed |
| `npx tsc -p tsconfig.json --outDir <scratch> --incremental false` (backend build) | passed |
| `npx prisma validate` / `prisma format --check` | passed / passed (no schema change) |
| `npm run architecture:check` | OK, no boundary violations |
| `frontend: npm run typecheck` / `npm run build` | passed / passed (regression only) |
| `npm run lint` (backend) | **0 errors, 950 warnings**; the WP-08 baseline was 918. The +32 are the repo's `no-unused-vars` rule firing on NestJS constructor parameter properties (the same pattern appears across the existing baseline); my real unused imports were removed |
| Real PostgreSQL proof (not part of the commit) | 12 of 12 passed on a throwaway schema `apex_wpv_wp09db` cloned from the local clone and migrated through WP-06; the schema was dropped afterwards |

The PostgreSQL proof ran against a disposable schema, because the dedicated integration database (`127.0.0.1:55432`) is not running. It exercised the real services against real tables: lead creation and phone/duplicate rules, concurrent creates recording one duplicate candidate, two overlapping stage changes (one wins, one 409, one activity), idempotent stage retry and conflicting reuse, the 501 gate writing nothing, call-log replay, redaction, owner change with history and grant, read-only former-owner access and grant revocation, bulk reassignment, the legacy follow-up dual write, archival, paging, and the user-lifecycle open-leads count. **It found and I fixed a real defect**: `pg_advisory_xact_lock` returns `void`, which `$queryRaw` cannot read, so the first version of the duplicate-candidate lock would have failed in production; it now uses `$executeRaw`.

Concurrency tests inside the repo (`sales-crm-wp09-concurrency.spec.ts`) use an in-memory store that evaluates compare-and-set clauses, so they prove the guarded statements and the reaction to a lost race; the PostgreSQL proof above is what proves the database behaviour. I did not add a PostgreSQL-backed spec to the repository because the project's `test:int` suites require the dedicated database and its guard; say if you want one added there.

## 6. Pre-existing failures

None in the backend suite. Frontend lint has the known baseline (60 errors, 17 warnings, per the WP-08 report) and was not run for this backend-only change.

## 7. Confirmation of scope

- No Prisma schema, migration, seed or generated-client change (`prisma validate` and `format --check` pass; `git status` shows nothing under `backend/prisma/`).
- No frontend or `platforms/` change (`git status` shows none).
- No database was changed except the disposable schema, which was dropped; no backup was needed because nothing was migrated.
- The standalone CRM was only read; its status output is byte-identical to the start.
- WP-10, WP-11, WP-12 and WP-13 were not started.

## 8. Git diff summary

Modified 14 files (10 source/test, 4 docs); 17 untracked paths (29 new source files in 2 folders, 10 specs plus 1 helper, and the 4 planning documents). Source and test diff: about 620 insertions and 300 deletions in the modified files, plus the new files.

## 9. Proposed local commit

Message: `feat(sales-crm): leads backend parity`

Stage exactly: the 29 new source files (`followups/`, `leads/`, `leads/dto/`), the 7 changed source files, the 10 new specs and the helper, the 3 updated specs, and the four corrected Phase 2 documents (03, 05, 06, 10). Leave the four planning documents unstaged, as instructed. If you want this report in the repository like the WP-07 and WP-08 reports, add `WP-09-PRE-COMMIT-REPORT.md` as well.

**Approval requested before committing.** WP-11 will not start automatically.
