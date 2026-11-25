# Sales CRM Migration — Phase 2 Overview

Phase 2 name: **Target Sales CRM architecture and schema implementation plan.**

> **Planning only.** No Prisma schema was changed, no migration was created or applied, no database was touched, no application or source-CRM file was modified, no package was added, and no Phase 2 commit is authorized. These documents are unstaged and uncommitted until you approve them.

## 1. Objective

Define exactly how Apex OS will be extended so that the complete standalone CRM (`C:\Users\LENOVO\Downloads\Pre_Sales_CRM`) runs inside the Apex Sales CRM workspace. The plan reuses the source implementation wherever it is safe, following the reuse order REUSE_AS_IS → PORT_WITH_ADAPTERS → EXTEND_EXISTING_APEX → WRAP_LEGACY_LOGIC → REWRITE_REQUIRED → RETIRE_WITH_APPROVAL → UNRESOLVED.

Inputs (committed locally in `faa25a7`, `docs/sales-crm-migration/phase-1/`): the traceability CSV (512 rows × 39 columns), the code-reuse map (412 items), the model mapping, RBAC mapping, workflow mapping and technical findings (TQ-01 to TQ-23). Apex inputs are the uncommitted Phase 0 access foundation (`backend/src/modules/business/sales-crm/access/*`, `common/services/sales-access.service.ts`, `schema.prisma:3919-4180`), the current CRM models (`schema.prisma:1865-2000`) and the current workspace frontend (`frontend/app/(workspaces)/sales-crm/*`, `platforms/business/sales-crm/*`).

## 2. Boundaries

| In scope (plan) | Out of scope (this prompt) |
| --- | --- |
| Data, backend, frontend, API, DTO, RBAC, workflow, audit, notification, file, integration, import, export, report, migration-engine, test, sequencing and rollback design | Editing code, Prisma schema or migrations; adding packages; connecting to any database; importing data; running seeds; editing the source CRM; staging/committing Phase 2 docs; any remote Git or deployment action |

## 3. Approved decisions this plan relies on (not reopened)

Apex is the only identity; CRM passwords, sessions and reset tokens are not migrated; duplicate users, departments, teams or roles are not created; CRM users map to canonical Apex employees, many legacy identities may map to one Apex user, and unmatched ones become exceptions. Apex roles (SUPER_ADMIN, ADMIN, MANAGER, TEAM_LEAD, EMPLOYEE, INTERN) stay canonical. CRM functions and CRM record scope (COMPANY, DEPARTMENT, TEAM, OWN) are separate from ordinary Apex scope. Admin and Super Admin get full CRM access. Sales & Delivery and Corporate Training get CRM access by department default unless explicitly denied, and explicit individual decisions override department defaults, subject to protected administrator rules. Inactive, archived, blocked and exited users lose access but keep historical ownership. Ownerless records stay unresolved with legacy-owner evidence. Duplicates are flagged, never merged. Apex Lead, Requirement and Deal are reused and extended. The whole CRM lives inside the Sales CRM workspace with its own sidebar and top bar. Every API is protected by the backend. Source behaviour and calculations are reproduced before any improvement. Historical notifications are preserved and never resent. Files and voice notes migrate with their relationships. Imports and exports keep batch history and audit. Dashboards and reports stay in the CRM workspace. Staging rehearsals start from a clean state, cutover may use a short read-only window, and the old CRM stays read-only for 30 days after go-live. Production is blocked by any permission leak, missing record, broken workflow, inaccessible file or unexplained report difference.

## 4. Source-reuse policy

1. Pure logic and constants (stage → follow-up mapping, overdue rules, analytics formulas, normalisation, constants, lifecycle event catalogue) are copied **unchanged** (`REUSE_AS_IS`, 19 items).
2. Controllers, services, DTOs, API clients and screens are **ported with adapters** (193 items). Business logic stays line for line; only the edges change: Prisma names, Apex user and guard, `/api/sales-crm` paths and the Apex API client.
3. Where Apex already holds a copy (e.g. `LeadsService`, `SalesCrmLeads`, 54 ported components), the source behaviour is **merged into it** (`EXTEND_EXISTING_APEX`, 75 items) instead of creating a second implementation.
4. Rewrites are limited to the 8 items Phase 1 proved unsafe: four Next integration handlers, `integration-auth.ts`, and the orchestration controller, service and poller.
5. Retirements need approval as listed in `11-DECISIONS-AND-BLOCKERS.md` §3. Nothing is removed during planning.

## 5. Target architecture

```mermaid
flowchart LR
  L[Apex OS login] --> W[Workspace selector]
  W --> S[Sales CRM workspace<br/>frontend/app/(workspaces)/sales-crm/layout.tsx]
  S --> SH[SalesCrmShell: CRM sidebar + top bar + bell]
  SH --> P[CRM pages: Dashboard, Leads, Requirements & Sourcing, Pipeline, Clients, Trainers, Deals, Database, Analytics, Settings]
  P -->|Apex authenticated client| API[/api/sales-crm/*]
  API --> G[JwtAuthGuard + SalesCrmAccessGuard<br/>@RequireSalesCrmAccess / @RequireSalesCrmAction]
  G --> SVC[Ported CRM services]
  SVC --> SC[SalesAccessService scope builder<br/>COMPANY / DEPARTMENT / TEAM / OWN]
  SVC --> DB[(Apex PostgreSQL:<br/>sales_* + sales_crm_* tables)]
  SVC --> AUD[CRM audit + lifecycle events]
  AUD --> NT[SalesCrmNotification → Apex bell via gateway room user:{id}]
  SVC --> FS[SalesCrmFile → Apex UploadsService (Cloudinary authenticated)]
  SVC --> INT[Communication adapters (disabled in staging)]
  MIG[Migration engine (scripts, dry-run first)] -->|read-only snapshot| SRCDB[(Standalone CRM copy)]
  MIG --> DB
```

The ordinary Apex sidebar only links into the workspace (`frontend/components/layout/sidebar.tsx`); no CRM menu is added there.

## 6. Workstreams

| WS | Workstream | Main docs |
| --- | --- | --- |
| WS1 | Access foundation completion (actions, scope helpers, manager baseline) | 05 |
| WS2 | Target schema (extend 5 models, add CRM models, migration-support models) | 01, 02 |
| WS3 | Shared CRM platform pieces (common module, audit, notifications, files, real-time) | 03, 07 |
| WS4 | Master data, clients, trainers | 03, 04 |
| WS5 | Leads, follow-ups, ownership | 03, 06 |
| WS6 | Requirements, sourcing, fulfilment | 03, 06 |
| WS7 | Deals | 03, 06 |
| WS8 | Dashboard, analytics, imports, exports, settings | 03, 04 |
| WS9 | Communications and integrations | 07 |
| WS10 | Frontend workspace completion | 04 |
| WS11 | Migration engine and rehearsals | 08 |
| WS12 | Testing and acceptance | 09 |

## 7. Dependencies and gates

WS1 → WS2 → (WS3, WS4) → WS5 → (WS6, WS7) → WS8 → WS10 → WS11 → WS12. WS9 can start after WS3. Gates:

| Gate | Passes when |
| --- | --- |
| G0 | You approve this plan; the Phase 0 work is committed locally (needs your approval) |
| G1 Phase 2 sign-off | A fresh read-only production copy is inspected (`11` §5) and the schema plan is confirmed against it |
| G2 per work package | Its tests in `09` pass locally, `git status` shows only that package's files, and it is committed locally |
| G3 rehearsal | Migration dry run and full run reconcile on a clean staging copy with zero unexplained differences |
| G4 acceptance | The four business approvers sign the acceptance scripts in `09` §6 |
| G5 cutover | Read-only window, final migration, reconciliation, 30-day read-only old CRM |

## 8. Explicitly out of scope

Changing approved business decisions; improving source behaviour before parity; production data access in this phase; automatic pushes, PRs or merges (every remote action needs a new explicit instruction); implementing voice notes (TQ-14) or location tracking (TQ-21) before those questions are answered.
