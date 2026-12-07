# 08 — Migration Engine Plan

Design only; no importer is written. The engine is a CLI under `backend/scripts/sales-crm-migration/` (not an HTTP endpoint), run by the technical migration owner against **staging** only until cutover. It reads a read-only snapshot of the standalone CRM and writes only to Apex CRM tables.

## 1. Inputs

| Input | Source | Notes |
| --- | --- | --- |
| Snapshot | read-only copy of the production CRM database, exported with the wrapped `scripts/export_render_db.ts` logic (repeatable-read transaction, manifest, row counts) **plus** `_prisma_migrations` names and statuses | the engine refuses a snapshot whose manifest lacks migration names (TQ-01) |
| Approved maps | `SalesCrmLegacyUserMap`, `SalesCrmLegacyDepartmentMap`, `SalesCrmLegacyTeamMap` | prepared and approved before an APPLY run |
| Config | target environment, batch label, mode | no credentials in files; connection strings only from the operator's environment |

## 2. Batches, modes and restart

- Each run creates a `SalesCrmMigrationBatch` (mode DRY_RUN or APPLY; status RUNNING → COMPLETED / FAILED / ROLLED_BACK). A partial unique index allows only one RUNNING batch.
- **Dry run:** executes every step inside a transaction per table, writes exceptions and duplicate candidates, produces the reconciliation report, then rolls the data back. Exceptions and the report persist (written outside the rolled-back transaction).
- **Apply:** the same steps, committed table by table. Each step is idempotent: rows are upserted on `legacyId`, so a re-run after a failure skips committed rows and continues. Restarting with the same batch id resumes from the first incomplete step (step status kept in `counts` JSON).
- **Data reversal (not a schema rollback; Prisma has no down-migrations, see 01 section 0):** delete rows with `migrationBatchId = X` in reverse dependency order, then mark the batch ROLLED_BACK. Extended Apex tables (e.g. `sales_leads`) only ever receive rows with `legacyId`, so pre-existing Apex rows are never touched.
- **Staging reset (decision 33):** before every rehearsal, remove every previous batch (delete its rows by migrationBatchId, reverse dependency order) and assert zero rows with non-null `legacyId` in every CRM table.

## 3. Identity mapping

1. Build candidate user maps by case-insensitive email (`legacyEmail` = source `users.email`).
2. Apply the manual mapping list approved by an admin. Many legacy users may map to one Apex user (decision 6), and Snehal P legacy references map to `snehal.p@technoedgels.com` (decision 17).
3. Unmatched users → `UNMATCHED_USER` exceptions. Their records migrate with null Apex FKs and `legacy*` evidence (decision 19).
4. Inactive Apex targets are allowed (historical ownership, decision 18); they receive no CRM access rows.
5. Departments map by approved rows ("Sales Delivery" → "Sales & Delivery"); PLATFORM and LEADERSHIP need explicit admin choices (TQ-15). Teams map by (department, name).
6. `UserFunction` → `SalesCrmAccessProfile/Function` explicit grants only where they differ from the department default. `UserPermissionOverride` → `SalesCrmActionOverride` where mappable. Both are audited in `SalesCrmAccessAudit` with reason `MIGRATION`.
7. Passwords, sessions and reset tokens are never read into Apex (decision 3).

## 4. Import order

Follows Phase 1 `03` §6: maps → configuration and company profile → master data → contacts and leads → lead phones and client/trainer children → lead activities, follow-ups and notes → access grants and ownership → column preferences and legacy audit → requirements → requirement children → matches (recompute + compare), feedback, invitations (archive) → deals → files and documents → import/export history → notifications (read state, never delivered), domain events and backup history (archive).

## 5. Transformations (exact)

| Source | Target | Rule |
| --- | --- | --- |
| `leads.stage/source/lead_score/last_activity_at` | `leadStage/leadSource/score/lastActivityDate` | copy |
| `leads.tags String[]` | `tags_next` before the WP-23 contract step, then final `tags String[]` (`02` §1a) | copy |
| `followups.due_at` | `dueAt` + derived `followupDate/followupTime` (Asia/Kolkata) until the contract step | copy + derive |
| `deals.value Decimal` | `value_next` before the WP-23 contract step, then final `value Decimal(15,2)` (`02` §1b) | copy |
| `requirements.*` | Requirement extension | `leadId` may be null |
| any `*_id` → users | Apex user via map, else null + `legacy*` | never guessed |
| `audit_logs` | `SalesCrmLegacyAuditLog` | copy incl. `deduplication_key` (also inserted into `SalesCrmIdempotencyKey`) |
| `notifications` | `SalesCrmNotification` | `readAt` preserved; no Apex `Notification` row, no push |
| `domain_events`, `trainer_invitations`, `backup_history` | `SalesCrmLegacyArchive` | token hashes stripped |

## 6. Duplicates and exceptions

Duplicate candidates are written, never merged (decision 20). Keys: normalised phone (`lead-identity.ts#normalizePhone`), lower(email), normalised company name (`pipeline-normalization.ts#normalizeCompanyName`), GST. When an Apex unique constraint would reject a row, the row is **not** inserted; a `DUPLICATE_UNIQUE` exception records both legacy ids. CHECK violations (unknown stage or status) → `CHECK_VIOLATION`; the row is skipped. Orphans (FK to a missing source row) → `ORPHAN_REFERENCE`; the row is inserted with a null FK where the column is nullable, otherwise skipped.

## 7. Files

For each `file_metadata` row: copy metadata into `SalesCrmFile` (storageKind EXTERNAL_LINK for `linked/...` keys; NONE for import keys whose bytes were never stored), HEAD-check URLs during rehearsals, and record `BROKEN_FILE_LINK` exceptions. Decision 29 requires inaccessible files to block production, so the cutover checklist requires zero open file exceptions or an approved waiver per file.

## 8. Reconciliation

| Check | Method |
| --- | --- |
| Row counts | per source table: source count = inserted + skipped-with-exception, per batch |
| Ownership | count of leads per legacy owner = count per mapped Apex owner (+ unresolved) |
| Aggregates | Σ deal value, Σ requirement budgets, count by lead stage / requirement status / deal stage / follow-up status equal source |
| Checksums | SHA-256 over ordered (legacyId, key business fields) per table, compared source vs target |
| Report parity | dashboard and analytics endpoints for 5 fixed actors (SA, Admin, Manager, TL, Employee) and fixed periods compared field-by-field with the source CRM on the same snapshot (`09` §4) |
| Files | every document resolves (or has an approved waiver) |

The batch report (`counts`, `checksums`) is stored on the batch and exported as a file for sign-off.

## 9. Final cutover (decisions 34–35)

1. Announce the window; set the standalone CRM read-only (operational step outside this code).
2. Take the final snapshot with migration names.
3. Run DRY_RUN; review; run APPLY.
4. Reconcile; sign-off by the four approvers (`09` §6).
5. Switch users to Apex; keep the old CRM read-only for 30 days.
6. Rollback path: if acceptance fails during the window, remove the batch data by migrationBatchId (or restore the pre-cutover pg_dump of the Apex database) and reopen the old CRM.

Nothing in this plan requires production credentials during Phase 2. Every production access later needs a separate explicit approval.
