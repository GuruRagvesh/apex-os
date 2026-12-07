# WP-13 implementation plan: Clients and Trainers

Date: 2026-11-05. Status: **plan only, nothing implemented, nothing staged or committed. Decisions approved 2026-11-05 with two corrections (D13-3, D13-16), recorded in §26.** Author: audit of the standalone CRM (read-only), the committed Apex Sales CRM work (WP-02 to WP-11b) and the Phase-2 documents.

Path shorthand: `SRC` = `C:\Users\LENOVO\Downloads\Pre_Sales_CRM\backend\src`, `SRCFE` = `...\Pre_Sales_CRM\frontend\src`, `SC` = `backend/src/modules/business/sales-crm`, `FE` = `platforms/business/sales-crm`, `TP` = `SRC/training-pipeline`.

## 1. Baseline and scope

| Item | Value |
| --- | --- |
| HEAD | `df8138cd feat(sales-crm): follow-ups and ownership ui` (WP-11b) |
| Branch | `feat/sales-crm-access-foundation` (tracks `origin/staging`, 21 commits ahead, nothing pushed) |
| Working tree | clean for tracked files. Untracked and **not to be committed**: `docs/sales-crm-migration/phase-2/WP-09-11-12-COORDINATED-PLAN.md`, `WP-09-…`, `WP-10-…`, `WP-11-…`, `WP-12-IMPLEMENTATION-PLAN.md`, `WP-11A-EXACT-DIFF.patch`, `outputs/`, and this plan |
| Local chain | `96c475ff` schema C, `2e992ce4` schema D, `af1ced09` common services (WP-07), `3d3808dc` master data (WP-08), `734f5eea` leads backend (WP-09), `4f767188` follow-ups and ownership backend (WP-11a), `41ea9fb8` eligible owner endpoint, `06bff773` mutation safety, `49319c2f` test tooling, `6549aa81` leads UI (WP-10), `df8138cd` follow-ups and ownership UI (WP-11b) |
| Standalone CRM | unchanged by this work. HEAD `1e55b9f`, last commit 2026-09-24. Its working tree already carried 6 modified files and 3 untracked paths (the voice-notes work, dated 2026-09-24); no file in it is newer than 2026-11-01. The OneDrive `PreSalesCRM` folder was not modified |
| Dependency chain | WP-08 (done) → **WP-13** → WP-12 (blocked until WP-13 lands) |

**Scope.** Apex-native Clients and Trainers: server-paged lists, detail pages, create and edit, client contacts (read, primary POC edit), client activities, notes and follow-ups, trainer technologies/skills/topics/availability/commercial fields, trainer activities, feedback and document links, read-only links to related leads and requirements, server-side scope and permission enforcement, audit trail, the Pipeline redirect, and the dependency contract WP-12 consumes.

**Out of scope.** Requirement workflow and sourcing (WP-12), deals (WP-14), imports (WP-15), dashboards (WP-16), notifications and realtime (WP-20), file upload and signed download (a shared files slice, see §12), any schema change.

## 2. Existing Apex state

| Area | State | Evidence |
| --- | --- | --- |
| Schema (WP-04/06) | **Complete.** 12 models used, all with source parity plus legacy columns (`SC` schema lines 5209-5457, 2578). Raw-SQL migration `20261103200000` adds the source's case-insensitive uniques `sales_crm_clients_gst_lower_key`, `sales_crm_contacts_email_lower_key`, `sales_crm_trainers_email_lower_key`, the rating check 1-5 and the non-negative checks on years and rate. `normalizedCompanyName` and both `normalizedPhone` columns are unique | `backend/prisma/schema.prisma`, migration `20261103200000_sales_crm_schema_b_master_data` |
| Owner/creator rules | Owners optional (`20261104090000` removed the owner identity checks); creator columns on activities, follow-ups, notes, feedback require `createdById` or `legacyCreatedById` | migrations `…090000`, `…200000` |
| Lifecycle matrix | Already classifies `SalesCrmClient.ownerId`, `SalesCrmTrainer.ownerId` (stay, unowned), the five creator columns (move to the Deleted account principal) and the legacy columns. No new user link is introduced, so no matrix change | `backend/src/modules/core/users/lifecycle/dependency-matrix.ts` lines 240-244, 363-364, 526-528 |
| WP-08 master data | `GET/POST/PATCH /sales-crm/database/:collection` and `POST …/:id/archive` for `clients`, `contacts`, `trainers` (snake_case Database vocabulary). Reads are company-wide with `database.view`; writes are scoped by `buildMasterMutationCheck` / `canMutateMasterRecord` (COMPANY: all; DEPARTMENT/TEAM: owner in scope; own: owner only; ownerless: COMPANY only). It is the **only** place contacts are created or archived and records are archived | `SC/master-data/*`, `sales-access.service.ts:99-223` |
| Company search | `GET /sales-crm/companies/search`, `POST …/cache` (WP-08), used by Leads | `SC/master-data/sales-crm-master-data.controller.ts:42-52` |
| Common services (WP-07) | `SalesCrmAuditService`, `SalesCrmEventsService` (record in transaction, deliver after commit), `SalesCrmIdempotencyService`, `SalesCrmFileService` (store, `registerExternalLink`), row-lock helpers, recipient resolver. The lifecycle catalogue already has audit-only `client.created`, `client.updated`, `client.activity.created`, `trainer.created`, `trainer.updated`, `trainer.activity.created`, `trainer.document.registered` | `SC/common/*`, `sales-crm-lifecycle-events.ts:51-57` |
| Follow-up helpers (WP-09/11) | `followup-logic.ts` (`isFollowupOverdue`, 5-minute grace), `followup-time.ts` (IST helpers), `ZONED_DATE_TIME_PATTERN`, the lead follow-up lifecycle. These are lead-table logic; client follow-ups live in `SalesCrmClientFollowup` | `SC/followups/*`, `SC/leads/dto/date-time.constants.ts` |
| RBAC | Actions exist: `clients.view`, `clients.manage`, `trainers.view`, `trainers.manage`, `followups.manage`, `requirements.manage`, `sourcing.work`, `sourcing.trainer_budget.view`, `requirements.budget.view`, `database.*`, `leads.activity.create`, `leads.sensitive.edit` (`sales-crm-access.constants.ts:40-72`). Function baselines: `clients.view` for PRE_SALES, SALES, SOURCING, CLIENT_MEETING, DELIVERY_OPERATION, LEADERSHIP; `clients.manage` for SALES only; `trainers.view` for SOURCING, DELIVERY_OPERATION, LEADERSHIP; `trainers.manage` for SOURCING only; `followups.manage` for PRE_SALES, SALES, CLIENT_MEETING, FOLLOW_UP; `sourcing.trainer_budget.view` for SOURCING and the MANAGER role baseline | constants lines 90-150 |
| Shell | `CRM_PLANNED_ROUTES` holds `/sales-crm/pipeline` and `/clients` (`clients.view`) and `/trainers` (`trainers.view`), deliberately outside `CRM_ROUTES` so the sidebar never links to a missing page. No route files exist for them. `/sales-crm/database` is live | `FE/shell/frontend/lib/crm-routes.ts:44-49`, `frontend/app/(workspaces)/sales-crm/` |
| Frontend foundations | Typed API clients (`@apex/sales-crm-shared/api`), `classifyCrmError`, `LoadingSkeleton/ErrorPanel/ForbiddenPanel/NotFoundPanel`, entitlement store, jest and Testing Library (WP-10), the WP-11b dialog shell `CrmDialog` (currently internal to `leads/frontend/components`) | `FE/shared/frontend/*`, `FE/leads/frontend/components/CrmDialog.tsx` |
| Files | `SalesCrmFile` + `SalesCrmFileService.store('trainers', …)` and `registerExternalLink` exist. **There is no files controller**: no upload route and no download route (doc 07 plans `POST /files` and `GET /files/:id/content`) | grep of `SC` |
| Tests | `sales-crm-wp08-master-data.spec.ts`, `sales-crm-lifecycle-matrix.spec.ts`; no client/trainer service tests |  |

**What already exists and must not be duplicated:** record CRUD and archive through `/database/:collection`; company search; the case-insensitive uniques; audit/event/idempotency infrastructure; the lifecycle classification; the shared state panels and dialog shell.

**Partial:** the file layer (storage service, no routes); the follow-up helpers (lead-only wiring).

**Missing:** the two domain modules, their routes, the redaction rules, the shared normalization helper, the client and trainer UI, the typed clients, the four extra lifecycle events, the activated menu entries.

### 2.1 Findings that change the plan

| # | Finding | Effect |
| --- | --- | --- |
| F-1 | **WP-08 defect.** `SalesCrmMasterDataService.availability()` accepts `AVAILABLE`, `UNAVAILABLE`, `PARTIALLY_AVAILABLE`, but the Apex enum `SalesCrmTrainerAvailability` is `AVAILABLE`, `ASSIGNED_BUSY`, `ON_LEAVE`. `UNAVAILABLE` and `PARTIALLY_AVAILABLE` are not valid enum values, so creating or editing a trainer with them would fail in Prisma instead of validating (`SC/master-data/sales-crm-master-data.service.ts:190`). Found by reading; not yet proved by a failing test | Fix in its own repair commit before slice 4, with a failing test first. WP-13 uses the real enum |
| F-2 | **Normalization drift.** WP-08 `normalize()` (`…service.ts:184`) lowercases and strips non-alphanumerics; the source `normalizeCompanyName` also applies `NFKC` and `toLocaleLowerCase('en-US')` (`TP/pipeline-normalization.ts:1-9`). The two must produce the same key because `normalizedCompanyName` is unique | One shared helper owned by WP-13 (§12); WP-08 adopts it in a small commit |
| F-3 | **Source lists are unscoped.** `GET /pipeline/clients` and `GET /trainers` need only `database.view`; only requirements inside client/trainer detail are filtered (owner only, except Super Admin) (`clients.service.ts:156-208`, `trainers.service.ts:159-220`) | Matches approved doc 05: read COMPANY for anyone with the view action. Requirement visibility must come from WP-12's policy, not be re-derived (§11) |
| F-4 | **Trainer rate leaks in the source.** `dailyRate` is returned to everyone who can see trainers (`trainers.service.ts:102-157`, `TrainersModal` shows `money(dailyRate)`) | Approved doc 05 line 84 says trainer rates need `sourcing.trainer_budget.view` or owner/sourcing lead. Decision D13-3 (approved: `sourcing.trainer_budget.view`, the trainer's owner, Admin/Super Admin). The same leak exists for client commercial terms (`paymentTerms`, `logisticsValue` are returned to every viewer, `clients.service.ts:156-208`); D13-3 closes both |
| F-5 | **Source UI bugs not to port.** The trainer "training domain" dropdown writes into the `search` parameter (name/email substring) instead of the backend's `technology` parameter (`SRCFE/app/(protected)/trainers/page.tsx:111`); both lists load `pageSize=100` with no paging controls; the client list stats count requirements across all clients regardless of scope (`clients.service.ts:53-60`) | Real server paging; `technology` filter; scoped stats |
| F-6 | **Documents inconsistency.** Doc 03 lists the trainer routes with action `sourcing.work`; doc 05 and the WP-02 catalogue use `trainers.view`/`trainers.manage`. The catalogue and baselines are implemented and tested, so they win | Use `trainers.*`; correct doc 03 wording in the docs slice |
| F-7 | **Client follow-up guard differs between documents.** The source guard is `lead.followup.manage` (`clients.controller.ts:77`); doc 06 says `clients.manage`; doc 03 says `clients.view/manage` | Source-faithful choice is `followups.manage` + `clients.view`, because the CLIENT_MEETING and FOLLOW_UP functions exist to log follow-ups. Decision D13-7 |
| F-8 | **No file routes.** Trainer document upload and any download cannot be built inside WP-13 without inventing the shared files slice | WP-13 ships link registration only, which is exactly what the source UI does (`TrainerDocumentLink`, `trainers/[id]/page.tsx:1199`). Decision D13-6 |
| F-9 | `SalesCrmClientTrainer` (empanelment) is **never written by source TypeScript**; it is migrated data and is only read (client "Empanelled Trainers", trainer "Empanelled Clients") | Read-only in WP-13; no mapping CRUD |
| F-10 | The source has **no contact create/edit routes**. A client is created with exactly one primary POC and edited through `pocFullName`, `pocEmail`, `pocPhone`, `pocDesignation` (`client.dto.ts:46-52`); further contacts exist through the Database page and migration | Contacts in WP-13 = read list + primary POC edit. Extra contacts stay with `/database/contacts` |

## 3. Standalone CRM inventory

All paths are read-only references. Line numbers are from the files as audited.

### 3.1 Backend (`TP` = `backend/src/training-pipeline`)

| File | Lines | Owns |
| --- | --- | --- |
| `clients.controller.ts` | 86 | 7 routes under `pipeline/clients`, class guard `database.view` |
| `clients.service.ts` | 378 | `list` 34, `create` 87, `detail` 156, `update` 210, `addActivity` 306, `addNote` 333, `addFollowup` 350, `requireClient` 372 |
| `dto/client.dto.ts` | 69 | `ClientListQueryDto`, `CreateClientDto` (company, industry, classification, status required; POC name, designation, email required), `UpdateClientDto` (partial), `CreateClientActivityDto` (CALL/EMAIL/MEETING/NOTE), `CreateClientNoteDto` (visibility OWNER/ALL_AUTHORIZED_USERS), `CreateClientFollowupDto` (type, nextAction, dueAt) |
| `clients.service.spec.ts` | 78 | 3 tests: non-super-admin requirement scoping, super-admin unscoped, past follow-up rejected |
| `trainers.controller.ts` | 96 | 8 routes under `trainers`, class guard `database.view` |
| `trainers.service.ts` | 423 | `list` 34 (search first/last/email, technology, availability, stats), `create` 102, `detail` 159, `update` 223, `addActivity` 304, `addFeedback` 331, `attachDocument` 348, `registerDocumentLink` 369 (row lock + version), `cleanList`, `requireTrainer` |
| `dto/trainer.dto.ts` | 103 | list query, `CreateTrainerDto` (name, email, technologies required; topics, certifications, education, years, dailyRate, availability, delivery modes, preferred locations, availableFrom, previous clients), partial update, activity, feedback (rating 1-5), attach and register-link DTOs |
| `trainers.service.spec.ts` | 139 | 2 tests: requirement scoping for non-super-admins, transactional update with orchestration event |
| `pipeline-normalization.ts` / `.spec.ts` | 26 / 25 | `normalizeCompanyName`, `splitFullName`, `normalizeOptionalPhone`; 3 tests |
| `pipeline.constants.ts` | (excerpt) | `CLIENT_ACTIVITY_TYPES`, `TRAINER_DOCUMENT_TYPES` (RESUME, CONTRACT, CERTIFICATE, IDENTITY, OTHER) |
| `training-pipeline.module.ts` | 34 | wiring only |
| WP-12-owned neighbours (not audited for porting here) | | `pipeline-access.service.ts` (189), `requirement-creation.service.ts` (397), `trainer-matching.service.ts` (303) |

Imports/exports involving clients or trainers: `SRC/database/database.service.ts` (the Database page, already covered by WP-08), `import-sample-trainers.ts` and `update_trainer_email.js` (ops scripts, not migrated, doc 11 line 27). No client/trainer export route exists in the source.

Source models: `ClientMaster`, `ContactMaster`, `ClientTrainer`, `ClientActivity`, `ClientFollowup`, `ClientNote`, `TrainerMaster`, `TrainerActivity`, `TrainerFeedback`, `TrainerDocument`, `FileMetadata` (`Pre_Sales_CRM/backend/prisma/schema.prisma` lines 1021-1248).

### 3.2 Source routes (15)

| # | Source route | Guard | Notes |
| --- | --- | --- | --- |
| 1 | `GET /pipeline/clients` | database.view | page, pageSize ≤ 100, `search` on company name only; stats |
| 2 | `POST /pipeline/clients` | database.create | creates client + primary contact in one transaction; owner = actor; P2002 → 409 |
| 3 | `GET /pipeline/clients/:id` | database.view | contacts, trainers, requirements (owner-scoped), activities, follow-ups, notes (visibility-filtered) |
| 4 | `PATCH /pipeline/clients/:id` | database.edit | updates client and first contact |
| 5 | `POST /pipeline/clients/:id/activities` | lead.activity.create | event `client.activity.created` |
| 6 | `POST /pipeline/clients/:id/notes` | lead.activity.create | default visibility OWNER |
| 7 | `POST /pipeline/clients/:id/followups` | lead.followup.manage | `dueAt` must be future; **no complete/edit/delete in the source** |
| 8 | `GET /trainers` | database.view | search first/last/email, `technology`, `availability`; stats |
| 9 | `POST /trainers` | database.create | owner = actor; P2002 → 409 |
| 10 | `GET /trainers/:id` | database.view | clients, requirement mappings (owner-scoped), activities, feedback, documents, `stats` |
| 11 | `PATCH /trainers/:id` | database.edit | transactional; event `trainer.updated` |
| 12 | `POST /trainers/:id/activities` | lead.activity.create | free-text `activityType` |
| 13 | `POST /trainers/:id/feedback` | lead.requirement.manage | rating 1-5, optional requirement |
| 14 | `POST /trainers/:id/documents` | database.edit | attach by `fileId` from the uploads module |
| 15 | `POST /trainers/:id/document-links` | database.edit | registers an http/https link, next version per category under a row lock |

### 3.3 Frontend (`SRCFE`)

| File | Lines | Owns |
| --- | --- | --- |
| `app/(protected)/pipeline/clients/page.tsx` | 488 | `ClientsPage` (stat strip, list/grid toggle, locations modal), `ClientForm` 296 (create dialog), `Field` 475 |
| `app/(protected)/pipeline/clients/[id]/page.tsx` | 1,224 | `ClientDetailPage` 73 (header, KPI cards, tabs requirements/activity/followups/notes, requirement search and 5-per-page paging, `hasPermission("database.edit")` gates Edit), `ClientEditModal` 642, `ClientEditField` 816, `Cards` 843, `ClientActionModal` 863 (activity, follow-up, note), `ContactsModal` 1121, `TrainersModal` 1159, `LocationsModal` 1199; mounts `RequirementFormModal` (`destination="fulfilled"`, `initialClientId`) for "New Requirement" |
| `app/(protected)/trainers/page.tsx` | 394 | `TrainersPage` (stat strip, grid/list toggle, domain dropdown, search), `TrainerForm` 222, `Field` 381 |
| `app/(protected)/trainers/[id]/page.tsx` | 1,420 | `TrainerDetailPage` 90 (profile, tag blocks, rating, tabs activity/requirements/documents), `TagsModal` 712, `TrainerProfileForm` 727, `EditField` 937, `ProfileTagsInline` 970, `TrainerRequirementMapping` 1011 (**WP-12**: selects a trainer for a requirement), `TrainerDocumentLink` 1199, `TrainerActivity` 1351 |
| `app/(protected)/trainers/[id]/page.test.tsx` | 201 | 2 tests: full profile with three tabs, pending PO states |
| `app/(protected)/pipeline/page.tsx` + `.test.tsx` | 5 / 12 | redirect to `/pipeline/clients`; test asserts only that target |
| `components/training-pipeline/PipelineUi.tsx` | 110 | `StatStrip`, `Modal`, `EmptyRow`, `money`, `date` |
| `lib/training-pipeline-api.ts` | 492 | client/trainer calls at lines 235-281 and 406-450, types `PipelineClient`, `PipelineTrainer`, `PipelineTrainerDetail` (lines 21-120) |
| `styles/training-pipeline.css` | 6,046 | all `tp-*` classes, shared with the requirement screens |
| WP-12-owned | | `RequirementFormModal(+test)`, `TrainerSelectionModal`, `RequirementTrainerMatches(+test)` |

Source UI behaviours: lists have no search box on clients and a mis-wired domain filter on trainers; the client page lists contacts only in a modal; there is **no feedback UI** (feedback is only counted and averaged, `trainers/[id]/page.tsx:226`); no delete or archive anywhere; the trainer document form is link-only.

Counts: **13 backend source files, 11 frontend source files, 15 routes, 11 models, about 26 UI components/functions** mapped (plus 3 backend and 4 frontend files owned by WP-12).

## 4. Gap analysis

| Capability | Source | Apex today | Plan |
| --- | --- | --- | --- |
| Client list/search/paging | yes (unscoped, name search only) | raw rows via `/database/clients` | domain route with search on name/POC/industry, status, owner, sort, real paging |
| Client create/edit with primary POC | yes | Database page can create a client and a contact separately, not atomically | one transaction, source behaviour |
| Contacts | read + primary edit | Database contacts CRUD | read list (+ options for pickers); no new contact CRUD |
| Client activity, notes, follow-ups | yes | none | port; add idempotency where a key can be stored |
| Client follow-up completion | **no** | n/a | decision D13-8 (recommend add `complete` only) |
| Direct requirement creation | button in client detail | none | WP-13 owns the entry point only (§11) |
| Trainer list/filter | yes (filter bug) | raw rows | `technology`, `availability`, search |
| Trainer create/edit | yes | Database page (enum defect F-1) | domain route with the real enum |
| Trainer activity, feedback, link documents | yes (no feedback UI) | none | port routes; **add** feedback UI (doc 04 line 25 says "new UI, the endpoint exists") |
| Trainer document upload/download | attach-by-fileId route, link-only UI | no routes | links only; upload/download deferred (F-8) |
| Assigned requirements on trainer, requirements on client | yes (owner-scoped) | `Requirement`, `SalesCrmRequirementTrainer` exist, no policy yet | read ports with WP-12 policy swap-in (§11) |
| Pipeline redirect | yes | planned route only | redirect page |
| Archive/delete | none in domain routes | `/database/:collection/:id/archive` | stay in Database page |
| Import/export | none | none | WP-15 |

## 5. Reuse matrix

Classification key: REUSE_AS_IS, PORT_WITH_ADAPTERS, EXTEND_EXISTING_APEX, WRAP_LEGACY_LOGIC, REWRITE_REQUIRED, RETIRE_WITH_APPROVAL, UNRESOLVED.

| # | Source | Target | Class | Adapters | API | RBAC | DB | Tests | Reason |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `TP/pipeline-normalization.ts` | `SC/common/sales-crm-normalization.ts` | REUSE_AS_IS | none (pure functions) | none | none | `normalizedCompanyName`, `normalizedPhone` | port `.spec` (3) | also used by WP-12; fixes F-2 |
| 2 | `TP/clients.service.ts` `list` 34 | `SC/clients/clients.service.ts` | PORT_WITH_ADAPTERS | `ClientMaster`→`SalesCrmClient`, drop `$transaction` stats over all rows, server paging/sort/search, scoped stats | `GET /clients` | `clients.view` | client, contact | new | logic reused, scoping and filters changed (F-3, F-5) |
| 3 | `clients.service.ts` `create` 87 | same | PORT_WITH_ADAPTERS | actor id → owner, `SalesCrmAuditService` in tx, P2002 mapped to 409 naming the field, shared normalization | `POST /clients` | `clients.manage` + mutate scope | client, contact | port + new | atomic client + primary POC |
| 4 | `clients.service.ts` `detail` 156 | same | PORT_WITH_ADAPTERS | requirements/trainers/notes via read ports and visibility rule | `GET /clients/:id` | `clients.view` | many | port 2 + new | requirement scope comes from WP-12 policy |
| 5 | `clients.service.ts` `update` 210 | same | PORT_WITH_ADAPTERS | version-free update (see §15), primary POC edit, 409 mapping | `PATCH /clients/:id` | `clients.manage` + scope | client, contact | new | source behaviour kept |
| 6 | `addActivity` 306, `addNote` 333 | `SC/clients/client-children.service.ts` | PORT_WITH_ADAPTERS | audit + event in tx, idempotency for activities via `metadata` | 2 routes | `leads.activity.create` + `clients.view` | activity, note | new | source guard `lead.activity.create` |
| 7 | `addFollowup` 350 | same | PORT_WITH_ADAPTERS | `SalesCrmIdempotencyService`, shared due-date and overdue helpers, new event | route | `followups.manage` + `clients.view` | `SalesCrmClientFollowup` | port 1 + new | source rejects past `dueAt` |
| 8 | `dto/client.dto.ts` | `SC/clients/dto/*.ts` (7) | PORT_WITH_ADAPTERS | `PartialType`, cuid ids, max lengths kept | all | n/a | n/a | DTO spec | validation parity |
| 9 | `clients.controller.ts` | `SC/clients/clients.controller.ts` | PORT_WITH_ADAPTERS | `@RequireSalesCrmAccess` + per-route `@RequireSalesCrmAction`, `/sales-crm/clients` | 11 | see §9 | n/a | API spec | guards move from permission codes to actions |
| 10 | `trainers.service.ts` `list` 34 | `SC/trainers/trainers.service.ts` | PORT_WITH_ADAPTERS | enum values, `technology`/`availability`/search, scoped stats, rate redaction | `GET /trainers` | `trainers.view` | trainer, feedback | new | F-4 |
| 11 | `create` 102, `update` 223 | same | PORT_WITH_ADAPTERS | `cleanList`, audit, P2002 → 409 | 2 routes | `trainers.manage` + scope | trainer | port 1 + new | |
| 12 | `detail` 159 | same | PORT_WITH_ADAPTERS | mapping reads through ports, stats, redaction | route | `trainers.view` | many | port 1 + new | |
| 13 | `addActivity` 304, `addFeedback` 331 | `SC/trainers/trainer-children.service.ts` | PORT_WITH_ADAPTERS | audit + events, rating via existing CHECK | 2 routes | `leads.activity.create` / `requirements.manage` + `trainers.view` | activity, feedback | new | |
| 14 | `registerDocumentLink` 369 | same | PORT_WITH_ADAPTERS | `SalesCrmFileService.registerExternalLink`, row lock + version under `FOR UPDATE`, document-category constant | route | `trainers.manage` + scope | file, trainer document | new | `attachDocument` 348 not ported (F-8) |
| 15 | `dto/trainer.dto.ts` | `SC/trainers/dto/*.ts` (6) | PORT_WITH_ADAPTERS | enum import, uuid → cuid | all | n/a | n/a | DTO spec | |
| 16 | `trainers.controller.ts` | `SC/trainers/trainers.controller.ts` | PORT_WITH_ADAPTERS | as row 9 | 9 | see §9 | n/a | API spec | |
| 17 | `clients.service.spec.ts`, `trainers.service.spec.ts` | `backend/test/unit/sales-crm-wp13-*.spec.ts` | PORT_WITH_ADAPTERS | Prisma mock shape, actors → entitlement users | n/a | n/a | n/a | the ported 5 + new | |
| 18 | `pipeline.constants.ts` (client activity types, trainer document types) | `SC/clients/…constants.ts`, `SC/trainers/…constants.ts` | REUSE_AS_IS | none | n/a | n/a | n/a | spec | |
| 19 | `SRCFE/…/pipeline/clients/page.tsx` | `FE/clients/frontend/screens/ClientList.tsx` + `components/ClientForm.tsx` | PORT_WITH_ADAPTERS | `trainingPipelineApi`→`salesCrmClientsApi`, `ApiError`→`classifyCrmError`, `tp-*` CSS → CSS module + shared primitives, server paging and search added, stat strip kept | list/create | `clients.view`, `clients.manage` from the entitlement | n/a | new RTL | layout and behaviour reused |
| 20 | `…/clients/[id]/page.tsx` | `FE/clients/frontend/screens/ClientDetail.tsx` + `components/{ClientEditDialog,ClientActivityDialog,ClientContactsDialog,ClientTrainersDialog,ClientLocationsDialog,ClientRequirementsTab}.tsx` | PORT_WITH_ADAPTERS | `useAuth().hasPermission("database.edit")` → `lead`-style server access flags and entitlement actions; split the 1,224 lines into components; `window.*` none present | detail + children | `clients.view`, `clients.manage`, `followups.manage`, `leads.activity.create` | n/a | new RTL | |
| 21 | `…/trainers/page.tsx` | `FE/trainers/frontend/screens/TrainerList.tsx` + `components/TrainerForm.tsx` | PORT_WITH_ADAPTERS | domain filter wired to `technology` (F-5) | list/create | `trainers.view`, `trainers.manage` | n/a | new RTL | |
| 22 | `…/trainers/[id]/page.tsx` | `FE/trainers/frontend/screens/TrainerDetail.tsx` + `components/{TrainerProfileDialog,TrainerTagsDialog,TrainerDocumentLinkDialog,TrainerActivityDialog,TrainerFeedbackDialog,TrainerRequirementsTab}.tsx` | PORT_WITH_ADAPTERS | rate hidden when the server sends `null`; **`TrainerRequirementMapping` 1011 is not ported (WP-12)**; feedback dialog is new UI | detail + children | `trainers.view`, `trainers.manage`, `requirements.manage` | n/a | port the 2 source tests + new | |
| 23 | `…/trainers/[id]/page.test.tsx` | `…/__tests__/TrainerDetail.test.tsx` | PORT_WITH_ADAPTERS | mock Apex api | n/a | n/a | n/a | the ported 2 | |
| 24 | `…/pipeline/page.tsx` + test | `frontend/app/(workspaces)/sales-crm/pipeline/page.tsx` | PORT_WITH_ADAPTERS | redirect to `/sales-crm/clients` | none | `clients.view` | n/a | port + new | |
| 25 | `PipelineUi.tsx` (`StatStrip`, `Modal`, `EmptyRow`, `money`, `date`) | `FE/shared/frontend/components/` (`StatStrip`, move `CrmDialog` from leads) + existing `EmptyState`, formatting helpers | EXTEND_EXISTING_APEX | `CrmDialog` replaces `Modal` (accessible shell exists) | none | none | n/a | existing + new | no second modal |
| 26 | `lib/training-pipeline-api.ts` client/trainer calls | `FE/shared/frontend/api/sales-crm-clients-api.ts`, `sales-crm-trainers-api.ts` | PORT_WITH_ADAPTERS | `/api/v1/pipeline/...` → `/sales-crm/...`, `@apex/shared-auth` client | all | n/a | n/a | route spec | requirement/selectTrainer calls stay for WP-12 |
| 27 | `styles/training-pipeline.css` (client/trainer classes only) | `FE/clients/…/clients.module.css`, `FE/trainers/…/trainers.module.css` | PORT_WITH_ADAPTERS | only the classes the ported markup uses; shared look from `primitives.module.css` | none | n/a | n/a | RTL + browser | the 6,046-line sheet is shared with requirements, not ported whole |
| 28 | `TrainerRequirementMapping`, `RequirementFormModal`, `TrainerSelectionModal`, `RequirementTrainerMatches`, `trainer-matching.service.ts`, `pipeline-access.service.ts` | WP-12 | UNRESOLVED here (owned by WP-12) | n/a | n/a | n/a | n/a | n/a | WP-13 supplies the contract only |
| 29 | `attachDocument` route (14) | none | RETIRE_WITH_APPROVAL | n/a | n/a | n/a | n/a | n/a | needs the files slice; link registration covers the source UI (D13-6) |
| 30 | `import-sample-trainers.ts`, `update_trainer_email.js` | none | RETIRE_WITH_APPROVAL | n/a | n/a | n/a | n/a | n/a | ops scripts, not migrated (doc 11) |

**Totals (30 rows):** REUSE_AS_IS 2 (rows 1, 18); PORT_WITH_ADAPTERS 23; EXTEND_EXISTING_APEX 1; WRAP_LEGACY_LOGIC 0; REWRITE_REQUIRED 0; RETIRE_WITH_APPROVAL 2; UNRESOLVED (owned by WP-12) 1 (row 28, six files); one row (4) also depends on a WP-12 policy. Nothing is a rewrite: every behaviour in the source is portable.

## 6. Database and model analysis

**Verdict: WP-13 is code-only. No schema change, migration or data change is needed.**

| Question | Answer |
| --- | --- |
| Is any source field missing? | No. Every source column exists on the `SalesCrm*` model, plus the Apex additions (`city`, `country`, `gst`, `clientCode`, `contactType`, `department`, `trainerCode`, `data`, legacy columns) |
| Incompatible types? | Ids are cuid (source uuid): DTO validators change from `IsUUID` to the existing `IsCrmId`. `empanelledAt` and `availableFrom` are `@db.Date` in Apex: DTO converts ISO dates to date-only. `dailyRate`, `logisticsValue` are `Decimal(15,2)`: serialise as strings, parse as numbers ≥ 0 |
| Missing indexes or constraints? | None. Uniques: normalised company name, client GST (lower), contact email (lower), contact phone (digits), trainer email (lower), trainer phone (digits), `(trainerId, category, version)`, `(clientId, trainerId)`. Checks: rating 1-5, years ≥ 0, rate ≥ 0, creator identity |
| Owner/creator rules? | Service writes always set the Apex FK (`ownerId`, `createdById`); optional owner and `legacy*` columns stay for migrated rows |
| Document storage sufficient? | Yes for links: `SalesCrmFile` (`storageKind EXTERNAL_LINK`, `url`, `storageKey` unique via SHA-256 of the URL) plus `SalesCrmTrainerDocument` (version, status). Upload and download need routes, not schema |
| Duplicate prevention? | Database-enforced for the six keys above; the service maps `P2002` to a 409 that names the field (not the other record, to avoid leaking out-of-scope data). Near-duplicate warnings are not planned (D13-1) |
| Client follow-up idempotency | The table has no request-id column. Use `SalesCrmIdempotencyKey` (scope `client-followup`) with a fingerprint plus a lookup of the created row; because the follow-up row has no key column either, replay returns the newest row with the same client, type, `dueAt` and creator created after the key was claimed. If that is judged too weak, D13-9 offers client-side one-flight protection only |
| Notes/feedback idempotency | No natural key and no metadata column: one-flight submit on the client, no server key (the source has none) |
| Activities idempotency | `metadata` JSON carries `idempotencyKey` (same pattern as lead create, WP-10 commit `06bff773`) |

If testing later proves a gap, the smallest repair would be adding `creationRequestId` (unique, nullable) to `SalesCrmClientFollowup` with reverse SQL; **not proposed now** and implementation would stop for approval.

## 7. Backend architecture

New folders under `SC/`, registered in `sales-crm.module.ts` (the existing module; `SalesCrmCommonModule` already supplies audit, events, idempotency, file services):

```
clients/   clients.controller.ts, clients.service.ts, client-children.service.ts,
           client-access.policy.ts, clients.constants.ts, dto/(7)
trainers/  trainers.controller.ts, trainers.service.ts, trainer-children.service.ts,
           trainer-access.policy.ts, trainers.constants.ts, dto/(6)
common/    sales-crm-normalization.ts, sales-crm-requirement-read.port.ts
```

Design points:

1. **Policies, not role names.** `client-access.policy.ts` / `trainer-access.policy.ts` call `SalesAccessService.buildMasterMutationCheck` for writes (the WP-08 rule: COMPANY all; DEPARTMENT/TEAM owner in scope; OWN only the owner; ownerless COMPANY only) and the entitlement action for reads. Admin and Super Admin pass through the same function; there is no second authority.
2. **Reads company-wide** with the view action (approved doc 05 line 60), but **fields** are redacted server-side (§9): trainer rates, restricted document categories, client notes by visibility.
3. **Transactions:** every write is one transaction with an audit row through `SalesCrmAuditService` and a lifecycle event through `SalesCrmEventsService.record`, delivered after commit (same pattern as WP-09/11).
4. **Shared helpers have one owner each** (§12). `clients` imports `trainers` nothing and vice versa; the only cross-reads are the two ports below.
5. **Requirement read ports.** `sales-crm-requirement-read.port.ts` defines two tokens, `CLIENT_REQUIREMENTS_READER` and `TRAINER_REQUIREMENTS_READER`. WP-13 supplies a conservative default provider (Admin/Super Admin all, everyone else only requirements they own, matching the source's non-super-admin rule). WP-12 replaces the provider with `RequirementAccessPolicy` without touching the client or trainer services. This is what prevents duplicate policy logic.
6. **Events.** Four audit-only additions to `sales-crm-lifecycle-events.ts`: `client.followup.created`, `client.followup.completed` (only if D13-8 is approved), `client.note.created`, `trainer.feedback.created`. `client.created`, `client.updated`, `client.activity.created`, `trainer.created`, `trainer.updated`, `trainer.activity.created`, `trainer.document.registered` already exist. No notifications (D13-12).
7. **Audit actions** (all `crm.` prefixed, real actor): `client.created|updated|activity_added|note_added|followup_added|followup_completed`, `trainer.created|updated|activity_added|feedback_added|document_link_added`.
8. **Defect repairs (separate commits, §14):** F-1 availability enum; F-2 normalization adoption in WP-08.

## 8. API matrix

Prefix `/api/sales-crm`. All routes carry `@RequireSalesCrmAccess()`. "Scope" is the mutation rule above for writes and "view action" for reads. Every write audits and records an event in its transaction. Codes: 400 validation, 403 forbidden (action missing or outside scope, with the `SALES_CRM_*` code), 404 hidden/archived/missing, 409 conflict.

### 8.1 Clients (11 routes)

| # | Route | Source | DTO | Response | Action | Scope | Errors | Audit / event | Idempotency / concurrency | Consumer | Tests |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| C1 | `GET /clients` | `GET /pipeline/clients` | `ClientListQueryDto` (page, pageSize ≤ 100, search ≤ 200, status, classification, ownerId, sortBy name/createdAt, sortDirection) | `{items, total, page, pageSize, stats}`; `items` carry id, name, industry, status, classification, locations, empanelledAt, primary contact, owner, counts; stats = totalClients, empanelledClients, repeatClients, totalRequirements (via the read port) | `clients.view` | company-wide | 400 | none | stable order `(companyName, id)` | ClientList | 5 |
| C2 | `GET /clients/options` | new (the source UI loaded the whole list for pickers) | search ≤ 200, limit ≤ 50 | `[{id, companyName, status, primaryContact:{id,name}}]`, active only | `clients.view` | company-wide | 400 | none | none | WP-12 pickers, ClientList filters | 3 |
| C3 | `POST /clients` | `POST /pipeline/clients` | `CreateClientDto` (companyName, industry, classification, status, POC name/designation/email required; paymentTerms, website, locations ≤ 30, empanelledAt, logisticsValue optional) | client with contacts (the creator holds `clients.manage`, so commercial fields are returned) | `clients.manage` | creator becomes owner; mutate check on the created owner | 400; 403; 409 names the duplicated field (`companyName`, `pocEmail`, `pocPhone`) | `crm.client.created`, `client.created` | unique keys serialise races (one wins, one 409) | ClientForm | 8 |
| C4 | `GET /clients/:id` | `GET …/:id` | none | client (**`paymentTerms` and `logisticsValue` are `null` unless the caller holds `clients.manage`, owns the record, or is Admin/Super Admin**) + contacts + empanelled trainers (rates redacted) + activities + follow-ups + notes (visibility-filtered) + owner; **no requirements** (see C7) | `clients.view` | company-wide; archived → 404 | 404 | none | none | ClientDetail | 6 |
| C5 | `PATCH /clients/:id` | `PATCH …/:id` | `UpdateClientDto` (partial; same validation) **plus required `expectedUpdatedAt`** (ISO timestamp of the version the editor loaded) | updated client (new `updatedAt`) | `clients.manage` | mutate check | 400 (missing/invalid `expectedUpdatedAt`); 403; 404; **409 `SALES_CRM_STALE_RECORD` when the stored `updatedAt` differs, with no write**; 409 duplicate field | `crm.client.updated`, `client.updated` | row lock, compare `updatedAt`, then update; the client row's `updatedAt` is always touched, also when only the primary POC changes (§15) | ClientEditDialog | 11 |
| C6 | `GET /clients/:id/contacts` | the detail include | none | active contacts, primary first | `clients.view` | as C4 | 404 | none | none | ClientContactsDialog, WP-12 POC picker | 3 |
| C7 | `GET /clients/:id/requirements` | the detail include | page, pageSize, search | requirements of this client the caller may view, budgets per the policy | `clients.view` | **requirement visibility from the read port**; client company-wide | 404 | none | none | ClientRequirementsTab | 4 |
| C8 | `POST /clients/:id/activities` | `…/activities` | `CreateClientActivityDto` (CALL/EMAIL/MEETING/NOTE, comment ≤ 10,000, occurredAt) | activity | `leads.activity.create` **and** `clients.view` | any client viewer (source had no record scope) | 400; 403; 404 | `crm.client.activity_added`, `client.activity.created` | optional `X-Idempotency-Key` stored in `metadata`; same key + same payload replays | ClientActivityDialog | 5 |
| C9 | `POST /clients/:id/notes` | `…/notes` | `CreateClientNoteDto` (body, category ≤ 100, visibility OWNER or ALL_AUTHORIZED_USERS, default OWNER) | note | `leads.activity.create` and `clients.view` | as C8 | 400; 403; 404 | `crm.client.note_added`, `client.note.created` | one-flight on the client | ClientActivityDialog | 4 |
| C10 | `POST /clients/:id/followups` | `…/followups` | `CreateClientFollowupDto` (type ≤ 100, nextAction ≤ 500, comment ≤ 10,000, `dueAt` zoned, **future**; or date + time in Asia/Kolkata as in WP-09) | follow-up with `isOverdue` | `followups.manage` and `clients.view` | any client viewer (D13-7) | 400 past date; 403; 404 | `crm.client.followup_added`, `client.followup.created` | optional `X-Idempotency-Key`: scope `client-followup`; 409 `SALES_CRM_IDEMPOTENCY_CONFLICT` for a different payload | ClientActivityDialog (follow-up) | 7 |
| C11 | `POST /clients/:id/followups/:followupId/complete` | **not in the source** | `{completionNote}` | follow-up | `followups.manage` and `clients.view` | any viewer | 400 not pending; 404; 409 lost race | `crm.client.followup_completed`, `client.followup.completed` | guarded `updateMany … status='Pending'`; the loser gets 409 | follow-up tab | 5 |

C11 is included only if D13-8 is approved.

### 8.2 Trainers (9 routes)

| # | Route | Source | DTO | Response | Action | Scope | Errors | Audit / event | Idempotency / concurrency | Consumer | Tests |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T1 | `GET /trainers` | `GET /trainers` | `TrainerListQueryDto` (page, pageSize ≤ 100, search over name/email/phone/technology, `technology`, `availability` ∈ AVAILABLE/ASSIGNED_BUSY/ON_LEAVE, sortBy, sortDirection) | `{items, total, page, pageSize, stats}`; items carry skills, location, availability, average rating, review count, `dailyRate` **or null**; stats = empanelledTrainers, readyAvailable, assignedOnRole, averageRating | `trainers.view` | company-wide | 400 | none | stable order | TrainerList | 6 |
| T2 | `GET /trainers/options` | new | search, technology, availability, limit ≤ 50 | `[{id, name, technologies, availability, location}]`, never rates | `trainers.view` | company-wide | 400 | none | none | WP-12 selection modal | 3 |
| T3 | `POST /trainers` | `POST /trainers` | `CreateTrainerDto` | trainer | `trainers.manage` | creator becomes owner | 400; 403; 409 names `email` or `phone` | `crm.trainer.created`, `trainer.created` | unique keys | TrainerForm | 7 |
| T4 | `GET /trainers/:id` | `GET …/:id` | none | profile, clients, activities, feedback with average, documents (categories filtered), stats; no requirements | `trainers.view` | archived → 404 | 404 | none | none | TrainerDetail | 6 |
| T5 | `PATCH /trainers/:id` | `PATCH …/:id` | `UpdateTrainerDto` **plus required `expectedUpdatedAt`** | trainer | `trainers.manage` | mutate check | 400 (missing/invalid `expectedUpdatedAt`); 403; 404; **409 `SALES_CRM_STALE_RECORD` with no write**; 409 duplicate field | `crm.trainer.updated`, `trainer.updated` | row lock, compare `updatedAt`, then update | TrainerProfileDialog | 10 |
| T6 | `GET /trainers/:id/requirements` | detail include | page, pageSize | requirement mappings the caller may view (status, rates per policy, client, PO state) | `trainers.view` | requirement visibility from the read port | 404 | none | none | TrainerRequirementsTab | 4 |
| T7 | `POST /trainers/:id/activities` | `…/activities` | `CreateTrainerActivityDto` (free-text type ≤ 100, comment ≤ 10,000, occurredAt) | activity | `leads.activity.create` and `trainers.view` | any trainer viewer | 400; 403; 404 | `crm.trainer.activity_added`, `trainer.activity.created` | optional `X-Idempotency-Key` via `metadata` | TrainerActivityDialog | 4 |
| T8 | `POST /trainers/:id/feedback` | `…/feedback` | `CreateTrainerFeedbackDto` (rating 1-5, comment, optional requirementId the caller can view) | feedback | `requirements.manage` and `trainers.view` | requirement, if given, must be viewable (read port) | 400; 403; 404 | `crm.trainer.feedback_added`, `trainer.feedback.created` | one-flight on the client | TrainerFeedbackDialog | 5 |
| T9 | `POST /trainers/:id/document-links` | `…/document-links` | `RegisterTrainerDocumentDto` (category ∈ RESUME, CONTRACT, CERTIFICATE, IDENTITY, OTHER; fileName; http/https URL ≤ 1,000; mimeType; sizeBytes) | document | `trainers.manage` | mutate check | 400 bad URL or category; 403; 404 | `crm.trainer.document_link_added`, `trainer.document.registered` | **lock the trainer row `FOR UPDATE`, then next version per category** (unique `(trainerId, category, version)`) | TrainerDocumentLinkDialog | 5 |

**Excluded on purpose.**

| Candidate | Why not |
| --- | --- |
| `POST /trainers/:id/documents` (attach by `fileId`) | needs the files upload route that does not exist; the source UI never calls it (F-8, D13-6) |
| contact create/edit/archive routes | absent from the source; `/database/contacts` already exists (F-10) |
| client/trainer archive or delete | absent from the source; archive/restore stay in the Database page (D13-11) |
| client follow-up edit/delete | absent from the source (D13-8 recommends not adding) |
| empanelment (`ClientTrainer`) create/remove | never written by the source (F-9) |
| client/trainer export | none in the source; export belongs to WP-15 (D13-13) |

Route order: literal paths (`options`) before `:id`. Route counts: **source 15, planned 20** (11 clients + 9 trainers): four new read routes (`/options` ×2, `contacts`, plus two reader routes), one new write (client follow-up complete, optional), one source route not ported.

## 9. RBAC and scope matrix

Authority is the entitlement evaluator already in place (`evaluateSalesCrmEntitlement`): explicit grants and denials, schedules, expiry and inactive accounts are all resolved before a route runs, and a revoked person gets 403 `SALES_CRM_*` on the next request, which closes dialogs and leaves the workspace (WP-10/11b mechanism). **No new action is required.**

| Operation | Action(s) | Record rule | Who holds it today (function baselines) |
| --- | --- | --- | --- |
| List/detail/options/contacts clients | `clients.view` | company-wide; archived hidden | PRE_SALES, SALES, SOURCING, CLIENT_MEETING, DELIVERY_OPERATION, LEADERSHIP, Admin/Super Admin |
| Create/edit client | `clients.manage` | mutate scope (owner; DEPARTMENT/TEAM scope over owner; COMPANY all) | SALES, Admin/Super Admin. **A Manager with no function has no `clients.manage`** (manager baseline lacks it; matches doc 05) |
| Client activity, note | `leads.activity.create` + `clients.view` | any viewer | PRE_SALES, SALES, SOURCING, CLIENT_MEETING (each holds both actions) |
| Client follow-up add/complete | `followups.manage` + `clients.view` | any viewer | PRE_SALES, SALES, CLIENT_MEETING (FOLLOW_UP holds `followups.manage` but not `clients.view`, so it cannot reach clients) |
| List/detail/options/requirements trainers | `trainers.view` | company-wide; archived hidden | SOURCING, DELIVERY_OPERATION, LEADERSHIP, Admin/Super Admin |
| Create/edit trainer, register document link | `trainers.manage` | mutate scope | SOURCING, Admin/Super Admin |
| Trainer activity | `leads.activity.create` + `trainers.view` | any viewer | SOURCING |
| Trainer feedback | `requirements.manage` + `trainers.view` | requirement (if linked) must be viewable | SOURCING and DELIVERY_OPERATION (the Manager baseline holds `requirements.manage` but not `trainers.view`; LEADERSHIP holds `trainers.view` but not `requirements.manage`) |
| Requirements on client/trainer detail | `clients.view` / `trainers.view` | **requirement policy** (WP-12; interim owner-only except Admin) | n/a |

**Role-level behaviour** (all derived from the same functions and scope; none from the browser):

| Person | Result |
| --- | --- |
| Admin / Super Admin | every client/trainer, every field, all mutations (COMPANY scope), rates visible (the evaluator grants Admin roles every Sales CRM action, `sales-crm-entitlement.ts:158`) |
| Manager | scope from the function/department; **no `clients.manage`/`trainers.manage` without the SALES/SOURCING function**; sees rates (manager baseline holds `sourcing.trainer_budget.view`); requirement view per policy |
| Team Lead | per their function; TEAM scope for mutation; no budget actions by default |
| Employee | per function; own/assigned scope for mutation; rates hidden unless owner |
| Intern | INTERN exclusions apply before overrides; interns work limited actions and never mutate records outside own scope |
| Inactive user | entitlement `ACCOUNT_INACTIVE` → 403 on every route; the lifecycle matrix already unowns their records and moves their creator references |
| Explicit denial / expiry / mid-session revocation | next request is 403; open dialogs close (`CrmDialog.requiredAction`), lists and drafts are cleared on account switch |

**Field-level rules (server only):**

| Field | Visible when |
| --- | --- |
| Trainer `dailyRate`, requirement trainer rates | `sourcing.trainer_budget.view`, the trainer's owner, or Admin/Super Admin; else `null` (D13-3) |
| Client `logisticsValue`, `paymentTerms` | callers holding `clients.manage` (the action itself, not a record scope), the client's owner, or Admin/Super Admin; everyone else with `clients.view` receives `null` (D13-3, corrected). Applies to every response that carries a client: detail, list rows (the fields are not in list rows at all), `options`, and the client objects inside WP-12 payloads |
| Client notes | `ALL_AUTHORIZED_USERS` notes to every client viewer; `OWNER` notes to their author and Admin/Super Admin (source rule) |
| Trainer documents | listed to `trainers.view` holders; categories `IDENTITY` and `CONTRACT`, and their link URLs, only to `trainers.manage` holders, the trainer's owner and Admin/Super Admin (D13-6) |
| Contacts' email and phone | with `clients.view` (source behaviour) |

The write side is unchanged: only `clients.manage` can send these fields, so a viewer who sees `null` can never overwrite the stored value with `null` (the edit dialog is not offered to them, and the API ignores nothing silently: a body without `clients.manage` is a 403). The frontend reads these as `null` or absent and shows "Hidden"/"-" (WP-10 pattern); it never reads a role. A source-level spec asserts no new file reads `Role.`, `.role` or a role string (as in WP-11b).

## 10. Workflow and state transitions

| Entity | Start | Action | Target | Actor | Validation | Effects |
| --- | --- | --- | --- | --- | --- | --- |
| Client | none | create | Active (status from DTO) | `clients.manage` | unique normalised name, POC email and phone, GST | client + primary contact, audit, event |
| Client | any | edit | same | `clients.manage` in scope | same validation | update, primary-contact update when POC fields change |
| Client activity | none | add | recorded | viewer with the activity action | type in CALL/EMAIL/MEETING/NOTE | activity, audit, event |
| Client note | none | add | recorded | viewer | visibility OWNER or ALL_AUTHORIZED_USERS | note, audit, event |
| Client follow-up | none | add | Pending | `followups.manage` | `dueAt` strictly future | follow-up, audit, event |
| Client follow-up | Pending | complete (D13-8) | Completed | `followups.manage` | must be Pending; guarded update | `completedAt`, audit, event |
| Trainer | none | create | Active, availability AVAILABLE unless given | `trainers.manage` | unique email and phone | trainer, audit, event |
| Trainer | any | edit | same | `trainers.manage` in scope | same | update, audit, event |
| Trainer | any | availability change | AVAILABLE / ASSIGNED_BUSY / ON_LEAVE | `trainers.manage` | enum | update (also changed by WP-12 on assignment later) |
| Trainer activity / feedback | none | add | recorded | per §9 | rating 1-5 | row, audit, event |
| Trainer document | none | register link | UPLOADED, version n+1 per category | `trainers.manage` | http/https URL, known category | `SalesCrmFile` (EXTERNAL_LINK) + `SalesCrmTrainerDocument`, audit, event |

Not transitions: archive/restore (WP-08 Database page), delete, empanelment, requirement assignment (WP-12). Client follow-up **overdue** is derived with the shared `isFollowupOverdue` (Pending and `dueAt` ≤ now − 5 minutes). Client follow-ups **do not** touch `Lead.nextFollowUpAt` or any lead follow-up row: they live in `SalesCrmClientFollowup`, have no lead link, and `recalculateNextFollowUpAt` is never called for them.

## 11. Direct requirement creation: the WP-13 / WP-12 boundary

| Question | Answer |
| --- | --- |
| Who owns what | WP-13 owns the **entry point** on the client detail page. WP-12 owns the requirement service, DTOs, state machine and the canonical route `POST /sales-crm/requirements/fulfilled` (doc 03 line 130) |
| Before WP-12 | The "New Requirement" action is **hidden** (not shown as a dead button). It is shown only when `CRM_ROUTES` marks `/sales-crm/requirements-sourcing` as migrated **and** the person holds `requirements.manage`. One boolean, no feature flag (WP-10 removed flags). The Requirements tab on the client page still lists what exists (lead-origin requirements) through route C7 |
| After WP-12 | The action opens WP-12's `RequirementFormModal` with `initialClientId` and, optionally, `initialPocId` taken from the client's primary contact. WP-13 passes only ids; it does not construct requirement payloads |
| Typed contract | `ClientRequirementEntry = { clientId: string; pocId?: string }` is exported from `@apex/sales-crm-clients`. WP-12 imports it; WP-13 never imports WP-12 types |
| Forbidden in WP-13 | creating a second requirement service, calling `POST /leads/:id/requirements`, implementing status transitions, trainer selection or PO transfer |

## 12. WP-12 dependency contract

WP-12 consumes WP-13 through the exports below and creates **no** client or trainer service, route or DTO.

| Contract item | Provided by WP-13 as | Owner |
| --- | --- | --- |
| Client list for pickers | `GET /clients/options`; `salesCrmClientsApi.options()`; type `ClientOption` | WP-13 |
| Client detail | `GET /clients/:id`; `ClientDetail` | WP-13 |
| Client contacts / POCs | `GET /clients/:id/contacts`; type `ClientContact`; WP-12 validates "POC belongs to client" against this | WP-13 |
| Trainer list for sourcing | `GET /trainers/options` (no rates); `TrainerOption` | WP-13 |
| Trainer detail | `GET /trainers/:id`; `TrainerDetail` | WP-13 |
| Skills, technologies, topics | fields on `TrainerDetail`; the matching service keeps reading `SalesCrmTrainer` rows directly (as the WP-12 plan already states) | WP-13 (data), WP-12 (ranking) |
| Trainer documents | list in `TrainerDetail` with the category filter; link registration route T9 | WP-13 |
| Trainer feedback / rating | route T8; average on `TrainerDetail`; WP-12's ranking reads `SalesCrmTrainerFeedback` | WP-13 (write), WP-12 (read) |
| Trainer activity | route T7 | WP-13 |
| Direct requirement entry | `ClientRequirementEntry` (§11) | WP-13 type, WP-12 consumer |
| Trainer links to assigned requirements | `GET /trainers/:id/requirements` through `TRAINER_REQUIREMENTS_READER` | WP-13 route, **WP-12 provider** |
| Client requirements | `GET /clients/:id/requirements` through `CLIENT_REQUIREMENTS_READER` | WP-13 route, **WP-12 provider** |
| Normalization (`normalizeCompanyName`, `splitFullName`, `normalizeOptionalPhone`) | `SC/common/sales-crm-normalization.ts` | **WP-13** (WP-12 imports it) |
| Trainer document and client activity type constants | `SC/trainers/trainers.constants.ts`, `SC/clients/clients.constants.ts` | WP-13 |
| Requirement visibility / budget policy | not provided here | **WP-12** (`RequirementAccessPolicy`) |
| Requirement document upload/download, files controller | not provided here | **WP-12** (PO upload), reused later by trainer documents |
| Shared dialog and stat strip components | `@apex/sales-crm-shared/components` | WP-13 |
| Frontend packages | `@apex/sales-crm-clients`, `@apex/sales-crm-trainers` (public entries are the screens and the types above) | WP-13 |

Rules that keep WP-12 from duplicating: the two read-port tokens live in WP-13 and are the only way client/trainer detail reaches requirements; WP-12's module provides them; `architecture:check` and a source spec assert that `sales-crm/requirements` and `sales-crm/sourcing` never import `clients/` or `trainers/` services (only the exported types and tokens).

## 13. Audit and event behaviour

All audit rows use `SalesCrmAuditService.record` with the real actor, inside the same transaction as the change. Events are audit-only: the four additions in §7 plus the seven existing ones. No notification is sent for any client or trainer action (D13-12), matching the source (it recorded orchestration events only). Sensitive text (phone numbers inside comments) follows the existing `containsSensitiveText` redaction used by lead activities when the same text is returned to someone who may not see it; this applies to client/trainer activity and note bodies only if the product decides they are sensitive (D13-14, recommend: not applied, since clients and trainers have no contact-redaction rule in the source).

## 14. Corrected implementation sequence and exact local commit boundaries

Eleven local commits in this order: **R1, then 1 to 10**. Every commit is staged by explicit path, passes its own gates plus the Sales CRM suites before it is made, contains no schema, migration, dependency or lockfile change, and is never pushed. A failing gate stops the sequence; nothing is committed on a red gate. Paths: `SC` = `backend/src/modules/business/sales-crm`, `FE` = `platforms/business/sales-crm`, `T` = `backend/test/unit`.

The two corrections change these commits: the **stale-edit guard** (`expectedUpdatedAt`, 409 `SALES_CRM_STALE_RECORD`) lives in commits 1, 2, 4, 6, 7, 8; the **client commercial-field redaction** lives in commits 2, 7 and 8 (the client trainers dialog shows trainer rates, which follow the trainer rule).

### R1 `fix(sales-crm): align master-data trainer availability with the schema enum`
- Modify: `SC/master-data/sales-crm-master-data.service.ts` (availability values), `T/sales-crm-wp08-master-data.spec.ts`.
- Tests: a failing test first (a trainer created through the Database collection with a value outside the enum), then green; the full WP-08 spec.
- Needs: nothing. Rollback: revert. Schema/data: none.

### 1 `feat(sales-crm): add client and trainer shared helpers`
- New: `SC/common/sales-crm-normalization.ts`, `SC/common/sales-crm-requirement-read.port.ts`, `SC/common/sales-crm-requirement-read.default-provider.ts`, `SC/clients/clients.constants.ts`, `SC/trainers/trainers.constants.ts`, `T/sales-crm-wp13-normalization.spec.ts`, `T/sales-crm-wp13-constants.spec.ts`.
- Modify: `SC/common/sales-crm-errors.ts` (`STALE_RECORD: 'SALES_CRM_STALE_RECORD'`), `SC/common/sales-crm-lifecycle-events.ts` (four audit-only events), `SC/master-data/sales-crm-master-data.service.ts` (adopt the shared normalization; the key it produces must equal the old one for ASCII names, proved by a parity test).
- Tests: the three ported normalization cases, parity with the WP-08 key, catalogue entries, constants.
- Needs: R1. Rollback: revert. Schema/data: none.

### 2 `feat(sales-crm): clients backend`
- New: `SC/clients/clients.controller.ts`, `clients.service.ts`, `client-access.policy.ts`, `dto/client-list-query.dto.ts`, `dto/client-options-query.dto.ts`, `dto/create-client.dto.ts`, `dto/update-client.dto.ts` (with required `expectedUpdatedAt`), `dto/client-requirements-query.dto.ts`; `T/sales-crm-wp13-clients.spec.ts`, `T/sales-crm-wp13-clients-api.spec.ts`, `T/sales-crm-wp13-clients-rbac.spec.ts`.
- Modify: `SC/sales-crm.module.ts`, `T/sales-crm-access-guard.spec.ts`.
- Routes: C1-C7 (list, options, create, detail, update, contacts, requirements).
- Tests: DTOs, service, API/guard, RBAC and IDOR, duplicate 409 naming the field, **commercial-field redaction** (`clients.manage` holder, owner, Admin/Super Admin see `paymentTerms`/`logisticsValue`; plain `clients.view` gets `null`), **stale guard** (missing value 400, match succeeds, mismatch 409 with no row/audit/event written, POC-only edit bumps `updatedAt`), read-port default provider. Real PostgreSQL on a disposable schema (kept outside the repository, as in WP-09/11a): simultaneous creates, two edits with one `expectedUpdatedAt` (one wins, one 409), an edit after a WP-08 Database update (409), scope matrix.
- Needs: 1. Rollback: revert (routes disappear, data untouched). Schema/data: none.

### 3 `feat(sales-crm): client activities, notes and follow-ups`
- New: `SC/clients/client-children.service.ts`, `dto/create-client-activity.dto.ts`, `dto/create-client-note.dto.ts`, `dto/create-client-followup.dto.ts`, `dto/complete-client-followup.dto.ts`; `T/sales-crm-wp13-clients-children.spec.ts`.
- Modify: `SC/clients/clients.controller.ts`, `SC/sales-crm.module.ts`, `T/sales-crm-access-guard.spec.ts`.
- Routes: C8-C11 (activity, note, follow-up, complete).
- Tests: guards (`leads.activity.create`/`followups.manage` + `clients.view`), past `dueAt` rejected, idempotent replay and conflict for activities and follow-ups, note visibility, concurrent complete (one 409), events and audit rows.
- Needs: 2. Rollback: revert. Schema/data: none.

### 4 `feat(sales-crm): trainers backend`
- New: `SC/trainers/trainers.controller.ts`, `trainers.service.ts`, `trainer-access.policy.ts`, `dto/trainer-list-query.dto.ts`, `dto/trainer-options-query.dto.ts`, `dto/create-trainer.dto.ts`, `dto/update-trainer.dto.ts` (with required `expectedUpdatedAt`), `dto/trainer-requirements-query.dto.ts`; `T/sales-crm-wp13-trainers.spec.ts`, `T/sales-crm-wp13-trainers-api.spec.ts`, `T/sales-crm-wp13-trainers-rbac.spec.ts`.
- Modify: `SC/sales-crm.module.ts`, `T/sales-crm-access-guard.spec.ts`.
- Routes: T1-T6 (list, options, create, detail, update, requirements).
- Tests: as commit 2, with the **trainer-rate matrix** (`sourcing.trainer_budget.view`, owner, Admin/Super Admin see `dailyRate`; everyone else `null`, including `options` which never carries it), duplicate email/phone, stale guard, real PostgreSQL scope and stale races.
- Needs: 1 (R1 for the enum). Rollback: revert. Schema/data: none.

### 5 `feat(sales-crm): trainer activity, feedback and document links`
- New: `SC/trainers/trainer-children.service.ts`, `dto/create-trainer-activity.dto.ts`, `dto/create-trainer-feedback.dto.ts`, `dto/register-trainer-document.dto.ts`; `T/sales-crm-wp13-trainers-children.spec.ts`.
- Modify: `SC/trainers/trainers.controller.ts`, `SC/sales-crm.module.ts`, `T/sales-crm-access-guard.spec.ts`.
- Routes: T7-T9.
- Tests: guards, feedback rating bounds and requirement visibility through the read port, link URL validation, category filter (`IDENTITY`/`CONTRACT` only for `trainers.manage`/owner/Admin), version race on `registerDocumentLink` (real PostgreSQL), events.
- Needs: 4. Rollback: revert. Schema/data: none.

### 6 `feat(sales-crm): client and trainer api clients and shared dialog`
- New: `FE/shared/frontend/api/sales-crm-clients-api.ts`, `FE/shared/frontend/api/sales-crm-trainers-api.ts`, `FE/shared/frontend/components/StatStrip.tsx`, `FE/shared/frontend/api/__tests__/clients-trainers-api.test.ts`, `FE/shared/frontend/components/__tests__/CrmDialog.test.tsx`, `FE/shared/frontend/components/__tests__/StatStrip.test.tsx`.
- Move (`git mv`): `FE/leads/frontend/components/CrmDialog.tsx` to `FE/shared/frontend/components/CrmDialog.tsx`.
- Modify: the five Leads files that import the dialog (`FollowupTab.tsx`, `FollowupCompleteDialog.tsx`, `FollowupEditDialog.tsx`, `OwnershipRequestDialog.tsx`, `OwnershipDecisionDialog.tsx`), `FE/shared/frontend/api/index.ts`, `FE/shared/shared/types/index.ts`, `FE/shared/shared/index.ts`, `architecture-boundaries.json` (two exact public entries for the dialog and stat strip).
- Tests: route/body specs for the clients (including `expectedUpdatedAt` in both PATCH calls), the dialog suite, **all existing Leads and WP-11b tests unchanged and green** (200 today), architecture check.
- Needs: 2-5 shapes. Rollback: revert (the dialog moves back). Schema/data: none.

### 7 `feat(sales-crm): clients ui`
- New: `FE/clients/index.ts`, `FE/clients/frontend/index.ts`, `frontend/screens/ClientList.tsx`, `frontend/screens/ClientDetail.tsx`, `frontend/components/{ClientForm,ClientEditDialog,ClientActivityDialog,ClientNoteDialog,ClientFollowupDialog,ClientContactsDialog,ClientTrainersDialog,ClientLocationsDialog,ClientRequirementsTab}.tsx`, `frontend/lib/client-view.ts`, `frontend/styles/clients.module.css`, `frontend/__tests__/{ClientList,ClientDetail,ClientForm,ClientEditDialog,ClientChildren}.test.tsx`, `frontend/__tests__/client-view.test.ts`; route pages `frontend/app/(workspaces)/sales-crm/clients/page.tsx`, `clients/[id]/page.tsx`.
- Modify: `frontend/tsconfig.json` (`@apex/sales-crm-clients`), `architecture-boundaries.json` (alias).
- Tests: list/detail/create/edit, contacts, activities, notes, follow-ups, "Hidden" for `paymentTerms`/`logisticsValue`, **edit sends `expectedUpdatedAt`; a 409 stale response shows the message, refetches and resets the form**, loading/empty/error/forbidden/not-found/conflict, account switch, revocation, focus and Escape; browser 375/768/1280 on a disposable schema.
- Needs: 3, 6. Rollback: revert (the menu is unchanged until commit 9). Schema/data: none.

### 8 `feat(sales-crm): trainers ui`
- New: `FE/trainers/index.ts`, `FE/trainers/frontend/index.ts`, `frontend/screens/TrainerList.tsx`, `frontend/screens/TrainerDetail.tsx`, `frontend/components/{TrainerForm,TrainerProfileDialog,TrainerTagsDialog,TrainerDocumentLinkDialog,TrainerActivityDialog,TrainerFeedbackDialog,TrainerRequirementsTab}.tsx`, `frontend/lib/trainer-view.ts`, `frontend/styles/trainers.module.css`, `frontend/__tests__/{TrainerList,TrainerDetail,TrainerForm,TrainerProfileDialog,TrainerChildren}.test.tsx`, `frontend/__tests__/trainer-view.test.ts`; route pages `trainers/page.tsx`, `trainers/[id]/page.tsx`.
- Modify: `frontend/tsconfig.json`, `architecture-boundaries.json`.
- Tests: the two ported source detail tests, rate "Hidden", technology/availability filters send the right parameters, the new feedback dialog, document links, stale edit handling as in commit 7, browser matrix.
- Needs: 5, 6. Rollback: revert. Schema/data: none.

### 9 `feat(sales-crm): activate clients, trainers and pipeline routes`
- New: `frontend/app/(workspaces)/sales-crm/pipeline/page.tsx` (redirect), its test.
- Modify: `FE/shell/frontend/lib/crm-routes.ts` (Clients and Trainers move from `CRM_PLANNED_ROUTES` to `CRM_ROUTES` with `migrated: true`; `/sales-crm/pipeline` stays an unlisted redirect that falls back to `firstOpenRoute`), `T/sales-crm-frontend-gating.spec.ts`, shell tests that enumerate routes.
- Tests: sidebar shows each page only with its action, redirect target, gating spec, the full Sales CRM and frontend suites.
- Needs: 7, 8. Rollback: revert restores the planned state. Schema/data: none.

### 10 `docs(sales-crm): client and trainer contract for requirements`
- New: `FE/clients/docs/README.md`, `FE/trainers/docs/README.md`, `docs/sales-crm-migration/phase-2/WP-13-PRE-COMMIT-REPORT.md`.
- Modify (tracked): `docs/sales-crm-migration/phase-2/03-BACKEND-MODULE-AND-API-PLAN.md` (trainer action wording, F-6), `10-IMPLEMENTATION-SEQUENCE.md` (WP-13 row status).
- Not committed: the WP-09/10/11/12/13 plan documents are untracked and stay that way; the WP-12 plan section 2 is updated on disk only.
- Needs: 9. Rollback: revert. Schema/data: none.

### Commit-by-commit gates
R1 and 1: WP-08 and WP-13 helper specs, Sales CRM suite, backend typecheck. 2-5: the slice's specs, the real-PostgreSQL run for that slice, the full Sales CRM suite, backend typecheck, and at 5 the full backend suite in four shards, TypeScript emit, `prisma validate`, architecture check. 6-9: frontend jest, frontend typecheck and lint comparison, production build, architecture check, and at 7, 8 and 9 the browser matrix. 10: source-contract specs and the final full regression.

### Approval mode (needs your answer)
Recommended: **you approve this sequence once; I make each local commit after its own gates pass and report the hash, files and counts, and I stop at the first failing gate.** The two UI-activation commits (7-9) are the only ones I would hold for a short pre-commit report with the browser results. If you prefer to approve every commit individually, say so and I will stop before each one.

## 15. Concurrency, idempotency and stale writes

| Operation | Protection |
| --- | --- |
| Create client/trainer | database uniques; the loser of two simultaneous creates gets 409 naming the field |
| Update client/trainer (**D13-16, approved**) | The body carries `expectedUpdatedAt`, the `updatedAt` of the version the editor loaded. Inside the transaction: `SELECT … FOR UPDATE` on the row, compare the stored `updatedAt` with `expectedUpdatedAt` (millisecond equality, both read and written through Prisma), and if they differ throw **409 `SALES_CRM_STALE_RECORD` before any write** (no row, audit row or event is written); if they match, update and return the new `updatedAt`. The field is **required** on both PATCH routes (the routes are new, nothing calls them yet), so an omitted value is a 400 and a stale tab can never overwrite silently. For a client, the row's `updatedAt` is always set explicitly in the update, so an edit that changes only the primary POC (a different table) still makes other editors stale. Edits made through the WP-08 Database page also bump `updatedAt` and are therefore detected by WP-13 edits; adding the same guard to the Database page is outside WP-13 (noted for WP-08 follow-up) |
| Register document link | trainer row lock, then `max(version)+1` per category (unique `(trainerId, category, version)` is the backstop) |
| Client follow-up add | optional idempotency key (see §6) |
| Complete client follow-up (D13-8) | guarded `updateMany … status='Pending'`; the loser gets 409 |
| Activities | optional key in `metadata` |
| Notes, feedback | client one-flight only |
| Lists under change | stable ordering `(name, id)` so paging is repeatable |

## 16. Frontend architecture, responsiveness and accessibility

**Packages.** New `platforms/business/sales-crm/clients` and `…/trainers` packages following `leads`: root `index.ts` exporting the screens and the public types, `frontend/` for screens, components, styles and tests. Aliases `@apex/sales-crm-clients` and `@apex/sales-crm-trainers` are added to `frontend/tsconfig.json` and `architecture-boundaries.json` (jest builds its module map from the tsconfig paths, so tests need nothing else). Route files only render the screens: `frontend/app/(workspaces)/sales-crm/clients/page.tsx`, `clients/[id]/page.tsx`, `trainers/page.tsx`, `trainers/[id]/page.tsx`, and `pipeline/page.tsx` (redirect). No second shell: the existing `sales-crm/layout.tsx` guard, topbar and sidebar apply.

**Reuse inside Apex.** `CrmDialog` (focus in, Tab trapped, Escape, focus return, closes on revocation) moves to shared components and is used for every dialog; `classifyCrmError` and the four state panels; `useSalesCrmAccess` for actions; react-query keys always carry the user id so an account switch clears lists and drafts (WP-10/11b pattern, with the `key={userId}` and render-time reset used in WP-11b).

**Screens.**

| Screen | Content |
| --- | --- |
| ClientList | stat strip (total, repeat, requirements, empanelled), list/grid toggle (ported), search box and status/owner filters (new), server paging controls (new), Add Client when `clients.manage`, row opens detail |
| ClientDetail | header and KPI cards, tabs Requirements (read, through C7) / Activity / Follow-ups / Notes, contacts, empanelled trainers and locations dialogs, Edit (when `clients.manage` and the server says the record is mutable), "New Requirement" per §11 |
| TrainerList | stat strip, grid/list toggle, **technology** filter and search wired to the real parameters, availability filter, paging, Add Trainer when `trainers.manage`, rate shown or "Hidden" |
| TrainerDetail | profile and tag blocks with "show all" dialogs, rating, tabs Activity / Requirements (read) / Documents, Edit, Add activity, **Add feedback (new UI)**, Add document link; no requirement mapping (WP-12) |

**Server-controlled affordances.** Responses carry `access: { canEdit }` (the mutation-scope result, computed server-side like `lead.access`) so Edit is hidden for out-of-scope records without any role check in the browser.

**Stale edits.** `ClientDetail` and `TrainerDetail` keep the loaded record's `updatedAt` and send it as `expectedUpdatedAt`. On 409 `SALES_CRM_STALE_RECORD` the edit dialog stays open with the message "This record was changed by someone else. The current version has been loaded; please check it and apply your change again.", the detail query is refetched, and the form is reset to the fresh values (the previous draft is discarded, never sent). Duplicate-field 409s (a different code) keep the draft and show the field message. The same handling covers a stale lead-style reload on account switch.

**States** on every screen and dialog: loading skeleton, empty, success notice, validation, 403 forbidden panel, 404 not-found panel, 409 conflict with reload, general error with Retry, account switch, mid-session revocation.

**Responsive (375, 768, 1280 px).** No page-level horizontal scroll; tables scroll inside their container; cards stack below 768; list/grid toggle stays; dialogs full-screen below 640; every control ≥ 44 px at ≤ 768; focus visible; status always written as text; loading and disabled states announced; icon-only buttons carry `aria-label`; destructive actions (none planned) would require confirmation.

## 17. Testing plan

**Backend** (new files `sales-crm-wp13-*.spec.ts`): DTO validation for all 13 DTOs; service tests for list/create/detail/update/children; controller/API tests through the guard (every route's action and 403/404); RBAC and scope matrix (Admin, Manager with and without functions, Team Lead, Employee, Intern, inactive, denied, revoked) using `crmUser` fixtures; IDOR (id of a record outside scope or archived → 404/403, a follow-up of another client → 404); contacts read; client follow-up add/idempotent replay/conflict/complete race; trainer activity/feedback/document-link and the document version race; duplicate handling (name, GST, email, phone, case variants); the stale-edit guard (missing `expectedUpdatedAt` → 400, matching value → success and new `updatedAt`, stale value → 409 `SALES_CRM_STALE_RECORD` with proof that no row, audit or event was written, POC-only client edit bumps `updatedAt`, a WP-08 Database edit makes an open WP-13 edit stale); commercial-field redaction for clients (`clients.manage` holder, owner, Admin/Super Admin see values; a plain `clients.view` holder, an owner-less viewer and a denied user get `null`, in detail, options and list); audit and event rows; the redaction matrix (rate, documents, notes); user-lifecycle matrix still green (no new user link: assert the matrix spec passes unchanged); source-level spec (no role names in the new frontend files, no WP-12 imports, no cancel/delete/export routes).

**Real PostgreSQL** on disposable `apex_wpv_*` schemas (same harness as WP-09/11a): five simultaneous creates of one client and one trainer → one row, four 409; two edits in parallel with the same `expectedUpdatedAt` (exactly one succeeds, the other is 409 and writes nothing), an edit after a WP-08 Database update (409), a POC-only edit then a second edit with the old timestamp (409); two simultaneous document links in one category → versions 1 and 2; simultaneous follow-up complete; scope matrix over seeded users; read-port default provider.

**Frontend** (jest + Testing Library, WP-10 tooling): list/detail/create/edit for both packages; contacts, activities, notes, follow-ups; feedback and document-link dialogs; assigned-requirements tab; loading/empty/error/forbidden/not-found/conflict; account switch; access revocation; keyboard and dialog focus; paging and filters send the right parameters; the edit dialogs send `expectedUpdatedAt`, and a 409 stale response shows the message, refetches the record and resets the form; client `paymentTerms`/`logisticsValue` render "Hidden" for `null`; "Hidden" rendering; the ported source tests (2 trainer detail + redirect).

**Browser** at 375, 768 and 1280 on a disposable schema (seeded users and 3 pages of clients and trainers): full flows, duplicate warning text, revoked-while-open, account switch, keyboard-only completion of one form.

**Regression**: all Sales CRM suites, the full backend suite in four memory-safe shards, all frontend suites, backend and frontend typecheck, backend TypeScript emit, frontend production build, `prisma validate`, `npm run architecture:check`, lint comparison (frontend baseline 60 errors / 17 warnings; changed platform files must be clean).

Expected additions: about 100 backend unit tests, 13 real-PostgreSQL tests, 95 frontend tests, 15 source-contract tests.

## 18. Migration impact

None to the schema or data. Imports, if later needed, go through WP-15. The migration engine already maps source `client_master`, `contact_master`, `trainer_master` and children into these tables; WP-13 does not change that contract. Legacy rows with a null owner stay readable; writes on ownerless records follow `canMutateMasterRecord` (COMPANY only).

## 19. Rollback strategy

Every slice is one revert. Because no schema or data changes, reverting leaves the database untouched and the Database page keeps working. The sidebar activation (slice 9) is the only user-visible switch and reverts alone. Slice R1 (WP-08 defect) reverts independently.

## 20. Security review

| Risk | Mitigation |
| --- | --- |
| IDOR through ids | every read and write resolves the record, applies the action and scope check, and answers 404 for hidden/archived or 403 for forbidden writes |
| Mass assignment | whitelist DTOs (global `forbidNonWhitelisted`), owner is never taken from the body (decision D13-17 if an Admin must name an owner) |
| Duplicate-record probing | 409 names the **field** only, never the other record's name or id |
| Commercial data | rate/documents/notes redaction is server-side; the browser never decides |
| Link injection | document URLs must be http/https, ≤ 1,000 chars, stored as external links, rendered with `rel="noopener noreferrer"` and opened in a new tab; no file bytes are handled in WP-13 |
| XSS | all text rendered as text; no `dangerouslySetInnerHTML` |
| Stale access | entitlement is re-evaluated per request; dialogs close on revocation; caches keyed by user id |
| Source weaknesses not inherited | unscoped stats and the rate leak (F-3, F-4) |
| Audit completeness | every write audits in the transaction with the real actor |

## 21. Risks and blockers

| # | Item | Effect | Release condition |
| --- | --- | --- | --- |
| B1 | WP-08 availability defect (F-1) | trainer writes through the Database page can fail | slice R1 |
| B2 | Requirement visibility belongs to WP-12 | client/trainer requirement tabs use the interim owner-only provider until WP-12 | accepted (D13-5); WP-12 supplies the provider |
| B3 | No files controller | trainer documents are links only | accepted (D13-6) |
| B4 | Client follow-up idempotency is weaker than the lead one (no key column) | rare double-submit may create two rows | accepted, or a later single-column repair (D13-9) |
| B5 | Trainer functions: only SOURCING holds `trainers.manage`; LEADERSHIP and DELIVERY_OPERATION are read-only | an Admin must grant the function when a manager needs to edit | documented (doc 05) |
| B6 | The Manager baseline has no `clients.manage` | a Manager without the SALES function cannot create clients | documented; same class as the Leadership-only owner note in WP-10 |
| R1 | `CrmDialog` move touches WP-10/11b files | regression risk in the Leads UI | the existing 53 dialog and Leads tests must stay green; separate slice 6 |
| R2 | Source stylesheet is 6,046 lines shared with requirements | visual drift | port only used classes; browser screenshots at three widths |
| R3 | Source UI loads 100 rows without paging | none after server paging | covered by tests |

## 22. Decisions (all approved 2026-11-05; D13-3 and D13-16 corrected, see §26)

| # | Decision | Recommended | Effect |
| --- | --- | --- | --- |
| D13-1 | Client duplicate policy | **Block exact** normalised company name, GST, POC email and POC phone (409 naming the field); no fuzzy matching. Doc 04 says a duplicate name is "flagged, not merged": the 409 flags it and nothing is merged | matches source and the database; avoids a fuzzy-match feature nobody specified |
| D13-2 | Trainer duplicate policy | **Block exact** email (case-insensitive) and phone digits (409 naming the field) | matches source and database |
| D13-3 | Commercial visibility | **Corrected.** Trainer `dailyRate`: `sourcing.trainer_budget.view`, the trainer's owner, Admin/Super Admin, else `null`. Client `paymentTerms` and `logisticsValue`: `clients.manage`, the record owner, Admin/Super Admin, else `null` | follows approved doc 05 line 84 and treats client commercial terms the same way; closes both source leaks (F-4) |
| D13-4 | Who creates/edits clients | `clients.manage` plus the WP-08 mutation scope | keeps the approved baselines; Managers without the SALES function cannot create |
| D13-5 | Requirements on client/trainer pages before WP-12 | Interim provider: Admin/Super Admin all, others own requirements only; WP-12 swaps in its policy | no duplicate policy, no empty tab |
| D13-6 | Trainer document access and upload | Links only in WP-13; list to `trainers.view`, `IDENTITY` and `CONTRACT` categories and their URLs only to `trainers.manage`/owner/Admin; upload and download come with the shared files slice (WP-12) | matches the source UI; avoids inventing file routes |
| D13-7 | Client follow-up add guard | `followups.manage` + `clients.view`, any viewer (source-faithful), not `clients.manage` as doc 06 says | lets CLIENT_MEETING users log follow-ups as in the source; doc 06 is corrected in slice 10 |
| D13-8 | Client follow-up edit/delete/complete | Add **complete only** (`followups.manage`, guarded update, audit); no edit/delete | without it follow-ups stay Pending and overdue forever; edit/delete are not in the source |
| D13-9 | Client follow-up idempotency strength | Accept key-based replay by lookup plus client one-flight; no schema column | smallest code-only option |
| D13-10 | Archived clients/trainers | Hidden from lists, options, detail (404) and pickers; archive/restore stay in the Database page | source behaviour; one place to restore |
| D13-11 | Delete | Soft archive only, no delete route | matches the source and WP-08 |
| D13-12 | Notifications | None; audit-only events | matches source and the catalogue; reminders wait for WP-20 |
| D13-13 | Import/export | Not WP-13; imports stay WP-15; no client/trainer export | the source has none |
| D13-14 | Redaction of sensitive text in activity/note bodies | Do not apply the lead phone-number redaction | the source has no such rule for clients/trainers |
| D13-15 | Direct requirement button before WP-12 | Hidden until the Requirements page is migrated and the person holds `requirements.manage` | no dead control; one boolean to flip |
| D13-16 | Stale-edit guard on client/trainer edit | **Corrected.** Required `expectedUpdatedAt` on both PATCH routes; mismatch → 409 `SALES_CRM_STALE_RECORD` without writing; the frontend reloads the current record | no silent overwrite; one new error code, no schema change |
| D13-17 | Owner at creation | Creator becomes the owner; changing owner stays in the Database page (`owner_id`, WP-08) | source parity; one owner-change path |
| D13-18 | Pipeline redirect destination | `/sales-crm/clients` (source parity), falling back to the first route the person can open when they lack `clients.view` | no dead end |
| D13-19 | Schema repair | **None required** | WP-13 is code-only |
| D13-20 | Fix F-1 (availability enum) | Separate repair commit R1 before slice 2, with a failing test first | the defect is outside WP-13's files |
| D13-21 | Move `CrmDialog` to shared components | Yes (slice 6) | one accessible dialog for Leads, Clients and Trainers |
| D13-22 | Ship client follow-up completion and trainer feedback UI | Yes for the feedback dialog (doc 04 requires it); completion per D13-8 | feedback endpoint exists with no UI today |

## 23. Exact intended file list

**Backend new (about 34):** `SC/common/sales-crm-normalization.ts`, `SC/common/sales-crm-requirement-read.port.ts`; `SC/clients/{clients.controller,clients.service,client-children.service,client-access.policy,clients.constants}.ts` and `dto/{client-list-query,create-client,update-client,create-client-activity,create-client-note,create-client-followup,complete-client-followup}.dto.ts`; `SC/trainers/{trainers.controller,trainers.service,trainer-children.service,trainer-access.policy,trainers.constants}.ts` and `dto/{trainer-list-query,create-trainer,update-trainer,create-trainer-activity,create-trainer-feedback,register-trainer-document}.dto.ts`; tests `backend/test/unit/sales-crm-wp13-{normalization,clients,clients-api,clients-children,trainers,trainers-api,trainers-children,rbac,source}.spec.ts` and the real-database spec kept outside the repository as in WP-09/11a.

**Backend modified (6):** `SC/sales-crm.module.ts`, `SC/common/sales-crm-lifecycle-events.ts`, `SC/common/sales-crm-errors.ts` (adds `SALES_CRM_STALE_RECORD`), `SC/master-data/sales-crm-master-data.service.ts`, `backend/test/unit/sales-crm-access-guard.spec.ts`, `backend/test/unit/sales-crm-wp08-master-data.spec.ts`.

**Frontend new (about 45):** `FE/clients/{index.ts, frontend/index.ts, frontend/screens/ClientList.tsx, ClientDetail.tsx, frontend/components/(≈8), frontend/styles/clients.module.css, frontend/__tests__/(≈6), docs/README.md}`; `FE/trainers/…` mirror (≈ 10 components, ≈ 6 tests); `FE/shared/frontend/api/{sales-crm-clients-api,sales-crm-trainers-api}.ts`, `FE/shared/frontend/components/{CrmDialog,StatStrip}.tsx` (+ tests); route files `frontend/app/(workspaces)/sales-crm/{clients/page.tsx, clients/[id]/page.tsx, trainers/page.tsx, trainers/[id]/page.tsx, pipeline/page.tsx}`.

**Frontend modified (about 8):** `FE/shell/frontend/lib/crm-routes.ts`, `FE/shared/frontend/api/index.ts`, `FE/shared/frontend/components` barrel, `FE/shared/shared/types/index.ts` and `index.ts`, `FE/leads/frontend/components/*` imports of the moved dialog (7 files), `frontend/tsconfig.json`, `architecture-boundaries.json`.

**Docs:** this plan, the WP-13 pre-commit report, WP-12 plan section 2 and the sequence row, doc 03 wording.

**Not touched:** `backend/prisma/**`, `package.json`/lockfiles (no dependency is added), the standalone CRM, WP-12/WP-14 files, Leads backend.

## 24. Local commit boundaries

Exactly the eleven commits of §14, in the order R1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10. Explicit-path staging only; the four planning documents, the other plan files, `WP-11A-EXACT-DIFF.patch` and `outputs/` stay unstaged throughout; no push.

## 25. Definition of done

WP-13 is done when: all planned routes exist behind the existing guard with the actions in §9; every field-level rule holds in the API; clients and trainers can be listed, searched, filtered, paged, created, edited and viewed with their activities, notes, follow-ups, feedback and document links; Edit, add and complete controls come only from entitlement actions and server access flags; the requirement tabs and the direct-requirement entry follow §11 and §12; the Pipeline route redirects and the menu entries are live only after both pages work; account switch and revocation clear state and close dialogs; no schema, migration, dependency or database change is introduced; backend, frontend and real-PostgreSQL tests pass; typecheck, builds, Prisma validate, architecture check and lint comparison pass; the browser matrix passes at 375, 768 and 1280 px; the WP-12 contract in §12 is documented in both plans; nothing is pushed.

## 26. Approved decisions (2026-11-05)

All recommendations in §22 are approved. Two were corrected by the owner:

| ID | Approved decision |
| --- | --- |
| D13-1 | Block exact duplicates of normalised company name, GST, POC email and POC phone (409 naming the field); no fuzzy matching |
| D13-2 | Block exact duplicate trainer email and phone (409 naming the field) |
| **D13-3 (corrected)** | Trainer `dailyRate`: only `sourcing.trainer_budget.view`, the trainer's owner and Admin/Super Admin. Client `paymentTerms` and `logisticsValue`: only `clients.manage`, the record owner and Admin/Super Admin; an ordinary `clients.view` caller receives `null` (shown as "Hidden") |
| D13-4 | `clients.manage` plus the WP-08 mutation scope to create or edit clients; `trainers.manage` plus scope for trainers |
| D13-5 | Interim owner-only requirement provider (Admin/Super Admin all) until WP-12 supplies its policy |
| D13-6 | Trainer documents are links only; `IDENTITY` and `CONTRACT` categories and URLs only for `trainers.manage`, owner, Admin/Super Admin; upload and download wait for the files slice |
| D13-7 | Client follow-up add: `followups.manage` + `clients.view`, any viewer |
| D13-8 | Add client follow-up `complete` only; no edit or delete |
| D13-9 | Idempotent replay by key lookup plus client one-flight; no schema column |
| D13-10 | Archived clients and trainers are hidden everywhere; archive and restore stay in the Database page |
| D13-11 | Soft archive only; no delete route |
| D13-12 | No notifications; audit-only events |
| D13-13 | No import or export in WP-13 (imports stay WP-15) |
| D13-14 | No phone-number redaction in client/trainer activity and note bodies |
| D13-15 | Direct requirement button hidden until the Requirements page is migrated and the person holds `requirements.manage` |
| **D13-16 (corrected)** | Client and trainer PATCH require `expectedUpdatedAt`; a stale value returns 409 `SALES_CRM_STALE_RECORD` without writing, and the frontend refetches the current record and resets the form |
| D13-17 | Creator becomes the owner; owner changes stay in the Database page |
| D13-18 | `/sales-crm/pipeline` redirects to `/sales-crm/clients`, falling back to the first route the person can open |
| D13-19 | No schema repair; WP-13 is code-only |
| D13-20 | The WP-08 availability defect is fixed first, in its own commit (R1), with a failing test |
| D13-21 | `CrmDialog` moves to shared components (commit 6) |
| D13-22 | Ship the trainer feedback dialog and client follow-up completion |

Corrected consequences: one new error code (`SALES_CRM_STALE_RECORD`), one new required field on two DTOs, client commercial-field redaction in every client payload, about 10 more tests, and two more files touched (`sales-crm-errors.ts`, the client commercial-field helper inside `client-access.policy.ts`). Still no schema, migration, dependency or data change.
