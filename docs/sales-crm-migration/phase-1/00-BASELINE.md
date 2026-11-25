# Sales CRM Migration — Phase 1 Baseline

Captured: 2026-11-03 (read-only checks; no fetch, pull, checkout, stash, reset or clean was run).

## 1. Apex OS repository state

| Item | Value |
| --- | --- |
| Folder | `C:\Users\LENOVO\Downloads\apex-os` (main checkout) |
| Current branch | `feat/sales-crm-access-foundation` |
| HEAD commit | `c82a35566cfc5901f41f4748a5b2d4eb95e04f70` — "Merge pull request #173 from GuruRagvesh/codex/fix-attendance-break-averages" (2026-10-31) |
| Origin | `https://github.com/GuruRagvesh/apex-os.git` (fetch and push; no credentials embedded) |
| Staged files | none |
| Unstaged (modified) files | 36 |
| Untracked paths | 17 (plus this new `docs/sales-crm-migration/` folder) |
| Diff size (tracked files) | 36 files, +944 / −159 lines |
| Prisma migration directories | 88 (+ `migration_lock.toml`); the last two are untracked Phase 0 migrations |
| Stash stack | contains entries from other sessions; not read or touched |

### Package versions (from `package.json`)

| Package | Version |
| --- | --- |
| Root workspace | `apex-os@1.0.0`, npm workspaces `backend`, `frontend` |
| `@nestjs/core` | ^12.3.2 |
| `@prisma/client` / `prisma` | ^5.13.0 |
| `next` | 16.4.3 |
| `react` | ^19.2.0 |
| `typescript` | ^5.4.5 (both workspaces) |
| `jest` (backend) | ^30.4.2 |

### Standalone CRM source state (read-only)

| Item | Value |
| --- | --- |
| Folder | `C:\Users\LENOVO\Downloads\Pre_Sales_CRM` |
| HEAD | `1e55b9f` |
| Local changes (not ours, not touched) | 6 modified (`backend/.env.example`, `backend/package.json`, `backend/package-lock.json`, `backend/prisma/schema.prisma`, `backend/src/config/env.validation.ts`, `env.validation.spec.ts`) and 3 untracked (`backend/prisma/migrations/20260924185100_add_voice_note_attachments/`, `backend/src/voice-notes/`, `implementation_plan_voice_notes_phase_3_19.md`) |
| Stack | NestJS backend (global prefix `api/v1`, `backend/src/setup-app.ts:23`), Next.js App Router frontend (`frontend/src/app`), PostgreSQL with `citext` |
| Prisma schema | HEAD: 52 models / 12 enums. Working tree: 53 models / 14 enums (`VoiceNoteAttachment`, `VoiceNoteContext`, `VoiceNoteStatus` are local-only) |
| Migrations | 21 committed directories at HEAD + 1 local-only untracked (`20260924185100_add_voice_note_attachments`) = 22 in the working tree |

Supporting folder (read-only): `C:\Users\LENOVO\OneDrive - TechnoEdge Learning Services India Private Limited\Documents\PreSalesCRM` — contains `backups/`, `docs/`, `outputs/`, `scripts/`. The newest data snapshot is `backups/render-data-export-20260911-173937` (only its manifest and row counts were read; no personal data was copied into these documents).

Production snapshot facts that matter for planning (`table-row-counts.csv`): 11 rows in `_prisma_migrations`, 38 tables, 1,224 leads, 1,224 lead phones, 1,554 lead activities, 964 lead notes, 217 ownership-history rows, 217 former-owner access grants, 604 clients, 6 follow-ups, 2 requirements, 0 deals, 0 contacts, 0 trainers, 0 files, 0 import batches, 11 users, 4 departments, 0 teams, 21 user-function rows, 513 audit rows, 417 domain events, 62 sessions. The 2026-09-11 backup (`backups/render-data-export-20260911-173937`) has 11 rows in `public._prisma_migrations` (`table-row-counts.csv`), and its `tables-csv/public._prisma_migrations.csv` export does list their names: the first 11 committed source migrations, `20260714064732_phase_1_organization_auth_foundation` through `20260820120000_analytics_event_attribution`, all finished and none rolled back. The source repository holds 21 committed migration directories at HEAD plus 1 local-only, uncommitted one (`20260924185100_add_voice_note_attachments`), 22 in the working tree. So, as of 2026-09-11, 10 committed migrations (`20260824190000_training_sourcing_pipeline_foundation` through `20260922180000_phase11_schema_corrections`) were not applied in production, and the local-only voice-note migration was never committable to production. Whether production has applied any of those 10 since 2026-09-11 is unknown. `column-inventory.csv` confirms the schema state on that date (38 tables; `requirements` has 11 columns). A fresh read-only copy, including its `_prisma_migrations` names, is required before Phase 2 data-shape checks (see `09-GAPS-RISKS-AND-TECHNICAL-QUESTIONS.md`, TQ-01).

## 2. Protected local changes (Phase 0 work — must not be overwritten)

Phase 1 did not modify any of these files. Later phases must build on them, not replace them.

### Modified tracked files (36)

```
backend/jest.config.js
backend/prisma/schema.prisma
backend/src/common/services/sales-access.service.ts
backend/src/modules/business/sales-crm/leads.controller.ts
backend/src/modules/business/sales-crm/sales-crm.module.ts
backend/src/modules/core/auth/auth.controller.ts
backend/src/modules/core/auth/auth.module.ts
backend/src/modules/core/auth/auth.service.ts
backend/src/modules/core/users/lifecycle/dependency-matrix.ts
backend/src/modules/core/users/users.controller.ts
backend/src/modules/core/users/users.module.ts
backend/src/modules/core/users/users.service.ts
backend/src/modules/platform/email/email.service.ts
backend/src/modules/platform/review-queue/review-queue.module.ts
backend/src/modules/platform/review-queue/review-queue.service.ts
backend/src/modules/platform/review-queue/review-queue.types.ts
backend/test/unit/review-queue.service.spec.ts
backend/test/unit/review-queue.system-alerts.spec.ts
frontend/app/(dashboard)/layout.tsx
frontend/app/(workspaces)/sales-crm/layout.tsx
frontend/components/attendance/UnifiedReviewQueue.tsx
frontend/components/attendance/review-queue-api.ts
frontend/components/attendance/review-queue-presentation.ts
frontend/components/layout/sidebar.tsx
frontend/components/layout/topbar.tsx
platforms/business/sales-crm/settings/frontend/components/SalesCrmSettings.tsx
platforms/business/sales-crm/shared/frontend/api/index.ts
platforms/business/sales-crm/shell/frontend/components/SalesCrmShell.tsx
platforms/business/sales-crm/shell/frontend/components/Sidebar.tsx
platforms/business/sales-crm/shell/frontend/index.ts
platforms/core/identity/authentication/frontend/api/auth-api.ts
platforms/core/organization/departments/frontend/screens/DepartmentDetailScreen.tsx
platforms/core/users/administration/frontend/screens/UserDetailScreen.tsx
platforms/core/users/administration/frontend/screens/UsersScreen.tsx
shared/auth/frontend/authenticated-api-client.ts
shared/auth/frontend/index.ts
```

### Untracked paths (17)

```
backend/prisma/migrations/20261102120000_sales_crm_access_foundation/
backend/prisma/migrations/20261102140000_sales_crm_access_invitations_and_requests/
backend/scripts/sales-crm-department-report.ts
backend/src/modules/business/sales-crm/access/
backend/src/modules/core/users/invitations/
backend/test/unit/sales-crm-access-guard.spec.ts
backend/test/unit/sales-crm-access-requests.spec.ts
backend/test/unit/sales-crm-access-store.spec.ts
backend/test/unit/sales-crm-authorization.service.spec.ts
backend/test/unit/sales-crm-entitlement.spec.ts
backend/test/unit/sales-crm-frontend-gating.spec.ts
backend/test/unit/user-invitations.spec.ts
frontend/app/(auth)/set-password/
platforms/business/sales-crm/shared/frontend/api/sales-crm-access-api.ts
platforms/business/sales-crm/shell/frontend/lib/crm-routes.ts
platforms/core/organization/departments/frontend/screens/DepartmentSalesCrmDefault.tsx
platforms/core/users/administration/frontend/screens/SalesCrmAccessPanel.tsx
```

The only new path Phase 1 adds is `docs/sales-crm-migration/phase-1/` (documentation only).

## 3. Current Apex architecture (relevant to the CRM)

| Layer | Location | Notes |
| --- | --- | --- |
| Backend app | `backend/src` (NestJS) | Modules grouped as `modules/core` (auth, departments, hierarchy, roles, users), `modules/platform` (analytics, attendance, automation, backup-vault, dashboard, email, events, gateway, health, review-queue, scheduler, settings, task-types, uploads, workday) and `modules/business/sales-crm` |
| Sales CRM backend | `backend/src/modules/business/sales-crm` | `leads.controller.ts` (11 endpoints under `/sales-crm/leads`), `leads.service.ts`, `access/` (16 endpoints under `/sales-crm/access`, guard, authorization service, entitlement, reconciler, department defaults, requests) |
| Scope service | `backend/src/common/services/sales-access.service.ts` | Builds lead `where` from the CRM entitlement scope (COMPANY / DEPARTMENT / TEAM / OWN), lines 80–105 |
| Prisma schema | `backend/prisma/schema.prisma` | 117 models. CRM business tables today: `Lead` (`sales_leads`), `LeadActivity`, `FollowUp`, `Requirement`, `Deal` (lines 1865–2000). CRM access tables from Phase 0: lines 3919–4180 |
| Shared platform services to reuse | `modules/platform/uploads`, `email`, `events`, `scheduler`, `review-queue`, `backup-vault`; Prisma `Attachment` (line 499), `Notification` (line 613), `ActivityLog` (line 655) | Candidates for files, email, notifications, jobs and audit |
| Next routes | `frontend/app/(workspaces)/sales-crm/` | layout + 8 pages (`/sales-crm`, dashboard, leads, requirements-sourcing, deals, database, analytics, settings) |
| CRM UI packages | `platforms/business/sales-crm/{shell,shared,leads,dashboard,database,analytics,settings}` | Imported through public entry points (`@apex/sales-crm-*`) |
| CRM navigation | `platforms/business/sales-crm/shell/frontend/lib/crm-routes.ts` | Menu derived from entitlement actions; `migrated` flag marks pages backed by Apex data (only Leads, and only when `NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED=true`) |

## 4. Phase 0 status summary

Phase 0 (CRM access foundation) exists only as uncommitted local work on `feat/sales-crm-access-foundation`.

| Area | Status | Evidence |
| --- | --- | --- |
| Access schema (`SalesCrmAccessProfile`, `SalesCrmAccessFunction`, `SalesCrmScopeDepartment`, `SalesCrmScopeTeam`, `SalesCrmActionOverride`, `SalesCrmAccessAudit`, `SalesCrmAccessRequest`, `SalesCrmAccessRequestDepartment`, `SalesCrmAccessRequestTeam`, `SalesCrmAccessState`, `UserInvitation`) | complete in schema; **local-only, uncommitted; migration not applied to any shared database** | `backend/prisma/schema.prisma:3919-4180`; untracked migrations `20261102120000_*`, `20261102140000_*` |
| Function and action vocabulary | complete | `access/sales-crm-access.constants.ts:10-79` — 9 functions, 22 actions, admin-only and manager-only lists |
| Backend guard on CRM APIs | complete for existing CRM endpoints | `leads.controller.ts:12` `@RequireSalesCrmAccess()` plus per-route `@RequireSalesCrmAction(...)` |
| Record scope | partial | `sales-access.service.ts:88-105` handles COMPANY/DEPARTMENT/TEAM/OWN for leads only; OWN does not yet include shared or former-owner records (comment at line 102) |
| Access admin UI | complete (local) | `SalesCrmAccessPanel.tsx`, `DepartmentSalesCrmDefault.tsx` (untracked) |
| Invitations / set-password | complete (local) | `backend/src/modules/core/users/invitations/`, `frontend/app/(auth)/set-password/` |
| Unit tests | **tested (unit only)** | 10 suites, 255 tests passed on 2026-11-03 (`npx jest test/unit/sales-crm test/unit/user-invitations.spec.ts test/unit/review-queue`); the run did not change `git status` |
| Integration / staging verification | untested | no DB-backed test or staging rehearsal found for the access tables |
| Committed / deployed | no | all of the above is uncommitted; nothing is on GitHub |
