# WP-13 report: Clients and Trainers (contract for WP-12)

Local commits only; nothing pushed. Branch `feat/sales-crm-access-foundation`. No schema, migration, dependency, lockfile, staging, production or remote change.

## Commits

| # | Hash | Subject |
| --- | --- | --- |
| R1 | `702dfbce` | fix(sales-crm): align master-data trainer availability with the schema enum |
| 1 | `9b50c7e3` | feat(sales-crm): add client and trainer shared helpers |
| 2 | `bdde5be6` | feat(sales-crm): clients backend |
| 3 | `1553e048` | feat(sales-crm): client activities, notes and follow-ups |
| 4 | `f752e2e9` | feat(sales-crm): trainers backend |
| 5 | `07616673` | feat(sales-crm): trainer activity, feedback and document links |
| 6 | `705c5a1b` | feat(sales-crm): client and trainer api clients and shared dialog |
| 7 | `a3c2c859` | feat(sales-crm): clients ui |
| 8 | `efee45da` | feat(sales-crm): trainers ui |
| 9 | `92df56d7` | feat(sales-crm): activate clients, trainers and pipeline routes |
| 10 | this commit | docs(sales-crm): client and trainer contract for requirements |

## Routes (20)

Clients: `GET /clients`, `GET /clients/options`, `POST /clients`, `GET /clients/:id`, `PATCH /clients/:id`, `GET /clients/:id/contacts`, `GET /clients/:id/requirements`, `POST /clients/:id/activities`, `POST /clients/:id/notes`, `POST /clients/:id/followups`, `POST /clients/:id/followups/:followupId/complete`.
Trainers: `GET /trainers`, `GET /trainers/options`, `POST /trainers`, `GET /trainers/:id`, `PATCH /trainers/:id`, `GET /trainers/:id/requirements`, `POST /trainers/:id/activities`, `POST /trainers/:id/feedback`, `POST /trainers/:id/document-links`.
Pages: `/sales-crm/clients`, `/sales-crm/clients/:id`, `/sales-crm/trainers`, `/sales-crm/trainers/:id`; `/sales-crm/pipeline` redirects.

## Permission and redaction matrix (server side, verified on a disposable PostgreSQL schema)

| Person | Client commercial (`paymentTerms`, `logisticsValue`) | Trainer `dailyRate` | IDENTITY / CONTRACT documents | Can edit |
| --- | --- | --- | --- | --- |
| Admin | visible | visible | visible | all |
| Owner (SALES) | visible | n/a | n/a | own records |
| Other `clients.manage` holder | visible | hidden | n/a | only in scope |
| `clients.view` only | `null` (Hidden) | hidden | n/a | no |
| `sourcing.trainer_budget.view` holder | n/a | visible | with `trainers.manage` | per scope |
| `trainers.view` only (delivery) | n/a | `null` (Hidden) | hidden | no |
| No `clients.view` / `trainers.view` | 403 | 403 | 403 | no |

## Contract for WP-12

- **Read ports** (`SC/common/sales-crm-requirement-read.port.ts`): `CLIENT_REQUIREMENTS_READER` (`listForClient`, `countsForClients`, `summary`) and `TRAINER_REQUIREMENTS_READER` (`listForTrainer`, `canView`). WP-13 registers `SalesCrmRequirementReadDefaultProvider` (administrator sees all, everyone else only requirements they own). **WP-12 replaces the provider under the same two tokens** with its `RequirementAccessPolicy`; no client or trainer service changes.
- `canView(requirementId, actor)` is new in slice 5: trainer feedback tied to a requirement returns 404 unless the reader says the caller may see it. WP-12's provider must implement it.
- Shared helpers WP-12 imports (never copies): `SC/common/sales-crm-normalization.ts`, `SC/common/sales-crm-record-access.ts` (`redactFields`, `assertNotStale`, `parseExpectedUpdatedAt`), `SC/common/sales-crm-idempotent-run.ts`, `SC/clients/clients.constants.ts`, `SC/trainers/trainers.constants.ts`.
- Pickers: `salesCrmClientsApi.options()` (`ClientOption`), `salesCrmClientsApi.contacts()` (POC check), `salesCrmTrainersApi.options()` (`TrainerOption`, no rates), detail types in `@apex/sales-crm-shared`. Direct entry: `ClientRequirementEntry` from `@apex/sales-crm-clients`; the client page shows no "New requirement" button until the Requirements page is live.
- Shared UI: `@apex/sales-crm-shared/components/CrmDialog` and `StatStrip`, `@apex/sales-crm-shared/lib/crm-format`.
- Feedback shows the requirement by id only; WP-12 may enrich it with its own policy.
- Remaining WP-12 blockers: none from WP-13. WP-12 is unblocked once approved. It was not started.

## Stale-edit and concurrency evidence (real PostgreSQL, disposable schemas, dropped afterwards)

- Clients (11 tests): five simultaneous creates leave one row; two editors on one version leave one winner and a 409; edits made through the Database page and contact-only edits also make the version stale; a control run without `FOR UPDATE` fails.
- Client children (11 tests): replay by key returns the first record, a different body is 409, six simultaneous identical requests make one row, a failed transaction does not consume the key, five simultaneous completions leave one winner.
- Trainers (10 tests): six simultaneous creates of one e-mail or phone leave one row (409 naming the field), archived trainers still block duplicates, two-editor race and out-of-date save are 409 with no write, a control run without the lock fails.
- Trainer children (9 tests): activity replay, failed transaction, feedback visibility through the port, eight simultaneous document links take versions 1 to 8, a control run without the lock fails.
- Browser (disposable schema, signed-in people): stale edit from a second session showed the message and reset the form without overwriting; follow-up completion; document link version 2; account switch to a delivery user showed "Hidden" and no add buttons; revocation with a dialog open was refused (0 rows written) and returned the person to Apex Home.

## Findings

1. **Existing WP-08 defect, not fixed (outside this plan):** archiving a trainer that has a daily rate through the Database page fails, because the archive audit puts the decimal rate straight into a JSON field (`sales-crm-master-data.service.ts` canonical trainer row). One-line fix: convert `daily_rate` to a string in that snapshot. Needs approval.
2. Shared stat strip overflowed a 375px phone (found in the browser check, fixed in commit 9).
3. `architecture:test` reports 2 failures about the Leads API contract and Leads test imports, in files WP-13 did not touch (WP-10 era).
4. After completing a client follow-up the completed row no longer has the button that opened the dialog, so focus returns to the page body. Acceptable; could focus the tab panel later.
5. Frontend lint baseline errors (for example `shell/frontend/lib/theme.tsx`) are unchanged; every new file is lint-clean.

## Final validation

- Backend full suite in four shards: 251 suites, 5,527 tests. Three failures on the first run: two stale source-contract specs (`sales-crm-wp10-source` still forbade client and trainer pages, `sales-crm-wp11b-source` still expected `CrmDialog` under Leads), updated in this commit and now passing; and `monthly-attendance-report` Q2, a timing test (53 s against a 30 s limit while four shards ran together) unrelated to Sales CRM.
- Frontend: 32 suites, 315 tests. Typecheck, production build (new routes listed), architecture check clean; `architecture:test` has the 2 failures in finding 3.
- Backend typecheck and TypeScript emit, `prisma validate`: clean. Backend lint: 0 errors on all new and changed files (constructor-parameter warnings only, as in WP-09).
- Baselines before WP-13: backend 241 suites / 5,096 tests, frontend 18 / 200.
