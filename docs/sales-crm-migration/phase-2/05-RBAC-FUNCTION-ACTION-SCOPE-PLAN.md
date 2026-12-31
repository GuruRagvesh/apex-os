# 05 — RBAC, Function, Action and Scope Plan

Builds on the Phase 0 foundation: `backend/src/modules/business/sales-crm/access/sales-crm-access.constants.ts` (vocabulary), `sales-crm-entitlement.ts` (`actionsFor`, `roleScope`, `effectiveScope`), `sales-crm-access.guard.ts` (`@RequireSalesCrmAccess`, `@RequireSalesCrmAction`), `backend/src/common/services/sales-access.service.ts` (scope → Prisma `where`). `SalesCrmActionOverride.action` is a string, so new actions need constants changes only, not schema changes.

## 1. Action catalogue (existing 22 + proposed 15 = 37)

| Action | Status | Used for |
| --- | --- | --- |
| crm.workspace.open | existing | workspace entry, dashboard, notifications |
| leads.view, leads.create, leads.update, leads.reassign, leads.bulk, leads.delete, leads.export, leads.contact.view, leads.activity.create | existing | leads |
| presales.work, sales.pipeline.update, meetings.manage, delivery.work | existing | stage work, meetings, fulfilment |
| requirements.manage, sourcing.work, followups.manage, deals.work, deals.amount.view, analytics.view, crm.settings.manage, crm.access.admin | existing | as named |
| **leads.sensitive.edit** | new | edit/delete activities and follow-ups, archive lead (source `lead.sensitive.edit`, SA-only) |
| **leads.owner.approve** | new | approve/reject ownership transfers |
| **leads.import** | new | lead CSV import |
| **requirements.budget.view** | new | requirement budget fields (source rule: Manager+, owner, lead owner) |
| **sourcing.trainer_budget.view** | new | trainer budget fields (Manager+, owner, sourcing lead) |
| **clients.view**, **clients.manage** | new | clients |
| **trainers.view**, **trainers.manage** | new | trainers |
| **database.view**, **database.manage**, **database.archive**, **database.import**, **database.export** | new | master data |
| **crm.audit.view** | new | audit reader |

Proposed admin-only additions to `ADMIN_ONLY_ACTIONS`: `database.export` and `leads.sensitive.edit`. In the source, export was Admin/SA and sensitive edit was SA only, and Apex already treats `leads.export` and `leads.delete` this way. **Needs your approval**, because it narrows who can edit and delete activities.

## 2. Function → action baseline (proposed update of `FUNCTION_ACTIONS`)

| Function | Existing actions | Add |
| --- | --- | --- |
| PRE_SALES | leads.view, leads.create, leads.update, leads.reassign, leads.activity.create, presales.work, requirements.manage | followups.manage, clients.view, database.view, leads.import |
| SALES | leads.view, leads.create, leads.update, leads.reassign, leads.activity.create, sales.pipeline.update, deals.work | followups.manage, requirements.manage, clients.view, clients.manage, database.view |
| SOURCING | sourcing.work, leads.activity.create | requirements.manage, trainers.view, trainers.manage, clients.view, database.view, sourcing.trainer_budget.view |
| CLIENT_MEETING | leads.view, meetings.manage, leads.activity.create, followups.manage | clients.view |
| FOLLOW_UP | leads.view, followups.manage, leads.activity.create | — |
| DEAL_CLOSING | leads.view, deals.work | deals.amount.view |
| DELIVERY_OPERATION | leads.view, delivery.work | requirements.manage, trainers.view, clients.view |
| LEADERSHIP | leads.view, analytics.view, leads.reassign, leads.bulk | deals.amount.view, requirements.budget.view, clients.view, trainers.view, database.view, crm.audit.view |
| SYSTEM_ADMINISTRATION | crm.settings.manage | crm.audit.view, database.manage, database.archive, database.import |

Evidence for each addition: the source endpoint guards in Phase 1 `02` §6 (e.g. `GET /trainers` needs `database.view`, which every source role had) and the frontend gates in `frontend/src/lib/access.ts:12-73`. Additions only restore source capability; none widens record scope.

## 3. Role-derived behaviour

| Rule | Plan |
| --- | --- |
| Admin, Super Admin | all actions and COMPANY scope (`actionsFor` line 158, `roleScope` line 136); unchanged |
| Manager | **manager baseline (new, TQ-22):** a MANAGER with CRM workspace access but no functions gets `leads.view`, `requirements.manage`, `leads.owner.approve`, `analytics.view`, `deals.amount.view`, `requirements.budget.view`, `sourcing.trainer_budget.view`. This reproduces the source manager's function bypass (`rbac/permissions.guard.ts:68-74`) without giving managers admin-only actions. Added via `ROLE_EXTRA_ACTIONS.MANAGER`, applied even when the function list is empty |
| Manager-only | `leads.bulk`, `leads.owner.approve` stay MANAGER/Admin only (`MANAGER_ONLY_ACTIONS`) |
| Team Lead | TEAM scope (`roleScope`); add `deals.amount.view` to reproduce the source rule that a TL sees deal money (`dashboard.service.ts:72-73`) |
| Intern | `INTERN_EXCLUDED_ACTIONS` + `leads.import`, `database.import`, `database.export`, `leads.owner.approve` |
| Explicit overrides | Phase 0 grant/deny/scope overrides (decision 12); admin-only actions can never be granted (`actionsFor` lines 166–170) |
| Special cases | Tejas Kadam: explicit DERIVED→GRANT profile with MANAGER-level functions and DEPARTMENT/COMPANY scope set by an admin (decision 16); Snehal P identity handled by the user map, no RBAC exception (decision 17) |

## 4. Scope rules (COMPANY / DEPARTMENT / TEAM / OWN)

| Record type | Field(s) the scope applies to | COMPANY | DEPARTMENT | TEAM | OWN |
| --- | --- | --- | --- | --- | --- |
| Lead | `ownerId`, `departmentId` (owner's department) | all | departmentId in scope departments, or own | owner in scope team (members + team lead) | owner = me, or active `SalesCrmLeadAccessGrant` for me |
| Lead children (activity, follow-up, note, deal) | inherited from lead | — | — | — | — |
| Requirement | `ownerId`, `createdById`, `sourcingLeadId`, lead.ownerId | all | any of those users in scope departments | any in scope team | any of those = me |
| Client / Trainer / master data | read: COMPANY for anyone with the view action (source behaviour); mutate: owner, or DEPARTMENT/TEAM scope over owner (source `assertCanMutate`, `database.service.ts:797-822`) | — | — | — | — |
| Ownership requests | requester, from/to owner, assigned approver; Admin all | | | | |
| Notifications | target user only | | | | |
| Audit | `crm.audit.view` + COMPANY (Admin), DEPARTMENT (Manager), TEAM (TL), OWN (others) — reproduces `audit.view.*` | | | | |

Implementation: extend `SalesAccessService` with `buildRequirementWhere`, `buildMasterMutationCheck`, `buildAuditWhere`, and complete the OWN branch with access grants (line 102). Out-of-scope reads return **404** (never reveal existence). Out-of-scope or missing-action writes return **403** with `SALES_CRM_*` codes (`SALES_CRM_ERROR`, constants line 116+).

## 5. Owner and creator rules (source behaviour kept)

1. Lead mutation: owner or Super Admin (`lead-access.service.ts:47-53`). **Decision 10 gives Admin full access**, so Admin is added. Managers in scope may not edit others' leads unless you approve otherwise (recorded in `11` §2).
2. Lead archive (soft delete): Admin/Super Admin only (`leads.delete`).
3. Activity and follow-up edit/delete: `leads.sensitive.edit` (Admin/SA).
4. Owner change: `leads.reassign`; the new owner must be active and inside the actor's scope (`leads.service.ts:1944-1960`).
5. Ownership request: current owner only; approval by department manager(s).
6. Requirement core edit: Manager+, requirement owner, lead owner (`pipeline-access.service.ts`).

## 6. Sensitive and financial field visibility

| Field group | Visible to | Otherwise |
| --- | --- | --- |
| Lead email, phone, alternate phone | Admin/SA, the owner, or a former owner (live access grant); `leads.contact.view` additionally reveals them on in-scope leads when explicitly granted. The source rule has no permission check, and no function baseline grants `leads.contact.view`, so requiring it would hide contact data from every owner (WP-09, D09-7) | `null` |
| Activity sensitive data (`containsSensitiveData`) | Admin/SA or owner | redacted |
| Deal value, revenue, pipeline value | `deals.amount.view`, or the deal's lead owner when they have `deals.work` (owner, 31 Dec 2026) | `null` (masked "******" in UI) |
| Requirement budgets | `requirements.budget.view` or owner/lead owner | `null` |
| Trainer budget, trainer rates | `sourcing.trainer_budget.view` or owner/sourcing lead | `null` |
| Legacy audit IP address / user agent | `crm.audit.view` with COMPANY scope | hidden |

## 7. Import and export permissions

Imports: `leads.import` (leads), `database.import` (master data). Exports: `leads.export` (admin-only, existing), `database.export` (proposed admin-only), analytics export = `analytics.view` (role gates as source, plus Admin per decision 10). Every import or export is logged and audited.

## 8. Menu-to-API alignment

| Page | Menu `anyOf` (crm-routes.ts) | Backend actions it calls |
| --- | --- | --- |
| Dashboard | [] (workspace access) | crm.workspace.open |
| Leads | leads.view | leads.* , followups.manage, requirements.manage, deals.work |
| Requirements & Sourcing | requirements.manage, sourcing.work, delivery.work | same |
| Pipeline / Clients | clients.view | clients.*, requirements.manage |
| Trainers | trainers.view | trainers.*, sourcing.work |
| Deals | deals.work | deals.work, deals.amount.view |
| Database | database.view | database.* |
| Analytics | analytics.view | analytics.view |
| Settings | crm.settings.manage, crm.audit.view | crm.settings.manage, crm.audit.view |

This replaces the current Database menu rule (`leads.view` or `sourcing.work`) with `database.view`, which fixes the source Deals mismatch (TQ-13) by design.

## 9. Negative authorization tests (required for every backend action)

For each of the 37 actions: (a) 403 when the entitlement lacks the action; (b) 403 when workspace access is NOT_GRANTED, SCHEDULED, EXPIRED, EXPLICIT_DENY or ACCOUNT_INACTIVE; (c) 404 for a record outside scope (reads) and 403 for writes; (d) admin-only actions refused for a non-admin even with an ALLOW override; (e) INTERN exclusions; (f) redacted fields are null in responses for an unprivileged actor. They are extended from `sales-crm-access-guard.spec.ts`, `sales-crm-entitlement.spec.ts` and `sales-crm-authorization.service.spec.ts`, with one new spec per module (`09` §2).
