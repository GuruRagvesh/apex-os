# 05 — Workflow and State-Machine Mapping

Source paths are relative to `Pre_Sales_CRM/backend/src`. "Apex service / endpoint" names are the Phase 2+ targets (see `02` and `10`). No transition was simplified or invented; where the source allows "any to any", that is stated.

Column key: **Actor** = who may perform it; **Perm / scope** = source check → Apex action and scope; **Side effects** include activity rows, events (`DomainEvent` type) and notifications (via `LifecycleEventService`).

## 1. Lead stage

States (17, DB CHECK `leads_stage_check`): Created, Cold, Level 0, Level 0(A), Level 1, Level 1(A), Level 2, Level 3, Level 3(A), Level 4, Level 4(A), Level 4(B), Level 5, Level 6, Closed, Invalid, Hold. Initial: `Created` (schema default).

**There is no transition matrix**: `changeStage` accepts any target stage different from the current one (`leads/leads.service.ts:650-700`; no `allowedTransitions` exists anywhere in `src`). Rules attach to the *target* stage:

| From | Action | To | Actor | Perm / scope | Validation | Side effects | Notification | Audit | Apex service / endpoint | Frontend action | Unresolved difference |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| any ≠ target | stage change | Cold, Level 0, Level 0(A), Level 1, Level 1(A), Level 2 | lead owner or SA (`assertCanMutateLead`) | `lead.edit` + lead functions → `leads.update` (+ `sales.pipeline.update`), lead in scope | `followupDueAt` required and in the future; `followupType` must equal mapping (First Call / Retry / Retry / Callback / Callback / Follow-up) (`stage-followup-mapping.ts:16-37`) | Follow-up created with mapped type and default action; activity `Status Changed`; `lastActivityAt`; `nextFollowUpAt` recalculated | `lead.stage_changed`, `followup.created` | `lead.stage_change` with `deduplicationKey = stage-change:{stageChangeRequestId}` | `SalesCrmLeadStageService.change` / `POST /sales-crm/leads/:id/stage-change` | Stage form in `LeadDetail` | Apex `PATCH /leads/bulk` can set `leadStage` without these rules — must route through the same service |
| any ≠ target | stage change with requirement | Level 3(A), Level 4(A) | same | same + `requirements.manage` | `stageDetails.requirementTitle` triggers requirement creation (`leads.service.ts:752-790`) | Requirement created via `RequirementCreationService` (code, status `Requirement Received`, `sourcingState SOURCING_MANAGED`, trainer matching) | `requirement.received`, `requirement.matched/unmatched/matching_failed` | as above | same + `SalesCrmRequirementCreationService` | Requirement capture form | If same stage and same `creationRequestId` by same actor → idempotent success (`leads.service.ts:683-700`) |
| any ≠ target | stage change | all other stages | same | same | none beyond "not same stage" | activity, events | `lead.stage_changed` | as above | same | Stage dropdown | — |
| linked requirement | requirement status set to "Training Confirmed"/"Confirmed" | Level 4(B) | requirement editor | `lead.requirement.manage` | fulfilment DTO only allows Fulfillment, Scheduled, In Progress, Completed, On Hold, Cancelled (`pipeline.constants.ts:49-56`), and DB CHECK has neither value | would set lead to Level 4(B) + activity (`requirements.service.ts:1016-1050`) | `requirement.training_confirmed` | — | — | — | **Dead code** (TQ-07). Reproduce as unreachable or ask whether it should be reachable |
| any | archive | (soft-deleted) | SA only | `lead.sensitive.edit` → `leads.delete` (admin-only) | lead exists | `deletedAt = now` (`leads.service.ts:1884-1890`) | `lead.archived` | yes | `DELETE /sales-crm/leads/:id` as soft delete | Delete button | Apex hard-deletes today (TQ-11) |

Lead creation (`POST /leads`): identity check on normalized phone/email (`lead-identity.ts`); a duplicate attempt is rejected and audited as `lead.create.duplicate_attempt` FAILURE + event `lead.creation_rejected_duplicate`; LinkedIn entry type allows missing phone (`migrations/20260715140000_linkedin_lead_optional_phone`). Owner defaults to the actor; another owner needs `lead.owner.change` and must be active and in `userScope` (`leads.service.ts:1944-1960`).

## 2. Follow-up

States: `Pending` → `Completed` (DB CHECK). Derived classifications (not stored): overdue when `dueAt <= now − 5 min` (`followup-logic.ts:1-20`); analytics adds `missed` at `dueAt + 24 h` and `completedLate` (`analytics/analytics-metrics.ts:86-96`).

| From | Action | To | Actor | Perm / scope | Validation | Side effects | Notification | Apex target | Difference |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | add (lead) | Pending | lead editor | `lead.followup.manage` → `followups.manage` | due in future; idempotent `creationRequestId` | `nextFollowUpAt` recalculated; activity `Follow-up Added` | `followup.created` | `POST /sales-crm/leads/:id/followups` (exists, partial) | Apex stores date as string |
| — | auto (stage change Cold–Level 2) | Pending | via stage change | as §1 | mapped type | as §1 | `followup.created` | stage service | — |
| Pending | complete | Completed | lead editor | `lead.followup.manage` | must be Pending; optimistic `updateMany where status='Pending'`, else 409 (`leads.service.ts:1397-1455`) | `completedAt`; activity `Follow-up Done`; `nextFollowUpAt` recalculated (`followup-recalculate.ts:12-24`) | `followup.completed` | `POST /sales-crm/leads/:id/followups/:fid/complete` | missing |
| Pending | edit | Pending | SA (sensitive edit) | `lead.sensitive.edit` | — | activity `Follow-up Updated` | `followup.updated` | `PATCH ...` | missing |
| any | delete | (removed) | SA | `lead.sensitive.edit` | — | recalc | `followup.deleted` | `DELETE ...` | missing |
| — | client follow-up add | Pending | client editor | `lead.followup.manage` | — | `ClientFollowup` row | — | `POST /sales-crm/clients/:id/followups` | missing |

## 3. Lead ownership

### 3a. Direct owner change
`POST /leads/:id/owner-change` (`lead.owner.change`, SA by seed): sets `ownerId`, writes `LeadOwnershipHistory`, upserts `LeadAccessGrant(FORMER_OWNER)` for the previous owner, activity `Owner Changed`, event `lead.owner_changed` (`leads.service.ts:862-960`). Apex `PATCH /sales-crm/leads/:id/owner` changes owner + `departmentId` and logs an operational action but writes **no history or former-owner grant** → EXTEND.

### 3b. Ownership transfer request

States `OwnershipTransferStatus`: PENDING → APPROVED | REJECTED. `CANCELLED` exists in the enum but no code sets it.

| From | Action | To | Actor | Perm / scope | Validation | Side effects | Notification | Apex target | Difference |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | request | PENDING | current owner only | `lead.owner.request` | new owner active, different, both have departments, no other PENDING request (`ownership-transfer.service.ts:23-60`) | approvals created: one per distinct department (owner's, and target's if different); approver = first active MANAGER of that department (`findFirst`, lines 63-80); `crossDepartment` flag | `lead.owner_transfer_requested` | `POST /sales-crm/leads/:id/ownership-requests` + review-queue item | approver choice nondeterministic if several managers (TQ-20) |
| PENDING | approve (one department) | PENDING | assigned approver | `lead.owner.approve` (MANAGER, SA) | approver matches an undecided approval | approval APPROVED | `lead.owner_transfer_partially_approved` | `POST /sales-crm/ownership-requests/:id/approve` | — |
| PENDING | approve (last department) | APPROVED | assigned approver | same | all approvals APPROVED | owner change, history (with `transferRequestId`), FORMER_OWNER grant, activity, `completedAt` | `lead.owner_changed` | same | — |
| PENDING | reject | REJECTED | assigned approver | same | — | approval REJECTED, request REJECTED, `completedAt` | `lead.owner_transfer_rejected` | `.../reject` | — |
| list | view | — | SA/Admin all; MANAGER where approver; others own requests (`ownership-transfer.service.ts:120-135`) | `lead.basic.view` | — | — | — | `GET /sales-crm/ownership-requests` | — |

## 4. Access grants (former owner)

`LeadAccessGrant(accessType = FORMER_OWNER)` is created on every owner change; `revokedAt` exists but no endpoint revokes it. Effect: former owner keeps sensitive-field visibility (`lead-access.service.ts:20-38`). Apex: add model; include in OWN-scope visibility (`sales-access.service.ts:102` placeholder). CRM workspace access grants themselves are Phase 0 (`SalesCrmAccessProfile` states ACTIVE / NOT_GRANTED / SCHEDULED / EXPIRED / EXPLICIT_DENY / ACCOUNT_INACTIVE; requests PENDING → APPROVED | REJECTED | CANCELLED).

## 5. Requirement lifecycle

Status vocabulary (DB CHECK, 14): Requirement Received, New Requirement, In Discussion, Fulfillment, Proposal, Deal, Pending, Under Review, Approved, Scheduled, In Progress, Completed, On Hold, Cancelled. `sourcingState` (deprecated column but still written): `SOURCING_MANAGED` on lead-origin creation, `FULFILLED` on direct pipeline creation. `origin`: LEGACY, SOURCING, SOURCING_TRANSFER, DIRECT_PIPELINE, LEAD.

| From | Action | To | Actor | Perm / scope | Validation | Side effects | Notification | Apex target |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | create from lead (stage form or `POST /leads/:id/requirements`) | Requirement Received, origin LEAD, sourcingState SOURCING_MANAGED | lead editor | `lead.requirement.create` → `requirements.manage` | dates ordered; idempotent `creationRequestId`; budgets ≥ 0 (`requirement-creation.service.ts:200-310`) | code generated; activity on lead + requirement; trainer matching (top 10 persisted) | `requirement.received`, `requirement.matched` / `unmatched` / `matching_failed` | `POST /sales-crm/leads/:id/requirements` (extend) |
| — | direct pipeline create (`POST /pipeline/fulfilled-requirements`) | Requirement Received, sourcingState FULFILLED, origin DIRECT_PIPELINE | `lead.requirement.manage` | — | `requirements.service.ts:1105-1160` | activity | `requirement.received` | `POST /sales-crm/requirements/fulfilled` |
| any | edit core fields (`PATCH /requirements/:id`) | same or new status | Manager+, owner, lead owner (`canEditRequirementCore`) | `lead.requirement.manage` | **two controllers register this route** (TQ-03) | activity UPDATED | `requirement.updated`, `requirement.status_changed` | `PATCH /sales-crm/requirements/:id` |
| any | change owner (`PATCH /requirements/:id/owner`) | — | Manager+ / owner | same | new owner active | `RequirementOwnershipHistory` | `requirement.owner_changed` (recordEvent) | `PATCH .../owner` |
| any | change sourcing lead | — | Manager+ / owner | same | — | activity | `requirement.sourcing_lead_changed` | `PATCH .../sourcing-lead` (or within PATCH) |
| sourcing | transfer (`POST /requirements/:id/transfer`) | Fulfillment, origin SOURCING_TRANSFER | sourcing manager | same + `canManageRequirementSourcing` | transfer idempotency key must not have been used (409 otherwise); client + primary POC; ≥ 1 APPROVED trainer; CLIENT_PO and TRAINER_PO documents present (`requirements.service.ts:900-960`) | `transferredAt/By`, activity `TRANSFERRED_TO_PIPELINE` | `requirement.transferred_to_pipeline` | `POST .../transfer` |
| Fulfillment etc. | fulfilment status (`PATCH /pipeline/fulfilled-requirements/:id/status`) | Fulfillment, Scheduled, In Progress, Completed, On Hold, Cancelled (any order) | `lead.requirement.manage` | — | Scheduled / In Progress / Completed require transfer readiness (approved trainer + both POs, `requirements.service.ts:1006-1008, 1425-1445`) | activity | `requirement.status_changed` | `PATCH .../status` |

## 6. Trainer matching and selection (sourcing)

`RequirementTrainerStatus`: SELECTED → REVIEWING → APPROVED | REJECTED; WAITING exists.

| From | Action | To | Actor | Validation | Side effects | Notification |
| --- | --- | --- | --- | --- | --- | --- |
| — | select trainer / bulk select | SELECTED | sourcing user | trainer active, not archived, not already mapped (`requirements.service.ts:440-560`) | activity TRAINER_SELECTED | `requirement.trainer_selected` |
| SELECTED/REVIEWING | review APPROVED | APPROVED (any other APPROVED mapping on the same requirement is demoted to REVIEWING) | sourcing user | `approvedRate` optional | `reviewedBy/At`, activity TRAINER_APPROVED (`requirements.service.ts:570-630`) | lifecycle event |
| any | review REJECTED | REJECTED | sourcing user | `rejectionReason` required | activity TRAINER_REJECTED | lifecycle event |
| — | recalculate matches | — | requirement manager | — | top-10 replaced (§ `07` §3) | `requirement.matched` / `unmatched` |

## 7. Trainer invitations

`TrainerInvitation` (token, PENDING, `per_day` rate) is marked `@deprecated Phase 2` in the schema and has no controller or service caller. Treatment: archive only; no workflow is reproduced.

## 8. Deals

Stages (DB CHECK): Proposal Sent, Negotiation, Confirmed, Payment Pending, Won, Lost, Closed, Cancelled. Payment: Pending, Partial, Paid. Status: Active, Closed. **No transition matrix** — any stage may be set.

| From | Action | To | Actor | Perm | Side effects | Notification | Apex target | Difference |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | add (`POST /leads/:id/deals`) | given stage | lead editor | `lead.edit` → `deals.work` | if Won: `wonAt`, `wonById`, `wonByDepartmentId`, `wonByTeamId` = actor (`leads.service.ts:1749-1800`); activity | `deal.created` | extend existing endpoint | Apex Deal lacks won fields |
| any | update (`PATCH /deals/:id`) | any | lead editor | `lead.edit` | to Won (from non-Won): stamps won fields; to non Won/Lost: clears won/lost stamps (`leads.service.ts:1805-1845`) | `deal.updated` | `PATCH /sales-crm/deals/:id` | not called by source UI (deals edited from lead tab) |

## 9. Imports

| From | Action | To | Validation | Side effects |
| --- | --- | --- | --- | --- |
| — | master CSV import endpoint | ImportBatch Completed / Partial / Failed | ≤ 5 MB, `.csv`, name ≤ 200 chars, ≤ 5,000 rows, per-row validation (`database.service.ts:307-345`) | rows inserted one by one (not atomic); then FileMetadata + ImportBatch in a transaction; audit `MASTER_DATA_IMPORT` with SHA-256 checksum; event `MASTER_DATA_IMPORTED` |
| — | lead CSV import | result object only (no batch) | `.csv`, ≤ 5 MB (interceptor), ≤ 1,000 rows, DTO validation per row (`lead-import.service.ts:15-75`) | each row through `LeadsService.create` (full side effects) |
| — | browser master import | none | client-side parse of csv/xlsx/xls | one `POST /database/:collection` per row; no batch, no file |

Apex target: one `SalesCrmImportBatch` lifecycle (UPLOADED → VALIDATING → IMPORTING → COMPLETED / PARTIAL / FAILED), file stored as Attachment, row-level results, audit (decision 30).

## 10. Exports

Master CSV export writes `DataExportLog` + audit `MASTER_DATA_EXPORT` (`database.service.ts:416-440`). Analytics export returns JSON and the browser saves it (no log). Apex target: every export logged with actor, collection, row count, filters, file name.

## 11. Documents

`DocumentStatus`: PENDING, UPLOADED, VERIFIED, REJECTED; documents default to UPLOADED; no endpoint changes status (no verify/reject flow in code). Versions increment per (parent, category) (`requirements.service.ts:650-720`). Delete requirement document is allowed via `DELETE /requirements/:id/documents/:documentId` (record removed, event `requirement.document_removed`).

## 12. Notifications

| From | Action | To | Actor |
| --- | --- | --- | --- |
| — | created by lifecycle event | unread (`readAt` null) | system |
| unread | mark read | read | target user only (`notifications.service.ts:60-70`) |
| unread | read-all | read | target user |

Migration: copy with `readAt`; never deliver again (decision 28).
