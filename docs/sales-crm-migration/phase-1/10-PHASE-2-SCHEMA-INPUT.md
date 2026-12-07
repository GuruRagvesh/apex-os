# 10 — Phase 2 Schema-Design Input

This is input for Phase 2, not a migration. No Prisma file was changed and nothing here is executable. Phase 2 owns the final names.

## 1. Ground rules for the Phase 2 schema

1. Build on the uncommitted Phase 0 schema in `backend/prisma/schema.prisma` (lines 3919–4180); do not regenerate or reorder it. Phase 0 should be committed first (needs user approval) so Phase 2 has a clean diff.
2. New CRM tables use `@@map("sales_crm_*")`; existing `sales_*` tables keep their names.
3. IDs: `String @id @default(cuid())`, plus `legacyId String? @unique` on every table that receives migrated rows, plus `migrationBatchId String?` → `SalesCrmMigrationBatch`.
4. Money: `Decimal @db.Decimal(15,2)`. Timestamps: `DateTime @db.Timestamptz` where the source uses timestamptz; dates: `@db.Date`.
5. Every status/stage vocabulary that the source enforced with a CHECK constraint (`03` §2) gets either a Prisma enum (when values are identifier-safe) or a validated string with a CHECK added by raw SQL in the migration (stage values like "Level 0(A)" are not identifier-safe — Apex already chose strings, `schema.prisma:1858-1863`).
6. Soft delete (`deletedAt`) for leads; `archivedAt` for master data; never cascade-delete history from user deletion (use `Restrict`/`SetNull` as in source).
7. Every owner/creator column references Apex `User.id`; when unresolved, the row keeps `legacyOwnerId` + `legacyOwnerName` and a null Apex FK.

## 2. Reuse / extend / add decisions

### Extend existing Apex models

| Apex model | Add | Change | Source |
| --- | --- | --- | --- |
| `Lead` (`sales_leads`) | `createdById`, `companyId`→SalesCrmClient, `entryType`, `technologies String[]`, `groupOwner`, `gender`, `customerSegment`, `partnerName`, `qualificationResult`, `branch`, `incomeRange`, `nextFollowUpAt`, `deletedAt`, `legacyId`, `legacyOwnerId`, `legacyOwnerName`, `migrationBatchId` | `phone` optional; `tags` → `String[]` (source) or keep Json with adapter; `customFields Json @default("{}")`; stage/priority/entryType CHECKs | `Lead` |
| `LeadActivity` | `stage`, `message`, `stageDetails Json?`, `actorDepartmentId`, `actorTeamId`, `containsSensitiveData`, `legacyId` | `comment` required in source | `LeadActivity` |
| `FollowUp` | `dueAt DateTime`, `nextAction`, `completedAt`, `creationRequestId @unique`, `assignedDepartmentId`, `assignedTeamId`, `legacyId` | drop/derive `followupDate`/`followupTime`; status CHECK Pending/Completed | `Followup` |
| `Requirement` | ~30 fields: `code @unique`, `clientId`, `pocId`, `origin` enum, `creationRequestId @unique`, `category`, `technologyOrTopic`, `deliveryMode`, `location`, `batchSize`, `commercialValue`, `requirementBudget`, `trainerBudget`, `sourcingState`, `sourcingConfirmedAt/ById`, `sourcingLeadId`, `dataSource`, `trainingStartDate/EndDate`, `numberOfBatches`, `costMode`, `costPerUnit`, `trainingDuration`, `customTrainingCategory`, `transferredAt/ById`, `transferIdempotencyKey @unique`, `createdById`, `legacyId` | `leadId` optional with `SetNull`; default status "Requirement Received"; status CHECK (14 values) | `Requirement` |
| `Deal` | `status`, `wonAt`, `wonById`, `wonByDepartmentId`, `wonByTeamId`, `lostAt`, `legacyId` | `value Decimal(15,2)`; `paymentStatus` required default "Pending"; stage/payment/status CHECKs | `Deal` |
| `Notification` (or new) | CRM entity refs (`leadId`, `requirementId`, `followupId`), `sourceEventId`, `actionUrl`, `legacyId`; unique (`sourceEventId`, `targetUserId`) | — | `Notification` (TQ-19) |

### Add new models

| Proposed model | From source | Key constraints to keep |
| --- | --- | --- |
| `SalesCrmLeadPhone` | LeadPhone | `normalizedPhone @unique`, (`leadId`,`type`) unique, type CHECK |
| `SalesCrmLeadNote` | LeadNote | — |
| `SalesCrmLeadAccessGrant` | LeadAccessGrant | (`leadId`,`userId`,`accessType`) unique |
| `SalesCrmOwnershipTransferRequest`, `SalesCrmOwnershipTransferApproval` | same | (`requestId`,`departmentId`) unique |
| `SalesCrmLeadOwnershipHistory` | LeadOwnershipHistory | `transferRequestId @unique` |
| `SalesCrmLeadColumnPreference` | LeadColumnPreference | `userId @unique` |
| `SalesCrmRequirementTrainer` | RequirementTrainer | (`requirementId`,`trainerId`) unique; rate ≥ 0 |
| `SalesCrmRequirementActivity`, `SalesCrmRequirementNote` | same | — |
| `SalesCrmRequirementTrainerMatch` | RequirementTrainerMatch | (`requirementId`,`trainerId`) unique |
| `SalesCrmRequirementOwnershipHistory` | same | — |
| `SalesCrmRequirementDocument`, `SalesCrmTrainerDocument` | same | (parent,`category`,`version`) unique; → `Attachment` |
| `SalesCrmClient`, `SalesCrmContact`, `SalesCrmTrainer`, `SalesCrmVendor`, `SalesCrmServiceLine`, `SalesCrmLeadMasterRecord` | master models | normalized-name / email / phone / GST uniques as source |
| `SalesCrmClientTrainer`, `SalesCrmClientActivity`, `SalesCrmClientFollowup`, `SalesCrmClientNote`, `SalesCrmTrainerActivity`, `SalesCrmTrainerFeedback` | same | rating 1–5 |
| `SalesCrmImportBatch` (+ `SalesCrmImportRow`) | ImportBatch | status CHECK; file → Attachment |
| `SalesCrmExportLog` | DataExportLog | rowCount ≥ 0 |
| `SalesCrmConfiguration` | CrmConfiguration | `key @unique`, `version ≥ 1` |
| `SalesCrmLegacyAuditLog` | AuditLog | read-only archive; `deduplicationKey` kept |
| `SalesCrmLegacyArchive` | DomainEvent, TrainerInvitation, BackupHistory | JSON payload + legacy id; never executed |
| Migration support: `SalesCrmMigrationBatch`, `SalesCrmLegacyUserMap`, `SalesCrmLegacyDepartmentMap`, `SalesCrmLegacyTeamMap`, `SalesCrmMigrationException`, `SalesCrmDuplicateCandidate` | (new) | user map allows many legacy → one Apex user |

New enums: `SalesCrmRequirementOrigin`, `SalesCrmRequirementTrainerStatus`, `SalesCrmTrainerAvailability`, `SalesCrmDocumentStatus`, `SalesCrmOwnershipTransferStatus`, `SalesCrmOwnershipApprovalDecision`, `SalesCrmLeadAccessType`, `SalesCrmMigrationExceptionType`.

Not migrated: `Session`, `PasswordResetToken`, `RolePermission` (compared only), `User` (mapped), `Role`, `Permission`, `Function`, `Department`, `Team` (mapped).

## 3. Action vocabulary additions (Phase 0 constants)

Add to `SALES_CRM_ACTIONS` and `FUNCTION_ACTIONS` (`access/sales-crm-access.constants.ts`): `leads.sensitive.edit`, `leads.owner.approve`, `leads.import`, `crm.audit.view`, `database.view`, `database.manage`, `database.archive`, `database.import`, `database.export` (or reuse `leads.export`), `clients.view`, `clients.manage`, `trainers.view`, `trainers.manage`. Phase 2 decides the exact function → action rows; the source baseline per function is in `04` §4.

## 4. Proposed migration sequence (design only — do not run)

| Order | Prisma migration (proposed name) | Contents |
| --- | --- | --- |
| 0 | (Phase 0, existing, uncommitted) `20261102120000_sales_crm_access_foundation`, `20261102140000_sales_crm_access_invitations_and_requests` | access tables |
| 1 | `sales_crm_migration_support` | batch, maps, exceptions, duplicate candidates |
| 2 | `sales_crm_master_data` | clients, contacts, trainers, vendors, service lines, lead master records, client/trainer children |
| 3 | `sales_crm_leads_extend` | Lead/LeadActivity/FollowUp changes, lead phone, note, access grant, ownership tables, column preference, CHECKs |
| 4 | `sales_crm_requirements_sourcing` | Requirement extension, requirement trainer/activity/note/match/ownership, documents |
| 5 | `sales_crm_deals_extend` | Deal extension, Decimal |
| 6 | `sales_crm_operations` | import batch/rows, export log, configuration, notifications extension, legacy archives |

Each migration must be additive and safe on the current Apex staging data (existing `sales_*` rows, if any, must survive the type changes; `followupDate` → `dueAt` needs a data step).

## 5. Target frontend contract inputs

New routes Phase 2+ must add under `frontend/app/(workspaces)/sales-crm/`: `clients`, `clients/[id]`, `trainers`, `trainers/[id]`, `requirements-sourcing/[id]`; and `crm-routes.ts` entries with `anyOf` actions (Clients: `clients.view`; Trainers: `trainers.view`/`sourcing.work`). See `04` §6 for each page's states and acceptance scenarios.

## 6. Data-shape checks to run on the fresh copy (TQ-01)

0. `_prisma_migrations`: names, `finished_at`, `rolled_back_at`; compare against the 21 committed source migrations and confirm the local-only voice-note migration is absent.
1. Distinct `requirements.status`, `leads.stage`, `deals.stage/payment_status/status`, `followups.status` values.
2. Count leads with null phone; with `deleted_at`; with owner not ACTIVE.
3. Duplicate groups on `lead_phones.normalized_phone`, lower(email), `client_master.normalized_company_name`, GST.
4. Every distinct user id referenced by any owner/creator column, and whether each matches an Apex email.
5. Rows in tables absent from the Sep-11 snapshot (requirement_trainers, notifications, client_*, trainer_*, voice_note_attachments).
6. `file_metadata.url` hosts and HTTP reachability (HEAD only, no download).
7. `role_permissions` vs seed; `user_permission_overrides`.
