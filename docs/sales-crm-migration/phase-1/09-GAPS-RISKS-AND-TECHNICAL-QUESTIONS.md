# 09 — Gaps, Risks and Technical Questions

Approved business decisions are not reopened here. Each item is a technical fact found in code, with the evidence and a recommendation. "Blocks Phase 2" means Phase 2 cannot be *signed off* without it; Phase 2 can still start.

Repository prefixes: **SRC** = `Pre_Sales_CRM`, **APEX** = `apex-os`.

## 1. Technical questions

| ID | Finding | Evidence (file:line) | Why it matters | Recommended resolution | Blocks Phase 2 |
| --- | --- | --- | --- | --- | --- |
| TQ-01 | Production's current migration state and data shape are unknown. The 2026-09-11 backup (`backups/render-data-export-20260911-173937`) has 11 rows in `public._prisma_migrations` (`table-row-counts.csv`), and its `tables-csv/public._prisma_migrations.csv` export does list their names: the first 11 committed source migrations, `20260714064732_phase_1_organization_auth_foundation` through `20260820120000_analytics_event_attribution`, all finished and none rolled back. The source repository holds 21 committed migration directories at HEAD plus 1 local-only, uncommitted one (`20260924185100_add_voice_note_attachments`), 22 in the working tree. So, as of 2026-09-11, 10 committed migrations (`20260824190000_training_sourcing_pipeline_foundation` through `20260922180000_phase11_schema_corrections`) were not applied in production, and the local-only voice-note migration was never committable to production. Whether production has applied any of those 10 since 2026-09-11 is unknown. `column-inventory.csv` confirms the schema state on that date (38 tables; `requirements` has 11 columns). Requirement-trainer, sourcing, notification, client/trainer child and voice-note tables are absent from that snapshot. | `backups/render-data-export-20260911-173937/table-row-counts.csv`, `tables-csv/public._prisma_migrations.csv`, `column-inventory.csv`, `manifest.json`; SRC `git ls-tree HEAD backend/prisma/migrations` (21) and working tree (22) | Schema assumptions (status values in use, nullability, duplicates, notification volume, file links) cannot be checked against current data; committed vs local-only source migrations must be kept apart (the voice-note migration is not committed) | Take a fresh read-only production copy into staging that includes the `_prisma_migrations` names (applied, finished, rolled back) and run the data-shape queries in `10` §6 | **Yes (Phase 2 sign-off)** |
| TQ-02 | Source lead list/detail are company-wide; `requireLead` ignores the actor; privacy is field redaction only | SRC `backend/src/leads/leads.service.ts:197-281, 1931-1942`; `lead-access.service.ts:28-38` | Apex scopes (decision 9) will show OWN/TEAM users fewer leads than the source | Treat as intended difference; parity tests compare per-scope; communicate to users before go-live | No |
| TQ-03 | `PATCH /requirements/:id` is declared by two controllers in two modules (LeadsModule registers PipelineController; TrainingPipelineModule registers RequirementsController); AppModule imports LeadsModule first (app.module.ts:36 vs 42), so the LeadsService handler is most likely the one that answers | SRC `leads/pipeline.controller.ts:13` (`PipelineController.updateRequirement`, LeadsService) and `training-pipeline/requirements.controller.ts:81` (`RequirementsController.update`) | The other handler (requirement core-field edit with PipelineAccessService rules) may be unreachable | Determine the active handler on staging (call with a field only one DTO accepts); reproduce only that one; record the other as dead | No |
| TQ-04 | Requirement list visibility = owner, creator or sourcing lead; detail visibility = owner, lead owner or sourcing lead; Manager+ sees all requirements in all departments | SRC `training-pipeline/requirements.service.ts:58-110 (list), 233+ (detail)`; `pipeline-access.service.ts:20-58` | Users can open requirements they cannot list (or vice versa); Manager scope ignores department | Define requirement scope in Apex = entitlement scope over (owner, lead owner, creator, sourcing lead); keep source rule as parity reference | No |
| TQ-05 | Production `role_permissions` (99 rows) may differ from `seed.ts`; seed deletes non-listed rows on every run; ADMIN lacks 4 permissions in seed | SRC `backend/prisma/seed.ts:110-190, 259`; snapshot count 99 | Users may hold permissions in production that the seed does not show | Diff production `role_permissions` and `user_permission_overrides` against seed during identity mapping | No |
| TQ-06 | Analytics role gates exclude ADMIN from managers and lifecycle views and exclude MANAGER from overview | SRC `analytics/analytics.service.ts:141-145, 340-344, 848-852` | Decision 10 gives Admin full CRM access | Port gates 1:1 for parity, then grant Admin all views as an intended difference | No |
| TQ-07 | Requirement "Training Confirmed"/"Confirmed" → lead Level 4(B) branch is unreachable: DTO allows only six fulfilment statuses and the DB CHECK contains neither value | SRC `training-pipeline/requirements.service.ts:1016-1050`; `pipeline.constants.ts:49-56`; `migrations/20260919063133_phase2_sourcing_updates` | Level 4(B) can only be set manually; reproducing the branch reproduces dead code | Reproduce as-is (unreachable) and confirm on fresh data that no requirement has these statuses | No |
| TQ-08 | SSE `/events/stream` broadcasts every domain event (type + aggregate id) to every signed-in user; poller is single-process | SRC `orchestration/orchestration.service.ts:66-90, 99-133`; `orchestration.controller.ts:9` | Metadata leak across scopes; multiple Apex instances would miss events | Apex real-time channel filtered by recipient/scope; outbox claimed atomically | No |
| TQ-09 | Next server integration routes accept an `actor` object from the request body with no JWT verification; documents are URL links only | SRC `frontend/src/app/api/integrations/email/route.ts:7-16` (same pattern in teams/whatsapp/phone/location); `lib/server/integration-auth.ts:28-30`; `requirements.service.ts:689-730` | Unauthenticated relay to Graph/Twilio/WhatsApp; document "migration" is link verification, not file copy | Move all sends to Apex backend with JWT actor; verify every document URL at migration | No |
| TQ-10 | Two of three import paths write no `ImportBatch`; uploaded CSV bytes are never stored; Settings templates, integration config and audit view are browser localStorage | SRC `leads/lead-import.service.ts:62-75`; `frontend/src/app/(protected)/database/page.tsx:293-309`; `database.service.ts:354-362`; `lib/settings-store.ts`, `communication-store.ts`, `integration-store.ts`, `audit-log.ts` | Decision 30 requires batch history; browser data cannot be migrated from the server | Single server import pipeline; ask users to export any local templates before cutover (communication item, not code) | No |
| TQ-11 | Apex lead delete is a hard delete | APEX `backend/src/modules/business/sales-crm/leads.service.ts:354` | Destroys activities/follow-ups/requirements/deals by cascade; source is soft delete | Change to soft delete with `deletedAt` in Phase 2 schema | No |
| TQ-12 | Dashboard counts requirements as "new" only when status = "New Requirement", but creation sets "Requirement Received" | SRC `dashboard/dashboard.service.ts:105-118`; `requirement-creation.service.ts:215` | `requirementsCaptured.new` is always low; parity must reproduce it | Reproduce exactly; log as improvement candidate after go-live | No |
| TQ-13 | Deals page menu allows SOURCING, but its data call `GET /leads` rejects SOURCING-only users | SRC `frontend/src/lib/access.ts:55-73`; `backend/src/leads/leads.controller.ts:58` | Broken page for some users | Apex: Deals menu = `deals.work`; dedicated deals API | No |
| TQ-14 | Voice notes are uncommitted in the source and `VoiceNotesModule` is not imported in `AppModule`; no controller exists | SRC `git status` (untracked `backend/src/voice-notes/`); `backend/src/app.module.ts:24-44` | Nothing to migrate or reproduce yet; model exists only locally | Defer; re-check before Phase 10 (files) | No |
| TQ-15 | Source departments PLATFORM and LEADERSHIP may have no Apex twin; SALES_DELIVERY is "Sales Delivery" | SRC `prisma/seed.ts:39-44` | Department map must be complete before owner/department scope is computed | Admin supplies a mapping list; unmapped → exception | No |
| TQ-16 | Apex `Lead.phone` is required; source allows null for LinkedIn entries | APEX `schema.prisma:1872`; SRC `migrations/20260715140000_linkedin_lead_optional_phone` | LinkedIn leads would fail to migrate | Make Apex phone optional in Phase 2 | No |
| TQ-17 | Apex `FollowUp.followupDate` is a "YYYY-MM-DD" string; source `dueAt` is timestamptz with minute precision and overdue grace | APEX `schema.prisma:1934-1954` (line 1941); SRC `followup-logic.ts` | Overdue/missed/calls-due metrics cannot be reproduced on date strings | Replace with `dueAt DateTime` | No |
| TQ-18 | Apex `Deal.value` is `Float`; source `Decimal(15,2)`; Apex schema has no Decimal today | APEX `schema.prisma:1977-1990` | Revenue sums can drift | Use `Decimal(15,2)` for CRM money | No |
| TQ-19 | Source `Notification` has CRM-specific columns (leadId, requirementId, followupId, actionUrl, sourceEventId unique per target); Apex `Notification` has a different shape | SRC `schema.prisma:842-870`; APEX `schema.prisma:613` | Decide extend vs new model | Phase 2 design choice; recommend a CRM notification table that feeds the Apex bell | No |
| TQ-20 | Ownership-transfer approver = first active MANAGER of the department (`findFirst`, no ordering) | SRC `leads/ownership-transfer.service.ts:63-80` | Nondeterministic approver when a department has several managers | Reproduce, but order by a stable key; or route to Apex review queue for all department managers | No |
| TQ-21 | Location check-in tracker sends user location to an external webhook from the browser | SRC `components/integration/AppLocationTracker.tsx`; `app/api/integrations/location/route.ts` | Personal data; unclear if used | Confirm usage from production logs/config; if unused, drop | No |
| TQ-22 | Source MANAGER bypasses function checks; Apex MANAGER gets CRM actions only through assigned functions | SRC `rbac/permissions.guard.ts:68-74`; APEX `access/sales-crm-entitlement.ts:157-161` | A migrated manager with no functions would lose all CRM pages | During identity mapping assign functions to every CRM manager (or add a manager baseline) | No |
| TQ-23 | `leads.service.ts.bak` and duplicate component sets under `dashboard/components` and `analytics/components` | SRC `backend/src/leads/leads.service.ts.bak`; `frontend/src/app/(protected)/dashboard/components/AnalyticsHome.tsx` etc. | Dead code that was partly ported to Apex | Ignore for parity; remove the ported mock screens from Apex when the real ones land | No |

Blocking technical questions: **1** (TQ-01, blocks Phase 2 sign-off only).

## 2. Implementation gaps (target vs source)

| Area | Gap | Size |
| --- | --- | --- |
| Leads | 11 Apex endpoints vs 30 source lead/activity/follow-up/ownership endpoints; no stage service, identity check, notes, columns, ownership requests, lead import; delete is hard; FollowUp date type | Large |
| Requirements & sourcing | No Apex backend or UI (PlannedPane) for 17 endpoints + 6 screens | Large |
| Clients, trainers | No Apex routes, APIs or models (15 endpoints, 4 screens, 12 models) | Large |
| Deals | PlannedPane; Deal model lacks won/lost attribution and Decimal | Medium |
| Master data | Mock UI; 6 models missing | Medium |
| Dashboard, analytics | Mock UI; wrong analytics screens ported; 10 read APIs missing | Large |
| Settings | localStorage store; config/company profile APIs missing; user/role management replaced by Phase 0 access admin | Medium |
| Notifications, real-time | No CRM notifications, no scoped real-time channel | Medium |
| Integrations | No backend adapters | Medium |
| Imports/exports | No batch pipeline, no export logs | Medium |
| Migration engine | Not started (legacy maps, batch, exceptions, reconciliation) | Large |

## 3. Conflicts (code vs code)

1. Duplicate route registration — TQ-03.
2. Frontend gate vs backend gate — TQ-13; and SOURCING users see Pipeline/Trainers menus while the trainer endpoints need only `database.view` (all roles have it), so the backend is looser than the menu.
3. Seed vs approved decision on Admin permissions — §4 of `04`.
4. Apex naming/nullability conflicts — `03` §3.

## 4. Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Permission leak through Apex scope bugs | blocks production (decision 36) | 403 + out-of-scope tests on every endpoint; scope test matrix per role |
| Owner mapping errors | wrong record ownership | single legacy user map; exception report signed off |
| Report differences | blocks production | parity harness on staging copy (07) |
| Inaccessible document links | blocks production | link verification step with exception list |
| Unintended sends during migration/rehearsal | external messages | adapters disabled in staging; notifications inserted without delivery |
| Uncommitted Phase 0 work lost | rework | commit Phase 0 before Phase 2 edits the same schema file (needs user approval) |
