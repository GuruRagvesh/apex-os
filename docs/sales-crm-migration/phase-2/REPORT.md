# Sales CRM Migration — Phase 2 Planning Report

Date: 2026-11-03. Phase 2 is **plan-only**. These documents are unstaged and uncommitted and await your review.

## Corrections after review (2026-11-03)

| # | Defect | Fix | Where |
| --- | --- | --- | --- |
| 1 | owner/creator FKs mandatory despite unmapped history | Every owner, creator, actor, approver and uploader FK on a migrated table is nullable, with a `legacy<Field>` column and `CHECK (field IS NOT NULL OR legacyField IS NOT NULL)`. The service still requires it for new rows. Only `SalesCrmLeadColumnPreference.userId` and `SalesCrmNotification.targetUserId` stay required (unmapped rows skipped as exceptions) | `01` §0 and every table in §2–3 |
| 2 | lead email described as unique | Lead email gets a plain `lower(email)` index, not unique; duplicates flagged. Unique lower() indexes only where the source column is unique | `01` §0, Lead table |
| 3 | `tags` vs `tagList` | One final field `tags String[] @default([])` via temporary `tags_next`: expand (WP-05) → backfill → switch (WP-09) → contract rename (WP-23). The same pattern for `Deal.value` → `Decimal(15,2)` via `value_next` | `02` §1a–1b, `08` §5, `10` |
| 4 | `…_matchs`, `…_batchs` | Pluralisation fixed: `sales_crm_requirement_trainer_matches`, `sales_crm_import_batches` (also `…_histories`) | `01` |
| 5 | retired endpoints shown with `/api/sales-crm/*` | All 26 now read "NO CRM ENDPOINT — use existing Apex core route: …" (`/api/auth/*`, `/api/users/*`, `/api/departments`, `/api/teams`, `/api/roles`, `/api/health`, Phase 0 `/api/sales-crm/access/*`) | `03` §4 |
| 6 | voice notes both migrating and unresolved | One rule: reserved only; not created, implemented or migrated until TQ-14 is approved | `01` §7/§9, `02`, `07`, `11` |
| 7 | "rolls back locally" | Reversal policy: a hand-written, tested `reverse.sql` per schema package (verified with `prisma migrate diff`), plus a pre-migration `pg_dump -Fc` clean-restore fallback; migration-data reversal by `migrationBatchId` is named separately | `01` §0 and per table, `08` §2/§9, `10` |

## Task A result (Phase 1 local commit)

| Item | Value |
| --- | --- |
| Commit | `faa25a76436050d9f9ad61f8154cfba031e89efe` (local only, branch `feat/sales-crm-access-foundation`) |
| Subject | `docs(sales-crm): complete phase 1 migration audit` |
| Files | the 13 files under `docs/sales-crm-migration/phase-1/` (2,554 insertions); no other path staged |
| Pre-commit checks | 13 files; CSV 512 rows × 39 columns; 0 empty reuse fields; only the 7 classifications; all 9 CSV and 7 map UNRESOLVED rows reference TQ-03/14/21; 0 secret-pattern matches; staged paths 100 % inside the folder |
| Unrelated work | still present: 36 modified + 17 untracked Phase 0 paths; diff unchanged (36 files, +944/−159) |
| Remote | no fetch, pull, push, gh or GitHub contact |

## 1. Files created (Phase 2)

`docs/sales-crm-migration/phase-2/`: `00-PHASE-2-OVERVIEW.md`, `01-TARGET-DATABASE-ARCHITECTURE.md`, `02-MODEL-BY-MODEL-DESIGN.md`, `03-BACKEND-MODULE-AND-API-PLAN.md`, `04-FRONTEND-WORKSPACE-PLAN.md`, `05-RBAC-FUNCTION-ACTION-SCOPE-PLAN.md`, `06-WORKFLOW-IMPLEMENTATION-PLAN.md`, `07-FILES-INTEGRATIONS-JOBS-PLAN.md`, `08-MIGRATION-ENGINE-PLAN.md`, `09-TESTING-AND-ACCEPTANCE-PLAN.md`, `10-IMPLEMENTATION-SEQUENCE.md`, `11-DECISIONS-AND-BLOCKERS.md`, `REPORT.md` (13 files).

## 2. Files modified

None. Phase 1 documents were not changed after commit `faa25a7`.

## 3–8. Confirmations

3. No application code changed.
4. No Prisma file changed (`backend/prisma/schema.prisma` diff is the pre-existing Phase 0 diff only).
5. No migration was created or applied.
6. No database was accessed. Only files were read, including the Sep-11 backup CSVs for migration names.
7. No dependency was added.
8. No remote Git command ran. The only Git writes were the authorised `git add -- docs/sales-crm-migration/phase-1/` and the local commit.

The source CRM is unchanged: `Pre_Sales_CRM` is still at `1e55b9f` with the same 9 local changes.

## 9. Target models to extend (5)

`Lead`, `LeadActivity`, `FollowUp`, `Requirement`, `Deal`. Apex `Notification` is reused unchanged as a bridge for new events. The risky changes go through expand–contract: lead phone becomes optional, tags move from Json to `String[]`, follow-up date strings become `dueAt`, requirement `leadId` becomes optional with SetNull, and deal Float becomes `Decimal(15,2)`.

## 10. Target models to add (42)

- **Product tables (32):** SalesCrmLeadPhone, SalesCrmLeadNote, SalesCrmLeadAccessGrant, SalesCrmOwnershipTransferRequest, SalesCrmOwnershipTransferApproval, SalesCrmLeadOwnershipHistory, SalesCrmLeadColumnPreference, SalesCrmRequirementTrainer, SalesCrmRequirementActivity, SalesCrmRequirementNote, SalesCrmRequirementTrainerMatch, SalesCrmRequirementOwnershipHistory, SalesCrmRequirementDocument, SalesCrmTrainerDocument, SalesCrmClient, SalesCrmContact, SalesCrmTrainer, SalesCrmClientTrainer, SalesCrmClientActivity, SalesCrmClientFollowup, SalesCrmClientNote, SalesCrmTrainerActivity, SalesCrmTrainerFeedback, SalesCrmVendor, SalesCrmServiceLine, SalesCrmLeadMasterRecord, SalesCrmFile, SalesCrmImportBatch, SalesCrmExportLog, SalesCrmConfiguration, SalesCrmCompanyProfile, SalesCrmNotification.
- **Archive, migration-support and idempotency tables (10):** SalesCrmLegacyAuditLog, SalesCrmLegacyArchive, SalesCrmMigrationBatch, SalesCrmLegacyUserMap, SalesCrmLegacyDepartmentMap, SalesCrmLegacyTeamMap, SalesCrmMigrationException, SalesCrmDuplicateCandidate, SalesCrmImportRow, SalesCrmIdempotencyKey.
- **Reserved, not created:** SalesCrmVoiceNote (TQ-14).

## 11. Backend modules planned (19)

access (extend), common, master-data, leads (extend), followups, ownership, requirements, sourcing, clients, trainers, deals, dashboard, analytics, imports, exports, settings, communications, files, migration. All 121 source endpoints are planned in `03` §4: 95 move to CRM modules and 26 retire to Apex core (auth, users, organization, rbac, health, root). There are also 9 new Apex-only endpoint groups (`03` §2).

## 12. Frontend pages planned (10 navigation items)

Dashboard, Leads, Requirements & Sourcing (with detail and fulfilled view), Pipeline (redirect), Clients (with detail), Trainers (with detail), Deals, Database, Analytics and Settings. That needs 5 new routes plus a Pipeline redirect. `04` §3 lists 10 groups of existing mock, placeholder and local-storage Apex files to replace later. None was removed.

## 13. Reuse totals (from the Phase 1 reuse map, 412 items)

REUSE_AS_IS 19 · PORT_WITH_ADAPTERS 193 · EXTEND_EXISTING_APEX 75 · WRAP_LEGACY_LOGIC 2 · REWRITE_REQUIRED 8 · RETIRE_WITH_APPROVAL 108 · UNRESOLVED 7. In total, 287 of 412 items are reused as-is, ported or merged into existing Apex code.

## 14. Rewrite-required totals and reasons (8)

- **Integration send handlers (5 items):** the email, teams, whatsapp and phone Next handlers, plus `integration-auth.ts`. They authorise from an `actor` object in the request body, so porting them would keep an unauthenticated relay. The provider call code is ported instead.
- **Event delivery (3 items):** the orchestration controller, the service and the 1-second poller. They broadcast every event to every user through an in-memory stream that only works on one server instance. They are replaced by per-user gateway rooms; the outbox write helpers are reused.

## 15. Retirement items still awaiting approval

43 reuse-map rows need your approval (`11` §3): unused mock analytics/report screens, mock and browser-only stores, the local backup screen, 10 source ops scripts, the config carry-over list, and archive-only models. Another 53 rows are already retired by approved decisions 2, 3, 7 and 12. The remaining 12 are platform plumbing replaced by Apex equivalents.

## 16. Unresolved items

TQ-03 (duplicate requirement update route), TQ-14 (voice notes), TQ-21 (location tracking): 7 reuse-map rows and 9 CSV rows. None materially changes the core schema.

Two plan choices need your confirmation:

- **Dependency choices:** D-1, the CSV parser (recommend reusing `exceljs`), and D-2, frontend test tooling (Apex has none today; recommend backend-Jest logic tests now, and adding a DOM test runner with approval before WP-12).
- **Design choices C-1 to C-9:** these include the new CRM file table instead of ticket attachments, separate historical notifications, the manager baseline, Admin edit rights and admin-only export.

## 17. Phase 2 sign-off blockers

1. **TQ-01:** a fresh read-only production copy must be inspected (list in `11` §5). It is not obtained in this phase.
2. Your review of this plan and choices C-1 to C-9.
3. Approval of WP-01 (local commit of the Phase 0 access foundation).

## 18. Recommended first implementation work package

**WP-01:** commit the Phase 0 access foundation locally (needs your approval). Then **WP-02:** the CRM action catalogue, manager baseline and scope helpers. WP-02 is constants and services only (no schema change), it is fully unit-testable with the existing 255 tests plus new negative tests, and every later package depends on it.

## 19. Local Git status after planning (before the Phase 2 commit)

Branch `feat/sales-crm-access-foundation` at `faa25a7`. Working tree: the unchanged Phase 0 changes (36 modified + 17 untracked) plus the new untracked `docs/sales-crm-migration/phase-2/`. Nothing is staged.

## 20. Proposed local-only commit boundary for the Phase 2 documents

Approved on 2026-11-03 after the corrections above (local only): `git add -- docs/sales-crm-migration/phase-2/`, check that every staged path starts with `docs/sales-crm-migration/phase-2/`, then `git commit -m "docs(sales-crm): phase 2 target architecture and implementation plan"`. No push.
