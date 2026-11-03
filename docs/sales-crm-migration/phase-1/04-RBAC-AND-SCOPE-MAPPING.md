# 04 — RBAC, Functions, Actions and Scope Mapping

This document maps source identity, roles, permissions, functions and record visibility onto the Apex model already decided (decisions 2–19) and implemented locally in Phase 0 (`backend/src/modules/business/sales-crm/access/`). It does not reopen those decisions.

## 1. Identity contract (confirmed)

| Rule | Treatment |
| --- | --- |
| CRM passwords (`User.passwordHash`) | **Not imported.** |
| CRM sessions (`Session`, 62 rows on 2026-09-11) | **Not imported.** |
| Password-reset tokens (`PasswordResetToken`) | **Not imported.** |
| Canonical identity | Apex `User`. CRM users log in only through Apex. |
| Historical source IDs | Kept: `SalesCrmLegacyUserMap.legacyUserId` (source UUID) + `legacyEmail` + `legacyFullName`, and every migrated row keeps `legacyId`. |
| Matching | 1) exact email (source email is `citext`, compare lower-case); 2) approved manual mapping list; many legacy users may map to one Apex user (decision 6). |
| Unmatched users | `SalesCrmMigrationException(type = UNMATCHED_USER)`; their records migrate with the legacy owner evidence and **no** Apex owner (decision 19). |
| Inactive owners | Inactive/archived/blocked/exited Apex users keep historical ownership but get no CRM access (decision 18; Phase 0 `ACCOUNT_INACTIVE` status). |
| Automatic reassignment | **Never.** |
| Known correction | Snehal P → `snehal.p@technoedgels.com` is the canonical Apex identity; legacy references map to it (decision 17). |
| Department name | Source seed department `SALES_DELIVERY` is named **"Sales Delivery"** (`backend/prisma/seed.ts:42`, also used by `scripts/provision-users.ts`). Target Apex department is **"Sales & Delivery"**. The department map must apply this correction explicitly. |

## 2. Department, team, role and function mapping

| Source | Target | Rule |
| --- | --- | --- |
| Department `PLATFORM` "Platform" | Apex department chosen by admin, else exception | no automatic guess |
| Department `LEADERSHIP` "Leadership" | Apex department chosen by admin | Tejas Kadam stays in Company / Operations with explicit CRM grant (decision 16) |
| Department `SALES_DELIVERY` "Sales Delivery" | Apex "Sales & Delivery" | name correction |
| Department `CORPORATE_TRAINING` "Corporate Training" | Apex "Corporate Training" | exact |
| Team (0 rows on 2026-09-11) | Apex `Team` by department + name | unmapped team → exception |
| Role SUPER_ADMIN (rank 100) | SUPER_ADMIN | Apex role wins if different |
| Role ADMIN (90) | ADMIN | |
| Role MANAGER (70) | MANAGER | |
| Role TL (50) | TEAM_LEAD | |
| Role EMPLOYEE (10) | EMPLOYEE (or INTERN if Apex says so) | |
| Function SYSTEM_ADMIN "System Administration" | SYSTEM_ADMINISTRATION | code rename |
| Function DELIVERY_OPERATION "Delivery Operation" | DELIVERY_OPERATION, label "Delivery Operations" (decision 15) | label only |
| Other 7 functions | same code | |

Every mapped user's Apex role is compared with the CRM role; a difference is reported because it changes record scope (e.g. CRM MANAGER who is Apex EMPLOYEE drops from DEPARTMENT to OWN).

## 3. Source permission matrix (seed)

Source keys (33, `backend/prisma/seed.ts:47-104`). Role grants (`seed.ts:110-190`):

| Permission | SA | ADMIN | MANAGER | TL | EMPLOYEE |
| --- | --- | --- | --- | --- | --- |
| lead.basic.view | ✓ | ✓ | ✓ | ✓ | ✓ |
| lead.contact.view | ✓ | ✓ | | | |
| lead.create / lead.edit / lead.activity.create / lead.activity.view / lead.followup.manage / lead.owner.request / lead.requirement.create / lead.requirement.manage | ✓ | ✓ | ✓ | ✓ | ✓ |
| lead.sensitive.edit | ✓ | | | | |
| lead.action.call / lead.action.email | ✓ | | | | |
| lead.owner.change | ✓ | | | | |
| lead.owner.approve | ✓ | | ✓ | | |
| lead.owner.pipeline.view | ✓ | ✓ | ✓ | ✓ | |
| user.view | ✓ | ✓ | ✓ | ✓ | ✓ |
| user.manage / user.password.reset | ✓ | ✓ | | | |
| permission.view | ✓ | ✓ | | | |
| permission.manage | ✓ | | | | |
| audit.view.all | ✓ | ✓ | | | |
| audit.view.department | ✓ | | ✓ | | |
| audit.view.team | ✓ | | | ✓ | |
| audit.view.own | ✓ | | ✓ | ✓ | ✓ |
| database.view | ✓ | ✓ | ✓ | ✓ | ✓ |
| database.create / database.edit | ✓ | ✓ | ✓ | | |
| database.archive / database.import / database.export | ✓ | ✓ | | | |
| settings.manage | ✓ | | | | |
| settings.business.manage | ✓ | ✓ | | | |

Important: the seed gives **ADMIN** no `lead.sensitive.edit`, `lead.owner.change`, `lead.owner.approve` or `permission.manage`. Approved decision 10 says Admin gets full CRM access; Phase 0 already grants ADMIN every action (`sales-crm-entitlement.ts:158`). This is an intended difference, recorded so parity tests do not flag it. The seed is also re-applied idempotently and **deletes** role-permission rows not in the list (`seed.ts:259`), so production may have been edited and then reset; production `role_permissions` (99 rows) must be compared to the seed (TQ-05).

## 4. Permission → Apex CRM action

Phase 0 action vocabulary: `access/sales-crm-access.constants.ts:36-59` (22 actions). Proposed additions are marked **new**; Phase 2 adds them to `SALES_CRM_ACTIONS` and `FUNCTION_ACTIONS`.

| Source permission | Apex action | Note |
| --- | --- | --- |
| lead.basic.view | leads.view | |
| lead.contact.view | leads.contact.view | redaction parity, see §5 |
| lead.create | leads.create | |
| lead.edit | leads.update | plus owner-only mutation rule |
| lead.sensitive.edit | **new** `leads.sensitive.edit` | delete lead, edit/delete activity, edit/delete follow-up (source: SA only via `assertCanMutateLead`) |
| lead.action.call / lead.action.email | leads.activity.create | communication actions are activity-creating |
| lead.activity.create / lead.activity.view | leads.activity.create / leads.view | |
| lead.followup.manage | followups.manage | |
| lead.owner.change | leads.reassign | |
| lead.owner.request | leads.reassign (request form) | |
| lead.owner.approve | **new** `leads.owner.approve` | department-manager approval |
| lead.owner.pipeline.view | leads.view | |
| lead.requirement.create / manage | requirements.manage | |
| (requirement sourcing actions) | sourcing.work | |
| (fulfilment status) | delivery.work | |
| (deal create/update) | deals.work; money visibility deals.amount.view | |
| user.view / user.manage / user.password.reset / permission.* | crm.access.admin (Apex access admin) | password reset is not a CRM function in Apex |
| audit.view.* | **new** `crm.audit.view` with scope | |
| database.view / create / edit / archive / import / export | **new** `database.view`, `database.manage`, `database.archive`, `database.import`; export = leads.export (admin-only) or **new** `database.export` | |
| settings.manage / settings.business.manage | crm.settings.manage | |
| (analytics, role-gated in service) | analytics.view | |

## 5. Record visibility → CRM scope

| Source rule | Evidence | Apex scope behaviour | Gap |
| --- | --- | --- | --- |
| Lead list and detail are **company-wide** for anyone with `lead.basic.view` + a lead function; `query.scope=personal` or `overdueOnly` narrows to own | `leads.service.ts:197-281`, `requireLead` ignores actor (`leads.service.ts:1931-1942`) | Apex applies entitlement scope (COMPANY/DEPARTMENT/TEAM/OWN) to list (`sales-access.service.ts:88-105`) | **Behaviour change**: OWN/TEAM users will see fewer leads than in the source. Approved decision 9 defines scopes, so Apex scope wins; record it as an intended difference and test both (TQ-02) |
| Privacy is field redaction: email/phone visible only to SA, ADMIN, owner, former owner | `lead-access.service.ts:28-38` | `leads.contact.view` + owner/former-owner check | Apex must add former-owner grants (`LeadAccessGrant`) |
| Activity sensitive data visible to SA or owner only | `lead-access.service.ts:40-45` | same rule under `leads.sensitive.edit`/owner | add |
| Lead mutation only by owner or SA | `lead-access.service.ts:47-53` | Apex mutates anything in scope | **gap** — decide whether Admin/Manager in scope may edit (decision 10 says Admin full access) |
| Lead delete: SA only, soft delete | `lead-access.service.ts:55-59`, `leads.service.ts:1884-1890` | Apex `leads.delete` admin-only, **hard delete** | rewrite to soft delete |
| Dashboard/analytics scope: SA/Admin all; Manager = owner's department; TL = owner's team; others own | `lead-scope.service.ts:7-25` | entitlement scope | same intent; Apex MANAGER may have several managed departments |
| Requirement list scope: owner, creator or sourcing lead; Manager+ all | `requirements.service.ts:58+` with `PipelineAccessService.isManager` (`pipeline-access.service.ts:20-22`) | **new** requirement scope | Manager+ sees **all departments**; detail check uses owner/lead owner/sourcing lead — inconsistent with list (TQ-04) |
| Requirement budgets: Manager+, owner, lead owner; trainer budget: Manager+, owner, sourcing lead | `pipeline-access.service.ts:59-78` | field redaction | add |
| Master data read: anyone with `database.view` (company-wide). Mutation: SA/Admin, or owner, or Manager of owner's department, or TL of owner's team | `database.service.ts:797-822` | COMPANY read; scoped mutate | add |
| Money visibility on dashboard: `roleRank >= 70`, TL, or owner | `dashboard.service.ts:72-73` | `deals.amount.view` (Phase 0 grants MANAGER via `ROLE_EXTRA_ACTIONS`) | TL loses money visibility in Apex unless granted — flag for parity |
| Notifications: own only | `notifications.service.ts:10-80` | self | none |
| Function gate bypass: SA, ADMIN, MANAGER skip function checks | `permissions.guard.ts:68-74` | Apex grants ADMIN/SA all actions; **MANAGER gets actions only from functions** (`sales-crm-entitlement.ts:157-161`) | a CRM manager with no functions loses access — Phase 2 must assign functions to managers during migration or add a manager baseline |

## 6. Endpoint authorization requirement (target)

Every Apex CRM controller must use `@RequireSalesCrmAccess()` at class level plus `@RequireSalesCrmAction(...)` per route (pattern in `leads.controller.ts:12-80`), and every service query must go through the scope builder. The action for each source endpoint is in `02-BACKEND-API-INVENTORY.md` §6 and column 16 of the CSV. Routes that were JWT-only in the source (analytics, audit, notifications, events, organization reads) get an explicit action.

### Target page contract

| Target route | Allowed CRM functions (menu) | Required API actions | Permitted scopes | Source screen | Backend dependency | Model dependency | Reusable components | Missing components | Acceptance scenarios |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `/sales-crm/dashboard` | all CRM users | crm.workspace.open (+ deals.amount.view for money) | entitlement scope | F03 | dashboard summary/action-board/owner-performance/needs-attention APIs | Lead, FollowUp, Requirement, Deal, legacy audit | `platforms/business/sales-crm/dashboard/*` widgets | API client, real data adapter | OWN user sees only own counts; Manager sees department; money hidden without deals.amount.view |
| `/sales-crm/leads` | PRE_SALES, SALES, LEADERSHIP, FOLLOW_UP, DEAL_CLOSING, CLIENT_MEETING, DELIVERY_OPERATION | leads.view, leads.create, leads.update, leads.reassign, leads.activity.create, followups.manage, leads.delete (admin) | all four | F04 | full lead API set (02 Leads, Lead activity, Follow-ups, Ownership, Imports) | Lead + children | leads package (15 components) | stage-change forms wired to backend, ownership request UI, notes, column preference API, lead import | stage change to Cold without follow-up date → 400; non-owner edit → 403; former owner sees contact fields |
| `/sales-crm/requirements-sourcing` (+ `/[id]`) | PRE_SALES, SALES, SOURCING, LEADERSHIP, DELIVERY_OPERATION | requirements.manage, sourcing.work, delivery.work | requirement rules | F05, F06, F10, F11 | requirements/sourcing/fulfilment APIs | Requirement + sourcing models | none | everything (port `RequirementPipelineTable`, `RequirementDetail`, `TrainerSelectionModal`, `PoUploadModal`, `RequirementFormModal`, `RequirementTrainerMatches`) | transfer blocked without approved trainer + CLIENT_PO + TRAINER_PO; execution status blocked without transfer readiness |
| `/sales-crm/clients` (+ `/[id]`) — **new route** | PRE_SALES, SALES, SOURCING, LEADERSHIP | database.view / database.manage (or new clients.*) | COMPANY read, scoped mutate | F07–F09 | clients API | Client + children | none | list + detail screens | duplicate client flagged, not merged |
| `/sales-crm/trainers` (+ `/[id]`) — **new route** | SOURCING, DELIVERY_OPERATION, LEADERSHIP | sourcing.work / database.* | COMPANY read, scoped mutate | F12, F13 | trainers API | Trainer + children | none | list + detail screens | document link registered; trainer assigned to requirement |
| `/sales-crm/deals` | SALES, DEAL_CLOSING, LEADERSHIP | deals.work, deals.amount.view | lead scope | F14 | deals list API (not "all leads") | Deal | none | deals table | SOURCING-only user has no Deals menu and gets 403 from API |
| `/sales-crm/database` | PRE_SALES, SALES, SOURCING, LEADERSHIP | database.* | COMPANY read | F15 | master data APIs + import batch | master models + import batch | database package | API adapter, server-side import | import of 5,001 rows rejected; batch row written |
| `/sales-crm/analytics` | LEADERSHIP (+ SA/Admin/Manager by role) | analytics.view | COMPANY / DEPARTMENT | F16 | analytics APIs | read-only | `AnalyticsWorkspace` must be ported (Apex has the wrong screens) | production analytics workspace | numbers equal source for same staging copy and period |
| `/sales-crm/settings` | SYSTEM_ADMINISTRATION | crm.settings.manage, crm.access.admin | COMPANY | F17 | settings APIs; Apex access admin | SalesCrmConfiguration | settings package | backend wiring for config/company profile/audit/integration status | config change creates new version + audit |

Every page must render: loading (skeleton), empty ("No … yet" with create action if permitted), error (API message + retry), forbidden (`SALES_CRM_FUNCTION_REQUIRED` etc. from `SALES_CRM_ERROR`, `sales-crm-access.constants.ts:116+`), and be usable at 375 px width (stacked filters, horizontally scrollable tables, sidebar collapsed to icons).

## 7. Explicit exceptions

1. Admin and Super Admin: all CRM actions regardless of department (decision 10; `sales-crm-entitlement.ts:158`).
2. Admin-only actions (`leads.delete`, `leads.export`, `crm.access.admin`) never reach non-admins even with an override (`sales-crm-entitlement.ts:166-170`).
3. `leads.bulk` is MANAGER-only among non-admins (`MANAGER_ONLY_ACTIONS`).
4. INTERN loses `leads.reassign`, `leads.bulk`, `analytics.view`.
5. Sales & Delivery and Corporate Training get workspace access by department default (decision 11; `sales-crm-department-access.service.ts`).
6. Explicit grant/deny overrides department default, except protected administrator rules (decision 12).
7. Tejas Kadam: explicit managerial CRM access and scope while staying in Company / Operations (decision 16).
