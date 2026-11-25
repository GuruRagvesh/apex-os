# WP-07 implementation report: Sales CRM common services

Date: 2026-11-04
Baseline: `2e992ce4 feat(sales-crm): schema D pipeline and operations`

## Scope delivered

- Added the reusable Sales CRM common module: audit, idempotency, lifecycle catalogue/orchestration, recipient resolution, durable notifications, per-user realtime delivery and CRM file persistence.
- Extended `UploadsService` with authenticated, fail-closed CRM storage. Existing ticket upload behavior is unchanged.
- Extended `EventsGateway` with a Sales CRM event sent only to `user:{id}` rooms.
- Registered the common module in `SalesCrmModule`.
- Added focused WP-07 unit coverage.

No Prisma schema, migration, controller, frontend, public route, cron job, external provider configuration or database data was changed.

## Safety contracts

- Historical notifications write only `SalesCrmNotification`; they create no Apex bell row and trigger no realtime delivery.
- New notifications write `SalesCrmNotification` and Apex `Notification` in the caller's transaction. Realtime delivery requires the returned envelope to be delivered after that transaction resolves.
- Recipient resolution has no actor or Super Admin fallback. Inactive or non-entitled recipients are removed using the existing Sales CRM entitlement service.
- New audit events require a real Apex actor and redact secret-shaped keys recursively.
- Idempotency keys use a canonical request fingerprint, reject different-payload reuse and handle unique-key races.
- CRM uploads accept only approved folders and MIME types, enforce 10 MB document / 5 MB import limits, calculate SHA-256, sanitize file names and delete stored bytes if the database row fails.
- CRM uploads fail with a clear service-unavailable response when authenticated Cloudinary is absent; no base64 fallback is used.
- Voice notes remain out of scope.

## Verification

| Check | Result |
|---|---|
| WP-07 focused suite | 11/11 passed |
| Sales CRM suites | 293/293 passed |
| Upload / notification regressions | 22/22 passed |
| Full backend unit suite | 4,640/4,640 passed (217 suites) |
| Backend typecheck | Passed |
| Backend build | Passed |
| Prisma validate / generate | Passed |
| Architecture boundaries | Passed; existing allowlisted debt only |
| `git diff --check` | Passed |
| Backend lint | Existing baseline failure only: `test/jest.env.ts` references unavailable rule `@typescript-eslint/no-var-requires`; WP-07 added no lint error |

## Carry-forward rules

- WP-08 and later mutation services must call realtime delivery only after their database transaction commits.
- A replaying workflow must load its already-created aggregate when `SalesCrmIdempotencyService.claim()` returns `replay: true`.
- Large-file storage configuration must be present before CRM document/import features are enabled in any environment.
- This work package provides no frontend surface; UI wiring remains in the later feature and shell work packages.
