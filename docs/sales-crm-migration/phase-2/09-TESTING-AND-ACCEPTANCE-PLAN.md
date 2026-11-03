# 09 — Testing and Acceptance Plan

Apex test conventions: backend Jest specs in `backend/test/unit/*.spec.ts` (jest ^30). DB-backed tests use only the local integration database `127.0.0.1:55432/apex_os_attendance_integration` with an explicit `DATABASE_URL` (existing project rule). Every work package passes its tests locally before its local commit (rule: local test before push).

**Tooling gap (dependency decision D-2 in `11`):** Apex has backend `jest` ^30 and `supertest` ^7. It has **no** frontend component test runner (no Testing Library, no jsdom environment), no Playwright and no HTTP-mock library. Until you decide: frontend logic that is pure TypeScript (gating, calculations, adapters) is tested from backend Jest, which is how `sales-crm-frontend-gating.spec.ts` already works. Outbound HTTP is asserted with `jest.spyOn(global, "fetch")`. Browser and responsive checks run in the Claude desktop browser preview against the local dev server, with screenshots kept as evidence. The source frontend tests that need a DOM are ported only after D-2 is decided.

## 1. Ported source tests (reuse first)

All 51 PORT_WITH_ADAPTERS source tests in Phase 1 `11` §7.7 are ported (backend specs → `backend/test/unit/sales-crm-<name>.spec.ts`, frontend tests → package `__tests__`). Their expectations are parity assertions, so they are not rewritten. The voice-note spec waits on TQ-14. The 8 retired tests (auth, guard, env, health, ProtectedRoute, api) are covered by existing Apex tests.

## 2. Test types

| Type | Scope | Examples / gate |
| --- | --- | --- |
| Unit | pure logic (as-is files) | `followup-logic`, `stage-followup-mapping`, `analytics-metrics`, `pipeline-normalization`, `lead-identity` (ported specs, 100 % of cases) |
| DTO validation | each ported DTO | invalid enum, missing required field, extra field rejected (whitelist), date pattern (`date-time.constants`) |
| Service | each ported service method | happy path + each source error; Prisma mocked |
| Controller | each route | decorator metadata: `@RequireSalesCrmAction` present with the planned action (one table-driven spec over all controllers) |
| RBAC | 37 actions | 05 §9 (a)–(f) per action |
| Scope | COMPANY / DEPARTMENT / TEAM / OWN × lead, requirement, master data, audit | 4 fixture users per scope; in-scope visible, out-of-scope 404 on read and 403 on write |
| Negative security | body-supplied actor ignored; IDOR on every `:id` route; admin-only actions with ALLOW override still refused; redacted fields null | must pass before any page goes live |
| Transaction | stage change, transfer, ownership approval, import batch write | inject a failure mid-transaction → no partial rows |
| Idempotency | stage-change key, follow-up `creationRequestId`, requirement `creationRequestId`, transfer key, import re-apply | retry returns the same result; conflicting reuse → 409 |
| Concurrency | follow-up complete, single APPROVED trainer invariant | parallel requests → one winner |
| Frontend component | every ported/extended component | loading, empty, error, forbidden; buttons hidden without the action |
| Browser (local preview; Playwright only if D-2 approves it) | the journeys in `04` §2 "Browser tests" column | run against the local dev server and the integration DB |
| Responsive | each page at 375, 768, 1280 px | no horizontal page scroll; tables scroll inside their container |
| Migration | engine steps on a fixture snapshot | dry-run leaves no rows; apply is idempotent; rollback removes only the batch |
| Reconciliation | counts, aggregates, checksums (`08` §8) | zero unexplained differences |
| Report parity | dashboard D01–D13 and analytics A01–A13 (Phase 1 `07`) | source vs Apex JSON equal for 5 actors × 4 periods on the same snapshot |
| Import/export parity | lead CSV, master CSV/XLSX, master export, analytics export | same accepted/rejected rows and messages; same file name and columns |
| File | upload limits, MIME allow-list, signed download authorisation, broken link handling | — |
| Integration-disabled | comms mode `log-only`/`disabled`, autocomplete flag off, historical notifications | assert zero outbound HTTP (`jest.spyOn(global, "fetch")`) and zero push attempts |
| Load | list endpoints with 5,000 leads and 50,000 activities; dashboard/analytics with 1 year of data | p95 under 1.5 s locally; otherwise optimise **after** parity |
| Rollback rehearsal | apply → rollback → apply on staging copy | identical reconciliation both times |

## 3. Coverage gates

Every work package: all new and ported specs green, the access-guard metadata spec green, and no reduction of existing Apex suites (10 sales-crm/review-queue suites, 255 tests on 2026-11-03).

## 4. Report-parity harness (plan)

A read-only script calls the source CRM API (against a restored snapshot on a local or staging-only instance, never production) and the Apex API with the same mapped actors, then diffs the JSON. Approved intended differences are listed in a config file with the decision number: Apex scope narrowing (decision 9, TQ-02), Admin full analytics access (decision 10, TQ-06), and the dashboard "new requirements" counter reproduced exactly (TQ-12, no difference expected).

## 5. Business acceptance scripts (summary)

| Script | Steps |
| --- | --- |
| BA-1 Access | Sales & Delivery employee opens the CRM by department default; an explicitly denied colleague cannot; an Admin outside both departments has full access |
| BA-2 Lead journey | create → identity duplicate warning → Cold with follow-up → Level 3(A) with requirement → ownership request approved by two departments |
| BA-3 Sourcing | requirement → matches → select/approve trainer → PO documents → transfer → schedule |
| BA-4 Clients/Trainers | create client and trainer; duplicate flagged; documents open |
| BA-5 Deals | add deal → Won → revenue on dashboard for Manager, masked for Employee |
| BA-6 Reports | dashboard and analytics match the old CRM for the same period |
| BA-7 Imports/exports | lead CSV and master XLSX import with a Partial batch; export logged |
| BA-8 History | migrated lead shows the original activities, notes, ownership history and legacy owner evidence; old notifications appear as read and none were re-sent |

## 6. Required business approvers

Apex Super Admin; Sales & Delivery representative; Corporate Training representative; Technical migration owner. All four sign BA-1 to BA-8 and the reconciliation report before cutover.
