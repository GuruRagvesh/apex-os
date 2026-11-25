# 02 — Model-by-Model Design

Decision words: **reused** (Apex model used unchanged), **extended** (existing Apex model gets fields or changes), **added** (new Apex model), **wrapped** (legacy data or logic read through an adapter, not stored as a product table), **archived** (copied into a read-only archive table), **retired** (not carried over), **unresolved** (blocked on a named question). Full field lists are in `01-TARGET-DATABASE-ARCHITECTURE.md`.

## 1. Existing Apex models to extend

| Apex model | Decision | Design summary | Risky changes (expand–contract) | Source evidence |
| --- | --- | --- | --- | --- |
| `Lead` (`sales_leads`) | extended | Add `createdById`, `companyId` → SalesCrmClient, `entryType`, `technologies String[]`, `groupOwner`, `gender`, `customerSegment`, `partnerName`, `qualificationResult`, `branch`, `incomeRange`, `nextFollowUpAt`, `deletedAt`, `legacyOwnerId`, `legacyCreatedById`, `legacyId`, `migrationBatchId`. Keep the Apex names `leadStage`, `leadSource`, `score`, `lastActivityDate` and map the source names to them. Keep `departmentId` (owner department for scope). Add the stage, priority, score, age and entryType CHECKs. | `phone` required → optional (LinkedIn leads, TQ-16). `ownerId` required → nullable for history (legacy evidence + CHECK, see `01` §0). `tags Json?` → final `tags String[]` by the exact sequence in §1a. Hard delete → soft delete (service change, TQ-11). Email stays **non-unique** (duplicates flagged). | `schema.prisma:394-457` |
| `LeadActivity` | extended | Add `stage`, `message`, `stageDetails Json?`, `actorDepartmentId`, `actorTeamId`, `containsSensitiveData`, `legacyId`, `migrationBatchId`; indexes (createdById, occurredAt) and (actorDepartmentId, occurredAt). | none (additive) | `:472-498` |
| `FollowUp` | extended | Add `dueAt DateTime timestamptz`, `nextAction`, `completedAt`, `creationRequestId @unique`, `assignedDepartmentId`, `assignedTeamId`, `legacyId`, `migrationBatchId`; status CHECK. | `followupDate`/`followupTime` strings → `dueAt` (TQ-17): add `dueAt`, backfill from date + time in Asia/Kolkata, switch reads, drop the strings in a later package. | `:500-525` |
| `Requirement` | extended | Add about 30 source fields (code, clientId, pocId, origin, creationRequestId, budgets, schedule, sourcing, transfer, createdById, legacy fields). Default status becomes "Requirement Received", plus the 14-value status CHECK. | `leadId` required + Cascade → optional + SetNull (direct-pipeline requirements). The FK is dropped and recreated in one migration. | `:542-610` |
| `Deal` | extended | Add `status`, `wonAt`, `wonById`, `wonByDepartmentId`, `wonByTeamId`, `lostAt`, `legacyWonById`, `legacyId`, `migrationBatchId`, `value_next`; stage (existing `stage` column; no `leadStage`), payment and status CHECKs. `paymentStatus` stays optional in the schema (Apex is looser) but the service always writes it (default "Pending"). | `value Float` → final `value Decimal(15,2)` (TQ-18) by the exact sequence in §1b. | `:872-899` |
| `Notification` (Apex) | reused (bridge) | Not altered. New CRM events also write one Apex notification so the bell and push work (`dedupeKey = sourceEventId`). History goes to `SalesCrmNotification`. | none | Apex `schema.prisma:613-632` |

### 1a. Lead tags: one final field `tags String[] @default([])`

| Step | Work package | Exact change |
| --- | --- | --- |
| 1 Expand | WP-05 | add column `tags_next text[] NOT NULL DEFAULT '{}'` (Prisma field `tagsNext String[] @default([]) @map("tags_next")`); keep `tags jsonb` |
| 2 Backfill | WP-05 (data step in the same migration) | `UPDATE sales_leads SET tags_next = ARRAY(SELECT jsonb_array_elements_text(tags)) WHERE jsonb_typeof(tags) = 'array';` and rows where `tags` is not a JSON array are listed by a pre-check query and fixed or reported before the step |
| 3 Switch | WP-09 | service writes **both** columns and reads `tags_next` only; API field name stays `tags`; migration engine writes `tags_next` |
| 4 Contract | WP-23 | `ALTER TABLE sales_leads DROP COLUMN tags; ALTER TABLE sales_leads RENAME COLUMN tags_next TO tags;` and Prisma field becomes `tags String[] @default([])`; service stops dual-writing |
| Reversal | each step | step 1–3: `ALTER TABLE sales_leads DROP COLUMN tags_next;` (old `tags` untouched); step 4: only by clean restore of the pre-WP-23 dump |

### 1b. Deal value: one final field `value Decimal(15,2)`

| Step | Work package | Exact change |
| --- | --- | --- |
| 1 Expand | WP-06 | add `value_next numeric(15,2) NOT NULL DEFAULT 0` (`valueNext Decimal @default(0) @db.Decimal(15,2) @map("value_next")`) |
| 2 Backfill | WP-06 | `UPDATE sales_deals SET value_next = round(value::numeric, 2);` plus a check query that lists rows where `abs(value - value_next) > 0.001` |
| 3a Resync (immediately before the switch) | WP-14 | one-time resynchronisation, because deals created or updated between WP-06 and WP-14 only wrote the Float: `UPDATE sales_deals SET value_next = round(value::numeric, 2) WHERE value_next IS DISTINCT FROM round(value::numeric, 2);` |
| 3 Switch | WP-14 | service **dual-writes** both columns, reads `value_next`; migration engine writes `value_next`; the transition (rows written before the switch, dual-write, read) is tested |
| 4 Contract | WP-23 | `ALTER TABLE sales_deals DROP COLUMN value; ALTER TABLE sales_deals RENAME COLUMN value_next TO value;` → Prisma `value Decimal @default(0) @db.Decimal(15,2)` |
| Reversal | each step | steps 1–3: `DROP COLUMN value_next`; step 4: clean restore only |

`FollowUp.dueAt` uses the same four steps (final names: `dueAt`; `followupDate`/`followupTime` dropped at WP-23).

### 1a. Lead tags: one final field `tags String[] @default([])`

| Step | Work package | Exact change |
| --- | --- | --- |
| 1 Expand | WP-05 | add column `tags_next text[] NOT NULL DEFAULT '{}'` (Prisma field `tagsNext String[] @default([]) @map("tags_next")`); keep `tags jsonb` |
| 2 Backfill | WP-05 (data step in the same migration) | `UPDATE sales_leads SET tags_next = ARRAY(SELECT jsonb_array_elements_text(tags)) WHERE jsonb_typeof(tags) = 'array';` and rows where `tags` is not a JSON array are listed by a pre-check query and fixed or reported before the step |
| 3 Switch | WP-09 | service writes **both** columns and reads `tags_next` only; API field name stays `tags`; migration engine writes `tags_next` |
| 4 Contract | WP-23 | `ALTER TABLE sales_leads DROP COLUMN tags; ALTER TABLE sales_leads RENAME COLUMN tags_next TO tags;` and Prisma field becomes `tags String[] @default([])`; service stops dual-writing |
| Reversal | each step | step 1–3: `ALTER TABLE sales_leads DROP COLUMN tags_next;` (old `tags` untouched); step 4: only by clean restore of the pre-WP-23 dump |

### 1b. Deal value: one final field `value Decimal(15,2)`

| Step | Work package | Exact change |
| --- | --- | --- |
| 1 Expand | WP-06 | add `value_next numeric(15,2) NOT NULL DEFAULT 0` (`valueNext Decimal @default(0) @db.Decimal(15,2) @map("value_next")`) |
| 2 Backfill | WP-06 | `UPDATE sales_deals SET value_next = round(value::numeric, 2);` plus a check query that lists rows where `abs(value - value_next) > 0.001` |
| 3a Resync (immediately before the switch) | WP-14 | one-time resynchronisation, because deals created or updated between WP-06 and WP-14 only wrote the Float: `UPDATE sales_deals SET value_next = round(value::numeric, 2) WHERE value_next IS DISTINCT FROM round(value::numeric, 2);` |
| 3 Switch | WP-14 | service **dual-writes** both columns, reads `value_next`; migration engine writes `value_next`; the transition (rows written before the switch, dual-write, read) is tested |
| 4 Contract | WP-23 | `ALTER TABLE sales_deals DROP COLUMN value; ALTER TABLE sales_deals RENAME COLUMN value_next TO value;` → Prisma `value Decimal @default(0) @db.Decimal(15,2)` |
| Reversal | each step | steps 1–3: `DROP COLUMN value_next`; step 4: clean restore only |

`FollowUp.dueAt` uses the same four steps (final names: `dueAt`; `followupDate`/`followupTime` dropped at WP-23).

## 2. New or mapped CRM areas

| Source model | Decision | Target | Key design points |
| --- | --- | --- | --- |
| `LeadPhone` | added | `SalesCrmLeadPhone` | `normalizedPhone` unique, (leadId, type) unique, type CHECK; migration collisions → `SalesCrmDuplicateCandidate`, never merged |
| `LeadNote` | added | `SalesCrmLeadNote` | 964 rows to migrate |
| `LeadAccessGrant` | added | `SalesCrmLeadAccessGrant` | (leadId, userId, accessType) unique; feeds OWN-scope sharing in `SalesAccessService` (line 102 placeholder) |
| `OwnershipTransferRequest` | added | `SalesCrmOwnershipTransferRequest` | status enum `SalesCrmOwnershipTransferStatus` (PENDING, APPROVED, REJECTED, CANCELLED); optional `reviewQueueItemId` |
| `OwnershipTransferApproval` | added | `SalesCrmOwnershipTransferApproval` | (requestId, departmentId) unique; approver FK |
| `LeadOwnershipHistory` | added | `SalesCrmLeadOwnershipHistory` | `transferRequestId` unique; 217 rows |
| `LeadColumnPreference` | added | `SalesCrmLeadColumnPreference` | `userId` unique |
| `RequirementTrainer` | added | `SalesCrmRequirementTrainer` | (requirementId, trainerId) unique; rates ≥ 0 |
| `RequirementActivity` | added | `SalesCrmRequirementActivity` | — |
| `RequirementNote` | added | `SalesCrmRequirementNote` | `visibility` default OWNER (semantics to confirm on data, `11` §5) |
| `RequirementTrainerMatch` | added | `SalesCrmRequirementTrainerMatch` | derived: recomputed after migration and compared with copied rows |
| `TrainerInvitation` | archived | `SalesCrmLegacyArchive` (sourceTable `trainer_invitations`) | deprecated in source; token hashes stripped |
| `RequirementOwnershipHistory` | added | `SalesCrmRequirementOwnershipHistory` | — |
| `ClientMaster` | added | `SalesCrmClient` | lower(normalizedCompanyName) unique, GST unique (lower), clientCode unique; 604 rows |
| `ContactMaster` | added | `SalesCrmContact` | lower(email) unique, normalizedPhone unique |
| `TrainerMaster` | added | `SalesCrmTrainer` | lower(email) unique; enum `SalesCrmTrainerAvailability` |
| `ClientTrainer` | added | `SalesCrmClientTrainer` | (clientId, trainerId) unique |
| `ClientActivity`, `ClientFollowup`, `ClientNote` | added | `SalesCrmClientActivity`, `SalesCrmClientFollowup`, `SalesCrmClientNote` | — |
| `TrainerActivity`, `TrainerFeedback` | added | `SalesCrmTrainerActivity`, `SalesCrmTrainerFeedback` | rating CHECK 1–5 |
| `RequirementDocument`, `TrainerDocument` | added | `SalesCrmRequirementDocument`, `SalesCrmTrainerDocument` | (parent, category, version) unique; → `SalesCrmFile` (Restrict); enum `SalesCrmDocumentStatus` |
| `VendorMaster`, `ServiceLineMaster`, `LeadMasterRecord` | added | `SalesCrmVendor`, `SalesCrmServiceLine`, `SalesCrmLeadMasterRecord` | `convertedRequirementId` stays a free string (it is not an FK in the source) |
| `FileMetadata` | added | `SalesCrmFile` | **refines Phase 1** (which proposed Apex `Attachment`): Apex `Attachment` requires `ticketId` and cascades from tickets, so a CRM file table is needed; storage still goes through Apex `UploadsService` |
| `VoiceNoteAttachment` | **unresolved (TQ-14)** | reserved `SalesCrmVoiceNote` | reserved only: not created, implemented or migrated until TQ-14 is approved |
| `ImportBatch` | added | `SalesCrmImportBatch` | adds `fileId` → SalesCrmFile (stored file), `source` (LEAD_CSV \| MASTER_CSV \| MASTER_XLSX \| MIGRATION), `dryRun`; full lifecycle status CHECK UPLOADED, VALIDATED, APPLYING, COMPLETED, PARTIAL, FAILED (final WP-06 schema; WP-15 adds no migration) |
| ImportRow (new) | added | `SalesCrmImportRow` | per-row status and message (the source kept only an errors JSON) |
| `DataExportLog` | added | `SalesCrmExportLog` | adds `fileName`, `filters Json` (final WP-06 schema) |
| `CrmConfiguration` | added | `SalesCrmConfiguration` | `key` unique, `version ≥ 1`; seeded from source `default-crm-config.ts` when production has no row (0 rows on 2026-09-11) |
| `CompanyProfile` | added | `SalesCrmCompanyProfile` | kept CRM-local, because Apex has no equivalent company-profile model with these fields |
| CRM legacy audit (`AuditLog`) | archived | `SalesCrmLegacyAuditLog` | 513 rows; drives the owner-performance duplicate-attempt metric |
| CRM historical archive (`DomainEvent`, `BackupHistory`, `TrainerInvitation`) | archived | `SalesCrmLegacyArchive` | never replayed |
| MigrationBatch | added | `SalesCrmMigrationBatch` | one RUNNING batch at a time |
| LegacyUserMap | added | `SalesCrmLegacyUserMap` | many-to-one allowed |
| LegacyDepartmentMap | added | `SalesCrmLegacyDepartmentMap` | "Sales Delivery" → "Sales & Delivery" seeded as a proposed row awaiting approval |
| LegacyTeamMap | added | `SalesCrmLegacyTeamMap` | — |
| MigrationException | added | `SalesCrmMigrationException` | — |
| DuplicateCandidate | added | `SalesCrmDuplicateCandidate` | used by migration and live imports |
| (new) idempotency | added | `SalesCrmIdempotencyKey` | stage-change and transfer keys; legacy `deduplicationKey` values imported |
| `Notification` (source) | added | `SalesCrmNotification` | history with `readAt`; never delivered |
| `Department`, `Team`, `Role`, `Function`, `Permission`, `User` | reused (Apex) / mapped | Apex models + maps | no duplicates created |
| `UserFunction`, `UserPermissionOverride` | wrapped → converted | Phase 0 access rows | via migration engine |
| `RolePermission` | wrapped (compare only) | diff report | TQ-05 |
| `Session`, `PasswordResetToken` | retired | — | decision 3 |

## 3. Totals

| Decision | Count | Models |
| --- | --- | --- |
| Extended | 5 | Lead, LeadActivity, FollowUp, Requirement, Deal |
| Reused (Apex, unchanged) | 7 | User, Role, Department, Team/TeamMember, Notification (bridge), Phase 0 access models, enum SalesCrmFunction |
| Added (product) | 32 | sections 2–3 of `01` |
| Added (archive + migration support + idempotency) | 10 | SalesCrmLegacyAuditLog, SalesCrmLegacyArchive, SalesCrmMigrationBatch, SalesCrmLegacyUserMap, SalesCrmLegacyDepartmentMap, SalesCrmLegacyTeamMap, SalesCrmMigrationException, SalesCrmDuplicateCandidate, SalesCrmImportRow, SalesCrmIdempotencyKey |
| Wrapped / converted | 3 | UserFunction, UserPermissionOverride, RolePermission |
| Archived (source models) | 4 | AuditLog, DomainEvent, TrainerInvitation, BackupHistory |
| Retired | 2 | Session, PasswordResetToken |
| Unresolved | 1 | VoiceNoteAttachment (TQ-14) |

New enums: `SalesCrmRequirementOrigin`, `SalesCrmRequirementTrainerStatus`, `SalesCrmTrainerAvailability`, `SalesCrmDocumentStatus`, `SalesCrmOwnershipTransferStatus`, `SalesCrmOwnershipApprovalDecision`, `SalesCrmLeadAccessType`, `SalesCrmMigrationExceptionType`, `SalesCrmMigrationBatchStatus`, `SalesCrmFileStorageKind`, `SalesCrmImportRowStatus`.

## 4. Conflicts with approved decisions

None found. Two Phase 1 proposals were refined using Apex evidence: (1) files use `SalesCrmFile`, not Apex `Attachment`; (2) CRM audit uses `ActivityLog` plus a dedicated idempotency table, not a new unique column on `ActivityLog`. Neither changes a business decision.
