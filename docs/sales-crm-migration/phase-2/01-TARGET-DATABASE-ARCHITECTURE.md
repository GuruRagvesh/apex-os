# 01 — Target Database Architecture

Design only. No `schema.prisma` code is generated here, and nothing was changed. Field lists for sections 2 and 3 are derived mechanically from the source schema (`Pre_Sales_CRM/backend/prisma/schema.prisma`, working tree) and the current Apex schema (`apex-os/backend/prisma/schema.prisma`). Every design choice that differs from a straight copy is marked in the Notes column.

## 0. Conventions used for every CRM table

| Topic | Rule |
| --- | --- |
| Prisma names | Existing Apex models keep their names (`Lead`, `LeadActivity`, `FollowUp`, `Requirement`, `Deal`). New models are prefixed `SalesCrm`. |
| Table names | Existing: `sales_*`. New: `sales_crm_*` (snake case, plural). |
| Primary key | `id String @id @default(cuid())`, matching Apex. Source UUIDs are never reused as primary keys. |
| Legacy ID | `legacyId String? @unique` holding the source UUID on every table that receives migrated rows. |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch` (`onDelete: SetNull`), indexed. |
| User references | FK to Apex `User.id`. **Every owner, creator, actor, approver or uploader FK on a table that receives migrated rows is nullable**, paired with `legacy<Field> String?` holding the source UUID. The identity guard `CHECK ("<field>" IS NOT NULL OR "legacy<Field>" IS NOT NULL)` is added **only where the source identity is required** (NOT NULL in the standalone CRM) **and the Apex FK is not `ON DELETE SET NULL`**. Optional source owners (clients, trainers, vendors, service lines, lead master records) get no guard: an ownerless row is valid, and deleting the owner sets the FK to null (corrected 2026-11-04 by migration `20261104090000_sales_crm_schema_b_owner_identity_checks`). When the legacy user is unresolved, the FK is null and the legacy column keeps the evidence; values are never guessed (decision 19). The services still require the FK for every new row (DTO and service validation). Two exceptions stay required: `SalesCrmLeadColumnPreference.userId` and `SalesCrmNotification.targetUserId`. Rows for unmapped users there are skipped and reported as `UNMATCHED_USER` exceptions. |
| Money | `Decimal @db.Decimal(15,2)`. |
| Time | `DateTime @db.Timestamptz` where the source uses timestamptz, and `@db.Date` for dates. |
| Vocabularies | Stage and status strings stay `String` (values such as "Level 0(A)" are not identifier-safe, as the existing Apex comment at `schema.prisma:1858-1863` notes). They are enforced by raw-SQL CHECK constraints copied from the source migrations, plus service allow-lists. Identifier-safe vocabularies become enums prefixed `SalesCrm`. |
| Soft delete | Leads use `deletedAt`; master data uses `archivedAt`. No cascade from user deletion. |
| Case-insensitive columns | Source `citext` columns become `String`. Where the source column is **unique** (e.g. contact, trainer and vendor email; GST), add a unique index on `lower(column)`. Where it is **not unique**, add only a plain `lower(column)` index; this includes **lead email**, which the source allows to repeat. Duplicates are flagged in `SalesCrmDuplicateCandidate`, never rejected or merged (decision 20). |
| Reversal policy | Prisma has no automatic down-migration. Every schema work package ships a hand-written `reverse.sql` next to its `migration.sql`. It drops added tables/columns/constraints in reverse dependency order, restores changed nullability and types while the old column still exists, and runs `DELETE FROM "_prisma_migrations" WHERE migration_name = '<name>'`. It is **tested** on the local integration DB: apply → seed fixture → `reverse.sql` → `npx prisma migrate diff --from-url "$DATABASE_URL" --to-migrations prisma/migrations --shadow-database-url <shadow>` (with the reversed migration folder moved aside) must report no difference. The clean-restore fallback is a `pg_dump -Fc` taken immediately before applying, restored with `pg_restore --clean --if-exists`. |

## 1. Apex canonical identity and organization (reused, not migrated)

| Apex model / table | Role in CRM | Source equivalent | Notes |
| --- | --- | --- | --- |
| `User` (`users`) | owner, creator, actor, approver for every CRM row | `User` | `isActive`, `lastWorkingDate`, employment periods decide historical vs active (Phase 0 `ACCOUNT_INACTIVE`) |
| `Role` (`roles`) | canonical role | `Role` (`TL` → TEAM_LEAD) | no CRM role table |
| `Department` (`departments`) | department scope; `salesCrmDefaultAccess` (Phase 0) | `Department` ("Sales Delivery" → "Sales & Delivery") | mapped via `SalesCrmLegacyDepartmentMap` |
| `Team`, `TeamMember` | team scope (`teamLeadId`, members) | `Team` | mapped via `SalesCrmLegacyTeamMap` |
| `SalesCrmAccessProfile`, `SalesCrmAccessFunction`, `SalesCrmScopeDepartment`, `SalesCrmScopeTeam`, `SalesCrmActionOverride`, `SalesCrmAccessAudit`, `SalesCrmAccessRequest*`, `SalesCrmAccessState`, `UserInvitation` (Phase 0) | CRM functions, actions, scope, grants, requests | `UserFunction`, `UserPermissionOverride` | `SalesCrmActionOverride.action` is a string, so new actions need no schema change |
| enum `SalesCrmFunction`, `SalesCrmScopeLevel` | function and scope vocabulary | `FunctionCode` (`SYSTEM_ADMIN` → `SYSTEM_ADMINISTRATION`) | — |

## 2. Existing Apex CRM models to extend (5)

### Lead — table `sales_leads` (EXISTING, extend)

| Property | Design |
| --- | --- |
| Source model | `Lead` (`Pre_Sales_CRM/backend/prisma/schema.prisma:394`, table `leads`) |
| Purpose | Company/POC prospect with stage, owner, scoring, custom fields, soft delete |
| Primary key | `id String @default(cuid())` (existing) |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | none; legacyId |
| Indexes | ([ownerId, createdAt]); ([createdById, createdAt]); ([stage]); ([source]); ([priority]); ([company]); ([deletedAt]); migrationBatchId |
| Check constraints | stage IN 17 values; priority IN (High,Medium,Low); score 0–100; age 0–150; entryType IN (STANDARD,LINKEDIN) (raw SQL in the migration) |
| Foreign keys and deletion | ownerId → User (Apex) (Restrict, nullable for history); createdById → User (Apex) (Restrict, nullable for history); companyId → SalesCrmClient (SetNull, optional) |
| Owner fields | ownerId |
| Creator / actor fields | createdById |
| Historical identity fields | `legacyOwnerId`, `legacyCreatedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy with legacyId; owner via user map; ownerless/unmapped kept with legacyOwner evidence (2026-09-11 rows: 1224) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql` kept next to the migration: `ALTER TABLE "sales_leads" DROP COLUMN …` for every added column, restore of changed nullability/types while the old column still exists (before the contract step), then `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested on the integration DB by apply → reverse.sql → `prisma migrate diff` against the previous migration state showing no drift. Fallback: restore the clean `pg_dump -Fc` taken immediately before the migration |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() | exists |
| ownerId | String | yes |  | exists; **nullable for history**: unresolved legacy user kept in `legacyOwnerId`; CHECK ("ownerId" IS NOT NULL OR "legacyOwnerId" IS NOT NULL); the service still requires it for new rows; **change: Apex required → optional** (source allows null) |
| createdById | String | yes |  | **add**; **nullable for history**: unresolved legacy user kept in `legacyCreatedById`; CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL); the service still requires it for new rows |
| companyId | String | yes |  | **add** |
| company | String VarChar(200) | no |  | exists |
| poc | String VarChar(200) | no |  | exists |
| designation | String VarChar(150) | yes |  | exists; Apex already optional — keep optional (looser than source) |
| email | String (case-insensitive lookup: plain index on lower(column), NOT unique — duplicates are flagged in SalesCrmDuplicateCandidate, never rejected or merged) | no |  | exists |
| phone | String VarChar(50) | yes |  | exists; **change: Apex required → optional** (source allows null) |
| alternatePhone | String VarChar(50) | yes |  | exists |
| location | String VarChar(200) | yes |  | exists; Apex already optional — keep optional (looser than source) |
| linkedin | String VarChar(500) | yes |  | exists |
| website | String VarChar(500) | yes |  | exists |
| leadStage | String VarChar(50) | no | "Created" | exists as `leadStage` (keep Apex name; map from source `stage`) |
| leadSource | String VarChar(100) | yes |  | exists as `leadSource` (keep Apex name; map from source `source`); Apex already optional — keep optional (looser than source) |
| entryType | String VarChar(20) | no | "STANDARD" | **add** |
| priority | String VarChar(20) | no | "Medium" | exists |
| headquarters | String VarChar(200) | yes |  | exists |
| department | String VarChar(150) | yes |  | exists |
| companySize | String VarChar(100) | yes |  | exists |
| industry | String VarChar(150) | yes |  | exists |
| serviceInterest | String VarChar(200) | yes |  | exists |
| technologies | String[] | no | [] | **add** |
| groupOwner | String VarChar(200) | yes |  | **add** |
| initialNotes | String | yes |  | exists |
| score | Int | yes |  | exists as `score` (keep Apex name; map from source `leadScore`) |
| tags | String[] | yes | [] | exists as `tags Json?` → **final field `tags String[] @default([])`**; exact sequence in `02` §1a (temporary column `tags_next`) |
| customFields | Json | yes | "{}" | exists; Apex already optional — keep optional (looser than source) |
| gender | String VarChar(50) | yes |  | **add** |
| age | Int | yes |  | exists |
| customerSegment | String VarChar(150) | yes |  | **add** |
| partnerName | String VarChar(200) | yes |  | **add** |
| qualificationResult | String VarChar(150) | yes |  | **add** |
| nextFollowUpAt | DateTime @db.Timestamptz | yes |  | **add** |
| branch | String VarChar(150) | yes |  | **add** |
| incomeRange | String VarChar(100) | yes |  | **add** |
| lastActivityDate | DateTime @db.Timestamptz | yes |  | exists as `lastActivityDate` (keep Apex name; map from source `lastActivityAt`) |
| deletedAt | DateTime @db.Timestamptz | yes |  | **add** |
| createdAt | DateTime @db.Timestamptz | no | now() | exists |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt | exists |
| departmentId | (Apex existing) | | | Apex-only field; keep: owner department for scope |
| legacyOwnerId | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyCreatedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### LeadActivity — table `sales_lead_activities` (EXISTING, extend)

| Property | Design |
| --- | --- |
| Source model | `LeadActivity` (`Pre_Sales_CRM/backend/prisma/schema.prisma:472`, table `lead_activities`) |
| Purpose | Timeline: calls, emails, meetings, stage changes, system entries; sensitive flag |
| Primary key | `id String @default(cuid())` (existing) |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | none; legacyId |
| Indexes | ([leadId, occurredAt]); ([createdById, occurredAt]); ([actorDepartmentId, occurredAt]); ([actorTeamId, occurredAt]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | leadId → Lead (Cascade); createdById → User (Apex) (Restrict, nullable for history) |
| Owner fields | none |
| Creator / actor fields | createdById |
| Historical identity fields | `legacyCreatedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | row itself is history; insert-only through the service |
| Data migration | Copy all (2026-09-11 rows: 1554) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql` kept next to the migration: `ALTER TABLE "sales_lead_activities" DROP COLUMN …` for every added column, restore of changed nullability/types while the old column still exists (before the contract step), then `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested on the integration DB by apply → reverse.sql → `prisma migrate diff` against the previous migration state showing no drift. Fallback: restore the clean `pg_dump -Fc` taken immediately before the migration |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() | exists |
| leadId | String | no |  | exists |
| activityType | String VarChar(100) | no |  | exists |
| comment | String | yes |  | exists; Apex already optional — keep optional (looser than source) |
| leadStage | String VarChar(50) | no |  | **add** |
| previousStage | String VarChar(50) | yes |  | exists |
| newStage | String VarChar(50) | yes |  | exists |
| message | String | yes |  | **add** |
| stageDetails | Json | yes |  | **add** |
| createdById | String | yes |  | exists; **nullable for history**: unresolved legacy user kept in `legacyCreatedById`; CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL); the service still requires it for new rows; **change: Apex required → optional** (source allows null) |
| actorDepartmentId | String | yes |  | **add** |
| actorTeamId | String | yes |  | **add** |
| containsSensitiveData | Boolean | no | false | **add** |
| occurredAt | DateTime @db.Timestamptz | no | now() | exists |
| createdAt | DateTime @db.Timestamptz | no | now() | exists |
| legacyCreatedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### FollowUp — table `sales_followups` (EXISTING, extend)

| Property | Design |
| --- | --- |
| Source model | `Followup` (`Pre_Sales_CRM/backend/prisma/schema.prisma:500`, table `followups`) |
| Purpose | Scheduled lead follow-up with due timestamp and completion |
| Primary key | `id String @default(cuid())` (existing) |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | creationRequestId; legacyId |
| Indexes | ([leadId, dueAt]); ([status, dueAt]); ([createdById, dueAt]); ([assignedDepartmentId, dueAt]); ([assignedTeamId, dueAt]); migrationBatchId |
| Check constraints | status IN (Pending,Completed) (raw SQL in the migration) |
| Foreign keys and deletion | leadId → Lead (Cascade); createdById → User (Apex) (Restrict, nullable for history) |
| Owner fields | none |
| Creator / actor fields | createdById |
| Historical identity fields | `legacyCreatedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy; Apex followupDate string must be replaced by dueAt (2026-09-11 rows: 6) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql` kept next to the migration: `ALTER TABLE "sales_followups" DROP COLUMN …` for every added column, restore of changed nullability/types while the old column still exists (before the contract step), then `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested on the integration DB by apply → reverse.sql → `prisma migrate diff` against the previous migration state showing no drift. Fallback: restore the clean `pg_dump -Fc` taken immediately before the migration |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() | exists |
| leadId | String | no |  | exists |
| type | String VarChar(100) | no |  | exists |
| note | String | yes |  | exists |
| nextAction | String VarChar(500) | no |  | **add** |
| dueAt | DateTime @db.Timestamptz | no |  | **add** |
| status | String VarChar(20) | no | "Pending" | exists |
| completedAt | DateTime @db.Timestamptz | yes |  | **add** |
| createdById | String | yes |  | exists; **nullable for history**: unresolved legacy user kept in `legacyCreatedById`; CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL); the service still requires it for new rows; **change: Apex required → optional** (source allows null) |
| assignedDepartmentId | String | yes |  | **add** |
| assignedTeamId | String | yes |  | **add** |
| creationRequestId | String VarChar(100) | yes |  | **add** unique |
| createdAt | DateTime @db.Timestamptz | no | now() | exists |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt | exists |
| followupDate | (Apex existing) | | | Apex-only field; **replace by dueAt (expand–contract)** |
| followupTime | (Apex existing) | | | Apex-only field; **replace by dueAt (expand–contract)** |
| legacyCreatedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### Requirement — table `sales_requirements` (EXISTING, extend)

| Property | Design |
| --- | --- |
| Source model | `Requirement` (`Pre_Sales_CRM/backend/prisma/schema.prisma:542`, table `requirements`) |
| Purpose | Training requirement from lead/client/direct pipeline with budgets, schedule, sourcing state, transfer |
| Primary key | `id String @default(cuid())` (existing) |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | code; creationRequestId; transferIdempotencyKey; legacyId |
| Indexes | ([leadId, status]); ([clientId, status]); ([pocId]); ([ownerId, status]); ([origin, status]); ([createdById, createdAt]); ([sourcingState]); ([sourcingLeadId]); migrationBatchId |
| Check constraints | status IN 14 values; priority IN (High,Medium,Low); batchSize > 0; numberOfBatches > 0; commercialValue, requirementBudget, trainerBudget, costPerUnit, trainingDuration ≥ 0; trainingEndDate ≥ trainingStartDate (raw SQL in the migration). No identity CHECK: every user link is optional and SET NULL |
| Foreign keys and deletion | leadId → Lead (SetNull, optional); clientId → SalesCrmClient (SetNull, optional); pocId → SalesCrmContact (SetNull, optional); ownerId → User (Apex) (SetNull, optional); createdById → User (Apex) (SetNull, optional); transferredById → User (Apex) (SetNull, optional); sourcingConfirmedById → User (Apex) (SetNull, optional); sourcingLeadId → User (Apex) (SetNull, optional) |
| Owner fields | ownerId |
| Creator / actor fields | createdById, transferredById, sourcingConfirmedById, sourcingLeadId |
| Historical identity fields | `legacyOwnerId`, `legacyCreatedById`, `legacyTransferredById`, `legacySourcingConfirmedById`, `legacySourcingLeadId` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy; Sep-11 snapshot predates most columns (2026-09-11 rows: 2) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql` kept next to the migration: `ALTER TABLE "sales_requirements" DROP COLUMN …` for every added column, restore of changed nullability/types while the old column still exists (before the contract step), then `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested on the integration DB by apply → reverse.sql → `prisma migrate diff` against the previous migration state showing no drift. Fallback: restore the clean `pg_dump -Fc` taken immediately before the migration |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() | exists |
| code | String VarChar(30) | yes |  | **add** unique |
| leadId | String | yes |  | exists; **change: Apex required → optional** (source allows null) |
| clientId | String | yes |  | **add** |
| pocId | String | yes |  | **add** |
| title | String VarChar(250) | no |  | exists |
| details | String | yes |  | exists; Apex already optional — keep optional (looser than source) |
| priority | String VarChar(20) | no |  | exists |
| status | String VarChar(50) | no |  | exists |
| timeline | String VarChar(100) | yes |  | exists; Apex already optional — keep optional (looser than source) |
| origin | enum SalesCrmRequirementOrigin | no | LEGACY | **add** |
| creationRequestId | String VarChar(100) | yes |  | **add** unique |
| category | String VarChar(100) | yes |  | **add** |
| technologyOrTopic | String VarChar(1000) | yes |  | **add** |
| deliveryMode | String VarChar(30) | yes |  | **add** |
| location | String VarChar(250) | yes |  | **add** |
| batchSize | Int | yes |  | **add** |
| commercialValue | Decimal(15,2) | yes |  | **add** |
| requirementBudget | Decimal(15,2) | yes |  | **add** |
| trainerBudget | Decimal(15,2) | yes |  | **add** |
| sourcingState | String VarChar(50) | no | "DRAFT_AWAITING_CONFIRMATION" | **add**; the default (the source's own default for existing rows) keeps the current Apex create path valid. Values: DRAFT_AWAITING_CONFIRMATION, SOURCING_MANAGED, FULFILLED (service allow-list, no CHECK, as in the source) |
| sourcingConfirmedAt | DateTime @db.Timestamptz | yes |  | **add** |
| sourcingConfirmedById | String | yes |  | **add** |
| sourcingLeadId | String | yes |  | **add** |
| dataSource | String VarChar(150) | yes |  | **add** |
| trainingStartDate | DateTime @db.Date | yes |  | **add** |
| trainingEndDate | DateTime @db.Date | yes |  | **add** |
| numberOfBatches | Int | yes |  | **add** |
| costMode | String VarChar(20) | yes |  | **add** |
| costPerUnit | Decimal(15,2) | yes |  | **add** |
| trainingDuration | Decimal(10,2) | yes |  | **add** |
| customTrainingCategory | String VarChar(100) | yes |  | **add** |
| transferredAt | DateTime @db.Timestamptz | yes |  | **add** |
| transferredById | String | yes |  | **add** |
| transferIdempotencyKey | String VarChar(100) | yes |  | **add** unique |
| ownerId | String | yes |  | exists |
| createdById | String | yes |  | **add** |
| createdAt | DateTime @db.Timestamptz | no | now() | exists |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt | exists |
| legacyOwnerId | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyCreatedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyTransferredById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacySourcingConfirmedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacySourcingLeadId | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### Deal — table `sales_deals` (EXISTING, extend)

| Property | Design |
| --- | --- |
| Source model | `Deal` (`Pre_Sales_CRM/backend/prisma/schema.prisma:872`, table `deals`) |
| Purpose | Deal per lead/requirement; stage, value, payment, won/lost attribution |
| Primary key | `id String @default(cuid())` (existing) |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | none; legacyId |
| Indexes | ([leadId, stage]); ([requirementId]); ([stage, wonAt]); ([wonById, wonAt]); ([status, expectedCloseAt]); migrationBatchId |
| Check constraints | stage IN 8 values (on the existing Apex `stage` column); paymentStatus IS NULL OR IN (Pending,Partial,Paid); status IN (Active,Closed); value ≥ 0 and value_next ≥ 0 (raw SQL in the migration) |
| Foreign keys and deletion | leadId → Lead (Cascade); requirementId → Requirement (SetNull, optional); wonById → User (Apex) (SetNull, optional) |
| Owner fields | wonById |
| Creator / actor fields | none |
| Historical identity fields | `legacyWonById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy if rows exist (2026-09-11 rows: 0) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql` kept next to the migration: `ALTER TABLE "sales_deals" DROP COLUMN …` for every added column, restore of changed nullability/types while the old column still exists (before the contract step), then `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested on the integration DB by apply → reverse.sql → `prisma migrate diff` against the previous migration state showing no drift. Fallback: restore the clean `pg_dump -Fc` taken immediately before the migration |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() | exists |
| leadId | String | no |  | exists |
| requirementId | String | yes |  | exists |
| stage | String | no | "Proposal Sent" | exists; **this is the source `deals.stage`** (same 8-value vocabulary). Corrected 2026-11-04 (WP-06 decision D1): there is no `Deal.leadStage` and none is added; the 8-value CHECK goes on `stage` |
| value | Decimal(15,2) | no | 0 | exists as `value Float` → **final field `value Decimal(15,2)`**; exact sequence in `02` §1b. WP-06 adds only `value_next Decimal(15,2) NOT NULL DEFAULT 0` (`@map("value_next")`), backfilled with `round(value::numeric, 2)`; the Float `value` is unchanged until WP-23 |
| paymentStatus | String VarChar(30) | yes |  | exists; Apex already optional — keep optional (looser than source) |
| status | String VarChar(20) | no | "Active" | **add** |
| expectedCloseAt | DateTime @db.Timestamptz | yes |  | exists |
| wonAt | DateTime @db.Timestamptz | yes |  | **add** |
| wonById | String | yes |  | **add** |
| wonByDepartmentId | String | yes |  | **add** |
| wonByTeamId | String | yes |  | **add** |
| lostAt | DateTime @db.Timestamptz | yes |  | **add** |
| createdAt | DateTime @db.Timestamptz | no | now() | exists |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt | exists |
| legacyWonById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

## 3. New CRM models to add (32)

### SalesCrmLeadPhone — table `sales_crm_lead_phones` (NEW)

| Property | Design |
| --- | --- |
| Source model | `LeadPhone` (`Pre_Sales_CRM/backend/prisma/schema.prisma:459`, table `lead_phones`) |
| Purpose | Normalized phone index for duplicate detection |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | normalizedPhone; ([leadId, type]); legacyId |
| Indexes | none; migrationBatchId |
| Check constraints | type IN (PRIMARY,ALTERNATE) (raw SQL in the migration) |
| Foreign keys and deletion | leadId → Lead (Cascade) |
| Owner fields | none |
| Creator / actor fields | none |
| Historical identity fields | none |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy; collisions reported as duplicate flags (2026-09-11 rows: 1224) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_lead_phones" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| leadId | String | no |  |  |
| type | String VarChar(20) | no |  |  |
| normalizedPhone | String VarChar(30) | no |  |  unique |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmLeadNote — table `sales_crm_lead_notes` (NEW)

| Property | Design |
| --- | --- |
| Source model | `LeadNote` (`Pre_Sales_CRM/backend/prisma/schema.prisma:527`, table `lead_notes`) |
| Purpose | Free-text note on lead |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | none; legacyId |
| Indexes | ([leadId, createdAt]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | leadId → Lead (Cascade); createdById → User (Apex) (Restrict, nullable for history) |
| Owner fields | none |
| Creator / actor fields | createdById |
| Historical identity fields | `legacyCreatedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | row itself is history; insert-only through the service |
| Data migration | Copy all (2026-09-11 rows: 964) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_lead_notes" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| leadId | String | no |  |  |
| body | String | no |  |  |
| createdById | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyCreatedById`; CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL); the service still requires it for new rows |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt |  |
| legacyCreatedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmRequirementTrainer — table `sales_crm_requirement_trainers` (NEW)

| Property | Design |
| --- | --- |
| Source model | `RequirementTrainer` (`Pre_Sales_CRM/backend/prisma/schema.prisma:612`, table `requirement_trainers`) |
| Purpose | Trainer shortlisted/approved for requirement with rates |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | ([requirementId, trainerId]); legacyId |
| Indexes | ([trainerId, status]); ([requirementId, status]); migrationBatchId |
| Check constraints | proposedRate ≥ 0; approvedRate ≥ 0 (raw SQL in the migration); no identity CHECK (reviewer optional, SET NULL) |
| Foreign keys and deletion | requirementId → Requirement (Cascade); trainerId → SalesCrmTrainer (Restrict); reviewedById → User (Apex) (SetNull, optional) |
| Owner fields | none |
| Creator / actor fields | reviewedById |
| Historical identity fields | `legacyReviewedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy (2026-09-11 rows: n/a) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_requirement_trainers" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| requirementId | String | no |  |  |
| trainerId | String | no |  |  |
| status | enum SalesCrmRequirementTrainerStatus | no | SELECTED |  |
| proposedRate | Decimal(15,2) | yes |  |  |
| approvedRate | Decimal(15,2) | yes |  |  |
| rateSubmittedAt | DateTime @db.Timestamptz | yes |  |  |
| rateSource | String VarChar(50) | yes |  |  |
| rejectionReason | String VarChar(1000) | yes |  |  |
| reviewedById | String | yes |  |  |
| reviewedAt | DateTime @db.Timestamptz | yes |  |  |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt |  |
| legacyReviewedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmRequirementActivity — table `sales_crm_requirement_activities` (NEW)

| Property | Design |
| --- | --- |
| Source model | `RequirementActivity` (`Pre_Sales_CRM/backend/prisma/schema.prisma:637`, table `requirement_activities`) |
| Purpose | Requirement timeline |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | none; legacyId |
| Indexes | ([requirementId, occurredAt]); ([createdById, occurredAt]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | requirementId → Requirement (Cascade); createdById → User (Apex) (Restrict, nullable for history) |
| Owner fields | none |
| Creator / actor fields | createdById |
| Historical identity fields | `legacyCreatedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | row itself is history; insert-only through the service |
| Data migration | Copy (2026-09-11 rows: n/a) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_requirement_activities" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| requirementId | String | no |  |  |
| activityType | String VarChar(100) | no |  |  |
| comment | String | no |  |  |
| metadata | Json | no | "{}" |  |
| createdById | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyCreatedById`; CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL); the service still requires it for new rows |
| occurredAt | DateTime @db.Timestamptz | no | now() |  |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| legacyCreatedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmRequirementNote — table `sales_crm_requirement_notes` (NEW)

| Property | Design |
| --- | --- |
| Source model | `RequirementNote` (`Pre_Sales_CRM/backend/prisma/schema.prisma:656`, table `requirement_notes`) |
| Purpose | Requirement notes (pinned, visibility) |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | none; legacyId |
| Indexes | ([requirementId, createdAt]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | requirementId → Requirement (Cascade); createdById → User (Apex) (Restrict, nullable for history) |
| Owner fields | none |
| Creator / actor fields | createdById |
| Historical identity fields | `legacyCreatedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | row itself is history; insert-only through the service |
| Data migration | Copy (2026-09-11 rows: n/a) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_requirement_notes" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| requirementId | String | no |  |  |
| body | String | no |  |  |
| category | String VarChar(100) | yes |  |  |
| isPinned | Boolean | no | false |  |
| visibility | String VarChar(30) | no | "OWNER" |  |
| createdById | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyCreatedById`; CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL); the service still requires it for new rows |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt |  |
| legacyCreatedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmRequirementTrainerMatch — table `sales_crm_requirement_trainer_matches` (NEW)

| Property | Design |
| --- | --- |
| Source model | `RequirementTrainerMatch` (`Pre_Sales_CRM/backend/prisma/schema.prisma:675`, table `requirement_trainer_matches`) |
| Purpose | Top-10 computed trainer matches |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | ([requirementId, trainerId]); legacyId |
| Indexes | ([requirementId, rank]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | requirementId → Requirement (Cascade); trainerId → SalesCrmTrainer (Cascade) |
| Check constraints (added) | matchPercent BETWEEN 0 AND 100; rank ≥ 1; matchScore ≥ 0; experienceYears IS NULL OR ≥ 0. No rating check (the source may read rating from free-form trainer data) |
| Owner fields | none |
| Creator / actor fields | none |
| Historical identity fields | none |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Recompute after migration and compare to copied rows (2026-09-11 rows: n/a) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_requirement_trainer_matches" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| requirementId | String | no |  |  |
| trainerId | String | no |  |  |
| matchScore | Float | no |  |  |
| matchPercent | Int | no |  |  |
| matchedTechnologies | String[] | no |  |  |
| missingTechnologies | String[] | no |  |  |
| rating | Float | yes |  |  |
| experienceYears | Int | yes |  |  |
| previouslyEmpaneledForClient | Boolean | no | false |  |
| rank | Int | no |  |  |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmRequirementOwnershipHistory — table `sales_crm_requirement_ownership_histories` (NEW)

| Property | Design |
| --- | --- |
| Source model | `RequirementOwnershipHistory` (`Pre_Sales_CRM/backend/prisma/schema.prisma:723`, table `requirement_ownership_history`) |
| Purpose | Requirement owner changes |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | none; legacyId |
| Indexes | ([requirementId, changedAt]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | requirementId → Requirement (Cascade); previousOwnerId → User (Apex) (SetNull, optional); newOwnerId → User (Apex) (Restrict, nullable for history); changedById → User (Apex) (Restrict, nullable for history) |
| Owner fields | previousOwnerId, newOwnerId |
| Creator / actor fields | previousOwnerId, newOwnerId, changedById |
| Historical identity fields | `legacyPreviousOwnerId`, `legacyNewOwnerId`, `legacyChangedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | row itself is history; insert-only through the service |
| Data migration | Copy (2026-09-11 rows: n/a) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_requirement_ownership_histories" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| requirementId | String | no |  |  |
| previousOwnerId | String | yes |  |  |
| newOwnerId | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyNewOwnerId`; CHECK ("newOwnerId" IS NOT NULL OR "legacyNewOwnerId" IS NOT NULL); the service still requires it for new rows |
| changedById | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyChangedById`; CHECK ("changedById" IS NOT NULL OR "legacyChangedById" IS NOT NULL); the service still requires it for new rows |
| reason | String VarChar(1000) | yes |  |  |
| changedAt | DateTime @db.Timestamptz | no | now() |  |
| legacyPreviousOwnerId | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyNewOwnerId | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyChangedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmLeadAccessGrant — table `sales_crm_lead_access_grants` (NEW)

| Property | Design |
| --- | --- |
| Source model | `LeadAccessGrant` (`Pre_Sales_CRM/backend/prisma/schema.prisma:741`, table `lead_access_grants`) |
| Purpose | Former-owner access (sensitive field visibility) |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | ([leadId, userId, accessType]); legacyId |
| Indexes | ([userId, revokedAt]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | leadId → Lead (Cascade); userId → User (Apex) (Cascade, nullable for history); grantedById → User (Apex) (Restrict, nullable for history) |
| Owner fields | none |
| Creator / actor fields | userId, grantedById |
| Historical identity fields | `legacyUserId`, `legacyGrantedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy; user map (2026-09-11 rows: 217) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_lead_access_grants" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| leadId | String | no |  |  |
| userId | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyUserId`; CHECK ("userId" IS NOT NULL OR "legacyUserId" IS NOT NULL); the service still requires it for new rows |
| accessType | enum SalesCrmLeadAccessType | no |  |  |
| grantedById | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyGrantedById`; CHECK ("grantedById" IS NOT NULL OR "legacyGrantedById" IS NOT NULL); the service still requires it for new rows |
| grantedAt | DateTime @db.Timestamptz | no | now() |  |
| revokedAt | DateTime @db.Timestamptz | yes |  |  |
| legacyUserId | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyGrantedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmOwnershipTransferRequest — table `sales_crm_ownership_transfer_requests` (NEW)

| Property | Design |
| --- | --- |
| Source model | `OwnershipTransferRequest` (`Pre_Sales_CRM/backend/prisma/schema.prisma:759`, table `ownership_transfer_requests`) |
| Purpose | Owner-initiated transfer request |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | none; legacyId |
| Indexes | ([leadId, status]); ([requestedById, createdAt]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | leadId → Lead (Cascade); requestedById → User (Apex) (Restrict, nullable for history); fromOwnerId → User (Apex) (Restrict, nullable for history); toOwnerId → User (Apex) (Restrict, nullable for history) |
| Owner fields | fromOwnerId, toOwnerId |
| Creator / actor fields | requestedById |
| Historical identity fields | `legacyRequestedById`, `legacyFromOwnerId`, `legacyToOwnerId` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy if rows exist; pending requests need a cutover decision (2026-09-11 rows: 0) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_ownership_transfer_requests" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| leadId | String | no |  |  |
| requestedById | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyRequestedById`; CHECK ("requestedById" IS NOT NULL OR "legacyRequestedById" IS NOT NULL); the service still requires it for new rows |
| fromOwnerId | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyFromOwnerId`; CHECK ("fromOwnerId" IS NOT NULL OR "legacyFromOwnerId" IS NOT NULL); the service still requires it for new rows |
| toOwnerId | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyToOwnerId`; CHECK ("toOwnerId" IS NOT NULL OR "legacyToOwnerId" IS NOT NULL); the service still requires it for new rows |
| reason | String VarChar(1000) | no |  |  |
| status | enum SalesCrmOwnershipTransferStatus | no | PENDING |  |
| crossDepartment | Boolean | no | false |  |
| completedAt | DateTime @db.Timestamptz | yes |  |  |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt |  |
| legacyRequestedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyFromOwnerId | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyToOwnerId | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmOwnershipTransferApproval — table `sales_crm_ownership_transfer_approvals` (NEW)

| Property | Design |
| --- | --- |
| Source model | `OwnershipTransferApproval` (`Pre_Sales_CRM/backend/prisma/schema.prisma:784`, table `ownership_transfer_approvals`) |
| Purpose | Per-department manager approval |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | ([requestId, departmentId]); legacyId |
| Indexes | ([approverId, decision]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | requestId → SalesCrmOwnershipTransferRequest (Cascade); approverId → User (Apex) (Restrict, nullable for history); departmentId → Department (Apex) (Restrict) |
| Owner fields | none |
| Creator / actor fields | approverId |
| Historical identity fields | `legacyApproverId` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | row itself is history; insert-only through the service |
| Data migration | Copy if rows exist (2026-09-11 rows: 0) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_ownership_transfer_approvals" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| requestId | String | no |  |  |
| approverId | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyApproverId`; CHECK ("approverId" IS NOT NULL OR "legacyApproverId" IS NOT NULL); the service still requires it for new rows |
| departmentId | String | no |  |  |
| decision | enum SalesCrmOwnershipApprovalDecision | no | PENDING |  |
| comment | String VarChar(1000) | yes |  |  |
| decidedAt | DateTime @db.Timestamptz | yes |  |  |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt |  |
| legacyApproverId | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmLeadOwnershipHistory — table `sales_crm_lead_ownership_histories` (NEW)

| Property | Design |
| --- | --- |
| Source model | `LeadOwnershipHistory` (`Pre_Sales_CRM/backend/prisma/schema.prisma:804`, table `lead_ownership_history`) |
| Purpose | Owner change history |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | transferRequestId; legacyId |
| Indexes | ([leadId, changedAt]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | leadId → Lead (Cascade); previousOwnerId → User (Apex) (Restrict, nullable for history); newOwnerId → User (Apex) (Restrict, nullable for history); changedById → User (Apex) (Restrict, nullable for history); transferRequestId → SalesCrmOwnershipTransferRequest (SetNull, optional) |
| Owner fields | previousOwnerId, newOwnerId |
| Creator / actor fields | previousOwnerId, newOwnerId, changedById |
| Historical identity fields | `legacyPreviousOwnerId`, `legacyNewOwnerId`, `legacyChangedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | row itself is history; insert-only through the service |
| Data migration | Copy all; never infer owners from it (2026-09-11 rows: 217) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_lead_ownership_histories" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| leadId | String | no |  |  |
| previousOwnerId | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyPreviousOwnerId`; CHECK ("previousOwnerId" IS NOT NULL OR "legacyPreviousOwnerId" IS NOT NULL); the service still requires it for new rows |
| newOwnerId | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyNewOwnerId`; CHECK ("newOwnerId" IS NOT NULL OR "legacyNewOwnerId" IS NOT NULL); the service still requires it for new rows |
| changedById | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyChangedById`; CHECK ("changedById" IS NOT NULL OR "legacyChangedById" IS NOT NULL); the service still requires it for new rows |
| transferRequestId | String | yes |  |  unique |
| reason | String VarChar(1000) | no |  |  |
| changedAt | DateTime @db.Timestamptz | no | now() |  |
| legacyPreviousOwnerId | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyNewOwnerId | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyChangedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmNotification — table `sales_crm_notifications` (NEW)

| Property | Design |
| --- | --- |
| Source model | `Notification` (`Pre_Sales_CRM/backend/prisma/schema.prisma:842`, table `notifications`) |
| Purpose | In-app notification per target user |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | ([sourceEventId, targetUserId]); legacyId |
| Indexes | ([targetUserId, readAt, createdAt]); ([eventType, entityId]); ([requirementId, createdAt]); ([leadId, createdAt]); ([followupId, createdAt]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | actorId → User (Apex) (SetNull, optional); targetUserId → User (Apex) (Cascade) |
| Owner fields | none |
| Creator / actor fields | actorId, targetUserId |
| Historical identity fields | `legacyActorId` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy with readAt; insert without triggering delivery (2026-09-11 rows: n/a) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_notifications" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| sourceEventId | String | yes |  |  |
| actorId | String | yes |  |  |
| targetUserId | String | no |  | stays required: rows for unmapped users are skipped and reported as UNMATCHED_USER exceptions (a preference or notification has no meaning without its user); no legacy column |
| eventType | String VarChar(100) | no |  |  |
| entityType | String VarChar(100) | no |  |  |
| entityId | String VarChar(100) | no |  |  |
| leadId | String | yes |  |  |
| requirementId | String | yes |  |  |
| followupId | String | yes |  |  |
| actionUrl | String | yes |  |  |
| title | String VarChar(250) | no |  |  |
| message | String | no |  |  |
| metadata | Json | no | "{}" |  |
| readAt | DateTime @db.Timestamptz | yes |  |  |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| legacyActorId | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmLeadColumnPreference — table `sales_crm_lead_column_preferences` (NEW)

| Property | Design |
| --- | --- |
| Source model | `LeadColumnPreference` (`Pre_Sales_CRM/backend/prisma/schema.prisma:901`, table `lead_column_preferences`) |
| Purpose | Per-user lead list columns |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | userId; legacyId |
| Indexes | none; migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | userId → User (Apex) (Cascade) |
| Owner fields | none |
| Creator / actor fields | userId |
| Historical identity fields | none |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy if rows exist (2026-09-11 rows: 0) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_lead_column_preferences" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| userId | String | no |  | stays required: rows for unmapped users are skipped and reported as UNMATCHED_USER exceptions (a preference or notification has no meaning without its user); no legacy column unique |
| columns | Json | no |  |  |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt |  |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmClient — table `sales_crm_clients` (NEW)

| Property | Design |
| --- | --- |
| Source model | `ClientMaster` (`Pre_Sales_CRM/backend/prisma/schema.prisma:917`, table `client_master`) |
| Purpose | Client company directory |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | normalizedCompanyName; gst; clientCode; legacyId |
| Indexes | ([archivedAt]); ([ownerId]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | ownerId → User (Apex) (SetNull, optional) |
| Owner fields | ownerId |
| Creator / actor fields | none |
| Historical identity fields | `legacyOwnerId` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy all; duplicates flagged (2026-09-11 rows: 604) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_clients" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| companyName | String VarChar(250) | no |  |  |
| normalizedCompanyName | String VarChar(250) | no |  |  unique |
| industry | String VarChar(150) | yes |  |  |
| city | String VarChar(150) | yes |  |  |
| country | String VarChar(100) | yes |  |  |
| gst | String (case-insensitive unique: unique index on lower(column)) | yes |  |  unique |
| status | String VarChar(30) | no | "Active" |  |
| clientCode | String VarChar(30) | yes |  |  unique |
| classification | String VarChar(50) | yes |  |  |
| paymentTerms | String VarChar(100) | yes |  |  |
| website | String VarChar(500) | yes |  |  |
| operatingLocations | String[] | no | [] |  |
| empanelledAt | DateTime @db.Date | yes |  |  |
| logisticsValue | Decimal(15,2) | yes |  |  |
| data | Json | no | "{}" |  |
| ownerId | String | yes |  |  |
| archivedAt | DateTime @db.Timestamptz | yes |  |  |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt |  |
| legacyOwnerId | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmContact — table `sales_crm_contacts` (NEW)

| Property | Design |
| --- | --- |
| Source model | `ContactMaster` (`Pre_Sales_CRM/backend/prisma/schema.prisma:953`, table `contact_master`) |
| Purpose | Client contact / POC |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | email; normalizedPhone; legacyId |
| Indexes | ([clientId]); ([archivedAt]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | clientId → SalesCrmClient (SetNull, optional) |
| Owner fields | none |
| Creator / actor fields | none |
| Historical identity fields | none |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy (2026-09-11 rows: 0) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_contacts" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| clientId | String | yes |  |  |
| firstName | String VarChar(100) | no |  |  |
| lastName | String VarChar(100) | no |  |  |
| email | String (case-insensitive unique: unique index on lower(column)) | yes |  |  unique |
| phone | String VarChar(50) | yes |  |  |
| normalizedPhone | String VarChar(30) | yes |  |  unique |
| contactType | String VarChar(30) | no | "Normal" |  |
| designation | String VarChar(150) | yes |  |  |
| department | String VarChar(150) | yes |  |  |
| isPrimary | Boolean | no | false |  |
| isDecisionMaker | Boolean | no | false |  |
| data | Json | no | "{}" |  |
| archivedAt | DateTime @db.Timestamptz | yes |  |  |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt |  |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmTrainer — table `sales_crm_trainers` (NEW)

| Property | Design |
| --- | --- |
| Source model | `TrainerMaster` (`Pre_Sales_CRM/backend/prisma/schema.prisma:979`, table `trainer_master`) |
| Purpose | Trainer profile, skills, rates, availability |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | email; normalizedPhone; trainerCode; legacyId |
| Indexes | ([ownerId]); ([archivedAt]); migrationBatchId |
| Check constraints | experienceYears ≥ 0; trainingExperienceYears ≥ 0; dailyRate ≥ 0 (raw SQL in the migration) |
| Foreign keys and deletion | ownerId → User (Apex) (SetNull, optional) |
| Owner fields | ownerId |
| Creator / actor fields | none |
| Historical identity fields | `legacyOwnerId` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy (2026-09-11 rows: 0) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_trainers" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| firstName | String VarChar(100) | no |  |  |
| lastName | String VarChar(100) | no |  |  |
| email | String (case-insensitive unique: unique index on lower(column)) | no |  |  unique |
| phone | String VarChar(50) | yes |  |  |
| normalizedPhone | String VarChar(30) | yes |  |  unique |
| status | String VarChar(30) | no | "Active" |  |
| trainerCode | String VarChar(30) | yes |  |  unique |
| availability | enum SalesCrmTrainerAvailability | no | AVAILABLE |  |
| location | String VarChar(150) | yes |  |  |
| technologies | String[] | no | [] |  |
| trainingTopics | String[] | no | [] |  |
| certifications | String[] | no | [] |  |
| education | String VarChar(500) | yes |  |  |
| experienceYears | Int | yes |  |  |
| trainingExperienceYears | Int | yes |  |  |
| dailyRate | Decimal(15,2) | yes |  |  |
| deliveryModes | String[] | no | [] |  |
| preferredLocations | String[] | no | [] |  |
| availableFrom | DateTime @db.Date | yes |  |  |
| previousClients | String[] | no | [] |  |
| data | Json | no | "{}" |  |
| ownerId | String | yes |  |  |
| archivedAt | DateTime @db.Timestamptz | yes |  |  |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt |  |
| legacyOwnerId | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmClientTrainer — table `sales_crm_client_trainers` (NEW)

| Property | Design |
| --- | --- |
| Source model | `ClientTrainer` (`Pre_Sales_CRM/backend/prisma/schema.prisma:1021`, table `client_trainers`) |
| Purpose | Trainer empanelled with client |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | ([clientId, trainerId]); legacyId |
| Indexes | ([trainerId, status]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | clientId → SalesCrmClient (Cascade); trainerId → SalesCrmTrainer (Restrict) |
| Owner fields | none |
| Creator / actor fields | none |
| Historical identity fields | none |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy (2026-09-11 rows: n/a) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_client_trainers" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| clientId | String | no |  |  |
| trainerId | String | no |  |  |
| status | String VarChar(30) | no | "ACTIVE" |  |
| empanelledAt | DateTime @db.Timestamptz | no | now() |  |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmClientActivity — table `sales_crm_client_activities` (NEW)

| Property | Design |
| --- | --- |
| Source model | `ClientActivity` (`Pre_Sales_CRM/backend/prisma/schema.prisma:1037`, table `client_activities`) |
| Purpose | Client timeline |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | none; legacyId |
| Indexes | ([clientId, occurredAt]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | clientId → SalesCrmClient (Cascade); createdById → User (Apex) (Restrict, nullable for history) |
| Owner fields | none |
| Creator / actor fields | createdById |
| Historical identity fields | `legacyCreatedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | row itself is history; insert-only through the service |
| Data migration | Copy (2026-09-11 rows: n/a) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_client_activities" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| clientId | String | no |  |  |
| activityType | String VarChar(100) | no |  |  |
| comment | String | no |  |  |
| metadata | Json | no | "{}" |  |
| createdById | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyCreatedById`; CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL); the service still requires it for new rows |
| occurredAt | DateTime @db.Timestamptz | no | now() |  |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| legacyCreatedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmClientFollowup — table `sales_crm_client_followups` (NEW)

| Property | Design |
| --- | --- |
| Source model | `ClientFollowup` (`Pre_Sales_CRM/backend/prisma/schema.prisma:1054`, table `client_followups`) |
| Purpose | Client follow-up |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | none; legacyId |
| Indexes | ([clientId, dueAt]); ([status, dueAt]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | clientId → SalesCrmClient (Cascade); createdById → User (Apex) (Restrict, nullable for history) |
| Owner fields | none |
| Creator / actor fields | createdById |
| Historical identity fields | `legacyCreatedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy (2026-09-11 rows: n/a) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_client_followups" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| clientId | String | no |  |  |
| type | String VarChar(100) | no |  |  |
| nextAction | String VarChar(500) | no |  |  |
| comment | String | yes |  |  |
| dueAt | DateTime @db.Timestamptz | no |  |  |
| status | String VarChar(20) | no | "Pending" |  |
| completedAt | DateTime @db.Timestamptz | yes |  |  |
| createdById | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyCreatedById`; CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL); the service still requires it for new rows |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt |  |
| legacyCreatedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmClientNote — table `sales_crm_client_notes` (NEW)

| Property | Design |
| --- | --- |
| Source model | `ClientNote` (`Pre_Sales_CRM/backend/prisma/schema.prisma:1075`, table `client_notes`) |
| Purpose | Client note |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | none; legacyId |
| Indexes | ([clientId, createdAt]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | clientId → SalesCrmClient (Cascade); createdById → User (Apex) (Restrict, nullable for history) |
| Owner fields | none |
| Creator / actor fields | createdById |
| Historical identity fields | `legacyCreatedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | row itself is history; insert-only through the service |
| Data migration | Copy (2026-09-11 rows: n/a) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_client_notes" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| clientId | String | no |  |  |
| body | String | no |  |  |
| category | String VarChar(100) | yes |  |  |
| isPinned | Boolean | no | false |  |
| visibility | String VarChar(30) | no | "OWNER" |  |
| createdById | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyCreatedById`; CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL); the service still requires it for new rows |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt |  |
| legacyCreatedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmTrainerActivity — table `sales_crm_trainer_activities` (NEW)

| Property | Design |
| --- | --- |
| Source model | `TrainerActivity` (`Pre_Sales_CRM/backend/prisma/schema.prisma:1093`, table `trainer_activities`) |
| Purpose | Trainer timeline |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | none; legacyId |
| Indexes | ([trainerId, occurredAt]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | trainerId → SalesCrmTrainer (Cascade); createdById → User (Apex) (Restrict, nullable for history) |
| Owner fields | none |
| Creator / actor fields | createdById |
| Historical identity fields | `legacyCreatedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | row itself is history; insert-only through the service |
| Data migration | Copy (2026-09-11 rows: n/a) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_trainer_activities" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| trainerId | String | no |  |  |
| activityType | String VarChar(100) | no |  |  |
| comment | String | no |  |  |
| metadata | Json | no | "{}" |  |
| createdById | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyCreatedById`; CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL); the service still requires it for new rows |
| occurredAt | DateTime @db.Timestamptz | no | now() |  |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| legacyCreatedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmTrainerFeedback — table `sales_crm_trainer_feedbacks` (NEW)

| Property | Design |
| --- | --- |
| Source model | `TrainerFeedback` (`Pre_Sales_CRM/backend/prisma/schema.prisma:1110`, table `trainer_feedback`) |
| Purpose | 1-5 rating per trainer/requirement (drives match rating) |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | none; legacyId |
| Indexes | ([trainerId, createdAt]); ([requirementId]); migrationBatchId |
| Check constraints | rating 1–5 (raw SQL in the migration) |
| Foreign keys and deletion | trainerId → SalesCrmTrainer (Cascade); requirementId → Requirement (SetNull, optional); createdById → User (Apex) (Restrict, nullable for history) |
| Owner fields | none |
| Creator / actor fields | createdById |
| Historical identity fields | `legacyCreatedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | row itself is history; insert-only through the service |
| Data migration | Copy (2026-09-11 rows: n/a) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_trainer_feedbacks" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| trainerId | String | no |  |  |
| requirementId | String | yes |  |  |
| rating | Int | no |  |  |
| comment | String | yes |  |  |
| createdById | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyCreatedById`; CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL); the service still requires it for new rows |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| legacyCreatedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmRequirementDocument — table `sales_crm_requirement_documents` (NEW)

| Property | Design |
| --- | --- |
| Source model | `RequirementDocument` (`Pre_Sales_CRM/backend/prisma/schema.prisma:1128`, table `requirement_documents`) |
| Purpose | Versioned requirement document (category, status) |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | ([requirementId, category, version]); legacyId |
| Indexes | ([requirementId, status]); ([fileId]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | requirementId → Requirement (Cascade); fileId → SalesCrmFile (Restrict) |
| Owner fields | none |
| Creator / actor fields | none |
| Historical identity fields | none |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy metadata; URL links verified reachable (2026-09-11 rows: n/a) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_requirement_documents" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| requirementId | String | no |  |  |
| fileId | String | no |  |  |
| category | String VarChar(100) | no |  |  |
| status | enum SalesCrmDocumentStatus | no | UPLOADED |  |
| version | Int | no | 1 |  |
| verifiedAt | DateTime @db.Timestamptz | yes |  |  |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt |  |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmTrainerDocument — table `sales_crm_trainer_documents` (NEW)

| Property | Design |
| --- | --- |
| Source model | `TrainerDocument` (`Pre_Sales_CRM/backend/prisma/schema.prisma:1148`, table `trainer_documents`) |
| Purpose | Versioned trainer document |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | ([trainerId, category, version]); legacyId |
| Indexes | ([trainerId, status]); ([fileId]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | trainerId → SalesCrmTrainer (Cascade); fileId → SalesCrmFile (Restrict) |
| Owner fields | none |
| Creator / actor fields | none |
| Historical identity fields | none |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy metadata (2026-09-11 rows: n/a) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_trainer_documents" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| trainerId | String | no |  |  |
| fileId | String | no |  |  |
| category | String VarChar(100) | no |  |  |
| status | enum SalesCrmDocumentStatus | no | UPLOADED |  |
| version | Int | no | 1 |  |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt |  |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmVendor — table `sales_crm_vendors` (NEW)

| Property | Design |
| --- | --- |
| Source model | `VendorMaster` (`Pre_Sales_CRM/backend/prisma/schema.prisma:1167`, table `vendor_master`) |
| Purpose | Vendor directory |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | normalizedCompanyName; email; normalizedPhone; gst; legacyId |
| Indexes | ([ownerId]); ([archivedAt]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | ownerId → User (Apex) (SetNull, optional) |
| Owner fields | ownerId |
| Creator / actor fields | none |
| Historical identity fields | `legacyOwnerId` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy (2026-09-11 rows: 0) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_vendors" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| companyName | String VarChar(250) | no |  |  |
| normalizedCompanyName | String VarChar(250) | no |  |  unique |
| email | String (case-insensitive unique: unique index on lower(column)) | no |  |  unique |
| phone | String VarChar(50) | yes |  |  |
| normalizedPhone | String VarChar(30) | yes |  |  unique |
| gst | String (case-insensitive unique: unique index on lower(column)) | yes |  |  unique |
| status | String VarChar(30) | no | "Active" |  |
| data | Json | no | "{}" |  |
| ownerId | String | yes |  |  |
| archivedAt | DateTime @db.Timestamptz | yes |  |  |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt |  |
| legacyOwnerId | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmServiceLine — table `sales_crm_service_lines` (NEW)

| Property | Design |
| --- | --- |
| Source model | `ServiceLineMaster` (`Pre_Sales_CRM/backend/prisma/schema.prisma:1189`, table `service_line_master`) |
| Purpose | Service line catalogue |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | name; legacyId |
| Indexes | ([ownerId]); ([archivedAt]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | ownerId → User (Apex) (SetNull, optional) |
| Owner fields | ownerId |
| Creator / actor fields | none |
| Historical identity fields | `legacyOwnerId` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy (2026-09-11 rows: 0) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_service_lines" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| name | String (case-insensitive unique: unique index on lower(column)) | no |  |  unique |
| category | String VarChar(150) | yes |  |  |
| serviceType | String VarChar(150) | yes |  |  |
| status | String VarChar(30) | no | "Active" |  |
| data | Json | no | "{}" |  |
| ownerId | String | yes |  |  |
| archivedAt | DateTime @db.Timestamptz | yes |  |  |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt |  |
| legacyOwnerId | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmLeadMasterRecord — table `sales_crm_lead_master_records` (NEW)

| Property | Design |
| --- | --- |
| Source model | `LeadMasterRecord` (`Pre_Sales_CRM/backend/prisma/schema.prisma:1208`, table `lead_master_records`) |
| Purpose | Company + service-interest master list |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | ([normalizedCompanyName, serviceInterest]); legacyId |
| Indexes | ([ownerId]); ([archivedAt]); migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | ownerId → User (Apex) (SetNull, optional) |
| Owner fields | ownerId |
| Creator / actor fields | none |
| Historical identity fields | `legacyOwnerId` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy (2026-09-11 rows: 0) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_lead_master_records" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| companyName | String VarChar(250) | no |  |  |
| normalizedCompanyName | String VarChar(250) | no |  |  |
| serviceInterest | String VarChar(250) | no | "" |  |
| pipelineStage | String VarChar(100) | yes |  |  |
| convertedRequirementId | String VarChar(100) | yes |  |  |
| status | String VarChar(30) | no | "Active" |  |
| data | Json | no | "{}" |  |
| ownerId | String | yes |  |  |
| archivedAt | DateTime @db.Timestamptz | yes |  |  |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt |  |
| legacyOwnerId | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmFile — table `sales_crm_files` (NEW)

| Property | Design |
| --- | --- |
| Source model | `FileMetadata` (`Pre_Sales_CRM/backend/prisma/schema.prisma:1230`, table `file_metadata`) |
| Purpose | File record (storageKey, url, size, mime) |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | storageKey; legacyId |
| Indexes | ([uploadedById]); migrationBatchId |
| Check constraints | sizeBytes ≥ 0 (raw SQL in the migration) |
| Foreign keys and deletion | uploadedById → User (Apex) (Restrict, nullable for history) |
| Owner fields | none |
| Creator / actor fields | uploadedById |
| Historical identity fields | `legacyUploadedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Map; import CSV storageKey has no stored bytes (2026-09-11 rows: 0) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_files" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| storageKey | String VarChar(500) | no |  |  unique |
| fileName | String VarChar(255) | no |  |  |
| mimeType | String VarChar(150) | no |  |  |
| sizeBytes | BigInt | no |  |  |
| url | String VarChar(1000) | yes |  |  |
| uploadedById | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyUploadedById`; CHECK ("uploadedById" IS NOT NULL OR "legacyUploadedById" IS NOT NULL); the service still requires it for new rows |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| legacyUploadedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmImportBatch — table `sales_crm_import_batches` (NEW)

| Property | Design |
| --- | --- |
| Source model | `ImportBatch` (`Pre_Sales_CRM/backend/prisma/schema.prisma:1250`, table `import_batches`) |
| Purpose | Import result per file |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | fileId; legacyId |
| Indexes | ([collection, createdAt]); ([importedById]); migrationBatchId |
| Check constraints | rowsTotal, rowsSucceeded, rowsFailed ≥ 0; status IN (UPLOADED, VALIDATED, APPLYING, COMPLETED, PARTIAL, FAILED); rowsTotal = rowsSucceeded + rowsFailed once the status is COMPLETED, PARTIAL or FAILED; source IS NULL OR IN (LEAD_CSV, MASTER_CSV, MASTER_XLSX, MIGRATION); identity CHECK on importedById (raw SQL in the migration). Source history (Completed / Partial / Failed) is mapped to upper case by the migration engine |
| Foreign keys and deletion | fileId → SalesCrmFile (SetNull, optional); importedById → User (Apex) (Restrict, nullable for history) |
| Owner fields | none |
| Creator / actor fields | importedById |
| Historical identity fields | `legacyImportedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy history (2026-09-11 rows: 0) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_import_batches" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| collection | String VarChar(50) | no |  |  |
| fileId | String | yes |  |  unique |
| source | String VarChar(20) | yes |  | LEAD_CSV, MASTER_CSV, MASTER_XLSX or MIGRATION; null for copied source history (added by WP-06, decision D2) |
| dryRun | Boolean | no | false | added by WP-06 (decision D2) |
| fileName | String VarChar(255) | no |  |  |
| rowsTotal | Int | no |  |  |
| rowsSucceeded | Int | no |  |  |
| rowsFailed | Int | no |  |  |
| status | String VarChar(30) | no |  |  |
| errors | Json | no | "[]" |  |
| importedById | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyImportedById`; CHECK ("importedById" IS NOT NULL OR "legacyImportedById" IS NOT NULL); the service still requires it for new rows |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| legacyImportedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmExportLog — table `sales_crm_export_logs` (NEW)

| Property | Design |
| --- | --- |
| Source model | `DataExportLog` (`Pre_Sales_CRM/backend/prisma/schema.prisma:1271`, table `data_export_logs`) |
| Purpose | Export history |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | none; legacyId |
| Indexes | ([collection, createdAt]); migrationBatchId |
| Check constraints | rowCount ≥ 0; identity CHECK on createdById (raw SQL in the migration) |
| Foreign keys and deletion | createdById → User (Apex) (Restrict, nullable for history) |
| Owner fields | none |
| Creator / actor fields | createdById |
| Historical identity fields | `legacyCreatedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy (2026-09-11 rows: 0) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_export_logs" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| collection | String VarChar(50) | no |  |  |
| format | String VarChar(20) | no | "csv" |  |
| fileName | String VarChar(255) | yes |  | added by WP-06 (decision D2) |
| filters | Json | yes |  | added by WP-06 (decision D2) |
| rowCount | Int | no |  |  |
| createdById | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyCreatedById`; CHECK ("createdById" IS NOT NULL OR "legacyCreatedById" IS NOT NULL); the service still requires it for new rows |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| legacyCreatedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmConfiguration — table `sales_crm_configurations` (NEW)

| Property | Design |
| --- | --- |
| Source model | `CrmConfiguration` (`Pre_Sales_CRM/backend/prisma/schema.prisma:1289`, table `crm_configurations`) |
| Purpose | Versioned CRM config JSON (stages, sources, etc.) |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | key; legacyId |
| Indexes | none; migrationBatchId |
| Check constraints | version ≥ 1 (raw SQL in the migration) |
| Foreign keys and deletion | updatedById → User (Apex) (Restrict, nullable for history) |
| Owner fields | none |
| Creator / actor fields | updatedById |
| Historical identity fields | `legacyUpdatedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy row or seed from default-crm-config.ts (2026-09-11 rows: 0) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_configurations" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| key | String VarChar(50) | no | "default" |  unique |
| config | Json | no |  |  |
| version | Int | no | 1 |  |
| updatedById | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyUpdatedById`; CHECK ("updatedById" IS NOT NULL OR "legacyUpdatedById" IS NOT NULL); the service still requires it for new rows |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt |  |
| legacyUpdatedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

### SalesCrmCompanyProfile — table `sales_crm_company_profiles` (NEW)

| Property | Design |
| --- | --- |
| Source model | `CompanyProfile` (`Pre_Sales_CRM/backend/prisma/schema.prisma:1303`, table `company_profiles`) |
| Purpose | Company name/address/timezone/currency |
| Primary key | `id String @default(cuid())` |
| Legacy ID | `legacyId String? @unique` = source UUID |
| Migration batch | `migrationBatchId String?` → `SalesCrmMigrationBatch.id` (`onDelete: SetNull`), indexed |
| Unique constraints | key; legacyId |
| Indexes | none; migrationBatchId |
| Check constraints | none (raw SQL in the migration) |
| Foreign keys and deletion | updatedById → User (Apex) (Restrict, nullable for history) |
| Owner fields | none |
| Creator / actor fields | updatedById |
| Historical identity fields | `legacyUpdatedById` (String?, source UUID kept when the Apex user is unresolved; FK left null — never guessed) |
| Audit behaviour | create/update/delete write a CRM audit entry (actor, before/after) |
| Data migration | Copy if row exists (2026-09-11 rows: 0) |
| Reversal (no automatic Prisma down-migration) | hand-written `reverse.sql`: `DROP TABLE IF EXISTS "sales_crm_company_profiles" CASCADE;` (dependent tables first) and `DELETE FROM "_prisma_migrations" WHERE migration_name = <migration>`; tested by apply → reverse.sql → `prisma migrate diff` showing no drift. Fallback: restore the pre-migration `pg_dump -Fc`. Migrated data alone is removed by `migrationBatchId` (`08` §2) |

| Field | Type | Null | Default | Notes |
| --- | --- | --- | --- | --- |
| id | String | no | cuid() |  |
| key | String VarChar(50) | no | "default" |  unique |
| companyName | String VarChar(250) | no |  |  |
| companyAddress | String | no |  |  |
| timezone | String VarChar(100) | no |  |  |
| currency | String VarChar(10) | no |  |  |
| contactDetails | String VarChar(500) | no |  |  |
| updatedById | String | yes |  | **nullable for history**: unresolved legacy user kept in `legacyUpdatedById`; CHECK ("updatedById" IS NOT NULL OR "legacyUpdatedById" IS NOT NULL); the service still requires it for new rows |
| createdAt | DateTime @db.Timestamptz | no | now() |  |
| updatedAt | DateTime @db.Timestamptz | no | @updatedAt |  |
| legacyUpdatedById | String | yes | | source user UUID when the Apex user is unresolved (never guessed) |
| legacyId | String | yes | | unique |
| migrationBatchId | String | yes | | FK → SalesCrmMigrationBatch (SetNull) |

## 4. Source models mapped but not migrated

| Source model | Treatment | Target |
| --- | --- | --- |
| `Department`, `Team`, `Role`, `Function`, `Permission` | map only | Apex `Department`, `Team`, `Role`, enum `SalesCrmFunction`, action constants |
| `User` | map only | Apex `User` through `SalesCrmLegacyUserMap` |
| `UserFunction` | converted | `SalesCrmAccessProfile` + `SalesCrmAccessFunction` (explicit grant only where different from the department default), audited as source `MIGRATION` |
| `UserPermissionOverride` | converted | `SalesCrmActionOverride` where the permission maps to an action; expired ones are reported only |
| `RolePermission` | compared only | diff report against `seed.ts` (TQ-05); not stored |
| `Session`, `PasswordResetToken` | not migrated (decision 3) | — |

## 5. Historical archive models (new, read-only after migration)

### SalesCrmLegacyAuditLog — table `sales_crm_legacy_audit_logs`

Source `AuditLog` (513 rows on 2026-09-11). Apex `ActivityLog.userId` is required and its shape differs, so legacy rows cannot go there.

| Field | Type | Null | Notes |
| --- | --- | --- | --- |
| id | String cuid | no | PK |
| legacyId | String | no | unique (source UUID) |
| userId | String | yes | FK → User (SetNull); null when unresolved, for system events without a user, and after the linked user is deleted. No identity CHECK: the source audit user is optional (repair migration 20261104093000) |
| legacyUserId | String | yes | source UUID |
| action, collection, entityId, status | String | action/collection no | as source (VarChar 100/100/100/20) |
| beforeJson, afterJson, metadata | Json | yes | as source |
| ipAddress, userAgent | String | yes | kept, since they are part of the audit record; access to them is restricted to `crm.audit.view` |
| deduplicationKey | String | yes | unique — reused by new stage-change idempotency so retries across cutover stay idempotent |
| createdAt | DateTime timestamptz | no | source value preserved |
| migrationBatchId | String | no | FK → SalesCrmMigrationBatch |

Indexes: (userId, createdAt), (collection, entityId), (createdAt), (action, status) for the duplicate-attempt metric. Audit: insert-only. Rollback: drop the table.

### SalesCrmLegacyArchive — table `sales_crm_legacy_archives`

For `DomainEvent` (417 rows), `TrainerInvitation` (deprecated; token hashes never reusable) and `BackupHistory`. Columns: `id`, `sourceTable` (String), `legacyId` (String; unique together with sourceTable), `payload` (Json; token hashes stripped), `occurredAt` (DateTime?), `migrationBatchId`. It is never read by product code, and replay is impossible by design.

## 6. Migration-support models (new)

| Prisma name / table | Purpose | Key fields | Constraints | Data reversal (schema reversal follows §0 policy) |
| --- | --- | --- | --- | --- |
| `SalesCrmMigrationBatch` / `sales_crm_migration_batches` | one run of the engine | `id`, `mode` (DRY_RUN \| APPLY), `status` (RUNNING \| COMPLETED \| FAILED \| ROLLED_BACK), `sourceSnapshotLabel`, `sourceManifest` Json (migration names, row counts), `startedAt`, `finishedAt`, `operatorId` → User, `counts` Json, `checksums` Json | one RUNNING batch at a time (partial unique index) | delete rows by `migrationBatchId`, then the batch |
| `SalesCrmLegacyUserMap` / `sales_crm_legacy_user_maps` | legacy user → Apex user | `legacyUserId` unique, `legacyEmail`, `legacyFullName`, `legacyRole`, `legacyDepartmentCode`, `apexUserId` (FK, nullable), `matchMethod` (EMAIL \| MANUAL \| UNMATCHED), `approvedById`, `approvedAt`, `note` | many legacy → one Apex user allowed | kept across runs (an approved mapping is input data) |
| `SalesCrmLegacyDepartmentMap` | legacy department → Apex department | `legacyDepartmentId` unique, `legacyCode`, `legacyName`, `apexDepartmentId` nullable, `matchMethod`, approval fields | — | kept |
| `SalesCrmLegacyTeamMap` | legacy team → Apex team | `legacyTeamId` unique, `legacyDepartmentId`, `legacyName`, `apexTeamId` nullable, `matchMethod`, approval fields | — | kept |
| `SalesCrmMigrationException` | anything the engine could not place | `batchId`, `type` (enum: UNMATCHED_USER, UNMATCHED_DEPARTMENT, UNMATCHED_TEAM, ORPHAN_REFERENCE, CHECK_VIOLATION, BROKEN_FILE_LINK, DUPLICATE_UNIQUE, OTHER), `sourceTable`, `legacyId`, `detail` Json, `resolution`, `resolvedById`, `resolvedAt` | index (batchId, type) | rows deleted with the batch |
| `SalesCrmDuplicateCandidate` | possible duplicates, flagged and never merged | `batchId` nullable (also used by live imports), `entityType` (LEAD \| CLIENT \| CONTACT \| TRAINER \| VENDOR), `matchKey` (normalised phone/email/name/GST), `recordIds` String[], `status` (OPEN \| CONFIRMED_DISTINCT \| CONFIRMED_DUPLICATE), reviewer fields | index (entityType, matchKey) | rows deleted with the batch |
| `SalesCrmImportRow` / `sales_crm_import_rows` | per-row import result (new; source keeps only an errors JSON) | `batchId` → SalesCrmImportBatch (Cascade), `rowNumber`, `status` (CREATED \| SKIPPED \| FAILED \| DUPLICATE), `message`, `createdRecordId`, `raw` Json | unique (batchId, rowNumber) | cascade with batch |

## 7. File-storage relationships

Apex `Attachment` is bound to tickets (`ticketId` required, cascade, `schema.prisma:499-535`), so CRM files cannot use it without changing ticket semantics. The plan adds **`SalesCrmFile`** (table `sales_crm_files`, from source `FileMetadata`). Its fields are `id`, `legacyId`, `storageKind` (CLOUDINARY_AUTHENTICATED \| EXTERNAL_LINK \| NONE), `storageKey` (unique; Apex Uploads reference such as `cloudinary:authenticated:raw:...`, or the legacy key), `url` (external link, nullable), `fileName`, `mimeType`, `sizeBytes` BigInt CHECK ≥ 0, `checksumSha256` (nullable), `uploadedById` (FK, nullable with `legacyUploadedById`), `createdAt` and `migrationBatchId`.

These tables reference it: `SalesCrmRequirementDocument.fileId`, `SalesCrmTrainerDocument.fileId`, `SalesCrmImportBatch.fileId` (stores the uploaded import file, which the source never did) with no voice-note reference (a voice-note table is reserved only until TQ-14 is approved; see §9). Storage goes through `UploadsService` (`backend/src/modules/platform/uploads/uploads.service.ts`), which already writes authenticated Cloudinary assets. The plan adds a `storeCrmFile(folder, file)` method next to `storeTicketFile` (EXTEND_EXISTING_APEX). Deletion: document rows `Restrict` the file; files are never hard-deleted while referenced.

## 8. Notification and audit relationships

| Concern | Design |
| --- | --- |
| CRM notifications | New `SalesCrmNotification` (source `Notification` shape: target user, actor, event type, entity refs `leadId/requirementId/followupId`, `actionUrl`, `metadata`, `readAt`, unique (`sourceEventId`, `targetUserId`), `legacyId`). Historical rows are imported here with `readAt` preserved. Apex `Notification` has push delivery fields (`pushAttemptedAt`, `pushDeliveredAt`), so writing history there risks a resend. For **new** events only, the CRM notification service also creates an Apex `Notification` (type INFO, `entityType = 'sales_crm'`, `dedupeKey = sourceEventId`) so the Apex bell and push keep working. |
| CRM audit (new events) | Apex `ActivityLog` (`userId` required, `entityType`, `entityId`, `details` Json) for actor-known events; `details` holds before/after. Stage-change idempotency keys live in a dedicated `SalesCrmIdempotencyKey` table (key unique, scope, response hash, createdAt) instead of a unique column on `ActivityLog`, which is shared by the rest of Apex. |
| Access audit | Phase 0 `SalesCrmAccessAudit` (unchanged). |
| Legacy audit | `SalesCrmLegacyAuditLog` (§5). |
| Real-time | No table; Socket.IO room `user:{id}` (`backend/src/modules/platform/gateway/events.gateway.ts:88`). |

## 9. Unresolved model (not to be created yet)

`VoiceNoteAttachment` is local-only in the source (TQ-14). The reserved design is `SalesCrmVoiceNote` → `SalesCrmFile`, with optional unique links to LeadActivity, SalesCrmRequirementActivity or SalesCrmRequirementNote, plus `durationSeconds Decimal(10,3)`, `format` and `status` (READY \| DELETED). It is **reserved only**: not created, not implemented and not migrated until TQ-14 is approved. No migration step, endpoint, UI or test is planned for it before then.
