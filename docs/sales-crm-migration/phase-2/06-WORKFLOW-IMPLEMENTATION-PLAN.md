# 06 — Workflow Implementation Plan

This document reproduces the source transitions documented in Phase 1 `05` and adds no new business transitions. The only additions are the import-batch lifecycle (needed for the batch history in decision 30) and a stable ordering for picking the approver (TQ-20). Both are listed for approval in `11`. Source paths are relative to `Pre_Sales_CRM/backend/src`. "Tx" means one `prisma.$transaction(async tx => …)` around everything listed. Audit events go to `ActivityLog` through `SalesCrmAuditService`. Notifications go through `SalesCrmNotificationService` (CRM table + Apex bell for new events). Every failure returns the source's HTTP error class (400/403/404/409). The tests column names the spec that must pass; "port" means the source spec is ported.

## 1. Lead stage (no transition matrix; rules attach to the target stage)

| Start | Action | Target | Actor | Required action | Scope | Validation | Tx | Idempotency | Audit | Notification | Frontend trigger | Failure | Source reused | Tests |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| any ≠ target | stage change | Cold, Level 0, Level 0(A), Level 1, Level 1(A), Level 2 | owner, Admin, SA | leads.update (D09-6: `sales.pipeline.update` is not required) | lead in scope | future `followupDueAt` required; follow-up type must equal `STAGE_FOLLOWUP_MAP` | idempotency key insert + follow-up + activity + lead update + events | `SalesCrmIdempotencyKey('stage-change:'+stageChangeRequestId)`; same key + different payload → 409 | crm.lead.stage_changed (before/after stage) | lead.stage_changed, followup.created | stage form in LeadDetail | 400 missing/past date or wrong type; 409 key reuse | `leads.service.ts:650-860` (port), `stage-followup-mapping.ts` (as-is) | port `stage-followup.spec.ts`, `leads.service.spec.ts`; new: retry returns the same lead |
| any ≠ target | stage change with requirement | Level 3(A), Level 4(A) | same | + requirements.manage | same | `stageDetails.requirementTitle` creates a requirement (**WP-09: refused with 501 `SALES_CRM_REQUIREMENT_CAPTURE_PENDING` before any write until WP-12 delivers requirement creation**) | as above + requirement creation | as above + `Requirement.creationRequestId` unique; same stage + same creationRequestId by same actor → success | as above + crm.requirement.received | requirement.received, requirement.matched/unmatched/matching_failed | requirement capture form | 400 invalid dates/budgets | `leads.service.ts:752-790`, `requirement-creation.service.ts` (port) | port `requirement-creation.service.spec.ts` |
| any ≠ target | stage change | any other of the 17 stages | same | leads.update | same | not the same stage | activity + lead update + event | as above | crm.lead.stage_changed | lead.stage_changed | stage dropdown | 400 same stage | same | port |
| linked requirement | status "Training Confirmed"/"Confirmed" | Level 4(B) | — | — | — | unreachable: DTO and CHECK exclude these values (TQ-07) | — | — | — | — | — | — | reproduced as unreachable code path, covered by a test that proves it cannot trigger | new test |
| any | archive | soft-deleted | Admin, SA | leads.delete | lead in scope | lead exists | `deletedAt = now` + event | n/a | crm.lead.archived | lead.archived | delete in LeadDetail | 403 non-admin | `leads.service.ts:1884-1890` (port; replaces Apex hard delete) | new: archived lead hidden from list, children kept |
| — | create | Created | lead creator | leads.create | owner must be self or in actor scope (reassign needs leads.reassign) | identity check on normalised phone/email; LinkedIn may omit phone | lead + phones + activity "Lead Created" + event | none in source (keep) | crm.lead.created; duplicate attempt → crm.lead.create.duplicate_attempt FAILURE | lead.created / lead.creation_rejected_duplicate | LeadCreate | 400 duplicate (with the existing lead id if visible) | `lead-identity.ts`, `leads.service.ts#create` | port `lead-identity.spec.ts` |

## 2. Follow-ups

| Start | Action | Target | Actor | Action | Validation | Tx | Idempotency | Audit / notification | Source | Tests |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | add | Pending | lead editor | followups.manage | future `dueAt` | follow-up + activity + `nextFollowUpAt` recalc | `creationRequestId` unique | crm.followup.created / followup.created | `leads.service.ts#addFollowup`, `followup-recalculate.ts` | port `followup-logic.spec.ts` |
| Pending | complete | Completed | lead editor | followups.manage | must be Pending | `updateMany where status='Pending'` (optimistic) + activity + recalc | concurrent complete → one wins, other 409 | crm.followup.completed / followup.completed | `leads.service.ts:1397-1455` | new concurrency test |
| Pending | edit | Pending | Admin, SA | leads.sensitive.edit | — | update + activity + recalc | — | crm.followup.updated | `updateFollowup` | 403 for owner without the action |
| any | delete | removed | Admin, SA | leads.sensitive.edit | — | delete + recalc | — | crm.followup.deleted | `deleteFollowup` | same |
| — | client follow-up add | Pending | client editor | clients.manage | — | insert | — | crm.client.followup.created | `clients.service.ts#addFollowup` | port `clients.service.spec.ts` |

Overdue (derived): Pending and `dueAt <= now − 5 min`; missed after 24 h (analytics) — `followup-logic.ts`, `analytics-metrics.ts` reused as-is.

## 3. Lead ownership, access grants and transfer requests

| Start | Action | Target | Actor | Action | Validation | Tx | Audit / notification | Source | Tests |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| owner A | direct owner change | owner B | Admin/SA/LEADERSHIP with reassign | leads.reassign | B active, in actor scope, ≠ A | lead.ownerId + departmentId, `SalesCrmLeadOwnershipHistory`, upsert `SalesCrmLeadAccessGrant(FORMER_OWNER)` for A, activity | crm.lead.owner_changed / lead.owner_changed | `leads.service.ts:862-960` (port) + Apex `reassignOwner` (extend) | former owner keeps contact visibility |
| — | request transfer | PENDING | current owner | leads.reassign | B active; both have departments; no other PENDING | request + one approval per distinct department (approver = active MANAGER, ordered by id for determinism, TQ-20) + optional review-queue item | lead.owner_transfer_requested | `ownership-transfer.service.ts:23-100` | port `ownership-transfer.service.spec.ts` |
| PENDING | approve (not last) | PENDING | assigned approver | leads.owner.approve | approver undecided | approval APPROVED | lead.owner_transfer_partially_approved | `:138-230` | cross-department needs both |
| PENDING | approve (last) | APPROVED | assigned approver | leads.owner.approve | all approved | owner change as above + history with transferRequestId | lead.owner_changed | `:230-290` | — |
| PENDING | reject | REJECTED | assigned approver | leads.owner.approve | — | approval + request REJECTED | lead.owner_transfer_rejected | `:172-200` | — |
| PENDING | cancel | CANCELLED | — | — | not implemented in source (enum value unused) | — | — | — | not reproduced (no new transitions) |

Grants: `revokedAt` exists but no source endpoint revokes; not reproduced.

## 4. Requirements, matching, selection, transfer, fulfilment

| Start | Action | Target | Actor | Action | Validation | Tx | Idempotency | Audit / notification | Source | Tests |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | create from lead | Requirement Received, origin LEAD, sourcingState SOURCING_MANAGED | lead editor | requirements.manage | dates ordered, budgets ≥ 0 | code + requirement + activities + matching (top 10 replace) + events | `creationRequestId` unique | requirement.received, matched / unmatched / matching_failed | `requirement-creation.service.ts` | port spec |
| — | direct pipeline create | Requirement Received, origin DIRECT_PIPELINE, sourcingState FULFILLED | delivery/sourcing | requirements.manage | — | as source | — | requirement.received | `requirements.service.ts:1105-1160` | port |
| any | edit core | — | Manager+, owner, lead owner | requirements.manage | **TQ-03: only the handler proven active is reproduced** | update + activity | — | requirement.updated / status_changed | see TQ-03 | port `requirements.service.spec.ts` |
| any | change owner / sourcing lead | — | Manager+, owner | requirements.manage | new user active | update + `SalesCrmRequirementOwnershipHistory` + activity | — | requirement.owner_changed / sourcing_lead_changed | `requirements.service.ts:860-900` | — |
| — | recalculate matches | — | requirement manager | sourcing.work | — | delete + insert top 10 | deterministic ranking | requirement.matched / unmatched | `trainer-matching.service.ts` (port; scoring unchanged) | port `trainer-matching.service.spec.ts` |
| — | select trainer / bulk | SELECTED | sourcing user | sourcing.work | trainer active, not archived, not already mapped | mapping + activity | (requirementId, trainerId) unique | requirement.trainer_selected | `:440-560` | — |
| SELECTED/REVIEWING | approve | APPROVED (other APPROVED → REVIEWING) | sourcing user | sourcing.work | — | mappings + activity | — | lifecycle event | `:570-630` | single-approved invariant test |
| any | reject | REJECTED | sourcing user | sourcing.work | `rejectionReason` required | mapping + activity | — | lifecycle event | same | — |
| — | add PO/document | UPLOADED, version n+1 | sourcing user | sourcing.work | category in `REQUIREMENT_DOCUMENT_TYPES`; URL valid or file uploaded | SalesCrmFile + document + activity | (requirementId, category, version) unique | requirement.document_added / client_po_added / trainer_po_added | `:640-730` | — |
| sourcing | transfer to pipeline | Fulfillment, origin SOURCING_TRANSFER | sourcing manager | sourcing.work | transfer key unused; client + POC; ≥ 1 APPROVED trainer; CLIENT_PO + TRAINER_PO present | lock + update + activity | `transferIdempotencyKey` unique; reuse → 409 | requirement.transferred_to_pipeline | `:900-1000` | idempotency + readiness tests |
| Fulfillment… | fulfilment status | Fulfillment, Scheduled, In Progress, Completed, On Hold, Cancelled | delivery | delivery.work | Scheduled/In Progress/Completed need transfer readiness | update + activity | — | requirement.status_changed | `:1000-1100` | — |
| — | trainer invitation | — | — | — | deprecated; archived only | — | — | — | — | — |
| — | sourcing confirmation | — | — | — | `sourcingConfirmedAt/ById` are deprecated columns; migrated as data, no workflow | — | — | — | — | — |

## 5. Deals

| Start | Action | Target | Actor | Action | Tx | Audit / notification | Source | Tests |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | add | given stage | lead editor | deals.work | deal + activity; Won → wonAt/By/Department/Team | deal.created | `leads.service.ts:1749-1800` | won attribution |
| any | update | any of 8 stages | lead editor | deals.work | to Won stamps; to non Won/Lost clears stamps | deal.updated | `:1805-1845` | stamp/clear tests |

## 6. Imports, exports, documents, notifications

| Flow | States | Action | Tx / idempotency | Failure | Source | Tests |
| --- | --- | --- | --- | --- | --- | --- |
| Import (lead CSV, master CSV/XLSX) | UPLOADED → VALIDATED (dry run) → APPLYING → COMPLETED / PARTIAL / FAILED (database CHECK values, upper case; the WP-06 schema already allows all six, `source` and `dryRun`) | leads.import / database.import | file stored first; rows applied one by one (source behaviour) with per-row results; re-apply of a COMPLETED batch → 409 | row errors `{row: index+2, message}` kept | `lead-import.service.ts`, `database.service.ts:307-414` | parity of row messages; limits 1,000 / 5,000 rows, 5 MB |
| Export | REQUESTED → GENERATED (logged) | leads.export / database.export / analytics.view | `SalesCrmExportLog` + audit | — | `database.service.ts:416-440`, `analytics.service.ts:1132-1160` | file name `{collection}-{YYYY-MM-DD}.csv` |
| Documents | UPLOADED (default); PENDING/VERIFIED/REJECTED exist but no transition in source | — | — | — | — | not reproduced (no new transitions) |
| Notifications | unread → read; read-all | target user only | — | — | `notifications.service.ts` | historical rows never delivered |


## 7. Validation owed by later packages (raised in WP-06)

WP-06 adds database range checks (budgets, cost per unit, duration, number of batches, match percent 0–100, rank ≥ 1, experience, score, document version ≥ 1, deal stage / payment / status / amount). **WP-12 (requirements, sourcing, documents) and WP-14 (deals) must add matching DTO and service validation** so users get controlled validation messages instead of raw database errors. The current Apex `addRequirement` and `addDeal` accept any string and are covered only by these CHECKs until then.

**WP-14 deal value switch:** immediately before switching reads, run the one-time resync `UPDATE sales_deals SET value_next = round(value::numeric, 2) WHERE value_next IS DISTINCT FROM round(value::numeric, 2);`, then dual-write both columns, read `value_next`, and test that transition. WP-23 performs the contract step.
