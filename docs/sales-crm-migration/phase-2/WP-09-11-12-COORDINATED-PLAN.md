# WP-09, WP-11 and WP-12 — coordinated plan

Status: **APPROVED with decisions (section 18). WP-09 only is released for implementation; WP-11, WP-12 and WP-13 are not started.**
Date: 2026-11-04. Baseline: `3d3808dc feat(sales-crm): master data` on `feat/sales-crm-access-foundation`, tree clean, nothing pushed.
Per-package plans: `WP-09-IMPLEMENTATION-PLAN.md`, `WP-11-IMPLEMENTATION-PLAN.md`, `WP-12-IMPLEMENTATION-PLAN.md` (decision IDs `D09-n`, `D11-n`, `D12-n` live there; coordination decisions are `C-n` below).

---

## 1. Headline findings

1. **WP-09 can start now.** Everything it needs (WP-02, WP-05, WP-06, WP-07, WP-08) is committed. It needs no schema change.
2. **Doc 10 splits the follow-up code wrongly for WP-09.** The source stage change (and the follow-up create route) run through `FollowupLifecycleService`, which doc 10 assigns to WP-11. WP-09 cannot ship stage change without it, so that service and its three helper files move into WP-09 (D09-4). WP-11 builds the follow-up and ownership routes on top. (Corrected during implementation: the first draft also named activities and call logs; those handle follow-ups inline.)
3. **Stage change has a hidden WP-12 dependency.** For Level 3(A)/4(A) with a requirement title the source creates a requirement in the same transaction. WP-09 gates that single path with a clear 501 until WP-12 (D09-5). Stage changes without a requirement title work normally.
4. **WP-11 backend can follow WP-09 directly; WP-11 UI cannot.** The follow-up and ownership UI lives in four files that WP-10 is rewiring, so it stays dormant until WP-10 exists (section 4).
5. **WP-12 is BLOCKED** by WP-11, WP-13 and TQ-03 (section 6).
6. **The source ownership workflow has two real races and no stale-decision checks.** Two approvers deciding at the same time can leave a request stuck PENDING forever; two owner requests can both pass the "no other pending request" check. WP-11 fixes both with row locks and adds stale checks (D11-2). No schema change is needed.
7. **Two current Apex gaps affect WP-09:** the former-owner grant query is still a stub returning nothing, and no lead query excludes archived leads (and user-archival counts archived leads as open).
8. **ID format:** the source validates UUIDs; Apex IDs are `cuid`. Every ported DTO and pipe needs an adapter, and the source requirement-code generator must be replaced.
9. **No frontend test runner exists.** Frontend behaviour for WP-11 and WP-12 can only be verified by typecheck, build and the browser preview unless you decide on tooling (D-2/D12-8).

## 2. Dependency diagram

```
 Done (committed)                                   Not started
 ----------------                                   -----------
 WP-02 access ──┐
 WP-05 schema C ┤
 WP-06 schema D ┼──► WP-09  Leads backend ──┬──► WP-10  Leads UI wiring (separate plan)
 WP-07 common   ┤        (+ shared follow-up │          │
 WP-08 master   ┘         lifecycle blocks)  │          │
        │                                     │          ▼
        │                                     ├──► WP-11a Follow-ups + ownership BACKEND
        │                                     │          │
        │                                     │          └──► WP-11b  UI components + mounting  (needs WP-10)
        │                                     │
        └──► WP-13  Clients + trainers  (needs WP-08 only; separate plan)
                         │
 TQ-03 decision ─────────┤
 WP-11 complete ─────────┴──► WP-12  Requirements + sourcing   [BLOCKED until all three]
                                       │
                                       └─ also removes the WP-09 501 gate on Level 3(A)/4(A) capture
```

Preserved chain, exactly as you set it: `WP-09 → WP-11`, `WP-08 → WP-13`, `WP-11 + WP-13 → WP-12`.

## 3. WP-10 interaction with WP-11 (the exact finding)

| Question | Answer |
| --- | --- |
| What WP-11 backend work can follow WP-09 directly? | All of it: 10 routes (6 follow-up, 4 ownership), the row locks, stale checks, approver resolver, audit and events, and their tests. It needs scope-with-grants, the soft-delete filter, the lifecycle service and the ownership recorder from WP-09, and nothing from WP-10. |
| What WP-11 UI work requires WP-10? | Any edit to `SalesCrmLeads.tsx`, `LeadInfoPanel.tsx`, `FollowupTab.tsx` and `LeadTabs.tsx`: mounting `OwnershipPipeline`, the transfer-request dialog beside the owner field, and follow-up list/complete/reschedule. WP-10 removes the mock branch and the `NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED` flag from exactly these files. |
| Should the WP-11 UI stay dormant until WP-10? | Yes. New unreferenced components (ownership list, request/decision dialogs, follow-up dialogs, two API clients) could be added earlier, but they cannot be exercised by any test or browser path until mounted, so the plan recommends building them after WP-10 (D11-1). |
| What must not be implemented prematurely? | Edits to the four mounted files; any new route or menu item; any change to the feature flag; any second Leads page; any dialog wired to the old direct `reassignOwner` client call; the Level 3(A)/4(A) requirement capture (WP-12). |

## 4. WP-13 and TQ-03 relationship to WP-12

- **WP-13 → WP-12.** The matching service reads trainers from the database directly, but the UI needs client/POC pickers and a trainer list, and the client detail page hosts "create direct requirement". WP-13 supplies those. WP-13 depends only on WP-08 (done) and is independent of WP-09/WP-11 except for shared files, so it is logically parallel (section 7).
- **TQ-03 is an explicit decision gate.** Both `PATCH /requirements/:id` handlers are described in WP-12 §21. Static evidence suggests the lead-based handler (Route A) is registered first and shadows the training-pipeline one (Route B), while only Route B has a UI caller; Route A's mass-assignment would fail on the field the real UI sends. Recommendation: Route B canonical. **No code is removed or ported without your decision.**
- WP-12 stays labelled BLOCKED in its plan; it becomes implementation-ready only after the gates in section 8 are marked done and the plan is re-verified against the then-current HEAD.

## 5. Step-by-step execution order (recommended)

| Step | Work | Type | Gate before next step |
| --- | --- | --- | --- |
| 0 | You approve this plan and answer the decisions in section 10 | decision | G0 |
| 1 | **WP-09** backend (one local commit; optionally two: follow-up building blocks first) | sequential | G1 |
| 2 | **WP-10** Leads UI wiring (its own plan; not planned here) | sequential after 1 | G2 |
| 3 | **WP-11a** follow-ups and ownership backend | after 1 (does not wait for 2) | G3 |
| 4 | **WP-13** clients and trainers (its own plan) | after WP-08 (can precede 1–3 logically) | G4 |
| 5 | **TQ-03** decision | any time; needed before step 7 | G5 |
| 6 | **WP-11b** follow-up and ownership UI | after 2 and 3 | G6 |
| 7 | Re-verify the WP-12 plan against HEAD; mark WP-12 implementation-ready | gate | G7 |
| 8 | **WP-12** requirements and sourcing (up to three local commits) | after 3, 4, 5 | G8 |

## 6. What can run in parallel and what cannot

Logically independent (can be designed, reviewed and tested separately):

- WP-13 and WP-09/WP-11 (different modules, different pages).
- WP-10 and WP-11a (both start after WP-09; different files).
- Writing the WP-12 tests and fixtures while WP-13 is built.

Must stay sequential:

- WP-09 → WP-10, WP-09 → WP-11a, WP-10 → WP-11b.
- WP-11 + WP-13 + TQ-03 → WP-12.
- Anything that edits the same file: `sales-crm.module.ts`, `sales-access.service.ts`, `sales-crm-lifecycle-events.ts`, `leads.service.ts`, `crm-routes.ts`.

Practical rule for this project: all work happens in one checkout (no worktrees, no clones, as set by the project rules), so **parallel work packages share a working tree and would collide on those files**. I therefore recommend executing the packages one at a time, and using "parallel" only for planning and review (C-4).

## 7. Shared pieces implemented once

| Shared piece | Built in | Used by | Note |
| --- | --- | --- | --- |
| `FollowupLifecycleService`, `followup-logic`, `followup-recalculate`, `stage-followup-mapping` | WP-09 | WP-09 stage/activity/call log; WP-11 follow-up routes | D09-4 |
| `LeadOwnershipRecorder` (history + former-owner grant) | WP-09 | WP-09 owner change/bulk; WP-11 final approval | D09-9 |
| Lead access policy (owner / Admin / former owner, redaction predicates) | WP-09 | WP-09, WP-11, WP-12 (lead-owner checks) | |
| Real `activeLeadGrantIds` and `deletedAt: null` filter in `SalesAccessService` | WP-09 | every lead and child query | replaces the stub |
| Lifecycle event catalogue growth (owner-transfer, follow-up update/delete, lead audit-only codes, requirement codes) | **WP-09, once** (recommendation C-2) | WP-09, WP-11, WP-12 | avoids three edits to one file |
| `@IsCrmId()` decorator and cuid-safe pipes | WP-09 | all DTOs in all three packages | UUID validators must not be used |
| Request-id/idempotency conventions, `SALES_CRM_*` error codes | existing (WP-07) | all | add `SALES_CRM_OWNERSHIP_STALE`, `SALES_CRM_REQUIREMENT_CAPTURE_PENDING` |
| `pipeline-normalization` | WP-12 or WP-13 (whichever first) | WP-12, WP-13 | reconcile with the WP-08 normaliser |
| Test fixtures: users per scope level, leads, grants, a Manager with and without CRM access | WP-09 (`backend/test/helpers`) | WP-11, WP-12 specs | |
| UI shells `LoadingSkeleton`, `ErrorPanel`, `ForbiddenPanel` | WP-10 (first UI consumer; they do not exist yet in `FE/shared/frontend/components`) | WP-11b, WP-12 UI | doc 04 §1; C-3 |
| Typed API clients | one new file per area | WP-10 (leads), WP-11b (ownership, follow-ups), WP-12 (requirements); clients/trainers = WP-13 | never duplicated |

## 8. Shared DTOs, permission checks and scope checks

- **DTOs:** one `date-time` constant and zoned-date-time pattern (WP-09) reused by follow-up and stage DTOs; the follow-up `dueAt` rule (future instant, Asia/Kolkata, legacy `followupDate`/`followupTime` accepted and dual-written) is defined once.
- **Permissions (source → Apex action):** leads view/create/update/reassign/activity/sensitive-edit/delete/contact.view/owner.approve map one-to-one (table in WP-09 §11); `followups.manage` for follow-up create/complete; `requirements.manage`, `sourcing.work`, `delivery.work`, `requirements.budget.view`, `sourcing.trainer_budget.view` for WP-12. All 37 actions already exist in the WP-02 catalogue; **no new action is expected**.
- **Scope:** lead scope from the entitlement snapshot plus live grants (WP-09); child records inherit the lead; ownership list uses `ownershipRequestScopeWhere` (WP-11); requirement scope uses `buildRequirementWhere` plus a lead-owner clause (WP-12). Reads 404, writes 403 everywhere.

## 9. Shared notification and audit events

Audit: one `ActivityLog` action name per operation (`crm.lead.*`, `crm.followup.*`, `crm.requirement.*`), actor always the JWT user, written inside the change's transaction.

Notifying events (existing 19 codes) stay the only notifying ones: `lead.created`, `lead.stage_changed`, `lead.transferred`, `followup.created`, `followup.completed`, and the 12 `requirement.*` codes. New codes added once in WP-09 are **audit-only**: `lead.owner_changed`, `lead.owner_transfer_requested`, `lead.owner_transfer_partially_approved`, `lead.owner_transfer_rejected`, `lead.archived`, `lead.creation_rejected_duplicate`, `lead.activity_added`, `lead.call_logged`, `lead.note_added`, `followup.updated`, `followup.deleted`, `requirement.updated`, `requirement.note_added`, `requirement.owner_changed`, `requirement.transferred_to_pipeline`. Whether any of them should notify is a question for you (D09-10, D11-6).

## 10. Integration-test boundaries

- Unit and service tests mock Prisma, as the existing 10 `sales-crm-*` specs do.
- Concurrency, scope and API-contract tests need a **real database**. The project rule is the local integration database only (`127.0.0.1:55432/apex_os_attendance_integration`, explicit `DATABASE_URL`); no shared, staging or production database is ever used. That database must be running when those specs run; if it is not, they are reported as not run, never as passed.
- WP-09 tests do not exercise follow-up CRUD or ownership routes; WP-11 tests use WP-09 fixtures; WP-12 tests use the WP-09 stage service for the capture path.
- Frontend: typecheck and production build in every package; behaviour only in the desktop browser preview (screenshots at 375, 768, 1280 px) unless tooling is approved.
- Full backend regression (`npm run test:unit`, 4,647 tests at WP-08), `tsc`, Prisma validate, architecture check, backend build and a lint comparison with the baseline run before every commit.

## 11. Local commit order

1. `feat(sales-crm): leads backend parity` (WP-09; optionally preceded by `feat(sales-crm): follow-up lifecycle building blocks`)
2. WP-10 commit(s) (its own plan)
3. `feat(sales-crm): follow-ups and ownership backend` (WP-11a)
4. WP-13 commit(s) (its own plan)
5. `feat(sales-crm): follow-ups and ownership ui` (WP-11b, after WP-10)
6. `feat(sales-crm): requirements and sourcing backend`, optionally `feat(sales-crm): requirement files`, then `feat(sales-crm): requirements and sourcing ui` (WP-12)

Nothing is pushed or sent to a remote at any step; each commit is made only on your instruction.

## 12. Stop/go gates

| Gate | Condition to go |
| --- | --- |
| G0 | You have reviewed the four plans and answered the decisions you want settled before WP-09 (at least D09-1…D09-11 and C-1…C-5) |
| G1 (after WP-09) | all WP-09 definition-of-done items; full backend suite green; no schema/frontend change; you approve the local commit |
| G2 (after WP-10) | its own gate; WP-10 plan approved separately |
| G3 (after WP-11a) | races proven by parallel-call tests; stale checks proven; lifecycle matrix still 0 unknown; you approve the commit |
| G4 (after WP-13) | its own gate |
| G5 | you record the TQ-03 decision (and, ideally, a staging-copy probe has confirmed the live route) |
| G6 (after WP-11b) | all UI states verified in the browser at three widths; account switch and revocation checked; you approve the commit |
| G7 | G3, G4, G5 and (per C-1) G6 are done; the WP-12 plan is re-checked against the then-current HEAD and its blocker table is cleared |
| G8 (after WP-12) | its definition of done; you approve each commit |

Every gate ends with a stop and a report; the next package does not start until you say so.

## 13. Reuse totals (planned)

Counts are of rows in the three reuse maps. WP-09 has 23 rows (one is out of scope), WP-11 has 19, WP-12 has 22 (one is out of scope). A row whose category is two-part counts once in each.

| Category | WP-09 | WP-11 | WP-12 | Total as listed | After removing 3 rows that WP-11 repeats from WP-09 |
| --- | --- | --- | --- | --- | --- |
| REUSE_AS_IS | 3 | 2 | 3 | **8** | 7 |
| PORT_WITH_ADAPTERS | 14 | 13 | 17 | **44** | 42 |
| EXTEND_EXISTING_APEX | 5 | 4 | 0 | **9** | 8 |
| WRAP_LEGACY_LOGIC | 0 | 1 | 1 | **2** | 2 |
| REWRITE_REQUIRED | 0 | 0 | 0 whole items | **0** (one partial: the requirement code generator, WP-12 row 8) | 0 |
| RETIRE (needs approval) | 0 | 0 | 0 | **0** | 0 |
| Out of scope for the package (belongs to WP-15 / WP-13) | 1 | 0 | 1 | 2 | 2 |
| **Classified items** | 22 | 20 | 21 | **63** | **59** |

No component is rebuilt for styling reasons. The only rewritten logic is the requirement-code generator (reason: UUID-derived codes do not work with cuid ids).

## 14. Impact totals (planned)

| Impact | WP-09 | WP-11 | WP-12 | Total |
| --- | --- | --- | --- | --- |
| Schema changes / migrations | 0 / 0 | 0 / 0 | 0 / 0 | **0 / 0** |
| Backend routes | 9 new + 6 extended | 9 new + 1 extended | 18 new + 1 extended (+2 file routes if D12-4) | **36 new + 8 extended (+2)** |
| New backend source files (approx.) | 26 | 10 | about 31 | about 67 |
| Changed backend source files | 6 | 5 | 5 | 16 (several shared) |
| New backend test specs | 10 (+2 extended) | 8 (+1 extended) | 10 (+2 extended) | 28 (+5 extended) |
| Frontend files new / changed (mounted) | 0 / 0 | 7 / 4 (after WP-10) | 14 / 2 now and 2 after WP-10 | 21 / 8 |
| User-lifecycle matrix | no new User FK expected | none | none | stays at 114 classified, 0 unknown |
| Models used | 12 | 10 | about 18 | all from WP-03–WP-08 |
| Docs updated | doc 10 | docs 03, 10 | docs 10, 11 | |

## 15. Decisions requiring your answer

Coordination decisions:

| ID | Question | Recommendation |
| --- | --- | --- |
| C-1 | Does "WP-11 is complete" (the WP-12 unblocking condition) mean the backend commit only, or also the UI commit (WP-11b)? | Backend only: WP-12's backend does not need the ownership UI, and the UI depends on WP-10 timing. |
| C-2 | Add all new lifecycle event codes for WP-09, WP-11 and WP-12 once, in WP-09? | Yes. |
| C-3 | Build `LoadingSkeleton`, `ErrorPanel`, `ForbiddenPanel` once in WP-10 (first UI consumer)? | Yes. |
| C-4 | One checkout, packages executed one at a time (parallelism only in planning and review)? | Yes, to respect the single-checkout rule. |
| C-5 | Apply the doc corrections in the matching implementation commits (doc 10: follow-up lifecycle service to WP-09, WP-11 split, 501 gate; doc 03: E038 note; doc 11: TQ-03)? | Yes, inside each package's commit. |

Package decisions (full text and recommendations are in each plan):

- **WP-09 (D09-1…D09-11):** list response shape and legacy array; Apex versus source field names; duplicate rule (email); follow-up lifecycle service in WP-09; 501 gate for requirement capture; stage-change action; contact redaction narrowing; soft delete without restore; ownership history/grant in the existing owner route; which events notify; stage compare-and-set.
- **WP-11 (D11-1…D11-9):** UI timing relative to WP-10; ownership cancellation (not in source) and stale checks; direct owner-change authority; Admin override; approver eligibility; notifications; admin-only follow-up edit/delete (C-6); follow-up cancel (needs schema, not recommended); review-queue link.
- **WP-12 (D12-1…D12-9):** TQ-03; backend-only slice before WP-13; 404 versus 403; file upload and download; budget-mutation response; legacy requirement visibility in the queue; requirement-code generator; frontend test tooling; fulfilled view versus separate route.

## 16. Recommended implementation order

1. You answer the decisions you want fixed (C-1…C-5 and D09-1…D09-11 are needed before WP-09 starts).
2. **WP-09.**
3. WP-10 (its own plan), and **WP-11a** straight after WP-09.
4. WP-13 (its own plan).
5. TQ-03 decision, then WP-11b once WP-10 is in.
6. Re-verify and release WP-12; then **WP-12**.

## 17. Planning-pass verification

- HEAD `3d3808dc`; `git status` clean apart from these four untracked planning files; nothing staged, committed or pushed; no remote command run.
- The standalone CRM (HEAD `1e55b9f`, 9 pre-existing uncommitted changes) was only read; its status output is byte-identical before and after.
- No application code, Prisma schema, migration, test, existing document or database was touched; no dependency installed.

## 18. Approved decisions (recorded 2026-11-04)

The plans were approved with the decisions below. The findings in section 1 were confirmed, including moving the lifecycle service into WP-09, temporarily gating requirement-producing stage changes, and delaying the WP-11 UI until WP-10.

| ID | Approved decision |
| --- | --- |
| C-1 | WP-11 backend completion is enough to unblock WP-12 backend. WP-11 is not fully delivered until its UI is mounted after WP-10. |
| C-2 | The complete lifecycle-event catalogue is added once, in WP-09. Only approved events may send notifications. |
| C-3 | The shared loading, error and forbidden panels are built once, in WP-10. |
| C-4 | Packages run sequentially in this single checkout. |
| C-5 | Documentation corrections are applied in their matching implementation commits. |
| D09-1 … D09-11 | Approved as written in the WP-09 plan section 22, with the clarifications recorded in that plan. |
| D11-1 … D11-9 | Approved: UI only after WP-10; no ownership-request cancellation, but locks and stale protection; Apex direct owner-change authority preserved; Admin/Super Admin override; first eligible Manager; audit-only ownership events (notifications deferred to WP-20); follow-up edit/delete Admin/Super Admin only; no cancelled follow-up status; `reviewQueueItemId` stays null. |
| TQ-03 / D12-1 … D12-9 | Route B (training-pipeline) is the canonical `PATCH /requirements/:id`; Route A is not ported; compatible `priority`, `status`, `timeline` are still accepted through Route B with Route B validation, authorisation and audit; Route A's creator-only rule is not added; no partial WP-12 before WP-11 and WP-13; 404 for out-of-scope reads; authorised upload/download after CRM storage configuration is validated, link registration kept; 403 for unauthorised budget mutation; legacy data unchanged and shown under a separate `Legacy` filter; CSPRNG requirement codes with unique-index retry; Testing Library plus jsdom approved for WP-12 component tests (no Playwright); one requirements route with `?view=fulfilled`. |

Execution: WP-09 only is released. WP-11, WP-12 and WP-13 are not started.
