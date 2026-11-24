# WP-12 — Requirements and sourcing: implementation plan

Status: **APPROVED 2026-11-04 (decisions in section 26); refreshed 2026-11-12 (section 0). WP-11 and WP-13 are complete; TQ-03 and the test-tooling question are resolved. NOT yet marked implementation-ready as a whole: CRM file storage is unvalidated and four new decisions (D12-10 to D12-13) are open. Slices without file storage can start once you approve them.**
Date: 2026-11-04 (refreshed 2026-11-12). Original baseline: `3d3808dc feat(sales-crm): master data`. Current baseline: `774efa1f`.

**The three original blockers are cleared** (WP-11, WP-13, TQ-03); see section 0.2 for the current blocker table.

Companion documents: `WP-09-IMPLEMENTATION-PLAN.md`, `WP-11-IMPLEMENTATION-PLAN.md`, `WP-09-11-12-COORDINATED-PLAN.md`.

Path shorthand: `SC/` = `backend/src/modules/business/sales-crm/`; `SRC/` = `Pre_Sales_CRM/backend/src/`; `SRCFE/` = `Pre_Sales_CRM/frontend/src/`; `FE/` = `platforms/business/sales-crm/`. Decision IDs `D12-n` are in section 22.

---

## 0. Refresh (2026-11-12): corrected status, baseline and remaining work

This section supersedes every statement below that says WP-09, WP-10, WP-11 or WP-13 is "not started", that WP-12 is blocked by them, that frontend tests do not exist, or that clients and trainers need a first build. The rest of the document stays valid except where section 0 says otherwise. Re-audited against `HEAD 774efa1f` on `feat/sales-crm-access-foundation` (all local, nothing pushed).

### 0.1 Baseline

| Work package | State | Commits |
| --- | --- | --- |
| WP-06 Schema D | done | `2e992ce4` |
| WP-07 common services | done | `af1ced09` |
| WP-08 master data | done (+ trainer availability repair, + trainer-rate audit repair) | `3d3808dc`, `702dfbce`, `774efa1f` |
| WP-09 leads backend | done | `734f5eea` |
| WP-10 leads frontend (and its backend safety work) | done | `41ea9fb8`, `06bff773`, `6549aa81` |
| WP-11 follow-ups and ownership, backend and frontend | done | `4f767188`, `df8138cd` |
| WP-13 clients and trainers, backend, frontend, activation, docs | done | `9b50c7e3`, `bdde5be6`, `1553e048`, `f752e2e9`, `07616673`, `705c5a1b`, `a3c2c859`, `efee45da`, `92df56d7`, `49a966d3` |

Test baseline before WP-12: backend 251 suites, 5,527 tests; frontend 32 suites, 315 tests. `architecture:test` has 2 existing Leads-API failures (not WP-12 scope).

### 0.2 Blocker status

| # | Item | Status | Detail |
| --- | --- | --- | --- |
| B1 | WP-11 complete | **Resolved** | backend and frontend committed |
| B2 | WP-13 complete | **Resolved** | client and trainer APIs and pages exist (section 0.3) |
| B3 | TQ-03 | **Resolved** | Route B canonical (D12-1) |
| B4 | Frontend test tooling | **Resolved** | Jest, Testing Library, user-event and jsdom exist since WP-10 (`frontend/package.json`). **No dependency installation is planned for WP-12.** D12-8 is satisfied by what exists; Playwright stays out. |
| E1 | CRM file storage | **Environment prerequisite, not validated** | `UploadsService.storeCrmFile` and `SalesCrmFileService.store` exist and require authenticated Cloudinary (`CLOUDINARY_CLOUD_NAME`, `_API_KEY`, `_API_SECRET`); there is **no local fallback** by design (503 when unset). The three names are set in the local `backend/.env`; no upload has ever been run against them from Sales CRM code, so working credentials are unproven. D12-4 says file work begins only after storage is validated. |
| W1 | CRM download | **Implementation work remaining** | Nothing can read a stored CRM file back: `readAttachment` serves ticket attachments only. WP-12 must add an authorised content route (stream or short-lived signed URL, decided by parent-record scope). |
| W2 | Stage-change gate | **Implementation work remaining** | `lead-stage.service.ts:46` still throws 501 `SALES_CRM_REQUIREMENT_CAPTURE_PENDING` for Level 3(A)/4(A) with a requirement title, and the Leads frontend strips requirement fields (`cleanStageDetails`, `GATED_STAGE_FIELD_KEYS` in `lead-actions.ts`) and shows a note. Both come out in WP-12, together, in the same commit. |
| W3 | Requirements page | **Implementation work remaining** | `requirements-sourcing/page.tsx` is still `PlannedPane`; `crm-routes.ts` still marks the page `migrated: false`. |
| W4 | Read ports | **Implementation work remaining** | WP-12 must provide `CLIENT_REQUIREMENTS_READER` and `TRAINER_REQUIREMENTS_READER` (including `canView`) in place of the WP-13 default provider. |
| D | Decisions still needed | see 0.10 | D12-10 to D12-13 |

**Is WP-12 implementation-ready?** The backend and UI slices that do not touch file storage (slices 1 to 4 in 0.11) are ready once you approve them. The file slice (5) is **conditional** on E1 validation and decision D12-10. WP-12 is not marked implementation-ready as a whole.

### 0.3 WP-13 contracts WP-12 consumes (implemented, not planned)

| Need | Provided by WP-13 | Rule for WP-12 |
| --- | --- | --- |
| Client picker | `GET /clients/options`, `salesCrmClientsApi.options()`, `ClientOption` | use it; never list clients another way |
| POC data and "POC belongs to client" | `GET /clients/:id/contacts`, `salesCrmClientsApi.contacts()`, `ClientContact` | validate `pocId` against this data (server side: query `SalesCrmContact` by `clientId`) |
| Client detail | `GET /clients/:id`, `ClientDetail`; commercial fields `null` unless permitted | WP-12 payloads that embed a client reuse `redactFields` and the client commercial rule |
| Trainer picker | `GET /trainers/options`, `TrainerOption` (no rates) | use for the selection modal |
| Trainer detail, rating, skills, documents | `GET /trainers/:id`, `TrainerDetail`, feedback average, document categories filtered | matching reads `SalesCrmTrainer` and `SalesCrmTrainerFeedback` directly (no route) |
| Trainer rate rule | `canSeeTrainerRate` in `SC/common/sales-crm-record-access.ts` (`sourcing.trainer_budget.view`, owner, administrator) | reuse for `proposedRate`/`approvedRate`/`dailyRate` in requirement payloads |
| Trainer feedback tied to a requirement | `POST /trainers/:id/feedback` calls `TRAINER_REQUIREMENTS_READER.canView` | WP-12's reader must answer correctly or feedback silently 404s |
| Client and trainer requirement lists | `GET /clients/:id/requirements`, `GET /trainers/:id/requirements` read through the two ports | WP-12 replaces the provider (module wiring: `useExisting` target changes) |
| Direct entry from a client | `ClientRequirementEntry = { clientId, pocId? }` from `@apex/sales-crm-clients`; the client page hides "New requirement" until WP-12 is live | WP-12 opens its form with these ids only; the button is activated in the last UI slice |
| Normalization | `SC/common/sales-crm-normalization.ts` | import; do not create `pipeline-normalization.ts` |
| Stale-edit and idempotency helpers | `parseExpectedUpdatedAt`, `assertNotStale`, `redactFields`, `runIdempotently`, `parseIdempotencyKey` | reuse |
| Shared UI | `CrmDialog`, `StatStrip`, `crm-format` (`@apex/sales-crm-shared/...`) | reuse; do not port `PipelineUi.tsx` modal/stat components |
| Constants | `clients.constants.ts`, `trainers.constants.ts` | import `TRAINER_DOCUMENT_TYPES` etc. |

WP-13 owns all client and trainer services, routes and DTOs. WP-12 creates none of them and must not recreate them.

### 0.4 Remaining backend work (exact)

No requirements route exists yet. All 19 routes in section 9 remain, plus the two file routes if E1 and D12-10 allow. Route numbers and actions in section 9 are unchanged. Additions and corrections:

| Change | Detail |
| --- | --- |
| Reader providers | `RequirementsReadersProvider` (new) implements both ports using `RequirementAccessPolicy`; `sales-crm.module.ts` rewires `CLIENT_REQUIREMENTS_READER` and `TRAINER_REQUIREMENTS_READER` to it and drops `SalesCrmRequirementReadDefaultProvider` from the two `useExisting` entries |
| Stage gate | remove the 501 branch in `lead-stage.service.ts`; call the creation service inside the stage transaction; keep the stage idempotency fingerprint |
| `POST /leads/:id/requirements` | delegates to the creation service; the minimal legacy body still works |
| Requirement code | CSPRNG generator with unique-index retry (D12-7) |
| Edit route | Route B, `PATCH /requirements/:id`, **requires `expectedUpdatedAt`** and returns 409 `SALES_CRM_STALE_RECORD` on a stale version (same guard as WP-13; see D12-12) |
| Budget mutation | 403 for ineligible actors (D12-5), decided by actions and ownership, never by role name (see 0.7) |
| Idempotency | transfer and creation keys through `runIdempotently`; replay returns the first result; a different payload is 409 `SALES_CRM_IDEMPOTENCY_CONFLICT` |
| Files | `POST /files` and `GET /files/:id/content` only in slice 5 |

### 0.5 Remaining frontend work (exact)

Package `platforms/business/sales-crm/requirements` (`@apex/sales-crm-requirements`): `SourcingQueue`, `RequirementDetailPage`, `FulfilledRequirements` screens (the last as `?view=fulfilled`, D12-9); components `RequirementPipelineTable`, `RequirementFormModal`, `RequirementTrainerMatches`, `TrainerSelectionModal`, `LeadRequirementDetailModal`, `PoUploadModal` (link registration first; upload with slice 5); lib `requirement-view.ts`; `requirements.module.css`; `sales-crm-requirements-api.ts` in the shared API entry. Changed: `requirements-sourcing/page.tsx`, add `[id]/page.tsx`, `crm-routes.ts` (`migrated: true`), Leads `RequirementTab.tsx` and `lead-actions.ts` (remove the gate), the client page (activate "New requirement", slice 6), `tsconfig.json` and `architecture-boundaries.json` entries. All dialogs use the shared `CrmDialog`. Tests use the existing Jest and Testing Library.

### 0.6 Source-to-target reuse changes

Rows 2, 19, 20 and 21 of section 5 change: normalization is `SC/common/sales-crm-normalization.ts` (exists); `PipelineUi` is **not ported** (shared `StatStrip`, `CrmDialog` and `crm-format` replace it); the requirements API client only contains requirement calls (client and trainer calls exist in WP-13's clients). All other rows stand. The trainer-matching port must preserve the source scoring exactly: tier 100,000 (all technologies), 60,000 (at least 60%), 30,000 (at least 30%), 10,000 (any match); plus match percent times 100, plus 5,000 when the trainer was empanelled, approved or listed as a previous client for the client, plus rating times 100, plus experience years times 10; trainers with no matching technology are excluded when the requirement names technologies; the top 10 are stored.

### 0.7 RBAC and scope matrix (corrections)

Section 11 stands, with one correction: the rows that say "Manager/Admin role semantics" must not read role names (the Apex rule, enforced by source-contract tests, is that authority comes from entitlement actions, relationships and scope). Replace with: **budget mutation = `requirements.manage` and `requirements.budget.view` and mutation scope over the requirement** (owner, lead owner, or the person's DEPARTMENT/TEAM/COMPANY scope; administrators hold every action at COMPANY scope). **Sourcing actions = `sourcing.work` and (sourcing lead or scope).** Trainer rates in matches and mappings follow `canSeeTrainerRate`. Client budget and commercial values in any payload follow the WP-13 rules. This changes behaviour relative to the source's "Manager" rule and needs confirmation (D12-11).

### 0.8 State transitions, matching, documents, concurrency, audit

Sections 12, 13 and 15 stand. Corrections: audit actions use the existing `crm.` prefix and `SalesCrmEventsService.record` (the event writes the audit row itself); new audit-only events are `requirement.updated`, `requirement.note_added`, `requirement.owner_changed`, `requirement.transferred_to_pipeline` (already in the catalogue). Approve-trainer and transfer lock the requirement row `FOR UPDATE`; document version uses the requirement row lock plus the unique `(requirementId, category, version)`; the edit route uses lock, `assertNotStale`, then write; matching after commit is idempotent (replace top 10). Document workflow: link registration first (http/https only, no embedded credentials, as WP-13); upload (slice 5) validates MIME allow-list, 10 MB, size match, SHA-256; the parent record's scope decides download; a stored file is never served from a path chosen by the caller.

### 0.9 Errors, accessibility, tests

Section 14 stands (409 stale = `SALES_CRM_STALE_RECORD`, duplicates name the field). Responsive and accessibility rules follow WP-13: 375, 768 and 1280 px without sideways page scroll, 44 px targets below 1024 px, dialogs full-screen below 640 px, tab lists with arrow keys, errors with `role="alert"`, status as text, focus return, account switch resets all state, revocation closes open dialogs. Test matrix: section 17 with the frontend row replaced by Jest and Testing Library specs per screen and dialog (list, detail, form, trainer selection, matches, documents, stale edit, redaction, account switch, revocation), a source-contract spec (no role reads, no storage, no fetch), real-PostgreSQL races (parallel approvals, transfers, document versions, stale edits; with control runs), and a browser matrix on a disposable schema (three widths, two-session stale edit, redaction by person, keyboard-only, revocation with a dialog open, cleanup proof).

### 0.10 Decisions and blockers still open

All D12-1 to D12-9 stay as approved. New:

| ID | Question | Recommendation |
| --- | --- | --- |
| D12-10 | **File slice and storage validation.** D12-4 requires validated CRM storage before file work. May I (a) build slices 1 to 4 now (no file dependency) and keep the file slice last and gated, and (b) validate storage with one small test upload and delete against the configured Cloudinary account (it writes an external file, so it needs your approval), or would you rather validate it yourself? | (a) yes; (b) you validate, or approve one disposable test file |
| D12-11 | Replace the source's "Manager" budget rule with the entitlement rule in 0.7 (no role names). | Yes |
| D12-12 | Require `expectedUpdatedAt` on `PATCH /requirements/:id` (stale 409, as in WP-13). | Yes |
| D12-13 | Activate "New requirement" on the client page and the Leads stage capture only in the final slice, after WP-12 works end to end. | Yes |

Remaining unchanged limitation: `requirement.training_confirmed` is unreachable (TQ-07).

### 0.11 Proposed local commits (after approval; no push)

1. `feat(sales-crm): requirements backend core` (requirements module, creation service with the new code generator, access policy, DTOs, reader providers wired in place of the default provider, lifecycle additions, tests and real-PostgreSQL races). Stage gate stays until slice 3.
2. `feat(sales-crm): sourcing and trainer matching backend` (sourcing module, matching port with parity fixtures, select, bulk, review with the single-approved invariant, link documents, transfer, fulfilment status).
3. `feat(sales-crm): capture requirements on stage change` (remove the 501 gate and the frontend stripping; stage transaction creates the requirement; matching after commit).
4. `feat(sales-crm): requirements api client and ui` (package, screens, dialogs, routes, tests; the page stays `migrated: false` until the browser check passes).
5. `feat(sales-crm): requirement files` (only after E1 validation and D12-10; upload and authorised download, `PoUploadModal`, tests). Optional and last.
6. `feat(sales-crm): activate requirements and sourcing` (flip `migrated`, activate the client-page control and Leads capture, gating specs, browser matrix).
7. `docs(sales-crm): requirements and sourcing contract` (READMEs, report, sequence note).

### 0.12 Exact intended files and rollback

Section 23 stands with these changes: no `pipeline-normalization.ts`; add `SC/requirements/requirements-readers.provider.ts`; no `PipelineUi.tsx`; add `FE/requirements/docs/README.md` and the WP-12 report. Not touched: Prisma schema and migrations, client and trainer services (except the module wiring line), the standalone CRM. Rollback: each commit reverts alone; reverting slice 6 returns the page to `PlannedPane` and re-hides the client control; reverting slice 3 restores the 501 gate; slice 1's provider swap reverts to the WP-13 default provider. No database state depends on WP-12 code.

---

## 1. Purpose and business result

Give Apex the standalone CRM's requirements and sourcing workflow:

- a requirement is captured from a lead (Level 3(A)/4(A)) or directly in the pipeline;
- the system ranks the top 10 trainers for it, sourcing users select and review trainers, collect rates and documents (client and trainer purchase orders), and transfer the requirement into fulfilment;
- delivery users move it through Scheduled, In Progress, Completed, On Hold and Cancelled;
- budgets are visible and editable only to the right people.

Business result: the **Requirements & Sourcing** workspace page replaces the current `PlannedPane` placeholder and becomes the daily tool of the Sourcing and Delivery functions, on Apex identity and scope.

## 2. Verified dependencies (original, 2026-11-04; superseded by section 0.1 and 0.2)

| Dependency | State | What WP-12 needs from it |
| --- | --- | --- |
| WP-06 Schema D | committed | `Requirement` extension and the 7 requirement-side tables (trainers, activities, notes, trainer matches, ownership history, requirement and trainer documents) |
| WP-07 common services | committed | audit, events, idempotency, notifications, `SalesCrmFileService` and the CRM upload path |
| WP-08 master data | committed | `SalesCrmClient`, `SalesCrmContact`, `SalesCrmTrainer` rows are readable through `GET /database/:collection` |
| **WP-09** | not started | `Lead` scope with grants and soft-delete filter; stage change must stop returning the 501 gate (D09-5) |
| **WP-11** | not started | ownership recorder and event catalogue growth; follow-up lifecycle service is already shared |
| **WP-13** | not started | `ClientsService`/`TrainersService` and their routes: `GET /clients`, `/clients/:id`, `GET /trainers`, `/trainers/:id`, trainer activity/feedback, `POST /clients/:id/followups`; the client "create direct requirement" action; trainer detail links to assigned requirements |
| WP-10 | not started | not a hard dependency, but the Leads Requirements tab is the lead-side entry (D12-2) |
| TQ-03 | **unresolved** | one canonical edit route |
| Frontend test tooling (D-2) | **unresolved** | DOM tests for the 1,295-line `RequirementDetail` |

Chain preserved: `WP-11 + WP-13 → WP-12`. WP-13 depends on WP-08 (done), so WP-13 can start as soon as you approve it, in parallel with WP-09/WP-11.

WP-13 finding (what exactly WP-12 uses from WP-13): the matching service reads `SalesCrmTrainer` rows directly and does not need any WP-13 route. The UI does: `TrainerSelectionModal` needs a trainer list, `RequirementFormModal` needs client and contact pickers with the client's POCs, and `LeadRequirementDetailModal` links to client detail. WP-08 already offers read access to the same rows through `/database/:collection`. If you want, a backend-only first slice of WP-12 could therefore start earlier (D12-2). I do **not** recommend it, because it contradicts the chain you set.

## 3. Current Apex state

| Area | Today |
| --- | --- |
| Backend | No requirements module. `POST /sales-crm/leads/:id/requirements` (in `SC/leads.controller.ts`) creates a bare requirement (title, details, priority, status, timeline, owner) with no code, client, trainer matching, activities or events. Reading is only through the lead detail. |
| Schema | WP-06 delivered `Requirement` fields (`code`, `clientId`, `pocId`, `origin`, `creationRequestId`, budgets, schedule, `sourcingState` default `DRAFT_AWAITING_CONFIRMATION`, transfer fields, user links) and the 7 child tables. All are empty. 14-value status CHECK, priority CHECK, range CHECKs, `leadId` optional with SET NULL. |
| Scope helper | `SalesAccessService.buildRequirementWhere(user, fields)` exists; `REQUIREMENT_ACTOR_FIELDS = ['ownerId','createdById','sourcingLeadId']`, and the pure `requirementScopeWhere` already adds the linked lead's owner (and, at DEPARTMENT level, the lead's department). (Corrected during WP-09: the first draft said the lead owner was missing.) |
| Actions | `requirements.manage`, `sourcing.work`, `delivery.work`, `requirements.budget.view`, `sourcing.trainer_budget.view`, `clients.view`, `trainers.view` already exist in the WP-02 catalogue. Function baselines: PRE_SALES, SALES, SOURCING, DELIVERY_OPERATION. |
| Files | `SalesCrmFileService` and CRM storage exist (WP-07) but there is **no controller** for upload or download. |
| Events | catalogue has all 12 `requirement.*` notifying events; lacks `requirement.updated`, `requirement.note_added`, `requirement.owner_changed`, `requirement.transferred_to_pipeline`. |
| Frontend | `frontend/app/(workspaces)/sales-crm/requirements-sourcing/page.tsx` renders `PlannedPane` ("Not built yet"). No `requirements` frontend package, no `[id]` route. The Leads screen has `RequirementTab.tsx` (152 lines) that adds requirements through the lead API. |
| Legacy rows | Requirements created before WP-06 now have `origin = LEGACY`, `sourcingState = DRAFT_AWAITING_CONFIRMATION`, no code. The source sourcing queue shows only `SOURCING_MANAGED` requirements (or ones with no lead), so **these rows would not appear in the queue** (D12-6). |
| Tests | backend only; no frontend test runner. |

## 4. Source CRM state

| Source file | Lines | Notes |
| --- | --- | --- |
| `SRC/training-pipeline/requirements.service.ts` | 1,447 | `listSourcing` (58), `listFulfilled` (157), `createDirectPipeline` (221), `detail` (233), `update` (294), `selectTrainer` (431), `bulkSelectTrainers` (492), `reviewTrainer` (563), `attachDocument` (640), `registerDocumentLink` (683), `deleteDocument` (737), `addActivity` (763), `addNote` (813), `changeOwner` (859), `transfer` (897), `updateFulfilledStatus` (994), `createRequirement` (1079), `getTrainerMatches` (1171), `recalculateTrainerMatches` (1197), list/where helpers (1265–1344) |
| `SRC/training-pipeline/requirements.controller.ts` | 189 | class-level `@RequirePermissions('lead.requirement.manage')` for all routes |
| `SRC/training-pipeline/requirement-creation.service.ts` | 397 | creation from a lead stage change; `createRequirementInTransaction` (168), `completePostCommit` (58, matching and events after commit) |
| `SRC/training-pipeline/trainer-matching.service.ts` | 303 | top-10 ranking; rating from feedback average or trainer `data.rating` |
| `SRC/training-pipeline/pipeline-access.service.ts` | 189 | role- and relationship-based rules |
| `SRC/training-pipeline/pipeline.constants.ts` | 56 | document types, activity types, fulfilled statuses |
| `SRC/training-pipeline/pipeline-normalization.ts` | 26 | company/name/phone normalisation (also used by clients and trainers) |
| `SRC/training-pipeline/dto/requirement.dto.ts` | 165 | 16 DTO classes |
| Tests | `requirements.service.spec` 811, `requirement-creation.service.spec` 197, `trainer-matching.service.spec` 214, `pipeline-access.service.spec` 207, `pipeline-normalization.spec` 25 | |
| Frontend components | `RequirementDetail.tsx` 1,295; `RequirementFormModal.tsx` 549; `RequirementPipelineTable.tsx` 283; `RequirementTrainerMatches.tsx` 304; `TrainerSelectionModal.tsx` 184; `LeadRequirementDetailModal.tsx` 311; `PoUploadModal.tsx` 178; `PipelineUi.tsx` 110; `lib/training-pipeline-api.ts` 492 | |
| Frontend routes | `requirements-sourcing/page.tsx` 216, `[id]/page.tsx` 13; `pipeline/fulfilled-requirements/page.tsx` 237, `[id]/page.tsx` 15 | |
| Frontend tests | `RequirementDetail.test` 277, `RequirementFormModal.test` 101, `RequirementTrainerMatches.test` 180, `requirements-sourcing/page.test.tsx` | the source has a frontend runner; Apex does not |

Source behaviours that need care:

1. **Requirement code** is `REQ-` plus the first 8 hex characters of the UUID (`requirement-creation.service.ts:213`). Apex IDs are `cuid`, whose leading characters are a timestamp, so the derived code is nearly sequential, leaks creation timing, and can collide for requirements created within the same few milliseconds. The generator must be rewritten (REWRITE_REQUIRED, with a unique-index retry loop) — the `code` column is unique in WP-06.
2. **403 on out-of-scope view** in the source (`assertCanViewRequirement`); Apex policy is **404** for reads.
3. **Budget mutation**: only Manager, Admin or Super Admin may change `requirementBudget`/`trainerBudget`; others' values are silently ignored (`update`, lines 309–322).
4. **Sourcing queue** shows requirements that are not transferred, not `DIRECT_PIPELINE`, and either `SOURCING_MANAGED` or lead-less.
5. **Single approved trainer** invariant: approving one trainer moves any other APPROVED mapping to REVIEWING.
6. **Transfer** needs client, POC, ≥ 1 approved trainer, CLIENT_PO and TRAINER_PO documents, and a unique idempotency key.
7. Documents are **links only** in the source (URL registration); there is no binary upload.
8. Sourcing confirmation columns (`sourcingConfirmedAt/ById`) are deprecated data only.

## 5. Exact reuse map

| # | Source path | Apex target path | Category | Adapter | Auth | RBAC | Data | API client | Style | Tests | Known risk |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `SRC/training-pipeline/pipeline.constants.ts` | `SC/requirements/requirement.constants.ts` | REUSE_AS_IS | none | none | none | document types match; fulfilled statuses ⊂ 14-value CHECK | none | n/a | constant test | none |
| 2 | `SRC/training-pipeline/pipeline-normalization.ts` | `SC/common/pipeline-normalization.ts` (shared with WP-13; WP-08 has its own normaliser) | REUSE_AS_IS | reconcile with WP-08's function | none | none | none | none | n/a | port `pipeline-normalization.spec` (25) | duplicate helpers |
| 3 | `SRC/training-pipeline/pipeline-access.service.ts` | `SC/requirements/requirement-access.policy.ts` | PORT_WITH_ADAPTERS | roles → entitlement actions + relationships; 404 on out-of-scope view | none | `requirements.manage`, `sourcing.work`, `delivery.work`, `requirements.budget.view`, `sourcing.trainer_budget.view` | none | none | n/a | port `pipeline-access.service.spec` (207) | helper lacks lead owner |
| 4 | `SRC/training-pipeline/requirements.service.ts` list/detail | `SC/requirements/requirements.service.ts` | PORT_WITH_ADAPTERS | `User.fullName` → `name`; entitlement scope; Apex field names | none | per route | `Requirement` + 7 tables | new | n/a | port | very large file; port in slices |
| 5 | `SRC/training-pipeline/requirements.service.ts` update / owner / status / activities / notes | same | PORT_WITH_ADAPTERS | per TQ-03 decision | none | `requirements.manage`, `delivery.work` | `Requirement`, history, activities, notes | new | n/a | port | TQ-03 |
| 6 | `SRC/training-pipeline/requirements.service.ts` trainer methods + `trainer-matching.service.ts` | `SC/sourcing/sourcing.service.ts`, `trainer-matching.service.ts` | PORT_WITH_ADAPTERS | `TrainerMaster` → `SalesCrmTrainer` (`technologies`, `trainingTopics`, `data`); feedback model name | none | `sourcing.work` + sourcing-lead relationship | trainers, matches | new | n/a | port `trainer-matching.service.spec` (214) | scoring must not change |
| 7 | `SRC/training-pipeline/requirements.service.ts` documents + `transfer` | `SC/sourcing/requirement-documents.service.ts` | PORT_WITH_ADAPTERS | `FileMetadata` → `SalesCrmFile`; Cloudinary upload through `UploadsService` (D12-4) | none | `sourcing.work` | documents, files | new | n/a | port | upload is new capability |
| 8 | `SRC/training-pipeline/requirement-creation.service.ts` | `SC/requirements/requirement-creation.service.ts` | PORT_WITH_ADAPTERS | **code generator rewritten**; events via `SalesCrmEventsService`; lead scope via WP-09 | none | `requirements.manage` | `Requirement` | new | n/a | port `requirement-creation.service.spec` (197) | code generator replaced (REWRITE part) |
| 9 | `SRC/training-pipeline/requirements.controller.ts` | `SC/requirements/requirements.controller.ts`, `SC/sourcing/sourcing.controller.ts` | PORT_WITH_ADAPTERS | class-level permission → per-route actions | existing JWT | per route | none | none | n/a | controller metadata spec | route order (`sourcing`, `fulfilled` before `:id`) |
| 10 | `SRC/training-pipeline/dto/requirement.dto.ts` | `SC/requirements/dto/*` | PORT_WITH_ADAPTERS | `@IsUUID` → `@IsCrmId`; enums from Apex | none | none | none | none | n/a | DTO specs | whitelist |
| 11 | `SRC/leads/leads.service.ts` `addRequirement`, `updateRequirement`, `validateRequirementLink` and `SRC/leads/dto/{create,update}-requirement.dto.ts` | `SC/leads.service.ts` `addRequirement` (existing, extended); the second update handler **not ported** (TQ-03) | WRAP_LEGACY_LOGIC (kept as reference) | route `POST /leads/:id/requirements` delegates to the creation service | none | `requirements.manage` | `Requirement` | `addRequirement` body extended | n/a | port the lead-side cases | backwards compatibility with today's minimal body |
| 12 | `SRCFE/app/(protected)/requirements-sourcing/page.tsx`, `[id]/page.tsx`, `pipeline/fulfilled-requirements/page.tsx`, `[id]/page.tsx` | `frontend/app/(workspaces)/sales-crm/requirements-sourcing/page.tsx` (replace `PlannedPane`), `[id]/page.tsx`; fulfilled as `?view=fulfilled` | PORT_WITH_ADAPTERS | Next route + Apex shell; imports through `@apex/sales-crm-requirements` | Apex session | menu `anyOf` already lists the three actions | none | new client | Apex shell tokens | build only until D-2 | route files stay thin |
| 13 | `SRCFE/components/training-pipeline/RequirementPipelineTable.tsx` | `FE/requirements/frontend/components/RequirementPipelineTable.tsx` | PORT_WITH_ADAPTERS | Apex API client | session | buttons from entitlement | none | new | table scroll container | `page.test` ported if D-2 | none |
| 14 | `RequirementDetail.tsx` (1,295) | `FE/requirements/frontend/screens/RequirementDetailPage.tsx` | PORT_WITH_ADAPTERS | split into tabs/sub-components during port only where needed for lint; API client | session | field hiding from server nulls | none | new | responsive pass | port `RequirementDetail.test` if D-2 | file size |
| 15 | `RequirementFormModal.tsx` (549) | `FE/requirements/frontend/components/RequirementFormModal.tsx` | PORT_WITH_ADAPTERS | client/POC pickers use the WP-13 client API | session | `requirements.manage` | none | new | dialog full-screen < 640 px | port test if D-2 | depends on WP-13 |
| 16 | `RequirementTrainerMatches.tsx` (304), `TrainerSelectionModal.tsx` (184) | `FE/requirements/frontend/components/*` | PORT_WITH_ADAPTERS | trainer list from WP-13 API | session | `sourcing.work` | none | new | table scroll | port test if D-2 | depends on WP-13 |
| 17 | `LeadRequirementDetailModal.tsx` (311) | `FE/requirements/frontend/components/LeadRequirementDetailModal.tsx` | PORT_WITH_ADAPTERS | opened from the lead's Requirements tab (WP-10 wiring) | session | `requirements.manage` | none | new | modal sizing | none automated | mounts in a WP-10 file |
| 18 | `PoUploadModal.tsx` (178) | `FE/requirements/frontend/components/PoUploadModal.tsx` | PORT_WITH_ADAPTERS | link registration plus new file upload (D12-4) | session | `sourcing.work` | `SalesCrmFile` | new | dialog | none automated | upload is new |
| 19 | `PipelineUi.tsx` (110) | `FE/requirements/frontend/components/PipelineUi.tsx` | REUSE_AS_IS | restyle tokens only | none | none | none | none | map to Apex tokens | none | none |
| 20 | `SRCFE/lib/training-pipeline-api.ts` (492) | `FE/shared/frontend/api/sales-crm-requirements-api.ts` | PORT_WITH_ADAPTERS | `/api/v1/...` → `/sales-crm/...`; Apex client | `@apex/shared-auth` | none | none | the client itself | n/a | type check | client/trainer calls belong to WP-13's client |
| 21 | `SRC/training-pipeline/trainers.service.ts`, `clients.service.ts` and their controllers/DTOs | not in WP-12 | n/a (WP-13) | — | — | — | — | — | — | — | do not duplicate |
| 22 | `SRC/training-pipeline/*.spec.ts` (5 files above) | `backend/test/unit/sales-crm-wp12-*.spec.ts` | PORT_WITH_ADAPTERS | Prisma mock names | — | — | — | — | — | ~1,450 lines | mock drift |

## 6. Frontend changes

New package `FE/requirements/frontend/` (screens: `SourcingQueue`, `RequirementDetailPage`, `FulfilledRequirements`; the components in section 5; a CSS module using Apex design tokens) and an entry point `@apex/sales-crm-requirements`, registered like the existing packages. Routes: replace the body of `requirements-sourcing/page.tsx`, add `requirements-sourcing/[id]/page.tsx`; fulfilled is a view of the same route (`?view=fulfilled`, as in doc 04); `crm-routes.ts` already gates the menu with `requirements.manage | sourcing.work | delivery.work`. The `migrated` flag for this page flips only in this work package.

Not in WP-12: Clients, Trainers and the Pipeline redirect (WP-13); Deals (WP-14); the Leads screen (WP-10).

UI states required: loading skeleton; empty queue; partial (documents missing, no approved trainer, budgets hidden → "—"); success toasts; forbidden panel (403 with `SALES_CRM_*` code); not-found for hidden requirements; stale (idempotency 409 on transfer, "another user changed this requirement"); error panel with retry.

Frontend rules: no authority is computed from role or department; hidden budget values arrive as `null` from the server and render "—"; buttons appear only when the entitlement carries the action, and the backend enforces it anyway.

## 7. Backend changes

New modules under `SC/` (after the TQ-03 decision):

- `requirements/` — controller, service, `requirement-creation.service.ts`, `requirement-access.policy.ts`, `requirement.constants.ts`, DTOs.
- `sourcing/` — controller, `sourcing.service.ts`, `trainer-matching.service.ts`, `requirement-documents.service.ts`, DTOs.
- `files/` — `sales-crm-files.controller.ts` for `POST /files` (multipart upload) and `GET /files/:id/content` (authorised download), if D12-4 approves upload (otherwise link registration only).
- Changed: `SC/leads.service.ts` (`addRequirement` delegates), `SC/leads.controller.ts` (no route change), `sales-crm.module.ts`, and the WP-09 stage service (the lifecycle event catalogue is already complete from WP-09, C-2) (remove the 501 gate; call the creation service in the stage transaction).

## 8. Database/model usage

No schema change expected. Uses `Requirement` and its 7 WP-06 tables, `SalesCrmFile`, `SalesCrmClient`, `SalesCrmContact`, `SalesCrmTrainer`, `SalesCrmTrainerFeedback` (rating), `Lead`, `LeadActivity`, `User`, `ActivityLog`, `SalesCrmNotification`.

Gap check: the `code` column is unique, so a retry loop is enough; `creationRequestId` and `transferIdempotencyKey` are unique; "single APPROVED trainer" has no database rule (enforced in the transaction); no gap that justifies a migration.

## 9. API endpoint matrix

Prefix `/api/sales-crm`. Counts follow doc 03: 20 rows, 19 distinct routes because the requirement edit route appears twice (TQ-03).

| # | Method | Route | Source | Action | Scope / relationship | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | POST | `/leads/:id/requirements` | E050 | `requirements.manage` | lead mutable | exists; becomes the full creation path |
| 2 | PATCH | `/requirements/:id` | E056 / E086 | `requirements.manage` | owner, lead owner, Manager+ | **TQ-03** |
| 3 | GET | `/requirements/fulfilled` | E081 | `delivery.work` or `requirements.manage` | requirement scope | paged |
| 4 | POST | `/requirements/fulfilled` | E082 | `requirements.manage` | direct pipeline; client + POC required | |
| 5 | GET | `/requirements/:id` | E083 | `requirements.manage` or `sourcing.work` or `delivery.work` | scope, 404 if hidden | budgets nulled per rule |
| 6 | POST | `/requirements/:id/activities` | E093 | contributor | owner, lead owner, sourcing lead, Manager+ | |
| 7 | POST | `/requirements/:id/notes` | E094 | contributor | same | |
| 8 | PATCH | `/requirements/:id/owner` | E095 | `requirements.manage` | owner, Manager+ | history row |
| 9 | PATCH | `/requirements/fulfilled/:id/status` | E097 | `delivery.work` | requirement scope | transfer-ready check |
| 10 | GET | `/requirements/sourcing` | E080 | `sourcing.work` | scope | queue; filters below |
| 11 | GET | `/requirements/:id/trainer-matches` | E084 | `sourcing.work` | scope | |
| 12 | POST | `/requirements/:id/trainer-matches/recalculate` | E085 | `sourcing.work` | sourcing lead or Manager+ | |
| 13 | POST | `/requirements/:id/trainers` | E087 | `sourcing.work` | sourcing lead or Manager+ | |
| 14 | POST | `/requirements/:id/trainers/bulk` | E088 | `sourcing.work` | same | |
| 15 | PATCH | `/requirements/:id/trainers/:mappingId` | E089 | `sourcing.work` | same | single-approved invariant |
| 16 | POST | `/requirements/:id/documents` | E090 | `sourcing.work` | same | attach by file id |
| 17 | POST | `/requirements/:id/document-links` | E091 | `sourcing.work` | same | URL registration |
| 18 | DELETE | `/requirements/:id/documents/:documentId` | E092 | `sourcing.work` | same | |
| 19 | POST | `/requirements/:id/transfer` | E096 | `sourcing.work` | same | idempotent |
| + | POST, GET | `/files`, `/files/:id/content` | (new, doc 07) | parent's action | parent scope | only with D12-4 |

Route order: `sourcing`, `fulfilled` before `:id`. Queue filters: page, pageSize ≤ 100, search (title, code, client name), status (including the derived "Unsourced", "Under review", "Approved" and "Delayed" views), client.

## 10. DTO and validation matrix

| DTO | Key rules |
| --- | --- |
| `CreateLeadRequirementDto` | title 1–250; details ≤ 10,000; priority High/Medium/Low; dates ordered; budgets ≥ 0; `creationRequestId` UUID; optional `sourcingLeadId` (active user) |
| `CreatePipelineRequirementDto` | title; `clientId`, `pocId` required and the POC must belong to the client; category 1–100; `technologies` array ≤ 100; `deliveryMode` 1–30; location ≤ 250; `batchSize` ≥ 1; budgets ≥ 0; dates; `numberOfBatches` ≥ 1; `costMode` ≤ 20; `costPerUnit` ≥ 0; `trainingDuration` ≥ 0; `customTrainingCategory` ≤ 100 |
| `UpdatePipelineRequirementDto` | partial of the above, same rules; budget fields ignored unless the actor may mutate budgets |
| `RequirementListQueryDto` | page ≥ 1, pageSize 1–100, search ≤ 200, status ≤ 50, client id |
| `SelectRequirementTrainerDto` / `Bulk…` | trainer id(s); `proposedRate` ≥ 0 |
| `ReviewRequirementTrainerDto` | status APPROVED/REJECTED/REVIEWING; `approvedRate` ≥ 0; `rejectionReason` ≤ 1,000 and required when REJECTED |
| `AttachRequirementDocumentDto` | file id; category in 6 document types |
| `RegisterRequirementDocumentDto` | category; `fileName` 1–255; http/https URL ≤ 1,000 |
| `CreateRequirementActivityDto` / `…NoteDto` | type in the 11 activity types / body; visibility |
| `ChangeRequirementOwnerDto` | owner id (active user); reason |
| `TransferRequirementDto` | idempotency key ≤ 100 |
| `UpdatePipelineRequirementStatusDto` | status in the 6 fulfilled statuses |

All ids use `@IsCrmId`. Database CHECKs from WP-06 are the second line; WP-12 must add the matching validation so users see controlled messages (WP-06 carry-forward).

## 11. RBAC / action / scope matrix

| Capability | Source rule | Apex rule |
| --- | --- | --- |
| View | Manager+, requirement owner, lead owner, sourcing lead | entitlement scope **or** relationship (owner, creator, sourcing lead, lead owner; already in `requirementScopeWhere`); hidden → 404 |
| Budget view | Manager+, owner, lead owner | `requirements.budget.view` **or** owner / lead owner; else `null` |
| Trainer budget / rates view | Manager+, owner, sourcing lead | `sourcing.trainer_budget.view` **or** owner / sourcing lead; else `null` |
| Budget mutation | Manager, Admin, Super Admin only | `requirements.budget.view` plus Manager/Admin role semantics; non-eligible actors' budget fields are rejected with 403 (source silently ignores them; D12-5) |
| Edit core | Manager+, owner, lead owner | `requirements.manage` and (owner, lead owner, Manager/Admin) |
| Contribute (activity, note) | Manager+, owner, lead owner, sourcing lead | `requirements.manage` or `sourcing.work`, plus relationship |
| Sourcing actions (match, select, review, documents, transfer) | Manager+ or assigned sourcing lead | `sourcing.work` and (sourcing lead or Manager/Admin) |
| Fulfilment status | delivery users | `delivery.work` |
| Create direct pipeline requirement | requirements.manage | `requirements.manage` (clients view needed for the picker, WP-13) |

Creator and sourcing-lead scope: both are first-class scope fields (`createdById`, `sourcingLeadId`) next to `ownerId`. Department/team scope applies to any of those users. 404 for hidden reads, 403 for forbidden writes.

## 12. Workflow / state-transition matrix

Reproduced from doc 06 §4 with no new transitions:

| Start | Action | Target | Actor | Rule |
| --- | --- | --- | --- | --- |
| — | create from lead stage (3(A)/4(A)) | Requirement Received, origin LEAD, sourcingState SOURCING_MANAGED | lead editor | dates ordered; budgets ≥ 0; code unique; creationRequestId unique; matching after commit |
| — | create direct | Requirement Received, origin DIRECT_PIPELINE, sourcingState FULFILLED | requirements.manage | client + POC |
| any | edit | — | owner, lead owner, Manager+ | TQ-03 handler |
| any | change owner / sourcing lead | — | owner, Manager+ | new user active; history row |
| — | recalculate matches | top 10 replaced | sourcing | deterministic ranking |
| — | select / bulk select trainer | SELECTED | sourcing | trainer active, not archived, not mapped |
| SELECTED/REVIEWING | approve | APPROVED (other APPROVED → REVIEWING) | sourcing | one approved at a time |
| any | reject | REJECTED | sourcing | reason required |
| — | add PO / document | UPLOADED, version n+1 | sourcing | category valid; URL valid or file stored |
| sourcing | transfer | Fulfillment, origin SOURCING_TRANSFER | sourcing manager | idempotency key unused; client + POC; ≥ 1 approved trainer; CLIENT_PO and TRAINER_PO present |
| Fulfillment… | status change | Scheduled, In Progress, Completed, On Hold, Cancelled | delivery | Scheduled/In Progress/Completed need transfer readiness |
| — | trainer invitation, sourcing confirmation | — | — | deprecated; archived/data only |

## 13. Audit and notification behaviour

Audit through `SalesCrmAuditService` (`crm.requirement.created|updated|owner_changed|status_changed|trainer_selected|trainer_reviewed|document_added|document_deleted|transferred|activity_added|note_added|matches_recalculated`), real actor, same transaction. Notifying events (existing catalogue): `requirement.received`, `.matched`, `.unmatched`, `.matching_failed`, `.trainer_selected`, `.status_changed`, `.training_confirmed` (unreachable, TQ-07), `.activity_added`, `.document_added`, `.client_po_added`, `.trainer_po_added`, `.sourcing_lead_changed`. Added audit-only codes: `requirement.updated`, `requirement.note_added`, `requirement.owner_changed`, `requirement.transferred_to_pipeline`. Matching runs **after commit** (as the source does); a matching failure is recorded as `requirement.matching_failed` and does not roll back the requirement.

## 14. Error and status-code contracts

400 validation and source messages; 403 forbidden write or ineligible budget change; 404 hidden or missing requirement, mapping or document; 409 idempotency conflict (`creationRequestId`, `transferIdempotencyKey` with a different payload), duplicate trainer mapping, transfer not ready (with a list of missing items), second APPROVED trainer collision; 413/415 file too large / type not allowed (`SALES_CRM_FILE_*`); 503 storage unavailable. Codes use the existing `SALES_CRM_*` constants.

## 15. Concurrency and transaction boundaries

| Operation | Protection |
| --- | --- |
| Create from lead | one transaction with the stage change; code retry on unique violation; `creationRequestId` unique makes a retry return the existing requirement |
| Select / bulk select | unique `(requirementId, trainerId)`; duplicates return 409 or are skipped for bulk |
| Approve trainer | one transaction; lock the requirement row, then demote other APPROVED mappings and approve the target, so two simultaneous approvals leave exactly one APPROVED |
| Recalculate matches | delete-and-insert of the top 10 in one transaction |
| Document version | `max(version)+1` inside a transaction with the unique `(requirementId, category, version)` as the final guard (retry once on conflict) |
| Transfer | lock the requirement row; `transferIdempotencyKey` unique; readiness re-checked inside the lock |
| Status change | `updateMany` with the expected current status |
| Matching after commit | idempotent: replace-top-10 |

## 16. Responsive UI requirements

Sourcing queue and fulfilled list: table inside a horizontally scrolling container from 768 px; card list below 640 px; filters stack; dialogs full-screen below 640 px; detail page tabs become a scrolling tab bar; trainer comparison table scrolls inside its container; no horizontal page scroll at 375, 768, 1280 px; touch targets ≥ 44 px; budgets hidden rows keep their layout.

## 17. Testing plan

Checked: backend Jest ^30 and supertest ^7 exist; **no frontend component runner, no Playwright, no HTTP-mock library** in Apex. The source has three component test files for this area; they cannot be ported without decision D-2.

| Type | Spec / tool | Cases |
| --- | --- | --- |
| Unit | `sales-crm-wp12-logic.spec.ts` | normalisation, ranking determinism, readiness check, code generator uniqueness under forced collisions |
| DTO | `sales-crm-wp12-dto.spec.ts` | every DTO; negative budgets; reversed dates; bad URLs; cuid ids |
| Service | `sales-crm-wp12-requirements.spec.ts` (ports 811 lines) | create (lead / direct), update, detail, list filters, owner change, status change |
| Service | `sales-crm-wp12-creation.spec.ts` (ports 197) | stage-driven creation, idempotency, post-commit matching and failure path |
| Service | `sales-crm-wp12-matching.spec.ts` (ports 214) | scoring parity with fixtures from the source spec |
| Service | `sales-crm-wp12-sourcing.spec.ts` | select, bulk, review, single-approved invariant, documents, transfer readiness and idempotency |
| RBAC / policy | `sales-crm-wp12-access.spec.ts` (ports 207) | view/budget/trainer-budget/edit/contribute/sourcing for owner, lead owner, creator, sourcing lead, Manager, Admin, unrelated user |
| Scope | same | four scope levels; lead-owner relationship; 404 vs 403 |
| Negative security | same | body-supplied owner ignored; IDOR on mapping and document ids; budget mutation by ineligible actor |
| Concurrency (integration DB) | `sales-crm-wp12-concurrency.spec.ts` | parallel approvals → one APPROVED; parallel transfers → one wins; parallel document adds → distinct versions |
| Files | `sales-crm-wp12-files.spec.ts` | MIME allow-list, size limit, authorised download, storage-unavailable 503 |
| Audit / notification | in each service spec | event codes and delivery after commit |
| Lifecycle | extend `sales-crm-lifecycle-matrix.spec.ts` | 0 unknown User links (no new links expected) |
| API contract | supertest `sales-crm-wp12-api.spec.ts` | routes, statuses; legacy `POST /leads/:id/requirements` minimal body |
| Frontend component / browser / responsive / account-switch / revocation | **desktop browser preview** with screenshots at 375/768/1280 px, or Playwright/Testing Library only if D-2 is approved | journeys BA-3; not claimed as automated otherwise |
| Static and regression | `npm run test:unit`, backend and frontend `tsc`, Prisma validate, `architecture:check`, backend build, frontend build, lint compared with baseline | all pass |

## 18. Migration impact

- No schema change. Fields written by WP-21/22 (code, origin, sourcing state, legacy user evidence) already exist.
- Rows created by the old Apex `addRequirement` keep `origin = LEGACY` and `sourcingState = DRAFT_AWAITING_CONFIRMATION`; they are visible in lead detail but not in the sourcing queue (D12-6).
- The migration engine must generate `code` values with the same generator so they stay unique; source codes (`REQ-xxxxxxxx`) are copied as data.

## 19. Rollback strategy

Backend: revert the local commit; the routes are additive. Frontend: the page flips `migrated` back to `false` and shows `PlannedPane` again (one-line revert). No database state depends on WP-12 code; local test data is disposable.

## 20. Security review

| Topic | Control |
| --- | --- |
| Budget and rate disclosure | server nulls fields by rule; the UI cannot reveal them |
| Mass assignment | explicit field lists; the lead-side `...dto` spread (source `updateRequirement`) is **not** ported |
| IDOR | requirement, mapping and document ids are checked against the requirement and scope |
| File safety | MIME allow-list, 10 MB limit, SHA-256, sanitised names, authenticated storage, download authorised by parent scope; external links http/https only |
| Injection / SSRF | URL registration stores the link; the server never fetches it |
| Idempotency | transfer and create keys fingerprint the payload |
| Audit | real actor, same transaction, secrets redacted |
| Notification leakage | recipients filtered by current entitlement (WP-07) |

## 21. Known blockers (original; B1 to B4 are resolved, see section 0.2)

| # | Blocker | Releases when |
| --- | --- | --- |
| B1 | WP-11 not complete | WP-11 backend commit exists and gates passed |
| B2 | WP-13 not complete | clients and trainers APIs (and ideally pages) exist |
| B3 | TQ-03 unresolved | you decide the canonical requirement-update route |
| B4 | Frontend test tooling undecided (D-2) | decision, or acceptance of browser-preview verification |

### TQ-03 — the two `PATCH /requirements/:id` routes (analysis only; nothing decided)

| | Route A — lead pipeline | Route B — training pipeline |
| --- | --- | --- |
| Source | `SRC/leads/pipeline.controller.ts:13` → `LeadsService.updateRequirement` (leads.service.ts:1683) | `SRC/training-pipeline/requirements.controller.ts:81` → `RequirementsService.update` (requirements.service.ts:294) |
| Permission | `lead.requirement.manage` | `lead.requirement.manage` (class level) |
| DTO | `UpdateRequirementDto = PartialType(CreateRequirementDto)` (lead shape: title, details, priority, status, timeline, ownerId, clientId, pocId, category, technologies, …) | `UpdatePipelineRequirementDto = PartialType(CreatePipelineRequirementDto)` (title, details, clientId, pocId, category, technologies, deliveryMode, location, batchSize, budgets, dates, costs, sourcing lead) |
| Who may edit | requirement **creator** or Super Admin only | Manager+, requirement owner, lead owner (`requireOwnedRequirement`) |
| Lead check | requires the lead to be accessible (`requireLead`) | none |
| Validation | owner must be a valid user; **no client/POC, date or budget validation** | client+POC pairing, date order, active sourcing lead |
| Budgets | writes whatever the DTO contains (`...dto` spread) | only Manager/Admin may change budgets |
| Writes | `data: { ...dto, trimmed fields }` — a mass assignment of the whole DTO | explicit field list, maps `technologies` to `technologyOrTopic` |
| Side effects | lead activity "Requirement Updated", `requirement.updated` outbox event, audit | requirement activity, events, audit |
| UI callers | **none found** in the source frontend (the Leads UI never calls `PATCH /requirements/:id`) | `trainingPipelineApi.updateRequirement` (`RequirementDetail.tsx:715`, `training-pipeline-api.ts:317`) |
| Tests | no spec references `updateRequirement` | covered in `requirements.service.spec` |

Which one is live in the source (static evidence, not proof): `AppModule` imports `LeadsModule` before `TrainingPipelineModule`, and Nest registers controllers in module order, so Route A is registered first and would answer. If that is the case, the real UI payload (it sends `technologies`, which is not a `Requirement` column) would reach Route A's `...dto` spread and fail in Prisma, meaning requirement editing from the Requirements page may be broken in the source today. The source cannot be run in this read-only task, so a probe on a staging copy is still needed to confirm.

**Recommendation (not decided):** make **Route B canonical** at `PATCH /api/sales-crm/requirements/:id`. Reasons: it matches what the UI actually sends; it has the validation, role and budget rules; it avoids the mass-assignment spread. Do not port Route A.

Backward compatibility if you approve B: nothing in the source UI calls Route A, so no client breaks. Apex has no caller either. To protect any unknown external caller, keep accepting the lead-shaped fields `priority`, `status` and `timeline` on the canonical route only for actors allowed to edit core details (these are also valid `Requirement` columns), and keep the lead-side activity entry. If you prefer to preserve the "creator-only" restriction of Route A, say so; the plan then intersects both rules (stricter). Nothing is removed without your approval.

## 22. Questions requiring your decision

| ID | Question | Recommendation |
| --- | --- | --- |
| D12-1 | TQ-03: which route is canonical? | Route B (section 21). |
| D12-2 | Allow a backend-only first slice of WP-12 before WP-13 (matching and queue need no WP-13 route)? | No; keep `WP-11 + WP-13 → WP-12` as you set it. |
| D12-3 | Source out-of-scope view returns 403; Apex rule is 404. | 404 for reads (Apex policy C-9). |
| D12-4 | Document handling: the source stores **links only**. Doc 07 plans real upload and an authorised download route. Build upload and download in WP-12? | Yes, both, because the PO workflow needs files; keep link registration as the default path. Requires CRM storage configured (WP-07 carry-forward). |
| D12-5 | Budget mutation by an ineligible actor: the source silently ignores the fields. | Return 403 so the UI cannot show a false save. |
| D12-6 | Legacy Apex requirements (default `DRAFT_AWAITING_CONFIRMATION`, no code) do not match the sourcing queue filter. Backfill them to `SOURCING_MANAGED`, leave hidden, or show them under a "Legacy" filter? | Leave data unchanged; add a "Legacy" status view in the queue. Needs your confirmation because it decides whether they enter sourcing. |
| D12-7 | Requirement code generator: replace the UUID-derived `REQ-xxxxxxxx` with a collision-safe generator (e.g. `REQ-` + 8 characters from a CSPRNG with unique-index retry). | Yes (REWRITE_REQUIRED part, reason: cuid ids). Existing source codes are imported as data. |
| D12-8 | Frontend test tooling (D-2): add Testing Library / Playwright now for DOM-heavy screens? | Option A for WP-12 only (add `@testing-library/react` + jsdom for the three ported component tests); this is a dependency install and needs approval. Otherwise verify in the browser preview. |
| D12-9 | Fulfilled requirements as a view (`?view=fulfilled`) of one route, versus a separate route as in the source. | One route with a view parameter (doc 04). |

## 23. Exact intended file list

Backend (new): `SC/requirements/{requirements.controller,requirements.service,requirement-creation.service,requirement-access.policy,requirement.constants}.ts`, `SC/requirements/dto/*.ts` (about 14), `SC/sourcing/{sourcing.controller,sourcing.service,trainer-matching.service,requirement-documents.service}.ts`, `SC/sourcing/dto/*.ts`, `SC/files/sales-crm-files.controller.ts` (if D12-4), `SC/common/pipeline-normalization.ts`.

Backend (changed): `SC/leads.service.ts`, `SC/sales-crm.module.ts`, `SC/common/sales-crm-lifecycle-events.ts`, `SC/leads/lead-stage.service.ts` (WP-09 file; gate removed), `backend/src/common/services/sales-access.service.ts`.

Tests (new): `backend/test/unit/sales-crm-wp12-{logic,dto,requirements,creation,matching,sourcing,access,concurrency,files,api}.spec.ts`; extended: `sales-crm-lifecycle-matrix.spec.ts`, `sales-crm-frontend-gating.spec.ts`.

Frontend (new): `FE/requirements/frontend/{index.ts, screens/SourcingQueue.tsx, screens/RequirementDetailPage.tsx, screens/FulfilledRequirements.tsx, components/{RequirementPipelineTable,RequirementFormModal,RequirementTrainerMatches,TrainerSelectionModal,LeadRequirementDetailModal,PoUploadModal,PipelineUi}.tsx, styles/requirements.module.css}`, `FE/shared/frontend/api/sales-crm-requirements-api.ts`, `frontend/app/(workspaces)/sales-crm/requirements-sourcing/[id]/page.tsx`; registration of `@apex/sales-crm-requirements` in the workspace/TypeScript path configuration.

Frontend (changed): `frontend/app/(workspaces)/sales-crm/requirements-sourcing/page.tsx`, `FE/shell/frontend/lib/crm-routes.ts` (`migrated: true`), `FE/leads/frontend/components/RequirementTab.tsx` and the lead detail mount point (**only after WP-10**).

Docs: `10-IMPLEMENTATION-SEQUENCE.md` (WP-12 note), `11-DECISIONS-AND-BLOCKERS.md` (TQ-03 resolved).

Not touched: `backend/prisma/**`, clients/trainers/deals files (WP-13/14), the standalone CRM.

## 24. Recommended local commit boundary

Because of size, three ordered local commits after the blockers clear:

1. `feat(sales-crm): requirements and sourcing backend` (sections 7 and 9 plus tests, including the stage-service gate removal).
2. `feat(sales-crm): requirement files` (only if D12-4 is approved; can be folded into 1).
3. `feat(sales-crm): requirements and sourcing ui` (new package, routes, `migrated` flip).

No push.

## 25. Definition of done

1. All 19 routes behave as specified (plus the file routes if approved); TQ-03 implemented exactly as decided.
2. Scope: view/budget/edit/sourcing rules proven for every relationship (owner, creator, lead owner, sourcing lead, Manager, Admin, unrelated user); 404 vs 403 proven.
3. Trainer matching reproduces the source ranking on the source spec's fixtures.
4. The single-APPROVED invariant, transfer idempotency and document versioning hold under parallel calls.
5. A Level 3(A)/4(A) stage change with a requirement title now creates the requirement in the same transaction (the WP-09 gate is gone), and matching runs after commit.
6. The Requirements & Sourcing page works at 375/768/1280 px with all UI states, budgets hidden as "—", and no authority computed in the browser.
7. No schema change; no Clients/Trainers/Deals files; the source CRM untouched.
8. All suites in section 17 pass; full backend regression, typechecks, Prisma validate, architecture check, both builds green; lint has no new error.
9. Decisions D12-1 to D12-9 recorded. Local commits only, nothing pushed.

## 26. Approved decisions (2026-11-04)

| ID | Approved decision |
| --- | --- |
| TQ-03 / D12-1 | Route B (the training-pipeline implementation) is the canonical `PATCH /requirements/:id`. Route A is not ported. Compatible `priority`, `status` and `timeline` are still accepted through Route B (with Route B validation, authorisation and audit). Route A's creator-only restriction is not added. |
| D12-2 | No partial WP-12 before WP-11 and WP-13 are ready. |
| D12-3 | 404 for out-of-scope reads. |
| D12-4 | Build authorised upload and download and keep link registration; begin only after CRM storage configuration is validated. |
| D12-5 | 403 for unauthorised budget mutations. |
| D12-6 | Legacy data is preserved unchanged and exposed through a separate `Legacy` filter. |
| D12-7 | Collision-safe CSPRNG requirement-code generator with unique-index retry. |
| D12-8 | Testing Library plus jsdom approved for WP-12 component tests; Playwright is not introduced in this package. |
| D12-9 | One requirements route with `?view=fulfilled`. |
| C-1 | WP-11 backend completion is enough to unblock WP-12 backend. |

Blockers B1 to B4 are all resolved as of 2026-11-12 (section 0.2). No installation step is needed for D12-8: the test tooling already exists.
