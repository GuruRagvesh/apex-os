# 03 — Database Model Mapping (source Prisma → Apex Prisma)

Source schema: `Pre_Sales_CRM/backend/prisma/schema.prisma` (working tree, 1,370 lines). Target schema: `apex-os/backend/prisma/schema.prisma` (117 models).

## 1. Counts

| Item | Count |
| --- | --- |
| Source models (working tree) | 53 (52 committed + `VoiceNoteAttachment` local-only) |
| Source enums (working tree) | 14 (12 committed + `VoiceNoteContext`, `VoiceNoteStatus` local-only) |
| Source migrations | 22 directories in the working tree (21 committed at HEAD + 1 local-only voice-note migration) |
| Production `_prisma_migrations` rows on 2026-09-11 | 11 (names exported in `tables-csv/public._prisma_migrations.csv`: the first 11 committed migrations) |
| EXTEND an existing Apex model | 6 (Lead, LeadActivity, Followup→FollowUp, Requirement, Deal, Notification) |
| MAP onto existing Apex identity/platform data (no copy, or converted into Phase 0 access rows) | 10 (Department, Team, Function, User, UserFunction, Role, Permission, UserPermissionOverride, FileMetadata→Attachment, CompanyProfile) |
| ADD a new Apex model | 30 |
| NOT_MIGRATED by decision or design | 3 (Session, PasswordResetToken, RolePermission — compared only) |
| ARCHIVE only (read-only copy, never replayed) | 3 (TrainerInvitation, BackupHistory, DomainEvent) |
| DEFER (source feature unfinished) | 1 (VoiceNoteAttachment) |

## 2. Source enums

| Enum | Values | Apex equivalent | Conflict |
| --- | --- | --- | --- |
| `SystemRoleCode` | SUPER_ADMIN, ADMIN, MANAGER, TL, EMPLOYEE | Apex `Role.name` (SUPER_ADMIN, ADMIN, MANAGER, TEAM_LEAD, EMPLOYEE, INTERN) | `TL` → `TEAM_LEAD`; Apex `INTERN` has no source value |
| `UserStatus` | INVITED, ACTIVE, INACTIVE, LOCKED | Apex user lifecycle (active / archived / exited / blocked) | not migrated; used only to decide historical identity |
| `FunctionCode` | SYSTEM_ADMIN, LEADERSHIP, PRE_SALES, SOURCING, SALES, CLIENT_MEETING, DEAL_CLOSING, FOLLOW_UP, DELIVERY_OPERATION | `SalesCrmFunction` (same set, `SYSTEM_ADMINISTRATION`) | `SYSTEM_ADMIN` → `SYSTEM_ADMINISTRATION` |
| `PermissionEffect` | ALLOW, DENY | `SalesCrmOverrideEffect` ALLOW, DENY | none |
| `LeadAccessType` | FORMER_OWNER | none | add |
| `OwnershipTransferStatus` | PENDING, APPROVED, REJECTED, CANCELLED | none (`SalesCrmAccessRequestStatus` has the same values but different meaning) | do not reuse access-request enum; CANCELLED is never set by code |
| `OwnershipApprovalDecision` | PENDING, APPROVED, REJECTED | none | add |
| `DomainEventStatus` | PENDING, PROCESSED, FAILED | none | archive only |
| `RequirementOrigin` | LEGACY, SOURCING, SOURCING_TRANSFER, DIRECT_PIPELINE, LEAD | none | add |
| `RequirementTrainerStatus` | SELECTED, REVIEWING, APPROVED, REJECTED, WAITING | none | add |
| `TrainerAvailability` | AVAILABLE, ASSIGNED_BUSY, ON_LEAVE | none | add |
| `DocumentStatus` | PENDING, UPLOADED, VERIFIED, REJECTED | none | add |
| `VoiceNoteContext` (local) | LEAD_ACTIVITY, REQUIREMENT_ACTIVITY, REQUIREMENT_NOTE | none | defer |
| `VoiceNoteStatus` (local) | READY, DELETED | none | defer |

String vocabularies enforced by database CHECK constraints (these behave like enums and must be preserved in Apex as validated strings or CHECKs):

| Column | Allowed values | Source |
| --- | --- | --- |
| `leads.stage` | Created, Cold, Level 0, Level 0(A), Level 1, Level 1(A), Level 2, Level 3, Level 3(A), Level 4, Level 4(A), Level 4(B), Level 5, Level 6, Closed, Invalid, Hold (17) | `migrations/20260919131447_update_leads_stage_check` |
| `leads.priority` | High, Medium, Low | `20260714090000_phase_4_5_pipeline_constraints` |
| `leads.entry_type` | STANDARD, LINKEDIN | `20260715140000_linkedin_lead_optional_phone` |
| `lead_phones.type` | PRIMARY, ALTERNATE | `20260714090000` |
| `followups.status` | Pending, Completed | `20260714090000` |
| `requirements.status` | Requirement Received, New Requirement, In Discussion, Fulfillment, Proposal, Deal, Pending, Under Review, Approved, Scheduled, In Progress, Completed, On Hold, Cancelled (14) | `20260919063133_phase2_sourcing_updates` |
| `deals.stage` | Proposal Sent, Negotiation, Confirmed, Payment Pending, Won, Lost, Closed, Cancelled | `20260714090000` |
| `deals.payment_status` | Pending, Partial, Paid | `20260714090000` |
| `deals.status` | Active, Closed | `20260714090000` |
| `import_batches.status` | Completed, Partial, Failed | `20260714152500_phase_6_7_database_settings` |
| `trainer_feedback.rating` | 1–5 | `20260824190000_training_sourcing_pipeline_foundation` |

Apex today stores `Lead.leadStage`, `Requirement.status`, `Deal.stage` as unchecked strings with comment "validated against an allow-list at the service layer once Phase 2.2 wires this up" (`schema.prisma:1878-1880`). Phase 2 must add the allow-lists.

## 3. Naming and semantic conflicts with existing Apex models

| Source | Apex today | Conflict | Phase 2 input |
| --- | --- | --- | --- |
| `Lead.stage`, `source`, `leadScore`, `lastActivityAt` | `leadStage`, `leadSource`, `score`, `lastActivityDate` | field names differ | keep Apex names, map in migration; or rename — decide once |
| `Lead.phone` optional (LinkedIn leads) | `phone String` required | **nullability conflict** | make Apex `phone` optional |
| `Lead.designation`, `location` required | optional in Apex | Apex is looser (fine) | none |
| `Lead.email` citext | `String` | case-sensitivity | use citext or lower-case unique index for duplicate checks |
| `Lead.deletedAt` (soft delete) | none; `prisma.lead.delete` hard delete (`leads.service.ts:354`) | **semantic conflict** | add `deletedAt`; change delete to soft |
| `Lead.departmentId` | Apex `departmentId` = owner's Apex department (set on reassign, `leads.service.ts:156`) | Apex adds a denormalised scope column the source does not have | keep; populate from mapped owner at migration |
| `Lead.department` (prospect's department, free text) | same name, same meaning | none (comment `schema.prisma:1883-1886`) | none |
| `Followup.dueAt` timestamptz + `nextAction` | `followupDate` string "YYYY-MM-DD" + `followupTime` string | **type conflict** | replace with `dueAt DateTime` |
| `Requirement.leadId` optional | required, `onDelete: Cascade` | **nullability + delete conflict** | optional, `SetNull` |
| `Requirement.status` default none (creation sets "Requirement Received") | default "New Requirement" | default conflict | default "Requirement Received" |
| `Deal.value Decimal(15,2)` | `Float` | precision | use `Decimal(15,2)` for CRM money (Apex has no Decimal today, `schema.prisma:1981-1984`) |
| `Deal.paymentStatus` required | optional | nullability | required with default "Pending" |
| `Deal.leadId` cascade | cascade | same | none |
| UUID primary keys | `cuid()` | id format | keep `cuid()` for new rows; store source UUID in `legacyId` (unique) |
| Table names (`leads`, `deals`, ...) | `sales_*` prefix | none (Apex prefix avoids collisions) | use `sales_crm_*` / `sales_*` for every new table |
| `Notification` (source, per-user, CRM entity refs) | Apex `Notification` (`schema.prisma:613`) | different columns | extend Apex notification with CRM type and entity refs, or add `SalesCrmNotification` — TQ-19 |
| `AuditLog` | Apex `ActivityLog` | different shape | keep legacy rows in an archive table |

## 4. Migration-wide rules

1. Every migrated row carries `legacyId` (the source UUID, unique per table) and `migrationBatchId` (FK to a new `SalesCrmMigrationBatch` row recording source snapshot, start/end, counts, operator). Required for reconciliation and re-runs from a clean staging state (decision 33).
2. Every source FK to `users.id` goes through `SalesCrmLegacyUserMap`; unresolved users become `SalesCrmMigrationException` rows and the record keeps the legacy owner id and name as evidence (decisions 5, 19). No owner is reassigned automatically.
3. Soft-deleted leads (`deletedAt` set) migrate as soft-deleted.
4. Duplicate candidates (same normalized phone/email/company) are written to an exception/duplicate table and never merged (decision 20).
5. Order: identity maps → configuration → master data → leads → lead children → ownership → requirements → requirement children → deals → files → imports/exports history → audit/notifications archive.

## 5. Model-by-model mapping

Rows column: production row count in the 2026-09-11 Render export (`table-row-counts.csv`); `n/a` means the table is absent from that snapshot's 38 tables (`column-inventory.csv`). The 2026-09-11 backup (`backups/render-data-export-20260911-173937`) has 11 rows in `public._prisma_migrations` (`table-row-counts.csv`), and its `tables-csv/public._prisma_migrations.csv` export does list their names: the first 11 committed source migrations, `20260714064732_phase_1_organization_auth_foundation` through `20260820120000_analytics_event_attribution`, all finished and none rolled back. The source repository holds 21 committed migration directories at HEAD plus 1 local-only, uncommitted one (`20260924185100_add_voice_note_attachments`), 22 in the working tree. So, as of 2026-09-11, 10 committed migrations (`20260824190000_training_sourcing_pipeline_foundation` through `20260922180000_phase11_schema_corrections`) were not applied in production, and the local-only voice-note migration was never committable to production. Whether production has applied any of those 10 since 2026-09-11 is unknown. `column-inventory.csv` confirms the schema state on that date (38 tables; `requirements` has 11 columns).

### Identity and organization (12)

| Source model | Purpose | Keys, uniques, indexes, checks | Relationships (delete behaviour) | Owner / user fields | Historical fields | Apex equivalent | Decision | Proposed target | Legacy ID + batch | Order | Rows (2026-09-11 prod) | Target status | Risk |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `Department` | Org unit (seeded PLATFORM, LEADERSHIP, SALES_DELIVERY 'Sales Delivery', CORPORATE_TRAINING) | uuid PK; code unique | teams, users, ownershipApprovals; Team.department Restrict | - | status string | Department | MAP (reuse Apex) | Apex Department via mapping table SalesCrmLegacyDepartmentMap | legacyId (source uuid) + migrationBatchId required | 1 | 4 | LIVE | Name mismatch; PLATFORM/LEADERSHIP may have no Apex twin |
| `Team` | Team inside department with manager and team lead | uuid PK; (departmentId,name) unique | department Restrict; manager/teamLead SetNull | managerUserId, teamLeadUserId | status | Team, TeamMember | MAP (reuse Apex) | Apex Team via SalesCrmLegacyTeamMap | legacyId (source uuid) + migrationBatchId required | 2 | 0 | LIVE | 0 rows in Sep-11 snapshot; TL scope depends on teams |
| `Function` | CRM function catalogue (9 codes) | uuid PK; code enum unique | userFunctions Restrict | - | - | enum SalesCrmFunction | MAP | SalesCrmFunction enum (SYSTEM_ADMIN -> SYSTEM_ADMINISTRATION, DELIVERY_OPERATION kept, label 'Delivery Operations') | legacyId (source uuid) + migrationBatchId required | 1 | 9 | LIVE | Code name differs for SYSTEM_ADMIN |
| `User` | CRM login identity, role, department, team, reports-to, timezone, lockout | uuid PK; email citext unique; employeeCode unique | role Restrict; department Restrict; team SetNull; reportsTo SetNull; ~60 back-relations | - | status, deactivatedAt, lastLoginAt | User | MAP (Apex identity canonical) | Apex User via SalesCrmLegacyUserMap (legacyUserId, legacyEmail, apexUserId, matchMethod, status) | legacyId (source uuid) + migrationBatchId required | 3 | 11 | LIVE | Owner mapping; snehal.p@technoedgels.com legacy variants |
| `UserFunction` | User to function assignment (many) | uuid PK; (userId,functionId) unique | user Cascade; function Restrict | userId | createdAt | SalesCrmAccessFunction | MAP into Phase 0 access | SalesCrmAccessProfile + SalesCrmAccessFunction (explicit grant) for mapped users | legacyId (source uuid) + migrationBatchId required | 4 | 21 | PARTIAL | Department default could silently widen/narrow |
| `Role` | System role (SUPER_ADMIN, ADMIN, MANAGER, TL, EMPLOYEE) with rank | uuid PK; code enum unique | users Restrict; rolePermissions Cascade | - | - | Role | MAP | Apex Role (TL -> TEAM_LEAD; INTERN has no source equivalent) | legacyId (source uuid) + migrationBatchId required | 1 | 5 | LIVE | A CRM MANAGER may be an Apex EMPLOYEE (scope change) |
| `Permission` | Permission key catalogue (33 keys) | uuid PK; key unique | rolePermissions, userOverrides Cascade | - | - | SALES_CRM_ACTIONS constant | MAP (vocabulary) | permission key -> CRM action table (04 §4) | legacyId (source uuid) + migrationBatchId required | 1 | 33 | PARTIAL | Some keys have no action yet (owner.approve, sensitive.edit, database.*, audit.view.*) |
| `RolePermission` | Role to permission matrix (editable via /rbac) | uuid PK; (roleId,permissionId) unique | Cascade both | - | effect ALLOW/DENY | FUNCTION_ACTIONS + role rules | NOT_MIGRATED (compare only) | none; production matrix compared against seed to detect edits | legacyId (source uuid) + migrationBatchId required | 1 | 99 | NOT_APPLICABLE | Production may differ from seed |
| `UserPermissionOverride` | Per-user ALLOW/DENY with expiry | uuid PK; (userId,permissionId) unique | Cascade | userId | expiresAt, reason | SalesCrmActionOverride | MAP | SalesCrmActionOverride (startsAt/endsAt) where permission maps to an action | legacyId (source uuid) + migrationBatchId required | 4 | 0 | PARTIAL | 0 rows in snapshot |
| `Session` | Refresh-token sessions | uuid PK | user Cascade | userId | revokedAt | Apex sessions | NOT_MIGRATED (approved) | none | not migrated | - | 62 | NOT_APPLICABLE | none |
| `PasswordResetToken` | Password reset tokens | uuid PK | user Cascade | userId | usedAt | Apex invitations/reset | NOT_MIGRATED (approved) | none | not migrated | - | 0 | NOT_APPLICABLE | none |
| `AuditLog` | Business audit + idempotency keys (deduplicationKey) + duplicate-attempt counting | uuid PK; deduplicationKey unique; idx (userId,createdAt),(collection,entityId) | user SetNull | userId | before/after JSON | ActivityLog (generic) | ADD (legacy archive table) | SalesCrmLegacyAuditLog (read-only import) + new CRM audit via ActivityLog | legacyId (source uuid) + migrationBatchId required | 9 | 513 | MISSING | duplicateAttempts metric reads AuditLog |

### Leads (10)

| Source model | Purpose | Keys, uniques, indexes, checks | Relationships (delete behaviour) | Owner / user fields | Historical fields | Apex equivalent | Decision | Proposed target | Legacy ID + batch | Order | Rows (2026-09-11 prod) | Target status | Risk |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `Lead` | Company/POC prospect with stage, owner, scoring, custom fields, soft delete | uuid PK; idx owner, creator, stage, source, priority, company, deletedAt; CHECK stage (17), priority, score 0-100, age 0-150, entry_type | owner Restrict; createdBy Restrict; client SetNull | ownerId, createdById | deletedAt, lastActivityAt, nextFollowUpAt | Lead (sales_leads) | EXTEND | Lead + createdById, companyId, entryType, technologies, groupOwner, gender, customerSegment, partnerName, qualificationResult, branch, incomeRange, nextFollowUpAt, deletedAt, legacyId, migrationBatchId | legacyId (source uuid) + migrationBatchId required | 5 | 1224 | PARTIAL | Apex phone required but source optional (LinkedIn); field name differences (stage/leadStage, source/leadSource, leadScore/score) |
| `LeadPhone` | Normalized phone index for duplicate detection | uuid PK; normalizedPhone unique; (leadId,type) unique; type CHECK PRIMARY/ALTERNATE | lead Cascade | - | - | none | ADD | SalesCrmLeadPhone | legacyId (source uuid) + migrationBatchId required | 6 | 1224 | MISSING | Unique constraint rejects merged duplicates |
| `LeadActivity` | Timeline: calls, emails, meetings, stage changes, system entries; sensitive flag | uuid PK; idx (leadId,occurredAt),(createdById,occurredAt),(actorDept),(actorTeam) | lead Cascade; createdBy Restrict; voiceNote | createdById, actorDepartmentId, actorTeamId | occurredAt | LeadActivity | EXTEND | LeadActivity + stage, message, stageDetails, actorDepartmentId, actorTeamId, containsSensitiveData, legacyId | legacyId (source uuid) + migrationBatchId required | 7 | 1554 | PARTIAL | Analytics connected-call metric reads stageDetails.callOutcome |
| `Followup` | Scheduled lead follow-up with due timestamp and completion | uuid PK; creationRequestId unique; CHECK status Pending/Completed | lead Cascade; createdBy Restrict | createdById, assignedDepartmentId, assignedTeamId | completedAt | FollowUp (date string) | EXTEND (rewrite date fields) | FollowUp + dueAt timestamptz, nextAction, completedAt, creationRequestId, assigned dept/team, legacyId | legacyId (source uuid) + migrationBatchId required | 7 | 6 | CONFLICTING | Timezone drift if date-only kept |
| `LeadNote` | Free-text note on lead | uuid PK; idx (leadId,createdAt) | lead Cascade; createdBy Restrict | createdById | - | none | ADD | SalesCrmLeadNote | legacyId (source uuid) + migrationBatchId required | 7 | 964 | MISSING | No UI caller for POST notes in source (notes created via other flows) |
| `LeadAccessGrant` | Former-owner access (sensitive field visibility) | uuid PK; (leadId,userId,accessType) unique | lead Cascade; user Cascade; grantedBy Restrict | userId, grantedById | revokedAt | none | ADD | SalesCrmLeadAccessGrant (feeds OWN scope sharing) | legacyId (source uuid) + migrationBatchId required | 8 | 217 | MISSING | OWN scope comment says shared records not yet joined |
| `OwnershipTransferRequest` | Owner-initiated transfer request | uuid PK; idx (leadId,status) | lead Cascade; users Restrict | requestedById, fromOwnerId, toOwnerId | status, completedAt | none (review-queue exists) | ADD | SalesCrmOwnershipTransferRequest (+ review-queue item) | legacyId (source uuid) + migrationBatchId required | 8 | 0 | MISSING | CANCELLED status never set by code |
| `OwnershipTransferApproval` | Per-department manager approval | uuid PK; (requestId,departmentId) unique | request Cascade; approver Restrict; department Restrict | approverId | decision, decidedAt | none | ADD | SalesCrmOwnershipTransferApproval | legacyId (source uuid) + migrationBatchId required | 8 | 0 | MISSING | Approver chosen by findFirst |
| `LeadOwnershipHistory` | Owner change history | uuid PK; transferRequestId unique | lead Cascade; users Restrict | previousOwnerId, newOwnerId, changedById | changedAt, reason | none | ADD | SalesCrmLeadOwnershipHistory | legacyId (source uuid) + migrationBatchId required | 8 | 217 | MISSING | Inactive previous owners must stay resolvable |
| `LeadColumnPreference` | Per-user lead list columns | uuid PK; userId unique | user Cascade | userId | - | none | ADD | SalesCrmLeadColumnPreference | legacyId (source uuid) + migrationBatchId required | 9 | 0 | MISSING | low |

### Requirements and sourcing (7)

| Source model | Purpose | Keys, uniques, indexes, checks | Relationships (delete behaviour) | Owner / user fields | Historical fields | Apex equivalent | Decision | Proposed target | Legacy ID + batch | Order | Rows (2026-09-11 prod) | Target status | Risk |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `Requirement` | Training requirement from lead/client/direct pipeline with budgets, schedule, sourcing state, transfer | uuid PK; code, creationRequestId, transferIdempotencyKey unique; CHECK status (14 values), batch>0, dates order | lead/client/poc SetNull; 5 user relations SetNull | ownerId, createdById, sourcingLeadId, transferredById | transferredAt, sourcingConfirmedAt | Requirement (leadId required) | EXTEND | Requirement + ~30 fields; leadId nullable; origin enum; legacyId | legacyId (source uuid) + migrationBatchId required | 10 | 2 | PARTIAL | Apex leadId required but DIRECT_PIPELINE has no lead |
| `RequirementTrainer` | Trainer shortlisted/approved for requirement with rates | uuid PK; (requirementId,trainerId) unique | requirement Cascade; trainer Restrict; reviewer SetNull | reviewedById | status, reviewedAt | none | ADD | SalesCrmRequirementTrainer | legacyId (source uuid) + migrationBatchId required | 11 | n/a | MISSING | table absent in Sep-11 snapshot |
| `RequirementActivity` | Requirement timeline | uuid PK | requirement Cascade; createdBy Restrict | createdById | occurredAt | none | ADD | SalesCrmRequirementActivity | legacyId (source uuid) + migrationBatchId required | 11 | n/a | MISSING | absent in snapshot |
| `RequirementNote` | Requirement notes (pinned, visibility) | uuid PK | requirement Cascade | createdById | - | none | ADD | SalesCrmRequirementNote | legacyId (source uuid) + migrationBatchId required | 11 | n/a | MISSING | visibility semantics (OWNER default) need verification |
| `RequirementTrainerMatch` | Top-10 computed trainer matches | uuid PK; (requirementId,trainerId) unique | Cascade | - | createdAt | none | ADD (derived) | SalesCrmRequirementTrainerMatch | legacyId (source uuid) + migrationBatchId required | 12 | n/a | MISSING | derived data |
| `TrainerInvitation` | Deprecated trainer rate-invitation tokens | uuid PK; tokenHash unique | Cascade | - | status | none | ARCHIVE ONLY (deprecated Phase 2) | SalesCrmLegacyArchive (JSON) if rows exist | legacyId (source uuid) + migrationBatchId required | 12 | n/a | NOT_APPLICABLE | token hashes must not be usable |
| `RequirementOwnershipHistory` | Requirement owner changes | uuid PK | requirement Cascade; users Restrict/SetNull | previous/new/changedBy | changedAt | none | ADD | SalesCrmRequirementOwnershipHistory | legacyId (source uuid) + migrationBatchId required | 11 | n/a | MISSING | absent in snapshot |

### Commercial (1)

| Source model | Purpose | Keys, uniques, indexes, checks | Relationships (delete behaviour) | Owner / user fields | Historical fields | Apex equivalent | Decision | Proposed target | Legacy ID + batch | Order | Rows (2026-09-11 prod) | Target status | Risk |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `Deal` | Deal per lead/requirement; stage, value, payment, won/lost attribution | uuid PK; CHECK stage (8), payment (3), status (2), value>=0 | lead Cascade; requirement SetNull; wonBy SetNull | wonById, wonByDepartmentId, wonByTeamId | wonAt, lostAt | Deal (Float value) | EXTEND | Deal + status, wonAt, wonById, wonByDepartmentId, wonByTeamId, lostAt, Decimal value, legacyId | legacyId (source uuid) + migrationBatchId required | 13 | 0 | PARTIAL | Float vs Decimal rounding |

### Master data (12)

| Source model | Purpose | Keys, uniques, indexes, checks | Relationships (delete behaviour) | Owner / user fields | Historical fields | Apex equivalent | Decision | Proposed target | Legacy ID + batch | Order | Rows (2026-09-11 prod) | Target status | Risk |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `ClientMaster` | Client company directory | uuid PK; normalizedCompanyName, gst, clientCode unique | owner SetNull; contacts/leads/requirements | ownerId | archivedAt | none | ADD | SalesCrmClient | legacyId (source uuid) + migrationBatchId required | 4 | 604 | MISSING | normalization rule must match |
| `ContactMaster` | Client contact / POC | uuid PK; email, normalizedPhone unique | client SetNull | - | archivedAt | none | ADD | SalesCrmContact | legacyId (source uuid) + migrationBatchId required | 5 | 0 | MISSING | global unique email |
| `TrainerMaster` | Trainer profile, skills, rates, availability | uuid PK; email unique; normalizedPhone, trainerCode unique; CHECK non-negative | owner SetNull | ownerId | archivedAt | none | ADD | SalesCrmTrainer | legacyId (source uuid) + migrationBatchId required | 4 | 0 | MISSING | email required + unique |
| `ClientTrainer` | Trainer empanelled with client | uuid PK; (clientId,trainerId) unique | client Cascade; trainer Restrict | - | empanelledAt | none | ADD | SalesCrmClientTrainer | legacyId (source uuid) + migrationBatchId required | 6 | n/a | MISSING | absent in snapshot |
| `ClientActivity` | Client timeline | uuid PK | client Cascade | createdById | occurredAt | none | ADD | SalesCrmClientActivity | legacyId (source uuid) + migrationBatchId required | 6 | n/a | MISSING | absent in snapshot |
| `ClientFollowup` | Client follow-up | uuid PK | client Cascade | createdById | completedAt | none | ADD | SalesCrmClientFollowup | legacyId (source uuid) + migrationBatchId required | 6 | n/a | MISSING | absent in snapshot |
| `ClientNote` | Client note | uuid PK | client Cascade | createdById | - | none | ADD | SalesCrmClientNote | legacyId (source uuid) + migrationBatchId required | 6 | n/a | MISSING | absent in snapshot |
| `TrainerActivity` | Trainer timeline | uuid PK | trainer Cascade | createdById | occurredAt | none | ADD | SalesCrmTrainerActivity | legacyId (source uuid) + migrationBatchId required | 6 | n/a | MISSING | absent in snapshot |
| `TrainerFeedback` | 1-5 rating per trainer/requirement (drives match rating) | uuid PK; CHECK rating 1-5 | trainer Cascade; requirement SetNull | createdById | - | none | ADD | SalesCrmTrainerFeedback | legacyId (source uuid) + migrationBatchId required | 12 | n/a | MISSING | no UI caller |
| `VendorMaster` | Vendor directory | uuid PK; normalizedCompanyName, email, normalizedPhone, gst unique | owner SetNull | ownerId | archivedAt | none | ADD | SalesCrmVendor | legacyId (source uuid) + migrationBatchId required | 4 | 0 | MISSING | low |
| `ServiceLineMaster` | Service line catalogue | uuid PK; name citext unique | owner SetNull | ownerId | archivedAt | none | ADD | SalesCrmServiceLine | legacyId (source uuid) + migrationBatchId required | 4 | 0 | MISSING | low |
| `LeadMasterRecord` | Company + service-interest master list | uuid PK; (normalizedCompanyName,serviceInterest) unique | owner SetNull | ownerId | archivedAt | none | ADD | SalesCrmLeadMasterRecord | legacyId (source uuid) + migrationBatchId required | 4 | 0 | MISSING | convertedRequirementId is a varchar, not FK |

### Files and operations (11)

| Source model | Purpose | Keys, uniques, indexes, checks | Relationships (delete behaviour) | Owner / user fields | Historical fields | Apex equivalent | Decision | Proposed target | Legacy ID + batch | Order | Rows (2026-09-11 prod) | Target status | Risk |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `RequirementDocument` | Versioned requirement document (category, status) | uuid PK; (requirementId,category,version) unique | requirement Cascade; file Restrict | - | version, verifiedAt | Attachment | ADD (link) + reuse Attachment | SalesCrmRequirementDocument -> Attachment | legacyId (source uuid) + migrationBatchId required | 14 | n/a | MISSING | links may point to inaccessible storage |
| `TrainerDocument` | Versioned trainer document | uuid PK; (trainerId,category,version) unique | trainer Cascade; file Restrict | - | version | Attachment | ADD (link) | SalesCrmTrainerDocument -> Attachment | legacyId (source uuid) + migrationBatchId required | 14 | n/a | MISSING | same |
| `FileMetadata` | File record (storageKey, url, size, mime) | uuid PK; storageKey unique; CHECK size>=0 | uploadedBy Restrict | uploadedById | - | Attachment | MAP to Attachment | Attachment (+ legacyStorageKey) | legacyId (source uuid) + migrationBatchId required | 14 | 0 | PARTIAL | no binary upload exists in source |
| `VoiceNoteAttachment` | Cloudinary voice note on lead activity / requirement activity / note (LOCAL-ONLY source work) | uuid PK; fileId, cloudinaryAssetId, creationRequestId unique | file Restrict; activities/note Cascade | createdById | deletedAt, status | Attachment | DEFER until source ships | Attachment purpose voice-note | legacyId (source uuid) + migrationBatchId required | 14 | n/a | MISSING | module not wired in AppModule |
| `ImportBatch` | Import result per file | uuid PK; fileId unique; CHECK counts, status Completed/Partial/Failed | file SetNull; importedBy Restrict | importedById | errors JSON | AttendanceImportBatch (pattern only) | ADD | SalesCrmImportBatch (+ rows) | legacyId (source uuid) + migrationBatchId required | 15 | 0 | MISSING | most source imports write no batch |
| `DataExportLog` | Export history | uuid PK; CHECK rowCount>=0 | createdBy Restrict | createdById | - | none | ADD | SalesCrmExportLog | legacyId (source uuid) + migrationBatchId required | 15 | 0 | MISSING | low |
| `CrmConfiguration` | Versioned CRM config JSON (stages, sources, etc.) | uuid PK; key unique; CHECK version>=1 | updatedBy Restrict | updatedById | version | none | ADD | SalesCrmConfiguration | legacyId (source uuid) + migrationBatchId required | 2 | 0 | LOCAL_STORAGE | 0 rows: defaults in code |
| `CompanyProfile` | Company name/address/timezone/currency | uuid PK; key unique | updatedBy Restrict | updatedById | - | Apex settings | MAP or ADD | Apex company settings or SalesCrmCompanyProfile | legacyId (source uuid) + migrationBatchId required | 2 | 0 | LOCAL_STORAGE | low |
| `BackupHistory` | Backup action log | uuid PK | createdBy Restrict | createdById | - | backup-vault | ARCHIVE ONLY | none (Apex backup-vault) | legacyId (source uuid) + migrationBatchId required | 16 | 0 | NOT_APPLICABLE | none |
| `DomainEvent` | Outbox for SSE refresh | uuid PK; idx (status,occurredAt) | none | actorId | attempts, lastError | events module | ARCHIVE ONLY | SalesCrmLegacyArchive | legacyId (source uuid) + migrationBatchId required | 16 | 417 | NOT_APPLICABLE | replay would re-trigger refresh only (no sends) but must still be blocked |
| `Notification` | In-app notification per target user | uuid PK; (sourceEventId,targetUserId) unique | actor SetNull; targetUser Cascade | targetUserId, actorId | readAt | Notification | EXTEND or ADD | Apex Notification with CRM type + entity refs, or SalesCrmNotification | legacyId (source uuid) + migrationBatchId required | 16 | n/a | MISSING | table absent in Sep-11 snapshot |

## 6. Migration order (dependency-safe)

| Step | Models | Why this position |
| --- | --- | --- |
| 1 | Role, Function, Permission, Department (maps only) | Every later FK needs them resolved |
| 2 | Team (map), CrmConfiguration, CompanyProfile | Config drives allowed stage/source values used by validation |
| 3 | User (map) | All owner/creator FKs |
| 4 | UserFunction, UserPermissionOverride (→ Phase 0 access rows); ClientMaster, TrainerMaster, VendorMaster, ServiceLineMaster, LeadMasterRecord | Masters have only user FKs |
| 5 | ContactMaster, Lead | Lead → ClientMaster (`companyId`), Contact → Client |
| 6 | LeadPhone, ClientTrainer, ClientActivity, ClientFollowup, ClientNote, TrainerActivity | Children of step 4–5 |
| 7 | LeadActivity, Followup, LeadNote | Children of Lead |
| 8 | LeadAccessGrant, OwnershipTransferRequest, OwnershipTransferApproval, LeadOwnershipHistory | Need Lead + users + departments |
| 9 | LeadColumnPreference, AuditLog (legacy archive) | Independent |
| 10 | Requirement | Needs Lead, Client, Contact, users |
| 11 | RequirementTrainer, RequirementActivity, RequirementNote, RequirementOwnershipHistory | Children of Requirement |
| 12 | RequirementTrainerMatch (recompute + compare), TrainerFeedback, TrainerInvitation (archive) | Need Requirement + Trainer |
| 13 | Deal | Needs Lead, Requirement |
| 14 | FileMetadata → Attachment, RequirementDocument, TrainerDocument, VoiceNoteAttachment (if present) | Need parents and the file-verification step |
| 15 | ImportBatch, DataExportLog | History only |
| 16 | Notification (read state preserved, never delivered), DomainEvent and BackupHistory (archive) | Last; must not trigger delivery |

## 7. Explicit risk flags

| Flag | Where | Detail |
| --- | --- | --- |
| Naming conflicts | Lead, FollowUp, Requirement, Deal | see §3 |
| Enum conflicts | `SystemRoleCode.TL`, `FunctionCode.SYSTEM_ADMIN`, ownership status reusing access-request enum | see §2 |
| Nullable historical data | `Requirement.leadId/clientId/pocId/ownerId/createdById` all nullable; `Lead.phone` nullable; `Team.managerUserId` | target must accept nulls without inventing values |
| Orphan risks | `Requirement` rows with `SetNull` relations; `LeadMasterRecord.convertedRequirementId` is a free string, not a FK | report orphans, never fix silently |
| Duplicate risks | unique `LeadPhone.normalizedPhone`, `ContactMaster.email`, `TrainerMaster.email`, `ClientMaster.normalizedCompanyName/gst`, `VendorMaster.email/gst` | data that violates these in Apex because of different normalization → duplicate flag table |
| Owner-mapping risks | ~60 user relations on `User`; 11 production users; legacy identities that map many-to-one (decision 6, e.g. Snehal P) | one map table used by every step |
| File-path risks | `FileMetadata.storageKey` for imports points to `imports/{collection}/{uuid}-{name}` but bytes were never stored; documents are external URLs (`linked/requirements/...`) | verify reachability; report broken links (decision 29) |
| Schema assumptions needing real data | requirements status values actually present; any `Confirmed`/`Training Confirmed`; deals present; teams present; notification volume; voice-note table present | blocked on a fresh production copy (TQ-01) |
