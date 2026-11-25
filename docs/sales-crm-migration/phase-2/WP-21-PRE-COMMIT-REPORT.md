# WP-21 offline migration foundation: pre-commit report

Status: implemented and validated locally. Nothing is staged or committed. No push, fetch, merge, deployment, shared
database write, target database connection, provider call, notification, socket event, or file-provider request occurred.

## Baseline and audit

- Apex branch: `feat/sales-crm-access-foundation`, baseline `b957b19f780dc4c5fb13df20e440b58523b24db5`.
- Standalone CRM contract: committed `main` at `f37d3d9e6c1bbf0feb6c13cd24aefe5757b5bcc6`, read with `git show` only.
- The standalone checkout's unrelated dirty files, including unapproved voice-note work, were not used as a contract and
  were not changed.
- WP-08 through WP-20 live HTTP/API formats were checked. WP-21 adds no controller, route, DTO, module registration,
  frontend API client, or response envelope.

## Implemented scope

- Operator CLI commands: `snapshot`, `validate`, `candidate-maps`, and `dry-run`.
- Read-only source snapshot in a PostgreSQL `REPEATABLE READ` transaction with `SET TRANSACTION READ ONLY`, 1,000-row
  keyset batches, bytewise ID ordering, atomic directory publication, per-table SHA-256, migration evidence, and a
  canonical manifest fingerprint.
- Secrets and authentication state are excluded: no sessions, password-reset tokens, password hashes, credentials,
  provider secrets, or secret-named nested fields.
- Exact data contracts: numeric and bigint strings, six-digit PostgreSQL timestamp precision, top-level snake_case to
  camelCase adaptation, and source IDs retained only as legacy identities/references.
- Candidate maps are PII-free and never auto-select ambiguous matches. Approved maps are separately signed and bound to
  both source snapshot and target-catalogue fingerprints, with approver identity and time.
- Dry-run is offline and target-write-free. It reuses the live phone, email, and company normalizers; exact decimal
  arithmetic; a bounded two-pass source-reference index; deterministic counts/checksums; and opaque exception/duplicate
  evidence. Missing entity references become `ORPHAN_REFERENCE` without exposing the missing ID.
- Historical audit and notification rows target only the Sales CRM legacy stores. The dry-run guarantee remains zero live
  Apex notifications, realtime events, outbound attempts, and database writes.
- WP-22 owns APPLY/restart/reconciliation/rollback. WP-21 cannot apply data.

## Cross-phase contract repairs

- The stale WP-10 source guard now requires the approved WP-19 message composer/template picker and still forbids the
  deferred location tracker.
- The stale polling contract now accepts WP-20's named reconnect handler, and requires registration, cleanup, and the
  shared reconnect coordinator while still forbidding direct refetch/invalidation in the socket hook.
- One unused mutation-test parameter was removed so every changed file is lint-clean; behavior is unchanged.

## Validation evidence

- WP-21 focused tests: 30 passed.
- Sales CRM backend: 84 suites, 2,130 passed.
- Complete backend regression: 293 suites, 6,484 passed across four shards. Shards 1-3 passed 1,594 / 1,644 / 1,511;
  shard 4 passed 1,735 after the stale WP-20 contract was corrected.
- Backend application typecheck and migration-script typecheck: clean.
- Changed-file ESLint: 0 errors and 0 warnings.
- Prisma schema validation: valid.
- Architecture: 308/308 self-tests and no boundary violation.
- Real PostgreSQL 18 snapshot proof on disposable local port 55434: all 50 allowlisted tables exported and validated;
  table/manifest hashes accepted; secret fields excluded; numeric and bigint strings exact; timestamp microseconds exact.
  The cluster, database, snapshot, and port were removed afterward. Existing ports 5432/5433 were not touched.
- `git diff --check`: clean.

## Build note

`tsc -p backend/tsconfig.json` and both typechecks pass. The combined backend `npm run build` stops before TypeScript at
`prisma generate`, because a running local process holds `node_modules/.prisma/client/query_engine-windows.dll.node` on
Windows (`EPERM` rename). I did not stop the user's running backend merely to release that generated dependency. This is an
environment lock, not a WP-21 compile or schema failure.

## Proposed commit boundary

1. `test(sales-crm): align completed phase contracts` — the WP-10 and reconnect source-reading test repairs only.
2. `feat(sales-crm): add offline migration dry run` — package script, migration CLI and helpers, WP-21 tests, README and
   API compatibility audit. Keep this report untracked unless explicitly approved for documentation history.

No staging or commit is approved by this report.
