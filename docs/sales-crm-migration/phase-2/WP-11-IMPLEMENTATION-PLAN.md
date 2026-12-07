# WP-11 — Follow-ups and ownership: implementation plan

Status: **APPROVED 2026-11-04 (decisions in section 26). NOT released: starts only after WP-09 is delivered and you say so.**
Date: 2026-11-04. Baseline: `3d3808dc feat(sales-crm): master data` (tree clean).
Depends on: **WP-09** (leads backend). Lead-facing UI integration additionally depends on **WP-10**.
Companion documents: `WP-09-IMPLEMENTATION-PLAN.md`, `WP-12-IMPLEMENTATION-PLAN.md`, `WP-09-11-12-COORDINATED-PLAN.md`.

Path shorthand: `SC/` = `backend/src/modules/business/sales-crm/`; `SRC/` = `Pre_Sales_CRM/backend/src/`; `SRCFE/` = `Pre_Sales_CRM/frontend/src/`; `FE/` = `platforms/business/sales-crm/`. Decision IDs `D11-n` are in section 22.

---

## 1. Purpose and business result

Give Apex the standalone CRM's follow-up and lead-ownership workflows:

- follow-ups on a lead can be listed, created, rescheduled, completed, corrected and removed, with the lead's `nextFollowUpAt` always correct and overdue defined as in the source;
- lead ownership can change in two ways: a direct change by an authorised user (already present in Apex, extended in WP-09) and the **approval workflow**: the owner requests a transfer, the affected department manager(s) approve or reject, and an approved transfer changes the owner, records history and gives the former owner read access.

Business result: sales users keep a reliable follow-up diary, and ownership moves are controlled, auditable and race-safe. WP-11 itself is **backend first**; the screens appear only when WP-10 has wired the Leads UI (section 6).

## 2. Verified dependencies

| Dependency | State | Used for |
| --- | --- | --- |
| WP-05 Schema C | committed | `FollowUp` (`dueAt`, `nextAction`, `completedAt`, `creationRequestId`, `assignedDepartmentId/TeamId`), `SalesCrmOwnershipTransferRequest`, `SalesCrmOwnershipTransferApproval`, `SalesCrmLeadOwnershipHistory`, `SalesCrmLeadAccessGrant` |
| WP-07 common services | committed | audit, events, idempotency, notifications, realtime |
| WP-09 | **not started** | lead scope with live grants, soft-delete filter, `FollowupLifecycleService`, follow-up helpers, ownership recorder (D09-4, D09-9) |
| WP-10 | not started | mounting follow-up and ownership UI on the Leads screen |
| WP-13 (clients/trainers) | not started | **not** a WP-11 dependency. Client follow-ups (`POST /clients/:id/followups`) belong to WP-13. |
| WP-12 | blocked | **not** a dependency of WP-11; WP-11 does not touch requirements |

Chain preserved: `WP-09 → WP-11`.

## 3. Current Apex state

| Area | Today |
| --- | --- |
| Follow-up API | one route: `POST /sales-crm/leads/:id/followups` (`followups.manage`), body `followupDate` (required string) and optional time/type/note. No list, edit, complete or delete route. |
| Follow-up data | `FollowUp` has both the legacy strings (`followupDate`, `followupTime`) and the WP-05 fields (`dueAt`, `nextAction`, `completedAt`, `creationRequestId`, status CHECK Pending/Completed). Nothing writes `dueAt` yet. |
| Ownership API | `PATCH /sales-crm/leads/:id/owner` (`leads.reassign`; admin, in-scope manager, or owner) and `PATCH /sales-crm/leads/bulk`. No approval workflow, no history, no grant (WP-09 adds history and grant writes). |
| Ownership data | WP-05 tables exist and are empty. **No database rule limits a lead to one PENDING request** (only an index on `(leadId, status)`). |
| Scope helpers | `ownershipRequestScopeWhere(userId, isAdmin)` exists in `common/services/sales-access.service.ts`: requester, from/to owner, assigned approver, Admin all. Not used by any route yet. |
| Events catalogue | has `lead.transferred`, `followup.created`, `followup.completed`; lacks owner-transfer codes and follow-up update/delete codes. |
| Frontend | Dark Leads screen. `FE/leads/frontend/components/FollowupTab.tsx` (254 lines) calls only `salesCrmLeadsApi.addFollowup` with date/time strings and a local fallback when the flag is off. `LeadInfoPanel.tsx` calls `reassignOwner`. There is **no** ownership request/approval UI and no `OwnershipPipeline` component. |
| Tests | backend only; no frontend test runner. |

## 4. Source CRM state

| File | Lines | Relevant behaviour |
| --- | --- | --- |
| `SRC/leads/followup-lifecycle.service.ts` | 165 | shared transaction: guarded completion (`updateMany ... status = 'Pending'`), creation (future `dueAt` required), activity, `followup.created` event, `nextFollowUpAt` recalculation |
| `SRC/leads/followup-logic.ts` | 22 | pending and `dueAt <= now − 5 min` = overdue |
| `SRC/leads/followup-recalculate.ts` | 27 | `nextFollowUpAt` = earliest Pending `dueAt` or null |
| `SRC/leads/followups.controller.ts` | 21 | `PATCH /followups/:id` (`lead.followup.manage`) → `updateFollowup` |
| `SRC/leads/leads.service.ts` 1250–1526 | — | `addFollowup`, `followups`, `updateFollowup` (1317), `completeFollowup` (1397), `deleteFollowup` (1492) |
| `SRC/leads/dto/{create-followup,update-followup,complete-followup}.dto.ts` | 22, 26, 13 | `type`, `nextAction`, `note`, `dueAt`; `status` Pending/Completed; `completionNote` |
| `SRC/leads/ownership-transfer.service.ts` | 312 | `create` (23), `list` (123), `approve`/`reject` (138/142) over `decide` (146), `complete` (227) |
| `SRC/leads/ownership-transfer.controller.ts` | 55 | `POST leads/:id/owner-request`, `GET ownership-requests`, `POST ownership-requests/:id/approve|reject` |
| `SRC/leads/leads.service.ts` `changeOwner` | 862–937 | **Super Admin only**: "Ownership changes require the approval workflow" |
| Tests | `ownership-transfer.service.spec` 119, `followup-logic.spec` 29, `stage-followup.spec` 334 (shared with WP-09), frontend `FollowupTab.test` 127, `LeadInfoPanel.test` 190 | |
| Frontend | `SRCFE/app/(protected)/leads/components/OwnershipPipeline.tsx` (175), `FollowupTab.tsx` (336), `LeadInfoPanel.tsx` (771), API functions in `SRCFE/lib/leads-api.ts` (owner-request at line 386, list at 411, decide at 415) | |

Source behaviours found that matter:

1. **Follow-up statuses are only Pending and Completed.** There is no "Cancelled" follow-up and the WP-05 CHECK allows only those two values; follow-up "cancellation" cannot be built without a schema change. The only removal is the Super-Admin delete.
2. **Rescheduling** is `updateFollowup` with a new `dueAt` (must be in the future while Pending). Edit/delete are `lead.sensitive.edit` (Super Admin in the source; Admin and Super Admin in Apex, C-6).
3. **Ownership cancellation does not exist.** The enum value `CANCELLED` is unused and doc 06 says it is not reproduced.
4. **No stale-decision check.** `decide` loads the request, checks it is PENDING and that the caller is an assigned approver, then updates. `complete` sets the new owner without checking that the lead's current owner is still `fromOwnerId`, that the proposed owner is still active, or that the lead is not archived.
5. **Race in the source.** Two approvers decide at the same moment in separate transactions. Each updates its own approval row, then counts approvals that are not APPROVED. Under read-committed isolation each can still see the other as PENDING, so **neither completes the request** and it stays PENDING forever.
6. **Duplicate-request race.** "No other PENDING request for this lead" is a read followed by an insert.
7. Approver selection: the first active MANAGER of each affected department ordered by `createdAt` (doc 11 C-7 calls this nondeterministic; it is deterministic unless two managers share a timestamp). Only the department matters, so a manager who has no Sales CRM access in Apex could be chosen.
8. `list` returns all requests for admins, the manager's own approvals for managers, and the requester's own for everyone else.

## 5. Exact reuse map

| # | Source path | Apex target path | Category | Adapter | Auth | RBAC | Data | API client | Style | Tests | Known risk |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `SRC/leads/followup-lifecycle.service.ts` | `SC/followups/followup-lifecycle.service.ts` | PORT_WITH_ADAPTERS | **lands in WP-09 (D09-4)**; WP-11 adds `UPDATE`/`COMPLETION` sources | none | none | `FollowUp`, `LeadActivity` | none | n/a | `sales-crm-wp09-followup-lifecycle.spec` (WP-09) + new | shared |
| 2 | `SRC/leads/followup-logic.ts`, `followup-recalculate.ts`, `stage-followup-mapping.ts` | `SC/followups/*` | REUSE_AS_IS / PORT_WITH_ADAPTERS | in WP-09 | none | none | none | none | n/a | WP-09 specs | none |
| 3 | `SRC/leads/leads.service.ts` `addFollowup`, `followups` | `SC/followups/followups.service.ts` | PORT_WITH_ADAPTERS | keep legacy string body accepted and dual-write | none | `followups.manage` (create), `leads.view` (list) | `FollowUp` | `addFollowup` extended, new `getFollowups` | n/a | port | legacy body compatibility (R-11-1) |
| 4 | `SRC/leads/leads.service.ts` `updateFollowup`, `deleteFollowup` | same | PORT_WITH_ADAPTERS | status/`dueAt` rules | none | `leads.sensitive.edit` (admin-only) | `FollowUp` | new | n/a | port | creator-or-Super-Admin message mismatch (below) |
| 5 | `SRC/leads/leads.service.ts` `completeFollowup` | same | PORT_WITH_ADAPTERS | guarded `updateMany` | none | `followups.manage` | `FollowUp`, `LeadActivity` | new | n/a | port + concurrency | none |
| 6 | `SRC/leads/followups.controller.ts` | `SC/followups/followups.controller.ts` | PORT_WITH_ADAPTERS | `PATCH /followups/:id` | existing JWT | `leads.sensitive.edit` | none | new | n/a | controller metadata spec | id format cuid |
| 7 | `SRC/leads/dto/{create,update,complete}-followup.dto.ts` | `SC/followups/dto/*` | PORT_WITH_ADAPTERS | cuid ids; accept legacy `followupDate`/`followupTime` as alternative to `dueAt` | none | none | none | none | n/a | DTO spec | whitelist vs legacy body |
| 8 | `SRC/leads/ownership-transfer.service.ts` | `SC/ownership/ownership-transfer.service.ts` | PORT_WITH_ADAPTERS | Apex models; events via `SalesCrmEventsService`; **row lock + stale checks** (D11-2); approver eligibility via entitlement | none | `leads.reassign` (request), `leads.owner.approve` (decide), `leads.view` (list) | `SalesCrmOwnershipTransferRequest`, `…Approval`, `…LeadOwnershipHistory`, `…LeadAccessGrant`, `Lead`, `LeadActivity` | new | n/a | port `ownership-transfer.service.spec` (119) + new race/stale tests | approver eligibility (R-11-3) |
| 9 | `SRC/leads/ownership-transfer.controller.ts` | `SC/ownership/ownership-transfer.controller.ts` | PORT_WITH_ADAPTERS | routes renamed to doc 03 | existing JWT | per route | none | new | n/a | controller metadata spec | route naming |
| 10 | `SRC/leads/dto/{create-ownership-request,ownership-decision}.dto.ts` | `SC/ownership/dto/*` | PORT_WITH_ADAPTERS | `@IsUUID` → `@IsCrmId` | none | none | none | none | n/a | DTO spec | cuid |
| 11 | `SRC/leads/lead-access.service.ts` former-owner rule | WP-09 policy | EXTEND_EXISTING_APEX | — | none | none | grant upsert | none | n/a | WP-09 | shared |
| 12 | `SRC/leads/leads.service.ts` `changeOwner` | existing `PATCH /leads/:id/owner` | EXTEND_EXISTING_APEX | keep Apex rule; history + grant written by WP-09 recorder | none | `leads.reassign` unchanged | history, grant | none | n/a | WP-09 | source is Super-Admin-only; Apex is broader (D11-3) |
| 13 | `SRC/orchestration/lifecycle-event.service.ts` / `orchestration.service.ts` `record` | `SalesCrmEventsService` (WP-07) | REUSE_AS_IS | already ported | none | none | none | none | n/a | WP-07 spec | catalogue growth |
| 14 | `SRCFE/…/leads/components/OwnershipPipeline.tsx` | `FE/leads/frontend/components/OwnershipPipeline.tsx` | PORT_WITH_ADAPTERS | Apex API client; Apex tokens; entitlement-driven buttons | Apex session client | button visibility from entitlement actions, backend enforces | none | new `sales-crm-ownership-api.ts` | shared design tokens, tablet/mobile table scroll | none automated (no runner) | **dormant until WP-10** |
| 15 | `SRCFE/…/leads/components/FollowupTab.tsx` | `FE/leads/frontend/components/FollowupTab.tsx` (existing 254-line Apex copy) | EXTEND_EXISTING_APEX | add list/complete/reschedule against new routes | existing | `followups.manage` gating | none | new `sales-crm-followups-api.ts` | existing CSS module | none automated | **edit belongs to WP-10/WP-11b (mounted file)** |
| 16 | `SRCFE/…/leads/components/LeadInfoPanel.tsx` owner-request dialog | `FE/leads/frontend/components/LeadInfoPanel.tsx` (existing 638 lines) | EXTEND_EXISTING_APEX | request-transfer dialog beside the existing owner select | existing | `leads.reassign` | none | new | existing | none automated | **mounted file; after WP-10** |
| 17 | `SRCFE/lib/leads-api.ts` lines 386–440 | `FE/shared/frontend/api/sales-crm-ownership-api.ts`, `sales-crm-followups-api.ts` (new files) | PORT_WITH_ADAPTERS | `/api/v1/...` → `/sales-crm/...`; shared Apex client | Apex token via `@apex/shared-auth` | none | none | new | n/a | type check | none |
| 18 | `SRC/leads/ownership-transfer.service.spec.ts` | `backend/test/unit/sales-crm-wp11-ownership.spec.ts` | PORT_WITH_ADAPTERS | mock → Apex model names | — | — | — | — | — | 119 lines | none |
| 19 | `SRCFE/…/__tests__/FollowupTab.test.tsx`, `LeadInfoPanel.test.tsx` | not ported | WRAP_LEGACY_LOGIC (kept as reference) | cannot run without a frontend runner | — | — | — | — | — | needs decision D-2 | untested UI |

## 6. Frontend changes — separated as requested

### A. Backend work that depends only on WP-09

Everything in section 7. It does not need any UI, WP-10, WP-12 or WP-13.

### B. Frontend components that can be ported without becoming navigable

Only **new, unreferenced** files, so the dark Leads screen and every mounted component are untouched:

| File | Purpose |
| --- | --- |
| `FE/leads/frontend/components/OwnershipPipeline.tsx` | list of ownership requests with approve/reject (port of the 175-line source component) |
| `FE/leads/frontend/components/OwnershipRequestDialog.tsx` | request-transfer dialog |
| `FE/leads/frontend/components/OwnershipDecisionDialog.tsx` | approve/reject with comment |
| `FE/leads/frontend/components/FollowupEditDialog.tsx`, `FollowupCompleteDialog.tsx` | reschedule/edit and complete with note |
| `FE/shared/frontend/api/sales-crm-ownership-api.ts`, `sales-crm-followups-api.ts` | typed clients |

They are not exported from `FE/leads/frontend/index.ts`, not imported by any screen, and not reachable from any route or menu. Verification possible without WP-10: typecheck and production build only. **They cannot be exercised in a browser or by an automated test until they are mounted** (there is no frontend runner). For that reason D11-1 recommends doing B after WP-10 instead of before.

### C. UI integration that depends on WP-10

Edits to files that WP-10 is rewiring (it removes the mock branch and the flag from them):

- `FE/leads/frontend/screens/SalesCrmLeads.tsx` — mount `OwnershipPipeline` where the source mounts it (the Leads page, below the list);
- `FE/leads/frontend/components/FollowupTab.tsx` — list, complete, reschedule using the new routes (today it only creates);
- `FE/leads/frontend/components/LeadInfoPanel.tsx` — owner-request dialog next to the owner field; remove direct reassign for owners who must use the workflow (rule from D11-3);
- `FE/leads/frontend/components/LeadTabs.tsx` — pass new callbacks.

No duplicate Leads page is created; WP-11 never adds a route.

### D. Work that must wait

| Item | Waits for |
| --- | --- |
| Client follow-ups (`POST /clients/:id/followups`) | WP-13 |
| Notification bell, realtime refresh of the ownership list | WP-20 |
| Dashboard overdue counts | WP-16 |
| Review-queue item for approvers (`reviewQueueItemId`) | decision D11-5 |
| Follow-up cancellation status | a schema change (not approved; recommended not to build) |
| Ownership request cancellation | decision D11-2 |
| Daily reminder job | a separate approval (new behaviour) |
| Browser journey tests | WP-10 plus a decision on test tooling (D-2) |

### Is WP-11's UI dormant until WP-10 exists?

Yes. Finding: WP-10 removes the mock branch from `SalesCrmLeads.tsx`, `LeadInfoPanel.tsx`, `FollowupTab.tsx` and `LeadTabs.tsx`. WP-11 must not edit those files first, because that would create merge conflicts and could resurrect a half-wired flag path. WP-11's backend can be fully built, tested and committed before WP-10. What must not be implemented prematurely: any edit to the four mounted files, any new route or menu, any change to the feature flag, any dialog wired to the old `reassignOwner` client call.

### States the ported UI must cover (when mounted)

| State | Behaviour |
| --- | --- |
| Loading | skeleton rows |
| Empty | "No ownership requests" / "No follow-ups scheduled" |
| Success | toast and list refresh |
| Rejected | decision shown with approver name and comment |
| Stale | server answers "no longer pending" (400) or ownership changed (409): show a notice and reload the list |
| Forbidden | 403 with `SALES_CRM_*` code → ForbiddenPanel; buttons already hidden when the entitlement lacks the action (backend remains the authority) |
| Error | ErrorPanel with retry |
| Account switch | all request lists and drafts are keyed by user id and cleared when the session user changes (follow the existing Apex session/query-cache isolation; verify in WP-10) |
| Mid-session revocation | the next request returns 403 `SALES_CRM_ACCESS_*`; the dialog closes and the shell shows the existing no-access state |

## 7. Backend changes

All under `SC/`:

1. `followups/followups.service.ts`, `followups.controller.ts`, `dto/*` (6 routes).
2. `followups/followup-lifecycle.service.ts`: extended with `UPDATE` and `COMPLETION` handling (built in WP-09).
3. `ownership/ownership-transfer.service.ts`, `ownership-transfer.controller.ts`, `dto/*` (4 routes), `ownership-approver.resolver.ts` (eligible approver per department).
4. `common/sales-crm-lifecycle-events.ts`: add `lead.owner_changed`, `lead.owner_transfer_requested`, `lead.owner_transfer_partially_approved`, `lead.owner_transfer_rejected`, `followup.updated`, `followup.deleted` (audit-only unless D09-10 approves notifying). Added once, shared with WP-09/WP-12.
5. `sales-crm.module.ts`: register providers and controllers.
6. `common/services/sales-access.service.ts`: use `ownershipRequestScopeWhere` for the list.

## 8. Database/model usage

No schema change. Models: `FollowUp`, `LeadActivity`, `Lead` (`nextFollowUpAt`, `ownerId`, `departmentId`, `lastActivityDate`), `SalesCrmOwnershipTransferRequest`, `SalesCrmOwnershipTransferApproval`, `SalesCrmLeadOwnershipHistory`, `SalesCrmLeadAccessGrant`, `User` (approver lookup), `SalesCrmNotification`/Apex `Notification` (events), `ActivityLog` (audit).

Gap check: the missing "one pending request per lead" database rule is **not** treated as a blocking gap. A row lock on the lead inside the transaction gives the same guarantee (section 15). An optional partial unique index would be a separate, separately-approved schema change; I recommend not doing it.

## 9. API endpoint matrix

Prefix `/api/sales-crm`.

| # | Method | Route | Source endpoint | Action | Scope | Status |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | GET | `/leads/:id/followups` | E044 | `leads.view` | lead scope (404 if hidden) | new |
| 2 | POST | `/leads/:id/followups` | E045 | `followups.manage` | lead mutate (owner/Admin) | exists; extended |
| 3 | PATCH | `/leads/:id/followups/:followupId` | E046 | `leads.sensitive.edit` | lead scope | new |
| 4 | DELETE | `/leads/:id/followups/:followupId` | E047 | `leads.sensitive.edit` | lead scope | new |
| 5 | POST | `/leads/:id/followups/:followupId/complete` | E048 | `followups.manage` | lead mutate | new |
| 6 | PATCH | `/followups/:id` | E027 | `leads.sensitive.edit` | follow-up's lead scope | new |
| 7 | POST | `/leads/:id/ownership-requests` | E052 | `leads.reassign` | current owner only | new |
| 8 | GET | `/ownership-requests` | E053 | `leads.view` | `ownershipRequestScopeWhere` | new |
| 9 | POST | `/ownership-requests/:id/approve` | E054 | `leads.owner.approve` | assigned approver; Admin | new |
| 10 | POST | `/ownership-requests/:id/reject` | E055 | `leads.owner.approve` | assigned approver; Admin | new |
| — | POST | `/leads/:id/owner` | E038 | — | not added; the existing `PATCH /leads/:id/owner` stays the direct-change route (D11-3) | n/a |
| — | POST | `/clients/:id/followups` | E079 | — | WP-13 | out of scope |

10 routes (9 new, 1 extended). Doc 03 counts 7 follow-up routes; the seventh is the client follow-up (WP-13).

## 10. DTO and validation matrix

| DTO | Fields and rules |
| --- | --- |
| `CreateFollowupDto` | `type` 1–100; `nextAction` 1–500; `note` ≤ 5,000 (default ''); `dueAt` zoned date-time, **future**; legacy alternative: `followupDate` (YYYY-MM-DD) + optional `followupTime` (HH:mm), converted in `Asia/Kolkata`, must resolve to a future instant; either `dueAt` or `followupDate`, not both; optional `creationRequestId` (idempotency) |
| `UpdateFollowupDto` | optional `status` Pending/Completed; `dueAt` (must be future when Pending); `nextAction` 1–500; `note` ≤ 5,000; at least one field |
| `CompleteFollowupDto` | `completionNote` 1–5,000, trimmed |
| `CreateOwnershipRequestDto` | `newOwnerId` (cuid), `reason` 1–1,000 |
| `OwnershipDecisionDto` | optional `comment` ≤ 1,000 |

## 11. RBAC / action / scope matrix

| Operation | Action | Record rule |
| --- | --- | --- |
| List follow-ups | `leads.view` | lead in scope, else 404 |
| Create / complete | `followups.manage` | lead mutable by caller (owner or Admin/Super Admin), else 403 |
| Edit / reschedule / delete | `leads.sensitive.edit` (admin-only) | lead in scope; follow-up belongs to the lead |
| Request transfer | `leads.reassign` | caller is the lead's **current owner**; lead not archived |
| List requests | `leads.view` | requester, from-owner, to-owner, assigned approver; Admin/Super Admin all |
| Approve / reject | `leads.owner.approve` (Manager/Admin only) | caller holds an approval row on this request; Admin/Super Admin may decide (D11-4) |
| Direct owner change (existing route) | `leads.reassign` | existing rule, unchanged |

Out-of-scope reads: 404. Forbidden writes: 403. The frontend never decides authority.

## 12. Workflow / state-transition matrix

Follow-ups:

| Start | Action | Target | Actor | Validation | Effects |
| --- | --- | --- | --- | --- | --- |
| — | create | Pending | owner/Admin | future `dueAt`; type required | follow-up, activity, `followup.created`, recalc |
| Pending | complete | Completed | owner/Admin | must be Pending; guarded update; `completionNote` | activity, `followup.completed`, recalc |
| Pending | reschedule (edit `dueAt`) | Pending | Admin | future `dueAt` | activity, `followup.updated`, recalc |
| Pending/Completed | edit note/action | same | Admin | — | activity, audit, recalc |
| Completed | reopen (`status: Pending` in `UpdateFollowupDto`) | Pending | Admin | future `dueAt` | as the source allows it |
| any | delete | removed | Admin | — | `followup.deleted`, audit, recalc |
| any | cancel | — | — | **not supported** (status CHECK has two values) | — |

Overdue: Pending and `dueAt <= now − 5 minutes`. "Missed" after 24 hours is an analytics concept (WP-17).

Ownership:

| Start | Action | Target | Actor | Rule |
| --- | --- | --- | --- | --- |
| — | request | PENDING | current owner | proposed owner active, in the owner's allowed scope, different from the owner; both owners have a department; no other PENDING request on the lead; one approval row per distinct department; approver = eligible manager (D11-5) |
| PENDING | approve, not last | PENDING | assigned approver | decision undecided; stale checks pass |
| PENDING | approve, last | APPROVED | assigned approver | all approved; **stale checks** (D11-2); owner change + history + former-owner grant + activity |
| PENDING | reject | REJECTED | assigned approver | request closed; no other approval is needed |
| PENDING | cancel | CANCELLED | requester | **not in the source**; only with D11-2 approval |
| APPROVED/REJECTED | any | — | — | terminal; 400 "no longer pending" |

Stale checks proposed (D11-2), evaluated inside the decision transaction: lead not archived; lead's current owner still equals `fromOwnerId`; proposed owner still active and still in the approver-visible scope. On failure the request is **not** changed; the caller gets 409 and the UI shows the stale state.

## 13. Audit and notification behaviour

| Action | Audit | Event |
| --- | --- | --- |
| create follow-up | `crm.followup.created` | `followup.created` (notifies) |
| complete follow-up | `crm.followup.completed` | `followup.completed` (notifies) |
| edit / reschedule | `crm.followup.updated` | `followup.updated` (audit-only) |
| delete | `crm.followup.deleted` | `followup.deleted` (audit-only) |
| request transfer | `crm.lead.owner_transfer_requested` | `lead.owner_transfer_requested` (see below) |
| partial approval | `crm.lead.owner_transfer_partially_approved` | `lead.owner_transfer_partially_approved` |
| reject | `crm.lead.owner_transfer_rejected` | `lead.owner_transfer_rejected` |
| approve (final) / direct change | `crm.lead.owner_changed` | `lead.owner_changed` |

Notifications: the source's lifecycle catalogue notifies only `lead.transferred` for ownership. Whether approvers and the requester are notified about requests and decisions is **new behaviour** (D11-6). Without approval the events are audit-only, and approvers find requests through `GET /ownership-requests` (and the UI list). Every audit row has a real actor and is written in the same transaction as the change; events are delivered after commit.

## 14. Error and status-code contracts

| Situation | Status |
| --- | --- |
| Validation failure | 400 |
| Follow-up not on this lead / already completed | 400 (source messages) |
| Lead hidden, archived or missing; follow-up or request not visible | 404 |
| Not the owner requesting a transfer; not an assigned approver; missing action | 403 |
| Proposed owner inactive / same as owner / no department / pending request exists | 400 (source messages) |
| Request no longer pending; approval already decided | 400 |
| Stale decision (owner changed, proposed owner inactive, lead archived) | 409 `SALES_CRM_OWNERSHIP_STALE` |
| Guarded completion lost the race | 409 |
| Same `creationRequestId` with a different payload | 409 `SALES_CRM_IDEMPOTENCY_CONFLICT` |

## 15. Concurrency and transaction boundaries

| Operation | Protection |
| --- | --- |
| Create request | one transaction; **`SELECT id FROM sales_leads WHERE id = $1 FOR UPDATE`** first, then the pending-request check and the inserts. Two simultaneous requests serialise; the second sees the first and gets 400. |
| Decide (approve/reject) | one transaction; lock the **request row** (`FOR UPDATE`) before reading approvals, so two approvers decide one after the other. After the first commits the second sees the committed state, counts correctly, and completes the request when the last approval lands. Fixes the source race. |
| Final approval | in the same locked transaction: stale checks, lead owner update (compare-and-set on `ownerId = fromOwnerId`), history, grant upsert, activity, request status, event |
| Complete follow-up | guarded `updateMany ... status = 'Pending'`; the loser gets 409 |
| Reschedule / delete | `updateMany` with the expected status; recalculation inside the same transaction |
| Idempotent create | `creationRequestId` unique on `FollowUp` |
| Events | recorded in the transaction, delivered after commit |

Tests prove each guarantee with parallel calls on the integration database.

## 16. Responsive UI requirements

(Apply when the components are mounted; see section 6.) Ownership list: card list below 640 px, table with in-container horizontal scroll from 640 px; dialogs full-screen below 640 px; touch targets ≥ 44 px; focus returns to the trigger on close; no horizontal page scroll at 375, 768 and 1280 px. Follow-up tab: due date and time pickers usable on mobile, overdue badge visible without colour alone.

## 17. Testing plan

Existing tooling checked: backend Jest ^30 and supertest ^7; **no frontend runner, no Playwright**. Claims below are limited to what the repository can run.

| Type | Spec | Cases |
| --- | --- | --- |
| Unit | `sales-crm-wp11-followup-logic.spec.ts` | overdue boundary at exactly 5 minutes, recalculation with none/one/many pending |
| DTO | `sales-crm-wp11-dto.spec.ts` | legacy `followupDate/Time` vs `dueAt`; past date; both supplied; empty note on complete; cuid ids |
| Service | `sales-crm-wp11-followups.spec.ts` | create, list, edit, reschedule, complete, delete, reopen; every source error message |
| Service | `sales-crm-wp11-ownership.spec.ts` (ports `ownership-transfer.service.spec`) | request (all validations), partial approval, final approval, rejection, terminal-state errors |
| RBAC | extend `sales-crm-access-guard.spec.ts` | each route's action; admin-only edit/delete; `leads.owner.approve` manager/admin only; INTERN exclusions |
| Scope | `sales-crm-wp11-scope.spec.ts` | request list per role; hidden lead 404; non-approver 403; Admin sees all |
| 404 vs 403 | same | read out of scope 404, write out of scope 403 |
| Lifecycle | `sales-crm-wp11-lifecycle.spec.ts` | pending requests when a user is archived (requester/owner/approver); `lifecycle matrix` still 0 unknown User links |
| Concurrency (integration DB) | `sales-crm-wp11-concurrency.spec.ts` | two simultaneous requests → one; two approvers deciding together → request completes exactly once; approve vs reject race → one outcome; complete twice → one 409; stale owner → 409, request unchanged |
| Transaction | in each service spec | failure after the history insert leaves nothing behind |
| Audit | in each service spec | one audit row per action with before/after |
| Notification | in each service spec | events recorded, delivered only after commit; audit-only events do not notify |
| API contract | supertest, `sales-crm-wp11-api.spec.ts` | routes, verbs, status codes, legacy follow-up body still accepted |
| Frontend component / browser / responsive / account-switch / revocation | **not runnable today** | require decision D-2; for B/C after WP-10 use the desktop browser preview with screenshots |
| Regression | `npm run test:unit`, `tsc`, Prisma validate, `architecture:check`, backend build, frontend typecheck and build, lint compared with baseline | all pass |

## 18. Migration impact

- No schema or data change.
- Migrated requests and approvals (WP-21/22) are inserted directly with their original status and `legacy*` evidence. The new row locks and stale checks only apply to live decisions.
- Imported PENDING requests remain decidable if the assigned approver still holds `leads.owner.approve`; otherwise an Admin can decide them (D11-4).
- Follow-ups imported with `dueAt` need no legacy strings until WP-23 removes them.

## 19. Rollback strategy

Code-only change: revert the local commit(s). No database state depends on it. Requests and follow-ups created during local testing live only in disposable test data. The backend routes are additive; the existing follow-up create route keeps its legacy body.

## 20. Security review

| Topic | Control |
| --- | --- |
| Privilege escalation | only the current owner can request; only assigned approvers (or Admin) decide; `ownerId`/`approverId` never read from the body |
| IDOR | every id route checks scope; request ids are visible only through `ownershipRequestScopeWhere` |
| Approver impersonation | decision actor is the JWT user; the approval row is matched by `approverId` |
| Race exploitation | locks and compare-and-set (section 15) |
| Stale authority | approver must still hold workspace access and the approve action at decision time (the guard re-evaluates every request) |
| Data exposure | request lists show names only; no contact data |
| Audit tampering | audit rows are inserted in the same transaction and never updated |
| Notification leakage | recipients are filtered by current entitlement (WP-07 resolver) |
| Mass assignment | explicit field lists |

## 21. Known blockers

1. **WP-09 must be complete** (scope with grants, lifecycle service, ownership recorder).
2. WP-10 blocks sections 6.C only.
3. Frontend verification is limited by the missing frontend test runner (D-2).
4. Approver eligibility needs your decision (D11-5) before the ownership request route can be finalised.

## 22. Questions requiring your decision

| ID | Question | Recommendation |
| --- | --- | --- |
| D11-1 | When should the ported (dormant) ownership/follow-up components be built: with the backend, or after WP-10? | After WP-10, as a second local commit, because dormant code cannot be verified. If you prefer earlier, do it with typecheck and build checks only. |
| D11-2 | Ownership cancellation does not exist in the source. Also, the source has no stale-decision checks. | Do **not** add cancellation now (doc 06 says not reproduced). **Do** add the stale checks and the row locks: they close two real races without adding a transition. |
| D11-3 | Direct owner change: the source allows only Super Admin; doc 06 says Admin/Super Admin/Leadership with `leads.reassign`; Apex today allows Admin, in-scope Manager and the owner. | Keep the Apex rule unchanged and add no `POST /owner` route; correct doc 03's E038 row. Owners who prefer the workflow still use it. |
| D11-4 | May Admin / Super Admin decide a request they are not assigned to (for example when no eligible manager exists)? | Yes, audited as an override. |
| D11-5 | Approver selection: first active MANAGER of each department by creation time (source). In Apex that manager may have no CRM access. | Pick the first active MANAGER of the department who currently holds workspace access and `leads.owner.approve`; if none, fail the request with a clear 400 (as the source does for "no manager"). |
| D11-6 | Should requests and decisions notify approvers/requester? New behaviour. | Audit-only plus the request list now; add notifications with WP-20 after approval. |
| D11-7 | Edit/delete follow-ups are admin-only (C-6, still unconfirmed). | Confirm C-6. |
| D11-8 | Follow-up "cancel" needs a third status and therefore a schema change. | Do not build; deletion covers removal. |
| D11-9 | Review-queue item for approvers (`reviewQueueItemId`). | Leave null until you approve linking to the Apex review queue. |

## 23. Exact intended file list

Backend (new): `SC/followups/followups.service.ts`, `SC/followups/followups.controller.ts`, `SC/followups/dto/{create-followup,update-followup,complete-followup}.dto.ts`, `SC/ownership/ownership-transfer.service.ts`, `SC/ownership/ownership-transfer.controller.ts`, `SC/ownership/ownership-approver.resolver.ts`, `SC/ownership/dto/{create-ownership-request,ownership-decision}.dto.ts`.

Backend (changed): `SC/followups/followup-lifecycle.service.ts` (from WP-09), `SC/leads.service.ts` (delegate `POST /leads/:id/followups` to the new service, same route and legacy body), `SC/sales-crm.module.ts`, `SC/common/sales-crm-lifecycle-events.ts`, `backend/src/common/services/sales-access.service.ts`.

Tests (new): `backend/test/unit/sales-crm-wp11-{followup-logic,dto,followups,ownership,scope,lifecycle,concurrency,api}.spec.ts`; extended: `sales-crm-access-guard.spec.ts`.

Frontend (second commit, after WP-10, only if D11-1 as recommended): new `OwnershipPipeline.tsx`, `OwnershipRequestDialog.tsx`, `OwnershipDecisionDialog.tsx`, `FollowupEditDialog.tsx`, `FollowupCompleteDialog.tsx`, `sales-crm-ownership-api.ts`, `sales-crm-followups-api.ts`; and the mounted-file edits of 6.C.

Docs: `10-IMPLEMENTATION-SEQUENCE.md` (WP-11 split into 11a backend / 11b UI; follow-up lifecycle service moved to WP-09), `03-BACKEND-MODULE-AND-API-PLAN.md` (E038 row note).

Not touched: `backend/prisma/**`, WP-10 files in commit 1, `frontend/` app routes.

## 24. Recommended local commit boundary

1. `feat(sales-crm): follow-ups and ownership backend` — everything in sections 7 and 9 plus tests. Verified by backend tests only.
2. After WP-10: `feat(sales-crm): follow-ups and ownership ui` — section 6.B and 6.C, with browser verification.

No push.

## 25. Definition of done

Backend commit:

1. The 10 routes behave as specified; legacy follow-up create body still works.
2. The two source races are fixed and proven by parallel-call tests; stale checks proven (409, request unchanged).
3. Final approval changes the owner once, writes history and the former-owner grant, and the former owner can still read the lead (read-only).
4. Overdue and `nextFollowUpAt` correct after every follow-up change.
5. 404 vs 403 proven; admin-only edit/delete proven; INTERN exclusion proven.
6. Lifecycle matrix still has 0 unknown User links; archiving a user with pending requests behaves as specified.
7. Ported specs and new specs green; full backend suite, `tsc`, Prisma validate, architecture check and build pass; no new lint error.
8. No schema, migration, mounted-frontend or WP-12 file changed.
9. Decisions D11-1 to D11-9 recorded. One local commit, not pushed.

UI commit (later): every state in section 6 verified in the browser at 375, 768 and 1280 px; account switch and revocation checked manually with screenshots; the dormant components are mounted only through WP-10's wiring.

## 26. Approved decisions (2026-11-04)

| ID | Approved decision |
| --- | --- |
| D11-1 | Build and mount the WP-11 UI only after WP-10. |
| D11-2 | No ownership-request cancellation. Add row locks and stale-decision protection. |
| D11-3 | Preserve the current Apex direct owner-change authority; no `POST /leads/:id/owner` route. |
| D11-4 | Admin and Super Admin may approve or reject unassigned requests as audited overrides. |
| D11-5 | Select the first active department Manager who has CRM access and `leads.owner.approve`; return a clear 400 when none exists. |
| D11-6 | Ownership requests and decisions are audit-only for now; notifications are deferred to WP-20. |
| D11-7 / C-6 | Follow-up edit and delete stay restricted to Admin and Super Admin. |
| D11-8 | No cancelled follow-up status; deletion remains the removal mechanism. |
| D11-9 | `reviewQueueItemId` stays null until Review Queue integration is separately approved. |
| C-1 | WP-11 backend completion unblocks WP-12 backend; WP-11 is fully delivered only when its UI is mounted after WP-10. |
