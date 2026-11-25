# WP-21 API and data-contract compatibility audit

Status: implementation evidence for local review. No remote, staging, production, or shared database operation was used.

## Baselines audited

- Apex OS: `feat/sales-crm-access-foundation` at `b957b19f780dc4c5fb13df20e440b58523b24db5`.
- Standalone CRM: committed `main` at `f37d3d9e6c1bbf0feb6c13cd24aefe5757b5bcc6`, read with `git show` only.
- The standalone checkout had nine unrelated local changes, including voice-note work. They were neither read as the source
  contract nor modified; WP-21 uses the committed schema and excludes sessions, reset tokens, and the unapproved voice-note
  feature.

## HTTP/API conclusion

WP-21 adds no controller, route, DTO, module registration, frontend client, or response envelope. It is an operator CLI under
`backend/scripts/sales-crm-migration/`. Therefore the live HTTP contracts completed in WP-08 through WP-20 do not change.
The existing access metadata tests and architecture checks remain the API-format gate.

## Compatibility rules implemented

| Concern | Existing Apex contract | WP-21 handling |
| --- | --- | --- |
| IDs | Apex uses cuid strings; the source uses UUIDs | source IDs remain `legacyId`; no UUID validator is reused and no Apex ID is invented during dry-run |
| User identity | Apex user IDs and evaluated access | a separately approved, snapshot-bound map translates source users; unmatched history uses null plus legacy evidence |
| JSON naming | raw PostgreSQL exports snake_case; Apex services and Prisma use camelCase | only top-level database column names are adapted to camelCase; nested JSON is preserved |
| Money | `Deal.valueNext` is exact Decimal; `value` remains until WP-23 | source numeric is exported and processed as a decimal string; dry-run plans both transition fields without floating-point arithmetic |
| Timestamps | PostgreSQL stores microseconds; JavaScript `Date` stores milliseconds | source timestamps are exported by PostgreSQL as UTC strings with six fractional digits and are not round-tripped through `Date`; only derived legacy date/time fields use `Date` |
| Lead identity | live services use `normalizePhone`, `normalizeEmail`, and `normalizeCompanyName` | duplicate candidates reuse the same helpers and are separated by entity type |
| Entity references | live rows use Apex foreign keys; source UUIDs cannot become Apex IDs | a bounded first pass indexes verified source identities; the planning pass preserves legacy references and reports missing rows as opaque `ORPHAN_REFERENCE` exceptions |
| Errors | live APIs use stable Sales CRM error codes | WP-21 is not an API; it uses exit code 1 plus sanitized operator errors and structured exception categories matching `SalesCrmMigrationExceptionType` |
| Historical audit | legacy rows are separate from live `ActivityLog` | dry-run targets `SalesCrmLegacyAuditLog`; it never creates a live activity or event |
| Historical notifications | history must never be pushed | dry-run targets only `SalesCrmNotification`; guarantees record zero Apex notifications, push, or realtime emissions |
| Communications | log-only and immutable historical communication activities | no provider or outbound module is imported; history is treated as data, never dispatched |
| Files | authenticated application reads; private provider addresses stay server-side | WP-21 exports metadata only, makes no URL request, and reports hashes/counts rather than private URLs |
| Secrets | passwords, sessions, reset tokens, provider secrets never migrate | auth tables are forbidden, password columns are removed in SQL, and secret-named nested fields are scrubbed and rejected by validation |

## Snapshot and map formats

- Snapshot: canonical manifest plus one deterministic UTF-8 JSONL file per allow-listed source table.
- Integrity: SHA-256 for every table and a canonical manifest fingerprint including Prisma migration status.
- Ordering: bytewise `C` ordering by source ID in export and validation.
- Approved maps: a separate canonical document bound to both snapshot and target-catalogue hashes, with approver ID/time and its own SHA-256.
- Candidate maps: deliberately use a different, unapproved format and contain only opaque IDs—never names or emails.
- Reports: counts, hashes, aggregates, opaque legacy IDs, exception categories, and hashed duplicate keys; no migrated row bodies.

## WP-22 boundary

WP-21 performs validation and planning only. It does not create `SalesCrmMigrationBatch` rows or write business data. WP-22
must reuse these exact snapshot, map, transformation, and report contracts when it adds transactional APPLY, restart,
reconciliation persistence, and rollback. WP-22 must prove that its inserted rows produce the same target checksums as WP-21.
