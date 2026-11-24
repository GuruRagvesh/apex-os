# WP-09 — Leads backend parity: implementation plan

Status: **APPROVED 2026-11-04 (decisions in section 26). Implementation released for WP-09 only.**
Date: 2026-11-04. Baseline: `3d3808dc feat(sales-crm): master data` (branch `feat/sales-crm-access-foundation`, tree clean).
Companion documents: `WP-11-IMPLEMENTATION-PLAN.md`, `WP-12-IMPLEMENTATION-PLAN.md`, `WP-09-11-12-COORDINATED-PLAN.md`.

Path shorthand used in this document:

- `SC/` = `backend/src/modules/business/sales-crm/`
- `SRC/` = `Pre_Sales_CRM/backend/src/` (read-only source CRM)
- `FE/` = `platforms/business/sales-crm/`

Decision IDs (`D09-n`) are listed in section 22. Where a section says "see D09-n", the choice shown is only the recommendation.

---

## 1. Purpose and business result

Give the Apex Leads API the behaviour of the standalone CRM's Leads API, on Apex identity, scope and data, so that WP-10 can wire the Leads UI to it and WP-22 can migrate lead history into it.

After WP-09, on the backend only:

- a lead can be created, read, listed (paged, filtered, searched), updated and soft-deleted with source-equivalent rules;
- the stage-change workflow works, including the automatic follow-up for the six follow-up stages and an idempotent retry;
- activities, call logs and notes work, including sensitive-text flagging and call-log idempotency;
- identity (duplicate) checking uses normalised phones through `SalesCrmLeadPhone`;
- record scope, former-owner grants, contact-data redaction, 404/403 behaviour and audit are enforced on the server;
- column preferences are stored per user.

No visible frontend change is part of WP-09. The Leads UI keeps running dark behind `NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED` until WP-10.

## 2. Verified dependencies

| Dependency | State (verified in the repository) | Needed for |
| --- | --- | --- |
| WP-02 access catalogue, entitlement, guard | Committed. 37 actions in `SC/access/sales-crm-access.constants.ts`; guard semantics: actions = all of, functions = any of. | Every route |
| WP-05 Schema C | Committed (`96c475ff`). Lead extension, `LeadActivity`/`FollowUp` extensions, `SalesCrmLeadPhone`, `SalesCrmLeadNote`, `SalesCrmLeadAccessGrant`, `SalesCrmLeadOwnershipHistory`, `SalesCrmLeadColumnPreference`. | Persistence |
| WP-06 Schema D | Committed (`2e992ce4`). Requirement and Deal extensions; `SalesCrmImportBatch`. | Stage change needs `Requirement` only when WP-12 lands |
| WP-07 common services | Committed (`af1ced09`). `SalesCrmAuditService`, `SalesCrmEventsService`, `SalesCrmIdempotencyService`, `SalesCrmNotificationService`, realtime. | Audit, events, idempotency |
| WP-08 master data | Committed (`3d3808dc`). Company search and clients as `SalesCrmClient` rows; `Lead.companyId` links to `SalesCrmClient`. | `companyId` validation |
| WP-10 Leads UI wiring | **Not started. Not required by WP-09.** | Consumes WP-09 |
| WP-11, WP-12, WP-13 | Not started. WP-09 must not depend on them (see 21). | — |

Two coupling facts found while reading the source, which change the doc 10 boundaries (decisions D09-4 and D09-5):

1. The source `changeStage` and `addFollowup` both call `FollowupLifecycleService.processLifecycle` (`SRC/leads/followup-lifecycle.service.ts`); `addActivity` and `addCallLog` handle their follow-up inline. (Corrected during implementation: the first draft listed all three.) Doc 10 puts that service in WP-11, but WP-09 cannot ship stage change without it, so it moves into WP-09 (D09-4).
2. The source `changeStage` calls `RequirementCreationService` for stages Level 3(A) and Level 4(A) when `stageDetails.requirementTitle` is set. That service belongs to WP-12, which is blocked.

## 3. Current Apex state (what exists today)

| Area | Today (file) | Gap against the source |
| --- | --- | --- |
| Controller | `SC/leads.controller.ts` (82 lines): `GET /`, `GET /:id`, `POST /`, `PUT /:id`, `PATCH /bulk`, `PATCH /:id/owner`, `POST /:id/activities`, `POST /:id/followups`, `POST /:id/requirements`, `POST /:id/deals`, `DELETE /:id`. All bodies are `any`. | No stage-change, identity-check, call-log, notes, activity edit/delete, columns, activity list routes. |
| Service | `SC/leads.service.ts` (397 lines) over `SalesAccessService` and `EventLoggerService`. | No DTOs; no transactions; no idempotency; events are fire-and-forget (`.catch(() => {})`); audit is `EventLoggerService`, not `SalesCrmAuditService`. |
| List | Returns an **unpaginated array** (`findMany`, ordered by `createdAt`). | Source returns `{ items, total, page, pageSize }` with sort, filters, overdue filter. |
| Scope | `SalesAccessService.buildLeadWhereForUser` applies COMPANY/DEPARTMENT/TEAM/OWN from the entitlement snapshot; fails closed; `findAccessibleLead` gives 404 on read and 403 on write. | `activeLeadGrantIds` is still a **stub returning `[]`** ("WP-05 replaces this stub"): WP-05 delivered the table only, so former-owner access is not active. No `deletedAt` filter anywhere. |
| Delete | `remove` is a **hard delete** (admins only; cascades the lead's children). | Source archives (`deletedAt`). |
| Duplicates | `assertNoDuplicate` rejects a lead when **email, phone or alternate phone** matches (raw string equality, case-insensitive email). | Source checks normalised phones only; email stays non-unique (approved decision 20). |
| Redaction | None. Email and phone are returned to anyone in scope. | Source redacts contact fields and sensitive activity text. |
| Required fields | `company`, `poc`, `email`, `phone` always required. | Source allows LinkedIn leads without phone. |
| Follow-up creation | `addFollowup` requires the legacy string `followupDate` and ignores `dueAt`. | Needs `dueAt` with dual-write of `followupDate`/`followupTime`. |
| Owner change | `PATCH /:id/owner` (`reassignOwner`): admin, or manager with the lead in scope, or the owner. Writes no history and no former-owner grant. | History and grant exist in WP-05 tables but nothing writes them. |
| Frontend | Leads page is dark: `isSalesLeadsBackendEnabled()` is false unless `NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED === "true"`. API client `FE/shared/frontend/api/sales-crm-leads-api.ts` has 11 methods, all matching the routes above. | The dark client expects an array from `GET /leads`. |
| Other consumers | `user-lifecycle.service.ts:228` counts "open leads" for archival (`OPEN_CRM_LEADS`) without `deletedAt`. `SalesCrmRecipientResolverService` and master-data service use `SalesAccessService`. | Soft-deleted leads must not block user archival. |
| Tests | `backend/test/unit/sales-crm-*.spec.ts` (10 files). Backend Jest ^30 and supertest ^7. DB-backed tests use only the local integration database. **No frontend test runner.** | — |
| Validation pipe | Global `ValidationPipe({ whitelist, transform, forbidNonWhitelisted })` (`main.ts:51`). | Adding DTOs to today's `any` routes will start rejecting unknown fields (risk R-09-3). |

## 4. Source CRM state (read-only; unchanged by this planning)

Source: `Pre_Sales_CRM`, HEAD `1e55b9f`, 9 pre-existing uncommitted local changes (not touched).

| File | Lines | What it does that WP-09 needs |
| --- | --- | --- |
| `SRC/leads/leads.service.ts` | 2,548 | `list` (197), `findOne` (284), `create` (289), `update` (455), `changeStage` (650), `changeOwner` (862), `addActivity` (938), `activities` (1090), `addCallLog` (1103), `addFollowup`..`deleteFollowup` (1250–1492, **WP-11**), `updateActivity` (1526), `deleteActivity` (1596), `addNote` (1630), requirement/deal methods (1668–1884, **WP-12/14**), `remove` (1884), `getColumns`/`updateColumns` (1907), responses (2185–2498) |
| `SRC/leads/leads.controller.ts` | 296 | 24 routes; permissions listed in section 11 |
| `SRC/leads/lead-access.service.ts` | 60 | owner / former-owner / super-admin rules |
| `SRC/leads/lead-scope.service.ts` | 26 | role-based scope (replaced in Apex by entitlement scope) |
| `SRC/leads/lead-identity.ts` | 47 | entry-type validation, `normalizePhone` (7–15 digits, `+digits`) |
| `SRC/leads/lead.constants.ts` | 25 | 17 stages, 3 priorities, entry types, follow-up statuses |
| `SRC/leads/stage-followup-mapping.ts` | 61 | six stages with an automatic follow-up |
| `SRC/leads/followup-lifecycle.service.ts` | 165 | one transaction: complete, create, activity, event, recalc |
| `SRC/leads/followup-logic.ts`, `followup-recalculate.ts` | 22, 27 | overdue (5-minute grace), `nextFollowUpAt` recalc |
| `SRC/leads/dto/*` | 21 files | validation (whitelist + forbid unknown fields in source too) |
| Tests | `leads.service.spec` 433, `leads.controller.spec` 115, `call-log.service.spec` 241, `lead-access.service.spec` 67, `lead-identity.spec` 34, `stage-followup.spec` 334, `followup-logic.spec` 29 | parity assertions |

Source behaviours that matter for the plan:

- List is **company-wide** in the source (only field redaction applies). Apex narrows it by scope (approved decision 9). The Apex scope is kept.
- Mutation rights: owner or Super Admin. Apex also allows Admin (decision 10 / C-5) and today already does.
- Stage change has no transition matrix, only per-target rules (doc 06 §1).
- Source `changeStage` writes its idempotency key in `AuditLog.deduplicationKey`; Apex uses `SalesCrmIdempotencyService` (WP-07).
- Source stage change reads the lead and then updates it with no compare-and-set. A concurrent second change could overwrite the first (see 15).
- No restore endpoint exists in the source.
- IDs are UUIDs in the source (`@IsUUID`, `ParseUUIDPipe`). Apex IDs are `cuid`. Every ported DTO and pipe must change (R-09-2).

## 5. Exact reuse map

Categories: REUSE_AS_IS, PORT_WITH_ADAPTERS, EXTEND_EXISTING_APEX, WRAP_LEGACY_LOGIC, REWRITE_REQUIRED (with reason). "Auth" = authentication change; "RBAC" = permission change; "Data" = Prisma/data change; "API client" = frontend client change; "Style" = styling/layout change.

| # | Source path | Apex target path | Category | Adapter | Auth | RBAC | Data | API client | Style | Tests | Known risk |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `SRC/leads/lead.constants.ts` | `SC/leads/lead.constants.ts` | REUSE_AS_IS | none | none | none | 17 stages equal the WP-05 CHECK | none | n/a | table-driven constant test | none |
| 2 | `SRC/leads/lead-identity.ts` | `SC/leads/lead-identity.ts` | PORT_WITH_ADAPTERS | DTO import path | none | none | none | none | n/a | port `lead-identity.spec` (34) | none |
| 3 | `SRC/leads/stage-followup-mapping.ts` | `SC/followups/stage-followup-mapping.ts` | REUSE_AS_IS | none | none | none | none | none | n/a | port `stage-followup.spec` (334) | none |
| 4 | `SRC/leads/followup-logic.ts` | `SC/followups/followup-logic.ts` | REUSE_AS_IS | none | none | none | none | none | n/a | port `followup-logic.spec` (29) | none |
| 5 | `SRC/leads/followup-recalculate.ts` | `SC/followups/followup-recalculate.ts` | PORT_WITH_ADAPTERS | `tx.followup` → `tx.followUp`; `nextFollowUpAt` | none | none | reads `dueAt` | none | n/a | new unit test with a fake `tx` | null `dueAt` on pre-WP-05 rows (R-09-6) |
| 6 | `SRC/leads/followup-lifecycle.service.ts` | `SC/followups/followup-lifecycle.service.ts` | PORT_WITH_ADAPTERS | replace `LifecycleEventService` by `SalesCrmEventsService.record`; actor `id` from Apex user; dual-write `followupDate`/`followupTime` (Asia/Kolkata) with `dueAt` | uses Apex `user` | none | writes `FollowUp`, `LeadActivity` | none | n/a | new `sales-crm-wp09-followup-lifecycle.spec` | shared with WP-11 (D09-4) |
| 7 | `SRC/leads/lead-access.service.ts` | `SC/leads/lead-access.policy.ts` + `common/services/sales-access.service.ts` | EXTEND_EXISTING_APEX | policy class over entitlement; former owner from `SalesCrmLeadAccessGrant` | none | Admin may edit (C-5); Super Admin only for archive stays `leads.delete` admin-only | grants query replaces stub | none | n/a | port `lead-access.service.spec` (67) | behaviour narrowing of contact data (D09-7) |
| 8 | `SRC/leads/lead-scope.service.ts` | not ported | EXTEND_EXISTING_APEX | Apex `SalesAccessService.buildLeadWhereForUser` already provides scope; add `deletedAt: null` | none | scope from entitlement | none | none | n/a | scope spec (section 17) | dashboard "personal/team" mode is WP-16 |
| 9 | `SRC/leads/leads.service.ts` `list`/`findOne` | `SC/leads/leads.service.ts` (extend) | EXTEND_EXISTING_APEX | keep Apex field names (D09-2); add paging, sort, filters, overdue filter | none | `leads.view` | reads `Lead`, `SalesCrmLeadPhone`, `FollowUp` | `getAll` gains `page`/`pageSize` | n/a | port list cases of `leads.service.spec` | array vs envelope (D09-1) |
| 10 | `SRC/leads/leads.service.ts` `create`/`update`/`checkIdentity` | `SC/leads/leads.service.ts` (extend) | PORT_WITH_ADAPTERS | phones written to `SalesCrmLeadPhone`; map `source`→`leadSource`, `leadScore`→`score`, `stage`→`leadStage` | none | `leads.create`, `leads.update` | `Lead`, `SalesCrmLeadPhone`, `SalesCrmDuplicateCandidate` | new `identityCheck` | n/a | port | duplicate rule change (D09-3) |
| 11 | `SRC/leads/leads.service.ts` `changeStage` | `SC/leads/lead-stage.service.ts` | PORT_WITH_ADAPTERS | idempotency via `SalesCrmIdempotencyService.claim`; events via `SalesCrmEventsService`; requirement capture gated (D09-5) | none | `leads.update` (D09-6) | `Lead.leadStage`, `LeadActivity`, `FollowUp` | new `changeStage` | n/a | port `stage-followup.spec` + new retry/conflict tests | requirement capture dependency |
| 12 | `SRC/leads/leads.service.ts` `addActivity`/`activities`/`updateActivity`/`deleteActivity` | `SC/leads/lead-activity.service.ts` | PORT_WITH_ADAPTERS | same as 11; sensitive-text flag | none | `leads.activity.create`, `leads.sensitive.edit` | `LeadActivity` | new `activities`, `updateActivity`, `deleteActivity` | n/a | port | edit/delete admin-only (C-6) |
| 13 | `SRC/leads/leads.service.ts` `addCallLog` + `dto/create-call-log.dto.ts` | `SC/leads/lead-call-log.service.ts` | PORT_WITH_ADAPTERS | `x-idempotency-key` header; allowed phones from `SalesCrmLeadPhone` | none | `leads.activity.create` | `LeadActivity` (+ `SalesCrmIdempotencyKey`) | new `addCallLog` | n/a | port `call-log.service.spec` (241) | provider integration is WP-19 |
| 14 | `SRC/leads/leads.service.ts` `addNote` | `SC/leads/lead-notes.service.ts` | PORT_WITH_ADAPTERS | writes `SalesCrmLeadNote` (not `LeadActivity`) | none | `leads.activity.create` | `SalesCrmLeadNote` | new `addNote` | n/a | port | note visibility follows the activity-sensitive rule |
| 15 | `SRC/leads/leads.service.ts` `getColumns`/`updateColumns` | `SC/leads/lead-columns.service.ts` | PORT_WITH_ADAPTERS | `SalesCrmLeadColumnPreference` | none | `leads.view` | `SalesCrmLeadColumnPreference` | new `getColumns`, `updateColumns` | n/a | new | none |
| 16 | `SRC/leads/leads.service.ts` `remove` | `SC/leads/leads.service.ts` (extend) | PORT_WITH_ADAPTERS | soft delete replaces hard delete | none | `leads.delete` (admin-only) | `Lead.deletedAt` | `remove` unchanged | n/a | new: archived lead hidden, children kept | hard delete disappears (D09-8) |
| 17 | `SRC/leads/leads.service.ts` response mappers (2185–2498) | `SC/leads/lead-response.mapper.ts` | PORT_WITH_ADAPTERS | Apex field names + redaction | none | redaction rules (section 11) | none | none | n/a | port redaction cases | shape (D09-2) |
| 18 | `SRC/leads/dto/{create-lead,update-lead,lead-list-query,check-lead-identity,stage-change,create-activity,update-activity,create-call-log,create-note,update-columns,date-time.constants}.ts` | `SC/leads/dto/*.ts` | PORT_WITH_ADAPTERS | `@IsUUID` → `@IsCrmId` (cuid); enums from `lead.constants` | none | none | none | none | n/a | DTO validation specs | whitelist rejects fields today's UI sends (R-09-3) |
| 19 | `SRC/leads/leads.controller.ts` (24 routes; 15 in WP-09) | `SC/leads.controller.ts` (extend) | EXTEND_EXISTING_APEX | `@RequireSalesCrmAction` per route; `@CurrentUser` | existing JWT guard | source permission → Apex action map | none | none | n/a | controller metadata spec | route order (`/columns` before `/:id`) |
| 20 | `SRC/orchestration/lifecycle-events.ts`, `lifecycle-event.service.ts` | `SC/common/sales-crm-lifecycle-events.ts` (extend) | EXTEND_EXISTING_APEX | add missing event codes (section 13) | none | none | none | none | n/a | extend `sales-crm-wp07-common.spec` | catalogue growth shared with WP-11/12 |
| 21 | `SRC/leads/lead-import.service.ts` | not in WP-09 | n/a (WP-15) | — | — | — | — | — | — | — | — |
| 22 | `SRC/leads/leads.service.spec.ts` | `backend/test/unit/sales-crm-wp09-leads.spec.ts` | PORT_WITH_ADAPTERS | Prisma mock → Apex model names | — | — | — | — | — | 433 lines → parity subset | mock drift |
| 23 | `SRC/leads/leads.controller.spec.ts` | `backend/test/unit/sales-crm-wp09-controller.spec.ts` | PORT_WITH_ADAPTERS | decorators → Apex guard | — | — | — | — | — | 115 lines | none |

## 6. Frontend changes

**None in WP-09.** Explicitly:

- no component, page, route, menu or API-client file under `FE/` or `frontend/` is edited;
- `NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED` is not changed;
- the dark client keeps working: existing routes keep their paths, verbs and (without `page`/`pageSize`) their response shapes (D09-1).

What WP-09 hands to WP-10: the endpoint matrix (section 9), the response contract, the error codes, and the compatibility rules above.

## 7. Backend changes

New or changed code (all under `SC/` unless stated):

1. `leads/lead.constants.ts`, `leads/lead-identity.ts` (ported).
2. `followups/` shared building blocks: `followup-logic.ts`, `followup-recalculate.ts`, `stage-followup-mapping.ts`, `followup-lifecycle.service.ts` (D09-4).
3. `leads/lead-access.policy.ts` (owner / former owner / Admin rules, contact and activity redaction predicates).
4. `leads/lead-stage.service.ts`, `lead-activity.service.ts`, `lead-call-log.service.ts`, `lead-notes.service.ts`, `lead-columns.service.ts`, `lead-ownership.recorder.ts` (history + former-owner grant, D09-9).
5. `leads/lead-response.mapper.ts`, `leads/dto/*`.
6. `leads.controller.ts` and `leads.service.ts` extended; `sales-crm.module.ts` registers the new providers.
7. `backend/src/common/services/sales-access.service.ts`: real `activeLeadGrantIds`, `deletedAt: null` on every lead query, stage/priority/source/owner/date filters, overdue filter.
8. `backend/src/modules/core/users/lifecycle/user-lifecycle.service.ts`: `OPEN_CRM_LEADS` count adds `deletedAt: null` (one line plus a test).
9. `sales-crm-lifecycle-events.ts`: extend the catalogue (section 13).
10. `access/sales-crm-access.constants.ts`: **no change expected** (all needed actions exist); confirm in the first step.

Not in WP-09: follow-up CRUD routes, owner-transfer routes, requirement/deal routes, imports, communications.

## 8. Database/model usage

No schema or migration change. WP-09 uses only models delivered by WP-03–WP-07.

| Model | Use |
| --- | --- |
| `Lead` | all fields; `deletedAt` soft delete; `entryType`; `companyId` → `SalesCrmClient`; `nextFollowUpAt`; `legacyOwnerId`/`legacyCreatedById` read-only evidence |
| `SalesCrmLeadPhone` | primary/alternate phone rows, `normalizedPhone` unique; identity check |
| `LeadActivity` | activities, stage history, call logs; `stage`, `message`, `stageDetails`, `containsSensitiveData`, `actorDepartmentId`, `actorTeamId` |
| `FollowUp` | created by the lifecycle service (`dueAt`, `nextAction`, legacy strings dual-written) |
| `SalesCrmLeadNote` | notes |
| `SalesCrmLeadAccessGrant` | former-owner access (read in scope and redaction; written by the ownership recorder) |
| `SalesCrmLeadOwnershipHistory` | written by the ownership recorder |
| `SalesCrmLeadColumnPreference` | per-user columns |
| `SalesCrmDuplicateCandidate` | flagged duplicates (email, company) — never merged |
| `SalesCrmIdempotencyKey` | stage-change and call-log keys |
| `ActivityLog` | audit (through `SalesCrmAuditService`) |
| `SalesCrmNotification` / Apex `Notification` | via `SalesCrmEventsService` |

Gap check (unavoidable-gap rule): no gap found. Items that look like gaps but are not: `Lead.stage` in the source is `Lead.leadStage` in Apex; `LeadActivity.createdById` is nullable for history, but the service always sets it for new rows; legacy follow-up strings stay until WP-23.

## 9. API endpoint matrix

Prefix `/api/sales-crm`. All routes have class-level `@RequireSalesCrmAccess()`. "Exists" = already in Apex; "keep" = path, verb and response unchanged for existing callers.

| # | Method | Route | Source endpoint | Apex action(s) | Status today | WP-09 work |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | GET | `/leads` | E028 | `leads.view` | exists (array) | paging, sort, filters, search, overdue, redaction, soft-delete filter |
| 2 | GET | `/leads/columns` | E029 | `leads.view` | new | add (declare before `/:id`) |
| 3 | PUT | `/leads/columns` | E030 | `leads.view` | new | add |
| 4 | GET | `/leads/:id` | E031 | `leads.view` | exists | detail shape, redaction, children, 404 rules |
| 5 | POST | `/leads` | E032 | `leads.create` | exists | DTO, LinkedIn entry type, optional phone, identity rule, phones table, duplicate flagging |
| 6 | POST | `/leads/identity-check` | E033 | `leads.create` | new | add |
| 7 | PUT, PATCH | `/leads/:id` | E035 | `leads.update` | PUT exists | DTO; add PATCH alias |
| 8 | DELETE | `/leads/:id` | E036 | `leads.delete` | exists (hard) | soft delete |
| 9 | POST | `/leads/:id/stage-change` | E037 | `leads.update` | new | add |
| 10 | GET | `/leads/:id/activities` | E039 | `leads.view` | new | add |
| 11 | POST | `/leads/:id/activities` | E040 | `leads.activity.create` | exists | DTO, lifecycle service |
| 12 | POST | `/leads/:id/call-logs` | E041 | `leads.activity.create` | new | add (`x-idempotency-key`) |
| 13 | PATCH | `/leads/:id/activities/:activityId` | E042 | `leads.sensitive.edit` | new | add |
| 14 | DELETE | `/leads/:id/activities/:activityId` | E043 | `leads.sensitive.edit` | new | add |
| 15 | POST | `/leads/:id/notes` | E049 | `leads.activity.create` | new | add |
| — | PATCH | `/leads/bulk` | (Apex only) | `leads.bulk` | exists | keep unchanged (D09-9 note on history) |
| — | PATCH | `/leads/:id/owner` | (Apex only) | `leads.reassign` | exists | keep behaviour; add history + grant (D09-9) |
| — | POST | `/leads/:id/followups` | E045 | `followups.manage` | exists | keep path and string-date body; internally dual-write `dueAt`. Full follow-up API is WP-11. |
| — | POST | `/leads/:id/requirements` | E050 | `requirements.manage` | exists | **untouched** (WP-12) |
| — | POST | `/leads/:id/deals` | (E051) | `deals.work` | exists | **untouched** (WP-14) |

Route order: `columns`, `identity-check`, `bulk` are declared before `:id` routes.

Count: 15 source endpoints in scope, of which 9 are new routes and 6 extend existing routes. The 5 other existing Apex routes (bulk, owner, follow-up add, requirement add, deal add) keep their contracts; only the owner and bulk routes gain the history/grant write (D09-9).

## 10. DTO and validation matrix

Global pipe already forbids unknown properties. All IDs use a new `@IsCrmId()` decorator (non-empty string ≤ 64 characters that is not a path traversal; existence is checked in the service) because Apex IDs are cuid, not UUID. `stageChangeRequestId` stays a UUID (client generated).

| DTO | Fields and rules (from the source, adapted) |
| --- | --- |
| `CreateLeadDto` | `entryType` in STANDARD/LINKEDIN (default STANDARD); STANDARD requires company, poc, email, phone; LINKEDIN requires linkedin; `phone`/`alternatePhone` 7–15 digits after normalisation; `ownerId` optional (self by default; another owner requires `leads.reassign` and scope); `leadStage` in the 17 stages (default Created); `priority` High/Medium/Low; `score` 0–100; `age` 0–150; `companyId` must exist as an active `SalesCrmClient`; `tags` string array; `technologies` string array; max lengths as the WP-05 columns |
| `UpdateLeadDto` | partial of the above except `entryType`; at least one updatable field (else 400, same message as today) |
| `LeadListQueryDto` | `page` ≥ 1 (default 1), `pageSize` 1–100 (default 25), `search`, `ownerId`, `stage`, `source`, `priority`, `dateFrom`, `scope` personal/team, `overdueOnly`, `sortBy` createdAt/createdDate/lastActivityAt/lastActivityDate/leadScore, `sortDirection` |
| `CheckLeadIdentityDto` | `phone` required |
| `StageChangeDto` | `stage` in 17; `comment` 1–5,000; `stageDetails` object of strings; `followupDueAt` zoned date-time string; `followupType` ≤ 100; `followupAction` ≤ 500; `followupNote` ≤ 5,000; `completedFollowupId`; `stageChangeRequestId` UUID |
| `CreateActivityDto` | `activityType`, `comment`, optional `message`, optional `completedFollowupId`, optional follow-up fields (as source) |
| `UpdateActivityDto` | `comment`/`message` edits (as source) |
| `CreateCallLogDto` | 93-line source DTO: `phoneUsed`, outcome, duration, notes, location fields; `phoneUsed` must be one of the lead's phones |
| `CreateNoteDto` | `body` 1–5,000 |
| `UpdateColumnsDto` | array of column objects (max 60, each object size-limited) |

Validation behaviours that need explicit tests: LinkedIn lead without phone accepted; STANDARD lead without phone rejected with the source message; primary and alternate phone equal rejected; 7-digit minimum and 15-digit maximum; `completedFollowupId` on another lead rejected; `followupDueAt` in the past rejected; wrong `followupType` for a mapped stage rejected.

## 11. RBAC / action / scope matrix

Source permission → Apex action, per route:

| Source permission | Apex action | Routes |
| --- | --- | --- |
| `lead.basic.view`, `lead.activity.view` | `leads.view` | list, detail, columns, activities |
| `lead.create` | `leads.create` | create, identity-check |
| `lead.edit` | `leads.update` | update, stage-change |
| `lead.sensitive.edit` | `leads.sensitive.edit` (admin-only, C-6) | edit/delete activity |
| `lead.owner.change` | `leads.reassign` | owner change (existing route) |
| `lead.activity.create` | `leads.activity.create` | add activity, call log, note |
| `lead.followup.manage` | `followups.manage` | existing add-follow-up route |
| delete (`lead.sensitive.edit` in the source) | `leads.delete` (admin-only, existing) | archive |

Record scope: from the entitlement snapshot (COMPANY / DEPARTMENT / TEAM / OWN) plus live former-owner grants for every level below COMPANY. Children (activities, follow-ups, notes, phones) inherit the lead's scope.

| Case | Rule |
| --- | --- |
| Read out of scope, archived, or missing | **404** (existence not revealed) |
| Write out of scope | **403** with the guard's `SALES_CRM_*` code or "You do not have permission to change this lead" |
| Lead mutation | owner, or Admin / Super Admin (C-5). Managers in scope may not edit others' leads. Former owners are read-only. |
| Contact data (email, phone, alternate phone, `phones[]`) | visible only with `leads.contact.view` **and** (Admin/Super Admin, owner, or former owner via grant); otherwise `null` |
| Search | email and phone are searched only by actors who may see them (source: Admin/Super Admin); company, poc, location, source for everyone in scope |
| Activity `containsSensitiveData` text | Admin/Super Admin or owner; otherwise redacted (`******`) |
| Notes | same as activity text visibility |
| Owner reassignment target | active user inside the actor's scope (existing rule) |
| Column preferences | the caller's own row only |
| Body-supplied actor/owner authority | ignored; `ownerId` is validated, never trusted |

Negative-access tests (per 05 §9): 403 for each missing action, for each non-granted workspace state, and for admin-only actions with an ALLOW override.

## 12. Workflow / state-transition matrix

| Workflow | Start → target | Rule | Transaction contents |
| --- | --- | --- | --- |
| Create | — → Created (or given stage) | identity valid; phones unique; owner valid | lead, phones, activity "Created", event, audit |
| Stage change, six follow-up stages | any ≠ target → Cold, Level 0, Level 0(A), Level 1, Level 1(A), Level 2 | `followupDueAt` future and required; follow-up type equals the mapping | idempotency claim, optional completion of a pending follow-up, new follow-up, stage update (compare-and-set), activity, `lastActivityDate`, `nextFollowUpAt`, event |
| Stage change, other 11 stages | any ≠ target → target | not the same stage | activity, stage update, event |
| Level 3(A) / 4(A) with requirement title | any → 3(A)/4(A) | **gated until WP-12** (D09-5): 501 `SALES_CRM_REQUIREMENT_CAPTURE_PENDING`. Without a requirement title the change works like any other stage. | — |
| Level 4(B) | unreachable via service path in the source (TQ-07) | reproduced as unreachable; test proves it | — |
| Archive | any → soft-deleted | `leads.delete`; lead not already archived | `deletedAt`, event, audit |
| Restore | — | **not supported in the source**; not built (D09-8) | — |
| Activity edit/delete | — | `leads.sensitive.edit`; activity belongs to the lead | edit/delete, recalculate `lastActivityDate`, audit |
| Call log | — | `phoneUsed` is the lead's primary/alternate; idempotency key | activity, optional follow-up, audit, key |

## 13. Audit and notification behaviour

Audit (all through `SalesCrmAuditService`, real Apex actor required, secret-shaped keys redacted):

| Action | Audit `action` |
| --- | --- |
| create / duplicate attempt (failure) | `crm.lead.created` / `crm.lead.create.duplicate_attempt` |
| update | `crm.lead.updated` |
| stage change | `crm.lead.stage_changed` (before/after stage) |
| archive | `crm.lead.archived` |
| activity add / edit / delete | `crm.lead.activity_added` / `_updated` / `_deleted` |
| call log | `crm.lead.call_logged` |
| note | `crm.lead.note_added` |
| columns | `crm.lead.columns_updated` |
| owner change (existing route) | `crm.lead.owner_changed` |

Notifications and events through `SalesCrmEventsService.record` inside the transaction; delivery after commit (WP-07 carry-forward rule):

| Event | Notifies | In current catalogue |
| --- | --- | --- |
| `lead.created`, `lead.stage_changed`, `followup.created` | stakeholders per recipient resolver | yes |
| `lead.owner_changed`, `lead.archived`, `lead.creation_rejected_duplicate`, `lead.activity_added`, `lead.call_logged`, `lead.note_added` | audit-only unless approved to notify | **no — to be added once, shared with WP-11/12** |

Rule: only events that exist in the source `lifecycle-events.ts` catalogue notify (19 codes, identical in Apex). The other source events were outbox records and become audit-only (D09-10 asks for confirmation).

## 14. Error and status-code contracts

| Situation | Status | Body |
| --- | --- | --- |
| DTO validation failure | 400 | Nest validation array |
| Required field missing / bad phone / same stage / past follow-up date | 400 | source messages kept |
| Not authenticated | 401 | existing |
| Workspace not granted/scheduled/expired/denied | 403 | `{ code: SALES_CRM_ACCESS_* }` (existing) |
| Missing action | 403 | `{ code: SALES_CRM_ACTION_REQUIRED, action }` |
| Out-of-scope, archived, or missing lead on read | 404 | "Lead not found" |
| Out-of-scope lead on write | 403 | "You do not have permission to change this lead" |
| Duplicate normalised phone | 409 | message names the existing company only if the caller may see that lead; otherwise generic |
| `stageChangeRequestId` or `x-idempotency-key` reused with a different payload | 409 | `SALES_CRM_IDEMPOTENCY_CONFLICT` |
| Concurrent stage change lost the compare-and-set | 409 | "Lead stage changed while you were saving; reload and retry" |
| Follow-up already completed / not on this lead | 400 | source messages |
| Requirement capture requested before WP-12 | 501 | `SALES_CRM_REQUIREMENT_CAPTURE_PENDING` |
| Storage or provider unavailable | 503 | existing pattern |

Every error carries the request id through the existing request-id filter.

## 15. Concurrency and transaction boundaries

| Operation | Boundary | Protection |
| --- | --- | --- |
| Create | one transaction: lead + phones + activity + event | unique `normalizedPhone` → P2002 → 409 |
| Stage change | one transaction | idempotency claim first; `updateMany({ id, leadStage: existing, deletedAt: null })` and a count check (the source has no compare-and-set); follow-up completion is a guarded `updateMany ... status = 'Pending'` |
| Activity / call log | one transaction | call-log key in `SalesCrmIdempotencyKey`; unique-conflict re-read returns the earlier result |
| `lastActivityDate` | inside each transaction | monotonic update (`where lastActivityDate < now OR null`) so parallel writes never move it backwards |
| Column preferences | upsert on unique `userId` | last write wins |
| Archive | `updateMany where deletedAt is null` | second archive returns 404 |
| Events | recorded inside the transaction, delivered **after** commit | WP-07 contract |

Concurrency tests: parallel stage changes (one 409), parallel completion of the same follow-up through stage change (one wins), same `stageChangeRequestId` twice (one lead state), parallel create with the same phone (one 409).

## 16. Responsive UI requirements

Not applicable to WP-09 (no UI). Hand-off requirements recorded for WP-10: the paged list must render at 375, 768 and 1280 px with table scrolling inside its container; empty, loading, forbidden and error states follow `04` §1.

## 17. Testing plan

Checked in the repository: backend Jest ^30 and supertest ^7 exist; DB-backed tests use only the local integration database; there is **no frontend test runner**, no Playwright and no HTTP-mock library. Therefore all WP-09 tests are backend tests; no frontend test is claimed.

| Type | Spec (new unless noted) | Cases |
| --- | --- | --- |
| Unit, pure logic | `sales-crm-wp09-logic.spec.ts` (ports `lead-identity`, `stage-followup`, `followup-logic`) | 17 stages, six mapped follow-up types, 5-minute overdue grace, phone normalisation bounds, entry-type rules |
| DTO validation | `sales-crm-wp09-dto.spec.ts` | every DTO in section 10; unknown field rejected; cuid IDs accepted; UUID-only validators absent |
| Service | `sales-crm-wp09-leads.spec.ts` (ports `leads.service.spec` 433 lines) | create, update, list, detail, delete |
| Service | `sales-crm-wp09-stage.spec.ts` | six mapped stages, other stages, retry returns same lead, conflicting retry 409, past date 400, wrong type 400, 3(A)/4(A) with requirement title → 501, without → ok |
| Service | `sales-crm-wp09-activity.spec.ts` (ports `call-log.service.spec` 241) | activity, call log idempotency, notes, edit/delete admin-only |
| Controller | `sales-crm-wp09-controller.spec.ts` (ports `leads.controller.spec`) | metadata: every route has its action; route order |
| RBAC | extend `sales-crm-access-guard.spec.ts` | missing action 403 for each action used; non-granted states |
| Scope | `sales-crm-wp09-scope.spec.ts` | four fixture users per scope; in-scope visible; out-of-scope 404 (read) / 403 (write); former-owner grant gives read-only access; archived lead 404 |
| Negative security | same spec | body-supplied `ownerId` cannot bypass scope; IDOR on every `:id`; admin-only action with ALLOW override refused |
| Redaction | `sales-crm-wp09-redaction.spec.ts` | contact fields, search, sensitive text for owner/admin/former owner/other |
| Concurrency | `sales-crm-wp09-concurrency.spec.ts` (integration database) | the four cases in section 15 |
| Transaction | in the stage spec | injected failure after the activity insert → no partial rows |
| Audit / notification | in each service spec | audit rows and event codes; no delivery before commit |
| Lifecycle | extend `sales-crm-lifecycle-matrix.spec.ts` and `user-lifecycle-matrix` expectations | archived lead does not count as open; zero unknown User links (no new User FK expected) |
| API contract | supertest on the integration DB, `sales-crm-wp09-api.spec.ts` | list envelope vs legacy array; legacy dark-client calls still pass |
| Full regression | `npm run test:unit` | all existing suites green (4,647 tests at WP-08) |
| Static | `npx tsc --noEmit`, `prisma validate`, `npm run architecture:check`, backend build | all pass |
| Lint | backend lint compared with the baseline (0 errors, 918 warnings at WP-08) | no new error |
| Frontend | typecheck and production build only, to prove nothing changed | pass |
| Browser / responsive / account-switch / revocation | **not applicable** (no UI); belongs to WP-10 | — |

## 18. Migration impact

- No migration, no schema change, no data change.
- The migration engine (WP-21/22) will write leads through the same models; WP-09's code must tolerate rows with `ownerId`/`createdById` null and `legacy*` evidence (display falls back to "Unknown user").
- Leads migrated with `deletedAt` set stay hidden.

## 19. Rollback strategy

- Code only: revert the local commit. No database state depends on it.
- Behaviour switches: the dark Leads UI flag is unchanged, so rolling back does not affect any user-visible screen.
- Data written by WP-09 in a disposable test database (soft-deleted leads, phones, grants) is test data only.

## 20. Security review

| Topic | Control |
| --- | --- |
| Authority from the client | none accepted: owner, scope and actor come from the JWT user and entitlement snapshot |
| IDOR | every `:id` goes through `findAccessibleLead`; child ids are checked against the lead |
| Information disclosure | 404 for out-of-scope reads; duplicate-phone messages do not reveal company names to callers who cannot see the lead |
| Contact data | server-side redaction; search cannot be used to probe hidden emails/phones |
| Mass assignment | DTO whitelist + explicit field lists (no `...dto` spreads) |
| Injection | Prisma only; no raw SQL |
| Idempotency | canonical fingerprint; different payload → 409 |
| Audit | real actor; redacted secrets; written in the same transaction as the change |
| Soft delete | archived leads excluded from every query including dashboards that use these helpers |
| Rate/abuse | list `pageSize` ≤ 100; columns payload size-limited |
| Secrets | none handled |

## 21. Known blockers

None block starting WP-09. Constraints, not blockers:

1. Level 3(A)/4(A) requirement capture waits for WP-12 (gated, D09-5).
2. Integration tests need the local disposable integration database; no shared database is touched.
3. Frontend behaviour cannot be tested automatically (no runner, D-2 in doc 11); WP-09 has no UI.

## 22. Questions requiring your decision

| ID | Question | Recommendation |
| --- | --- | --- |
| D09-1 | `GET /leads` response: change to `{ items, total, page, pageSize }`? The dark Apex UI expects an array. | Return the envelope only when `page` or `pageSize` is sent; otherwise keep the array until WP-10 removes the legacy mode. |
| D09-2 | Response field names: keep Apex names (`leadStage`, `leadSource`, `score`, `lastActivityDate`, `owner.name`) or switch to source names? Doc 03 §3 says "source JSON shapes". | Keep Apex names (the Apex adapter `lead-adapter.ts` already maps them); add new fields additively. This deviates from the sentence in doc 03 §3, so please confirm. |
| D09-3 | Duplicate rule: Apex today rejects on email too; approved decision 20 says email stays non-unique and duplicates are flagged. | Follow decision 20: reject on normalised phone only; flag email/company duplicates in `SalesCrmDuplicateCandidate`. This relaxes today's email rejection. |
| D09-4 | Move `FollowupLifecycleService` and its helpers from WP-11 to WP-09 (stage change needs them)? | Yes; correct doc 10. WP-11 builds the follow-up endpoints on it. |
| D09-5 | Stage change to Level 3(A)/4(A) with a requirement title before WP-12 exists? | Return 501 `SALES_CRM_REQUIREMENT_CAPTURE_PENDING`; the stage change without a title works. WP-12 removes the gate. |
| D09-6 | Stage change action: doc 06 says `leads.update (+ sales.pipeline.update)`. The source needs only `lead.edit`. | `leads.update` only. Requiring both would block PRE_SALES users, who do not hold `sales.pipeline.update`. |
| D09-7 | Contact redaction narrows what scoped managers see today (they currently see email/phone). Accept the source rule (`leads.contact.view` AND owner/Admin/former owner)? | Yes (approved parity), but confirm because it removes access that exists now. |
| D09-8 | Soft delete replaces the hard delete; no restore endpoint. | Accept; do not build restore (not in the source). |
| D09-9 | Should WP-09 make the existing owner-change and bulk-reassign routes write ownership history and the former-owner grant (so grants exist from day one)? | Yes, through `lead-ownership.recorder.ts`, with no change to who may reassign. WP-11 reuses it. |
| D09-10 | Which events notify? | Only the 19 source lifecycle codes; all others audit-only. |
| D09-11 | Stage-change compare-and-set (409 on a lost race) is new hardening. Accept? | Yes. |

## 23. Exact intended file list

New (backend):

- `SC/leads/lead.constants.ts`
- `SC/leads/lead-identity.ts`
- `SC/leads/lead-access.policy.ts`
- `SC/leads/lead-stage.service.ts`
- `SC/leads/lead-activity.service.ts`
- `SC/leads/lead-call-log.service.ts`
- `SC/leads/lead-notes.service.ts`
- `SC/leads/lead-columns.service.ts`
- `SC/leads/lead-ownership.recorder.ts`
- `SC/leads/lead-response.mapper.ts`
- `SC/leads/dto/` — 11 files (create-lead, update-lead, lead-list-query, check-lead-identity, stage-change, create-activity, update-activity, create-call-log, create-note, update-columns, date-time.constants) plus `crm-id.decorator.ts`
- `SC/followups/followup-logic.ts`, `followup-recalculate.ts`, `stage-followup-mapping.ts`, `followup-lifecycle.service.ts`

Changed:

- `SC/leads.controller.ts`, `SC/leads.service.ts`, `SC/sales-crm.module.ts`
- `SC/common/sales-crm-lifecycle-events.ts` (if D09-10 adds codes)
- `backend/src/common/services/sales-access.service.ts`
- `backend/src/modules/core/users/lifecycle/user-lifecycle.service.ts`

New tests (all `backend/test/unit/`): `sales-crm-wp09-logic.spec.ts`, `-dto.spec.ts`, `-leads.spec.ts`, `-stage.spec.ts`, `-activity.spec.ts`, `-controller.spec.ts`, `-scope.spec.ts`, `-redaction.spec.ts`, `-concurrency.spec.ts`, `-api.spec.ts`; extended: `sales-crm-access-guard.spec.ts`, `sales-crm-lifecycle-matrix.spec.ts`.

Docs: `docs/sales-crm-migration/phase-2/10-IMPLEMENTATION-SEQUENCE.md` (move the follow-up lifecycle service into WP-09; note the 501 gate).

Explicitly **not** touched: `backend/prisma/**`, every file under `frontend/` and `platforms/**`, WP-02 constants (unless the first-step check finds a gap), the standalone CRM.

## 24. Recommended local commit boundary

One local commit after all gates pass: `feat(sales-crm): leads backend parity`. If the shared follow-up blocks make the diff too large to review, two ordered local commits are acceptable: (1) `feat(sales-crm): follow-up lifecycle building blocks` (items 2 of section 7, with tests); (2) `feat(sales-crm): leads backend parity`. No push.

## 25. Definition of done

1. All 15 endpoints in section 9 behave as specified; the 5 unchanged routes still pass the legacy dark-client calls.
2. Former-owner grants are live: `activeLeadGrantIds` queries `SalesCrmLeadAccessGrant`; the stub is gone.
3. Every lead query excludes archived leads; user-archival "open leads" ignores them.
4. Contact and sensitive-text redaction proven for owner, Admin, former owner and other roles.
5. 404 (read) and 403 (write) proven for every `:id` route.
6. Stage change is idempotent, transactional and race-safe; the 501 gate for requirement capture is tested.
7. No schema, migration, frontend or WP-12/14 file changed.
8. Ported specs green; new specs listed in section 17 green; full backend suite, `tsc`, Prisma validate, architecture check and backend build pass; lint has no new error.
9. Decisions D09-1 to D09-11 recorded as answered.
10. One local commit, not pushed.

## 26. Approved decisions (2026-11-04)

| ID | Approved decision and clarification |
| --- | --- |
| D09-1 | Keep the legacy array when pagination parameters are absent; return the envelope when `page` or `pageSize` is supplied. WP-10 later standardises the frontend on the envelope. |
| D09-2 | Keep Apex response field names; add new fields without breaking existing consumers. |
| D09-3 | Reject normalised-phone duplicates. Email/company matches are warnings recorded as duplicate candidates, not creation blockers. Candidate recording is idempotent. |
| D09-4 | The follow-up lifecycle service and helpers are part of WP-09. |
| D09-5 | `501 SALES_CRM_REQUIREMENT_CAPTURE_PENDING` only when Level 3(A)/4(A) includes a requirement title, checked **before any lead or follow-up write** (before any transaction). |
| D09-6 | Stage change requires `leads.update` only. |
| D09-7 | Contact redaction: `leads.contact.view` plus owner / Admin / former-owner eligibility. |
| D09-8 | Hard delete replaced by archival; no restore. |
| D09-9 | The existing owner-change and bulk-reassignment routes write ownership history and former-owner grants. |
| D09-10 | Only the 19 source lifecycle codes notify; every newly introduced code is audit-only. |
| D09-11 | Stage change uses compare-and-set; a lost race returns 409. |

Release conditions: backend and backend tests only; no frontend, schema or migration change; stop before committing and report.
