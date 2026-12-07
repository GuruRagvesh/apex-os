# 11 — Decisions and Blockers

## 1. Approved business decisions (used as fixed inputs)

The 36 decisions from the Phase 1 brief (summarised in `00` §3), including: Apex is the only identity; no migration of CRM passwords, sessions or reset tokens; no duplicate users, departments, teams or roles; the four CRM scopes; Admin and Super Admin have full access; Sales & Delivery and Corporate Training get department-default access; explicit overrides; historical ownership kept; no automatic reassignment; duplicates flagged, never merged; reuse and extension of Apex Lead/Requirement/Deal; CRM-only workspace navigation; backend-enforced APIs; parity before improvement; notifications preserved and not resent; files and batch history migrated; clean staging rehearsals; read-only cutover; 30-day read-only old CRM; and the production blockers.

## 2. Choices this plan makes that need your confirmation

| ID | Choice | Why | Alternative |
| --- | --- | --- | --- |
| C-1 | CRM files use a new `SalesCrmFile` table (not Apex `Attachment`) | `Attachment.ticketId` is required and cascades from tickets (`schema.prisma:499-535`) | generalise `Attachment` (touches ticket code) |
| C-2 | Historical notifications go to `SalesCrmNotification`; only new events also write Apex `Notification` | Apex `Notification` drives push (`pushAttemptedAt`); writing history there risks a resend (decision 28) | write history to Apex with push suppressed |
| C-3 | New CRM audit → `ActivityLog`; legacy audit → `SalesCrmLegacyAuditLog`; idempotency → `SalesCrmIdempotencyKey` | `ActivityLog.userId` is required and shared by all of Apex | one CRM audit table for everything |
| C-4 | Manager baseline actions for managers with no functions (TQ-22) | reproduces the source manager bypass | require explicit functions for every manager at migration |
| C-5 | Admin may edit any in-scope lead (source allowed only owner or SA) | decision 10 (Admin full access) | keep source rule |
| C-6 | `database.export` and `leads.sensitive.edit` become admin-only | source export was Admin/SA; sensitive edit SA only | keep them grantable |
| C-7 | Ownership approver chosen in stable order (TQ-20) | source `findFirst` is nondeterministic | notify all department managers through the review queue |
| C-8 | Import-batch lifecycle with dry run and stored file | decision 30 needs batch history; source paths write none | keep source behaviour (no batch for lead/browser imports) |
| C-9 | Out-of-scope reads return 404, writes 403 | do not reveal record existence | 403 everywhere |

## 3. Items requiring removal approval

From Phase 1 `11` §5 (RETIRE_WITH_APPROVAL, "needs user approval"). Nothing is removed until approved, and nothing is removed during Phase 2:

- **Unused source mock screens and their Apex copies:** `AnalyticsHome`, `DashboardGrid`, `ReportsView`, `ReportManagement`, `ScheduledReports`, `ScheduleModal`, `ProfileModal`, and the analytics-folder `ExportModal`, `ShareModal`, `Toast`.
- **Mock and browser-only data in Apex:** `mock-data.ts`, `analytics-store.ts`, `database-data.ts`, `report-output.ts`, `settings-store.ts`, `audit-log.ts`, the `integration-store` concept, and `BackupRestore` (replaced by a backup-vault link).
- **Source ops scripts** (not migrated): `import_leads.ts`, `universal_import.ts`, `import-sample-trainers.ts`, `legacy_sourcing_backfill.ts`, `legacy_sourcing_dry_run.ts`, `provision-users.ts`, `bootstrap-superadmin.ts`, `dry_run.ts`, `backfill-budget.js`, `fetch_render.ts`.
- **Source config carry-over list:** only integration env names carry over (voice-note env names are reserved only, TQ-14); JWT and login settings retire.
- **Archive-only source models:** `RolePermission` (compare only), `TrainerInvitation`, `BackupHistory`, `DomainEvent`.

## 4. Dependency choices

### D-1 CSV parsing for imports

| | Option A: add `csv-parse` later (explicit approval) | Option B: reuse `exceljs` (already installed) |
| --- | --- | --- |
| Evidence | source uses `csv-parse/sync` with `columns`, `bom`, `skip_empty_lines`, `trim` (`database.service.ts:324-330`, `lead-import.service.ts:20-30`) | Apex `backend/package.json` has `exceljs ^4.4.0`; installed 4.4.0 depends on `fast-csv`; Apex already reads workbooks with it (`operations/tickets/ticket-import.service.ts:113`, `operations/assets/asset-workbook.service.ts`) |
| Parity | identical parsing behaviour, so row errors match the source exactly | needs an adapter that turns CSV cells into trimmed strings, strips the BOM, lower-cases headers for lead import, skips empty lines, and disables type coercion |
| XLSX | not supported; the source browser import accepted .xlsx/.xls, so a second parser would be needed | CSV and XLSX in one reader, so the browser `xlsx` parsing can move server-side with no new package |
| Footprint | +1 dependency (supply-chain review) | none |
| Risk | low | medium: subtle cell coercion differences, covered by parity tests |

**Recommendation: Option B (exceljs).** It adds no dependency and also covers the XLSX imports the source handled in the browser. The parity tests on row messages (09 §2) protect behaviour. Not implemented; decision needed before WP-15.

### D-2 Frontend test tooling

Apex has no frontend component test runner, browser test framework or HTTP-mock library (only backend `jest` ^30 and `supertest` ^7). Option A: add `@testing-library/react` + `jest-environment-jsdom` (and optionally `@playwright/test`) with approval. Option B: test pure frontend logic from backend Jest, as the existing gating spec does, and run browser checks in the desktop preview with screenshots. **Recommendation: B now, A when DOM-heavy screens (Requirements, Analytics) are ported in WP-12/WP-17**, because about 21 of the 31 source frontend tests render components and need a DOM. Decision needed before WP-12.

## 5. Fresh database copy requirements (Phase 2 sign-off)

A fresh **read-only** production copy, obtained only with a separate explicit approval and never during this prompt, must be inspected for:

- `_prisma_migrations` names, `finished_at`, `rolled_back_at`
- distinct requirement statuses, lead stages, deal stages, payment statuses and statuses, follow-up statuses
- null lead-phone count
- owners that are inactive or unmatched
- duplicate identities (users by lower(email))
- duplicate lead phones
- client duplicates (normalised name, GST)
- file URL hosts
- current `role_permissions` compared with `seed.ts`
- `user_permission_overrides`

Plus: row counts of tables absent from the 2026-09-11 snapshot, requirement-note visibility values in use, and whether any `Confirmed`/`Training Confirmed` requirement exists (TQ-07).

## 6. Phase 2 sign-off blockers

1. **TQ-01:** the fresh copy above has been inspected, and `01`/`02` have been confirmed or adjusted.
2. Your review of this plan, including choices C-1 to C-9.
3. WP-01 (Phase 0 local commit) approved, so the schema WPs start from a clean base.

## 7. Later implementation blockers

| Item | Blocks | Needed |
| --- | --- | --- |
| **TQ-03** duplicate `PATCH /requirements/:id` (`leads/pipeline.controller.ts:13` vs `training-pipeline/requirements.controller.ts:81`) | WP-12 (requirement edit endpoint only) | probe on a staging copy of the source to see which handler answers, then port only that one |
| **TQ-14** voice notes (local-only, not wired in source `AppModule`) | the voice-note model, endpoints and UI (reserved design in `01` §9) | source feature committed and shipped, or an explicit drop decision |
| **TQ-21** location check-in tracker | the location route, tracker and store | confirm usage and consent, or drop |
| D-1 CSV parser | WP-15 | your choice (recommend B) |
| D-2 frontend test tooling | DOM tests in WP-12/WP-17 | your choice (recommend B, then A) |
| Removal approvals (§3) | deleting Apex mock copies | your approval per item |
| Any staging or production action | WP-24 and cutover | a new explicit instruction each time |

None of TQ-03, TQ-14 or TQ-21 materially changes the core schema: TQ-14 affects one reserved table, TQ-21 needs none, and TQ-03 only affects which handler is ported.
