# WP-11a pre-commit report: follow-ups and ownership backend

Baseline: `734f5eea feat(sales-crm): leads backend parity`. Nothing staged or committed. No schema, migration, frontend or WP-10/12/13 file touched.

## 0. Separation-of-duties rule (added after review)

- The requester, the lead's current owner (`fromOwnerId`) and the proposed new owner (`toOwnerId`) can never approve or reject that request. This applies to Managers and to Admin / Super Admin overrides alike.
- Approver resolution excludes those users: the resolver filters them out in the database query (`id notIn`), then takes the next oldest active department MANAGER who has workspace access and `leads.owner.approve`.
- If a department has no such independent Manager, request creation fails with `400 SALES_CRM_NO_ELIGIBLE_APPROVER` before the transaction starts: no request, approval, activity, event or audit row is written.
- On a decision, a conflicted caller gets `403 SALES_CRM_OWNERSHIP_SELF_APPROVAL` straight after the visibility check, before any transaction, so nothing is written.
- An unrelated Admin / Super Admin can still override; the override is audited (`override:true`, original approver ids).
- `PATCH /leads/:id/owner` is unchanged.
- Code: `ownership-approver.resolver.ts` (`excludeUserIds`), `ownership-transfer.service.ts` (exclusion list on create, guard in `decide`), `sales-crm-errors.ts` (`OWNERSHIP_SELF_APPROVAL`).

## 1. Files changed

New source (backend/src/modules/business/sales-crm/):
- `followups/followups.service.ts`, `followups/followups.controller.ts`
- `followups/dto/{create,update,complete}-followup.dto.ts`
- `ownership/ownership-transfer.service.ts`, `ownership/ownership-transfer.controller.ts`, `ownership/ownership-approver.resolver.ts`
- `ownership/dto/{create-ownership-request,ownership-decision}.dto.ts`
- `common/sales-crm-row-locks.ts`

Changed source:
- `sales-crm.module.ts` (registers the two controllers and three services)
- `common/sales-crm-errors.ts` (six new stable codes)
- `followups/followup-lifecycle.service.ts` (three optional params: `creationRequestId`, `omitLegacyTime`, `dueAtValidated`)
- `leads.controller.ts`, `leads.service.ts` (the follow-up create route and `addFollowup` moved to the new service)

New tests: `test/helpers/sales-crm-wp11-fixtures.ts`, `test/unit/sales-crm-wp11-{followups,ownership,approver,scope,dto,lifecycle,api}.spec.ts`.
Updated older tests (providers/route table only): `sales-crm-access-guard.spec.ts` (+9 routes, 2 controllers), `sales-crm-wp09-api.spec.ts`, `sales-crm-wp09-leads.spec.ts` (the 2 follow-up tests moved to the WP-11 spec).
Event codes needed no change: WP-09 had already added all six audit-only codes.

## 2. Routes (10)

Follow-ups: GET `/leads/:id/followups` (leads.view); POST same path (followups.manage); PATCH and DELETE `/leads/:id/followups/:followupId` (leads.sensitive.edit); POST `.../:followupId/complete` (followups.manage); PATCH `/followups/:id` (leads.sensitive.edit).
Ownership: POST `/leads/:id/ownership-requests` (leads.reassign); GET `/ownership-requests` (leads.view); POST `/ownership-requests/:id/approve` and `/reject` (leads.owner.approve).

## 3. Reuse map

FollowupLifecycleService (create, complete), followup-logic, followup-recalculate, followup-time, LeadOwnershipRecorder (history, FORMER_OWNER grant, Owner Changed activity), LeadAccessPolicy, SalesAccessService (`findAccessibleLead`, `ownershipRequestScopeWhere`), SalesCrmEventsService (audit in the same transaction), recordActivityMonotonically, toFollowupView/toActivityView, existing idempotency conventions. Nothing duplicated.

## 4. Decisions applied

1 no UI; 2 no cancellation; 3 locks plus stale 409; 4 `PATCH /leads/:id/owner` unchanged; 5 no second owner route (test asserts 404); 6 Admin/Super Admin override decides every remaining approval, audited with `override:true` and the original approver ids; 7 first active department MANAGER, oldest first, with workspace access and `leads.owner.approve`; 8 `400 SALES_CRM_NO_ELIGIBLE_APPROVER` before any write; 9 all ownership and edit/delete events audit-only; 10 edit/delete Admin-only (action plus an explicit service check); 11 no Cancelled status; 12 `reviewQueueItemId` left null; 13 legacy create body accepted.

## 5. Transaction and concurrency design

Lock order is never reversed: lead -> follow-up (follow-up routes); lead only (request creation); request -> lead (decision).
- Create request: `SELECT ... FOR UPDATE` on the lead, then pending check, request, approvals, activity, event. Approvers are resolved before the transaction.
- Decide: `FOR UPDATE` on the request row first, then everything is re-read under the lock. Guarded `updateMany` on approval rows and on the request status. Final approval then locks the lead, runs stale checks (archived, owner still `fromOwnerId`, proposed owner active, both owners present), a compare-and-set on the lead owner, then recorder, request close, event. Any throw rolls everything back.
- Follow-ups: lead lock then follow-up lock; state re-read under the lock; compare-and-set on status; `nextFollowUpAt` recalculated inside the same transaction.
- Events are recorded in the transaction and delivered after commit.

Error contract: 403 `SALES_CRM_OWNERSHIP_SELF_APPROVAL` for a conflicted decider; 400 invalid input / no approver / closed request; 403 forbidden mutation; 404 hidden lead or request; 409 `SALES_CRM_OWNERSHIP_STALE`, `_REQUEST_PENDING`, `_REQUEST_CONFLICT`, `SALES_CRM_FOLLOWUP_CONFLICT`, `SALES_CRM_IDEMPOTENCY_CONFLICT`.

## 6. Real PostgreSQL results (21 of 21)

Cases 1 to 16 (below) and 17 to 21 (separation of duties). Disposable schema `apex_wpv_wp11db` (cloned schema-only, dropped afterwards; no schemas left). 16/16 pass with an 80 ms pause injected after the statements each race depends on. Proved: 5 simultaneous requests give exactly one PENDING (others 409); two approvers deciding together always end APPROVED with exactly one owner change, one history row, one grant, one Owner Changed activity, one owner_changed audit row (6 rounds); 5 identical final approvals change ownership once; reject vs approve never both win (8 rounds); reject vs first of two approvals ends REJECTED; Admin override racing the assigned approver completes once; stale owner, inactive proposed owner and archived lead each give 409 with request, approvals, history, activities and audit unchanged; a forced mid-transaction failure rolls back every write; no eligible approver writes nothing; former owner keeps read-only access; follow-up completion x4, same `creationRequestId` x3, create/reschedule/complete races and delete-vs-complete keep `nextFollowUpAt` equal to the earliest Pending follow-up.
Cases 17 to 21 use the real approver resolver over the real database (only the entitlement lookup is a stand-in): 17 a Manager who owns the lead is not chosen, is refused 403 on approve and reject with nothing changed, and the next Manager completes the transfer; 18 a Manager who is the proposed owner is skipped and refused; 19 no independent Manager gives 400 and zero rows in requests, approvals, activities and audit; 20 an Admin who is requester or proposed owner cannot self-override, an unrelated Admin can (audited, one history row); 21 concurrent cross-department approvals through the real resolver, three rounds, still succeed with one ownership change.
Control run: with the three `FOR UPDATE` clauses removed, tests 1 (duplicate pending) and 2 (stuck PENDING) fail, which reproduces the two source races. Locks restored and verified identical afterwards. The approver resolver is a stand-in in this suite (it is covered by its own unit spec); the event service is a stand-in that writes the audit row only.

## 7. Unit and regression results

- Full backend suite: 235 suites, 5,018 tests, all pass (re-run after the rule change) (run in 4 shards because a single run ran out of memory on this machine; this is an environment limit, not a test failure).
- WP-11 specs: 7 new suites; the Sales CRM specs together are 27 suites, 671 tests; the 7 WP-11 suites are 134 tests.
- Backend `tsc` clean; backend build clean (scratch output folder); frontend typecheck and build clean; `prisma validate` and `format --check` clean; architecture check OK.

## 8. Lint

Baseline after WP-09: 950 warnings, 0 errors. Now: 967 warnings, 0 errors (+17, unchanged by the rule change). All are the same existing `no-unused-vars` false positives on NestJS constructor parameter properties in the new services and controllers. No `eslint-disable`, no config change; record with the separate lint follow-up.

## 9. Confirmations

No change to `backend/prisma/**`, migrations, any frontend file, WP-10/12/13 files, or the four planning documents (still untracked and unstaged).

## 10. Behaviour changes you should know about

1. Creating a follow-up now requires the lead owner or an Admin (the old route allowed any in-scope user). It follows the plan's RBAC table.
2. The legacy body is still accepted, but an unreadable date such as `"tomorrow"` is now a 400 (it used to be stored with no due time), and a time that is already past is a 400. A date with no time may be today but not an earlier day. Extra unknown fields are now rejected by the validation pipe.
3. A pending request on the same lead is 409 (your brief) rather than the source's 400.
4. Resolved: the self-approval gap is closed by the rule in section 0.
5. Existing WP-02 behaviour, unchanged: an explicit admin ALLOW override can give an Intern `leads.reassign`, but never `leads.owner.approve`.
6. Admin override leaves each approval row's assigned approver as is and records the override in the audit metadata only (no schema field exists for "decided by").
7. The ownership list is capped at 500 rows and shows requests whose lead was archived with `leadArchived: true`, so approvers can still reject them.

## 11. Proposed local commit message

`feat(sales-crm): follow-ups and ownership backend`
