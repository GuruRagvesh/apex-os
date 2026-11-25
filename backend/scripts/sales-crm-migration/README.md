# Sales CRM migration dry-run CLI (WP-21)

This directory contains an offline-only snapshot validator and dry-run planner. It does not import data, connect to a
database, call an API, check remote file URLs, emit events, create notifications, or contact a provider. Apply, rollback,
and live file reconciliation belong to WP-22 and WP-24.

Snapshot layout:

- `manifest.json`: format/version, source migration status, one table entry per JSONL file, row counts and SHA-256.
- `<table>.jsonl`: UTF-8, one JSON object per line, strictly ordered by source `id`.
- decimals and timestamps are strings. Timestamps may retain six fractional digits.
- authentication data, password hashes, sessions, reset tokens and provider secrets are forbidden.

The manifest's `snapshotSha256` is the SHA-256 of canonical JSON for the manifest with that field omitted. The approved
map file follows the same rule for `mapsSha256` and is bound to both the source snapshot fingerprint and a canonical
target-catalogue fingerprint.

```powershell
npm.cmd --prefix backend run sales-crm:migration -- snapshot --out C:\safe\snapshot --label rehearsal-001
npm.cmd --prefix backend run sales-crm:migration -- validate --snapshot C:\safe\snapshot
npm.cmd --prefix backend run sales-crm:migration -- candidate-maps --snapshot C:\safe\snapshot --catalogue C:\safe\apex-catalogue.json --out C:\safe\map-candidates.json
npm.cmd --prefix backend run sales-crm:migration -- dry-run --snapshot C:\safe\snapshot --maps C:\safe\approved-maps.json --catalogue C:\safe\apex-catalogue.json --out C:\safe\dry-run-report.json
```

The snapshot command reads `SOURCE_CRM_DATABASE_URL` only from the process environment, opens a repeatable-read,
read-only transaction, exports allow-listed tables in bounded ID batches, and writes through a temporary directory.
It never prints the connection string or row values. Do not place the URL in source, a report, or a committed env file.

Candidate maps contain only opaque source and target ids; emails and names are used in memory and never written. A
candidate file is deliberately not an approved-map file. An operator must review it and create the separately checksummed
approved document with approver identity and timestamp before dry-run will accept it. The approved file is bound to the
canonical target-catalogue fingerprint, so changing a target user, department or team after approval forces a new review.

The report contains opaque legacy IDs, counts, hashes, exception categories and aggregates. It never contains contact
values, message bodies, private file URLs, credentials or migrated row payloads. Dry-run uses a bounded two-pass local-file
scan (at most 1,000,000 source identities) so missing lead, requirement, client, contact, trainer, file and mapping references
are reported as `ORPHAN_REFERENCE` with only a hash of the missing id.
