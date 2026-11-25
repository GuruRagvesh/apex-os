# WP-18 Sales CRM Settings, Audit and Templates: implementation plan (planning only)

Status: **approved implementation plan. Nothing is implemented, staged or committed.** Date: 17 November 2026.
Path: `docs/sales-crm-migration/phase-2/WP-18-IMPLEMENTATION-PLAN.md` in `C:\Users\LENOVO\Downloads\apex-os`.

Scope owner per `10-IMPLEMENTATION-SEQUENCE.md` row WP-18: Sales CRM settings backend and frontend, CRM configuration, company profile, configuration versioning and change history, the audit-log reader with legacy compatibility, communication-template configuration, settings tabs and their permissions, `crm.settings.manage`, `crm.audit.view`. Outbound communication is WP-19. Shell bell, real-time sync and shell completion are WP-20.

---

## 1. Baseline

| Check | Result |
|---|---|
| Branch | `feat/sales-crm-access-foundation` |
| HEAD | `14d88b92 feat(sales-crm): activate analytics workspace` |
| WP-17 commits in history | `00dc51ae`, `2b2694c0`, `6a5a4b65`, `14d88b92` (all present, in order) |
| Tracked changes | none |
| Staged | nothing |
| Untracked (left untouched) | `docs/sales-crm-migration/phase-2/`: `WP-09-11-12-COORDINATED-PLAN.md`, `WP-09-IMPLEMENTATION-PLAN.md`, `WP-10-IMPLEMENTATION-PLAN.md`, `WP-11-IMPLEMENTATION-PLAN.md`, `WP-11A-EXACT-DIFF.patch`, `WP-12-IMPLEMENTATION-PLAN.md`, `WP-13-IMPLEMENTATION-PLAN.md`, `WP-15-PRE-COMMIT-REPORT.md`, `WP-16-PRE-COMMIT-REPORT.md`, `WP-17-IMPLEMENTATION-PLAN.md`, `WP-17-PRE-COMMIT-REPORT.md`; `outputs/wp10-browser/b16-375.png`, `outputs/wp10-browser/b16-create-375.png` |
| Planning needs a server, DB operation or remote command | No. This plan was produced by reading files and local `git` metadata only. |

Source locations read (read only): `C:\Users\LENOVO\Downloads\Pre_Sales_CRM` and `...\OneDrive - TechnoEdge ...\Documents\PreSalesCRM` (docs, backups manifest and `table-row-counts.csv` only).

---

## 2. Source inventory (41 items)

Paths are relative to `Pre_Sales_CRM/`. "Class" separates active, unreachable, mock/browser-only, integration-dependent and unsafe code.

### 2.1 Backend

| # | Path | What it is | Class |
|---|---|---|---|
| S01 | `backend/src/settings/settings.controller.ts` (57) | `GET /api/v1/settings/crm-config` (`lead.basic.view`), `PATCH .../crm-config` (`settings.business.manage`), `GET .../company-profile` (`lead.basic.view`), `PATCH .../company-profile` (`settings.business.manage`), `GET .../history?limit` (`settings.manage`), `GET .../backup-history?limit` (`settings.manage`) | Active |
| S02 | `backend/src/settings/settings.service.ts` (176) | Config read (falls back to `DEFAULT_CRM_CONFIG`, version 0); update with optional `expectedVersion`, `updateMany where version` CAS, audit `CRM_CONFIGURATION_UPDATE` with full before/after, domain event `CRM_CONFIGURATION_UPDATED`; company profile upsert (currency `^[A-Z]{3}$`, IANA time-zone check), audit `COMPANY_PROFILE_UPDATE`; history = audit rows for two collections | Active. **Unsafe as-is:** `expectedVersion` is optional, so a client that omits it gets blind last-write-wins; audit + event are written after the transaction (not atomic); company profile has no stale-write check; config JSON is unvalidated (`@IsObject` only) |
| S03 | `backend/src/settings/default-crm-config.ts` (103) | Default config: 5 SLA hours, 6 vocabulary lists (17 lead statuses, pipeline stages, requirement/deal/payment statuses, service lines), 4 rule arrays, import mappings, form/proposal templates, invoice settings, `role_permissions` per role name | Active as fallback. `role_permissions` is role-name based and must not be ported |
| S04 | `backend/src/settings/dto/settings.dto.ts` (52) | `UpdateCrmConfigurationDto {config, expectedVersion?}`, `UpdateCompanyProfileDto` (name 1-250, address 1-5000, timezone 1-100, currency 3-10, contact 1-500), `SettingsHistoryQueryDto {limit 1-100, default 50}` | Active |
| S05 | `backend/src/settings/settings.module.ts` | Module wiring | Active |
| S06 | `backend/src/audit/audit.controller.ts` (30) | `GET /api/v1/audit?page&pageSize&collection` (no permission decorator; the service decides) | Active |
| S07 | `backend/src/audit/audit.service.ts` (105) | `record` (swallows failures), `recordRequired` (tx, `deduplicationKey`), `list`: actor-based scope `audit.view.all / department / team / own`, offset pagination ≤100, includes actor `fullName` and **email**, returns `beforeJson/afterJson/metadata/ipAddress/userAgent` unredacted | Active. **Unsafe as-is:** no redaction of nested before/after, IP and user agent shown to every scope, actor email exposed |
| S08 | `backend/src/audit/audit.module.ts` | Module wiring | Active |
| S09 | `prisma/schema.prisma` `CrmConfiguration` | `key` unique default `default`, `config` JSON, `version` int default 1, `updatedById` | Active; **0 rows** in production export of 2026-09-11 |
| S10 | `prisma/schema.prisma` `CompanyProfile` | key, companyName, companyAddress, timezone, currency, contactDetails, updatedById | Active; **0 rows** |
| S11 | `prisma/schema.prisma` `AuditLog` | userId?, action, collection, entityId?, status, beforeJson, afterJson, metadata, ipAddress, userAgent, deduplicationKey unique, createdAt; indexes (userId, createdAt), (collection, entityId), (createdAt) | Active; **513 rows** |
| S12 | `prisma/schema.prisma` `BackupHistory` | Backup log | Unreachable in UI (tab returns `false`); **0 rows**; archive-only per doc 11 |
| S13 | `backend/prisma/seed.ts` lines 84-183 | Keys `audit.view.all/department/team/own`, `settings.manage`, `settings.business.manage`. Admin: `audit.view.all` + `settings.business.manage`; Manager: department + own; TL: team + own; Employee: own | Active, role-name based (reference only) |
| S14 | Audit action vocabulary (grep of `action:` in `backend/src`) | 44 distinct strings, for example `lead.create`, `lead.stage_change`, `lead.create.duplicate_attempt`, `lead.call.log`, `followup.*`, `requirement.*`, `deal.*`, `client.*`, `trainer.*`, `user.*`, `rbac.role_permissions.update`, `department.create`, `team.create`, `auth.login/logout`, `MASTER_*`, `CRM_CONFIGURATION_UPDATE`, `COMPANY_PROFILE_UPDATE`; 17 collections | Historical catalogue for the legacy reader |
| S15 | Tests | No settings or audit spec exists in the source (only `test/integration/database.*` and `last-activity.*` touch audit incidentally) | Gap |

### 2.2 Frontend

| # | Path | What it is | Class |
|---|---|---|---|
| S16 | `frontend/src/app/(protected)/settings/page.tsx` (117) | 9 tabs gated by permission keys: Profile (always), Users (`user.view`), Roles (`permission.manage`), Activity Logs (any `audit.view.*`), Integrations, Backup (always hidden), Import (`database.import`), Advanced Configuration (`settings.business.manage`), Communication Templates (`settings.manage`) | Active |
| S17 | `components/settings/ProfileSettings.tsx` (350) | My profile (browser-local form, not saved), Company profile (API, shown when role is Admin/SA by role name), My password (`/auth/change-password`) | Mixed: company profile active; my profile browser-only; password is source identity (retired) |
| S18 | `components/settings/CRMConfiguration.tsx` (28) | Raw JSON textarea + `expectedVersion` | Active, poor UX |
| S19 | `components/settings/AuditLogs.tsx` (36) | Loads the first 100 rows from the API, client-side text search, no paging | Active, incomplete |
| S20 | `components/settings/CommunicationTemplates.tsx` (692) | Template CRUD, channel/category filters, variable insertion, preview with sample data, delete confirm; non-managers filtered by `roleAccess` (role names), `departmentAccess`, `teamAccess` | **Browser-only** (localStorage via S31) |
| S21 | `components/settings/UserManagement.tsx` (71), `UserFormModal.tsx` (333) | Source user admin | Retired (Apex Users & Roles is authoritative) |
| S22 | `components/settings/RolePermissions.tsx` (43) | Source RBAC editor | Retired |
| S23 | `components/settings/Integrations.tsx` (380) | Provider runtime status via `integration-api` | Integration-dependent, WP-19 |
| S24 | `components/settings/BackupRestore.tsx` (295) | Local backup UI on `settings-store` | Unreachable (tab hidden), browser-only |
| S25 | `components/settings/ImportData.tsx` (12) | Link to `/database` importer | Active (pointer only) |
| S26 | `components/settings/ConfirmModal.tsx` (85) | Confirm dialog | Active (Apex already has `ConfirmModal`/`CrmDialog`) |
| S27 | `lib/settings-api.ts` (30) | `getCompanyProfile`, `saveCompanyProfile`, `changeOwnPassword` | Active |
| S28 | `lib/admin-api.ts` lines 70-82 | `listAuditLogs` (`page=1&pageSize=100`), `getCrmConfig`, `saveCrmConfig(config, expectedVersion)` | Active |
| S29 | `lib/settings-store.ts` (845) | localStorage settings; used only by `BackupRestore` and `communication-store` | Browser-only |
| S30 | `lib/audit-log.ts` (97) | localStorage audit (`crm_audit_logs`, cap 500, seeded demo row) | Browser-only, superseded by backend audit |
| S31 | `lib/communication-store.ts` (527) | Templates + messages in localStorage; 6 seed templates; `addTemplate/updateTemplate/deleteTemplate/toggleTemplateStatus` with browser audit; `renderTemplateWithVariables` | Browser-only; renderer is reusable logic. **Unsafe as-is:** unknown `{{key}}` passes through silently; hard delete; no stale check |
| S32 | `types/communication.ts` (250) | 5 channels (`teams`, `email`, `whatsapp`, `call`, `location`), 24 categories, `CHANNEL_CATEGORY_OPTIONS`, 22 `TEMPLATE_VARIABLES`, template shape (`roleAccess`, `departmentAccess`, `teamAccess`, `status`) | Reusable catalogue (minus `roleAccess`) |
| S33 | `types/audit.ts` (79) | Browser audit action/collection unions | Browser-only |
| S34 | `types/settings.ts` (364) | Settings/config types | Reference |
| S35 | `components/ui/TemplatePicker.tsx` (189) | Picks a template when composing | WP-19 consumer |
| S36 | `components/communication/MessageComposer.tsx` (1,132) | Composes and opens email/WhatsApp/Teams | WP-19 (outbound) |
| S37 | `components/communication/CallActionModal.tsx` (214) + test (120) | Call logging | WP-19 / already covered by the WP-09 call log |
| S38 | `lib/permissions.ts` `canManageTemplates` | Super Admin / Admin / Manager **by role name** | Must not be ported |
| S39 | `styles/settings.css` (2,668) | Settings styles | Apex already has a moved copy (`settings.module.css`, 2,128) |
| S40 | `styles/communication.css` | Composer styles | WP-19 |
| S41 | Data (2026-09-11 export `table-row-counts.csv`) | `audit_logs` 513, `crm_configurations` 0, `company_profiles` 0, `backup_history` 0 | Migration input (WP-21/22) |

**Verified consumers of the configuration:** none. No source backend code reads `crmConfiguration` or `DEFAULT_CRM_CONFIG` outside `settings/` (grep), and the frontend only displays it. Every config key is therefore reference data in the source; editing it changes no behaviour. This drives decision D4.

---

## 3. Apex inventory (45 items)

### 3.1 Frontend

| # | Path | State |
|---|---|---|
| A01 | `platforms/business/sales-crm/shell/frontend/lib/crm-routes.ts:38` | Settings `anyOf: ['crm.settings.manage', 'crm.audit.view']`, `migrated: false` (preview for `accessSource === 'ROLE'`, pending notice for others) |
| A02 | `shell/frontend/__tests__/crm-routes.test.ts:34` | Asserts settings is the only preview |
| A03 | `shell/frontend/components/Sidebar.tsx`, `Topbar.tsx` | Settings nav entry; **Topbar still writes the browser `logAction`** (lines 170, 385, 388) |
| A04 | `frontend/app/(workspaces)/sales-crm/settings/page.tsx` | Thin adapter to `SalesCrmSettings` |
| A05 | `settings/index.ts`, `settings/frontend/index.ts`, `settings/docs/README.md` | Public entry; README says "Backend deferred" |
| A06 | `settings/frontend/components/SalesCrmSettings.tsx` (115) | 7 tabs (Profile, Users & Access, Activity Logs, Integrations, Backup & Restore, Import Data, Advanced Configuration); **no tab is permission-gated**; `ApexUsersAndAccess` decides the admin link **by role name** |
| A07 | `components/ProfileSettings.tsx` (336) | `settings-store` (browser) |
| A08 | `components/CRMConfiguration.tsx` (720) | **Structured form** (SLA, vocabulary lists, rules, import mappings, invoice) from an older source version, on `settings-store`. Better UX than the source's JSON textarea; reusable once repointed |
| A09 | `components/AuditLogs.tsx` (368) | Filters + paging UI over the **browser** `useAuditLogs`, scope decided client-side by role |
| A10 | `components/Integrations.tsx` (21) | Placeholder |
| A11 | `components/BackupRestore.tsx` (272) | Browser-only |
| A12 | `components/ImportData.tsx` (403) | Browser validators on `settings-store`; real imports live in Database since WP-15 |
| A13 | `components/UserManagement.tsx`, `RolePermissions.tsx`, `UserFormModal.tsx` | Kept, unmounted |
| A14 | `lib/settings-store.ts` (888) | localStorage |
| A15 | `lib/types/settings.ts` (365) | `CRMConfig` typed shape (matches S03 keys) |
| A16 | `styles/settings.module.css` (2,128) | Owned by settings |
| A17 | `shared/frontend/api/audit-log.ts` | localStorage audit (`logAction`, `useAuditLogs`) exported from `@apex/sales-crm-shared` |
| A18 | `shared/frontend/components/` | `CrmDialog` (focus trap, Escape, focus return, close on revocation), `ConfirmModal`, `StatePanels` (`LoadingSkeleton`, `ErrorPanel`, `ForbiddenPanel`, `NotFoundPanel`), `EmptyState`, `Toast`, `Badge`, `Card`, `StatStrip` |
| A19 | `shared/frontend/api/api-connector.ts` + 13 domain clients + `__tests__` | Pattern for a new settings/audit client; no settings client exists |
| A20 | `shared/frontend/lib/analytics-store.ts` | Its `logAction` is a local history recorder, unrelated |

### 3.2 Backend and data

| # | Path | State |
|---|---|---|
| A21 | `schema.prisma:4991` `SalesCrmConfiguration` | `key` unique VarChar(50), `config` JSON, `version` int, `updatedById?`, `legacyUpdatedById?`, `legacyId?`, `migrationBatchId?`. **No version-history table.** |
| A22 | `schema.prisma:5009` `SalesCrmCompanyProfile` | Same fields as the source + legacy columns. **No `version` column** (only `updatedAt`) |
| A23 | `schema.prisma:5032` `SalesCrmLegacyAuditLog` | Full source `AuditLog` shape + `legacyId`, `legacyUserId`, `migrationBatchId`; indexes (userId, createdAt), (collection, entityId), (createdAt), (action, status) |
| A24 | `schema.prisma:5075` `SalesCrmLegacyUserMap` | `legacyFullName`, `legacyEmail`, `legacyRole`, `apexUserId?` for unmapped actors |
| A25 | `ActivityLog` (shared by all of Apex) | `userId` **required**, `action`, `entityType`, `entityId?`, `details` JSON; indexes userId, (entityType, entityId), action, createdAt |
| A26 | `SalesCrmAccessAudit` | Access-profile changes (Users & Roles) |
| A27 | `OperationalEvent` via `common/services/event-logger.service.ts` | Apex platform events; leads write `entityType: 'Lead'` here |
| A28 | `SalesCrmIdempotencyKey` + `common/sales-crm-idempotency.service.ts` (`claim(scope, key, payload, tx)`) | Reusable for create/restore |
| A29 | `common/sales-crm-audit.service.ts` | Writes `ActivityLog` with `details {before, after, metadata}` after `SECRET_KEYS` redaction (`password|secret|token|authorization|cookie|api key`); accepts `tx` |
| A30 | `common/sales-crm-events.service.ts` + `sales-crm-lifecycle-events.ts` | 52 lifecycle events, each audited as `crm.<event>` with `entityType sales_crm.<type>` |
| A31 | Other CRM audit actions | `crm.export.generated`, `crm.import.failed/validated/completed`, `crm.lead.columns_updated`, `crm.master_data.created/updated/archived/restored`, `crm.lead.creation_rejected_duplicate` |
| A32 | `access/sales-crm-access.constants.ts` | Both actions exist. `crm.audit.view` from LEADERSHIP and SYSTEM_ADMINISTRATION; `crm.settings.manage` from SYSTEM_ADMINISTRATION; both grantable by an ALLOW override; neither is admin-only, manager-only or intern-excluded |
| A33 | `access/sales-crm-entitlement.ts` | Admin/SA: every action, COMPANY scope. Others: role scope (Manager DEPARTMENT incl. managed departments, TL TEAM of led teams, else OWN) unless the profile overrides scope |
| A34 | `access/sales-crm-access.guard.ts` | Evaluates the entitlement on **every request** (`RequireSalesCrmAccess`, `RequireSalesCrmAction`), so revocation applies on the next call; 403 `SALES_CRM_ACTION_REQUIRED` |
| A35 | `common/services/sales-access.service.ts:226` `buildAuditWhere` | Requires `crm.audit.view`; **scope level from the role name** (`auditScopeLevel`) instead of the entitlement scope; returns an actor filter |
| A36 | `dashboard/dashboard.service.ts:165` | Existing legacy + current audit reader (duplicate attempts) using `buildAuditWhere`; never merges by guess |
| A37 | `common/sales-crm-errors.ts`, `SALES_CRM_ERROR` | Error-code home |
| A38 | `common/sales-crm-row-locks.ts` | `FOR UPDATE` helpers (pattern for a configuration-row lock) |
| A39 | `modules/core/users/lifecycle/dependency-matrix.ts` | On permanent user deletion: **that user's `ActivityLog` rows are deleted** (exported to a recovery sheet) and `details` JSON is scrubbed of identity matches; `SalesCrmConfiguration/CompanyProfile.updatedById` move to the Deleted-account principal; `SalesCrmLegacyAuditLog.userId` is cleared, row kept |
| A40 | `leads/lead.constants.ts`, `deals/deal.constants.ts`, `requirements/requirement.constants.ts` | Apex workflow vocabularies (17 lead stages etc.) are hard-coded and drive workflows, Dashboard and Analytics |
| A41 | `SalesCrmServiceLine` master (WP-08) | Service lines are master data, not configuration |
| A42 | `modules/platform/email` | Apex email infrastructure; WP-18 must not call it |
| A43 | `exports/sales-crm-exports.service.ts` `recordGeneratedExport` | Reusable if audit export is ever approved |
| A44 | Missing | No settings backend module, no template model or store, no configuration-version store, no audit reader route |
| A45 | Tests | No settings/audit tests. Patterns: `backend/test/unit/sales-crm-wp17-*.spec.ts`, `backend/test/integration-pg/` harness (`harness.ts`, `db-guard.ts`), shared API `__tests__`, `CrmDialog.test.tsx` |

### 3.3 Did WP-07 create every model WP-18 needs?

| Need | Model | Covered |
|---|---|---|
| CRM configuration | `SalesCrmConfiguration` | Yes |
| Company profile | `SalesCrmCompanyProfile` | Yes, but no version column (use `updatedAt` for stale checks) |
| Legacy audit | `SalesCrmLegacyAuditLog` + `SalesCrmLegacyUserMap` | Yes |
| New CRM audit | `ActivityLog` (decision C-3) | Yes, but rows are deleted with their author (A39) |
| Configuration versions | none | **No dedicated model** |
| Templates and template versions | none | **No model** (the source kept them in the browser) |

Both gaps can be represented without a schema change (section 8, decisions D1 and D2). Nothing requires a Prisma edit unless you choose the dedicated-model options.

---

## 4. Gap analysis

| Area | Source | Apex today | Gap |
|---|---|---|---|
| Config read/write | API, optional CAS, unvalidated JSON | Browser store + structured form | Backend, strict validation, mandatory stale check, atomic audit |
| Config history | Audit rows for 2 collections | none | Immutable versions that survive user deletion; restore |
| Company profile | API, no stale check | Browser store | Backend, `expectedUpdatedAt`, versions |
| Templates | Browser only | none | Server store, validation, versions, preview, audit |
| Audit reader | API, unredacted, actor-scoped by permission key | Browser store, client-side scope | Unified reader (current + legacy), entitlement scope, redaction, keyset paging, no IDOR |
| Tab gating | Permission keys | None (all tabs visible) | Action-based tabs |
| Identity tabs | Users, Roles, password | Users & Access pointer by role name | Pointer gated by `crm.access.admin`, no role-name check |
| Integrations, Backup, Import | Integration status, hidden backup, import link | Placeholders/browser | WP-19 / hidden / link to Database |
| Tests | none | none | Full matrix (section 13) |

---

## 5. Reuse map

Columns: source → target · class · reason · action · route · permission · scope · model · tests · dependency · risk.

| # | Source | Target | Class | Reason | Required action | Route | Permission | Scope | Model | Tests | Dep. | Risk |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| R01 | S03 `default-crm-config.ts` | `backend/.../sales-crm/settings/crm-configuration.defaults.ts` | PORT_WITH_ADAPTERS | Values are the source defaults | Copy values; drop `role_permissions`; vocabulary keys sourced from A40 constants | GET config | `crm.workspace.open` (D5) | COMPANY | SalesCrmConfiguration | defaults parity spec | A40 | Low |
| R02 | S02 config read/update | `crm-configuration.service.ts` | WRAP_LEGACY_LOGIC | Keep the CAS `updateMany where version` | Make `expectedVersion` mandatory; audit + snapshot inside the same tx; validation via R03 | GET/PUT config | read D5 / `crm.settings.manage` | COMPANY | SalesCrmConfiguration | wp18-config, PG concurrency | R03, R05 | Medium |
| R03 | S04 `UpdateCrmConfigurationDto` (`@IsObject`) | `crm-configuration.schema.ts` + DTO | REWRITE_REQUIRED | Verified incompatibility: `@IsObject` accepts any JSON, including role permissions, secrets and keys that Apex workflows own; Apex needs a per-key allowlist | Typed key allowlist, bounds, unknown-key and secret-key rejection | PUT config | `crm.settings.manage` | COMPANY | — | DTO spec | — | Low |
| R04 | S02 company profile | `company-profile.service.ts` | WRAP_LEGACY_LOGIC | Currency and IANA checks reused | Add `expectedUpdatedAt`, tx audit, snapshot | GET/PUT profile | read D5 / `crm.settings.manage` | COMPANY | SalesCrmCompanyProfile | wp18-company-profile | R05 | Low |
| R05 | (none) | `settings-documents.repository.ts` | EXTEND_EXISTING_APEX | Version snapshots in `SalesCrmConfiguration` rows (D1) | Snapshot write/read, row lock, immutability guard | versions, restore | `crm.settings.manage` | COMPANY | SalesCrmConfiguration | immutability spec | A38 | Medium |
| R06 | S02 `settingsHistory` | `GET .../versions` | WRAP_LEGACY_LOGIC | Source history = audit rows; Apex audit rows can be deleted (A39) | Read snapshots instead of audit | versions | `crm.settings.manage` | COMPANY | SalesCrmConfiguration | versions spec | R05 | Low |
| R07 | S02 `backupHistory`, S12, S24 | — | RETIRE_WITH_APPROVAL | 0 rows, tab hidden in the source, Apex backup-vault exists | Do not port (D10) | — | — | — | — | — | — | Low |
| R08 | S06/S07 `audit.list` | `audit/audit-reader.service.ts` | REWRITE_REQUIRED | Verified incompatibility: the source reads one table with permission-key scope; Apex must merge `ActivityLog` (shared, userId required) with `SalesCrmLegacyAuditLog`, use entitlement scope, keyset paging and redaction | New reader reusing the A36 two-store rule | GET audit | `crm.audit.view` | entitlement audit scope | ActivityLog, SalesCrmLegacyAuditLog, SalesCrmLegacyUserMap | scope/merge/redaction/IDOR | A35 | High |
| R09 | S07 scope ladder | `buildAuditWhere` (A35) | EXTEND_EXISTING_APEX | Already reproduces it | Take the level from the entitlement scope (D7) | all audit | `crm.audit.view` | as above | — | scope matrix, WP-16 regression | — | Medium |
| R10 | A29 `SECRET_KEYS` sanitize | `audit/audit-redaction.ts` | EXTEND_EXISTING_APEX | Write-time redaction exists only for new rows | Read-time redaction for both stores + field classes | GET audit, detail | per action | — | — | redaction spec | — | High |
| R11 | S14 action vocabulary + A30/A31 | `audit/audit-catalogue.ts` | PORT_WITH_ADAPTERS | The reader needs an exact list to pick CRM rows from the shared `ActivityLog` | Catalogue with labels, entity type, scope class | filter-options | `crm.audit.view` | — | — | catalogue completeness spec | A30 | Medium |
| R12 | S19 / A09 `AuditLogs.tsx` | `settings/frontend/components/audit/*` | PORT_WITH_ADAPTERS | A09 has the filter and paging UI | Repoint to the API, server filters, detail dialog | — | — | — | — | component tests | R08 | Medium |
| R13 | S32 catalogue | `templates/template-catalog.ts` | PORT_WITH_ADAPTERS | Channels, categories, placeholders reused | Drop `roleAccess`; channels per D9 | GET catalog | `crm.settings.manage` | COMPANY | — | catalogue parity | — | Low |
| R14 | S31 `renderTemplateWithVariables` | `templates/template-renderer.ts` | PORT_WITH_ADAPTERS | Known-placeholder behaviour reused | Unknown placeholder = error, not passthrough; plain-text output | preview | `crm.settings.manage` | — | — | renderer parity + injection | R13 | Medium |
| R15 | S31 template CRUD | `templates/templates.service.ts` | REWRITE_REQUIRED | Verified incompatibility: the source writes the browser's localStorage, so there is no server logic to wrap | Server store (D2), revisions, audit, no hard delete | template routes | `crm.settings.manage` | COMPANY (D8) | SalesCrmConfiguration | wp18-templates, PG | R05 | Medium |
| R16 | S31 seed templates (6) | migration seed or none | UNRESOLVED | Source templates only ever existed in browsers | D11 | — | — | — | — | — | — | Low |
| R17 | S20 `CommunicationTemplates.tsx` | `settings/frontend/components/templates/*` | PORT_WITH_ADAPTERS | UI reusable | Split under 400 lines, API, `CrmDialog`, no delete | — | — | — | — | component tests | R15 | Medium |
| R18 | S38 `canManageTemplates` | — | RETIRE_WITH_APPROVAL | Role-name check | Replace with `crm.settings.manage` | — | — | — | — | — | — | Low |
| R19 | S18 JSON textarea | — | RETIRE_WITH_APPROVAL | The A08 structured form is better | Use A08 | — | — | — | — | — | — | Low |
| R20 | A08 `CRMConfiguration.tsx` | `settings/frontend/components/configuration/*` | EXTEND_EXISTING_APEX | Already in Apex, typed | Repoint to the API, read-only vocabulary, version badge, stale dialog | — | — | — | — | component tests | R02 | Medium |
| R21 | S17 company section / A07 | `components/company/CompanyProfileTab.tsx` | PORT_WITH_ADAPTERS | Fields match | Keep the company section only | — | — | — | — | component tests | R04 | Low |
| R22 | S17 my profile + password | — | RETIRE_WITH_APPROVAL | Apex identity owns them | Remove from CRM settings (D12) | — | — | — | — | — | — | Low |
| R23 | S21/S22, A13 | — | RETIRE_WITH_APPROVAL | Already unmounted | Keep unmounted; deletion needs approval | — | — | — | — | — | — | Low |
| R24 | A06 `ApexUsersAndAccess` role check | same component | EXTEND_EXISTING_APEX | Role-name check | Show the link when the entitlement has `crm.access.admin` | — | — | — | — | test | — | Low |
| R25 | S23 Integrations, A10 | — | DEFER_TO_WP_19 | Provider status and credentials | Tab absent in WP-18 | — | — | — | — | — | — | Low |
| R26 | S35/S36/S37 composer, picker | — | DEFER_TO_WP_19 | Outbound | none | — | — | — | — | — | — | Low |
| R27 | S25 / A12 Import | link to Database | EXTEND_EXISTING_APEX | The WP-15 importer is live | Replace A12 with a link card | — | `database.import` | — | — | test | — | Low |
| R28 | S30 / A17 browser audit, A03 Topbar writes | — | DEFER_TO_WP_20 | Shell owned by WP-20 | WP-18 stops reading it; removal needs approval | — | — | — | — | — | — | Low |
| R29 | A14 `settings-store.ts`, A11 Backup | left in place, unreferenced by mounted tabs | RETIRE_WITH_APPROVAL | Browser-only | Removal needs approval | — | — | — | — | — | — | Low |
| R30 | A01/A02 route flag | same | EXTEND_EXISTING_APEX | Activation | `migrated: true`, update the test | — | `crm.settings.manage` or `crm.audit.view` | — | — | crm-routes test | all | Low |
| R31 | S41 legacy audit rows (513) | `SalesCrmLegacyAuditLog` | UNRESOLVED (owner WP-21/22) | Import is migration-engine work; the class list has no WP-21/22 value | Reader works with 0 rows; tests seed fixtures | — | — | — | — | merge spec | — | Low |
| R32 | Audit export | — | DEFER_TO_WP_20 (or later) | Safest: an export multiplies the leak surface | D6 | — | — | — | — | — | — | Low |

---

## 6. API contract

All routes: `@RequireSalesCrmAccess()` plus the action shown; entitlement evaluated per request; unknown body/query fields rejected (`forbidNonWhitelisted`); ids validated with `@IsCrmId`. **No route sends email, WhatsApp, SMS, Teams or any outbound request.** Responses never contain provider configuration or credentials.

Common error codes (added to `common/sales-crm-errors.ts`): `SALES_CRM_SETTINGS_STALE` 409 (body carries `currentVersion` or `currentUpdatedAt`), `SALES_CRM_SETTINGS_INVALID` 400 (field paths), `SALES_CRM_SETTINGS_READ_ONLY_KEY` 400, `SALES_CRM_REASON_REQUIRED` 400, `SALES_CRM_VERSION_NOT_FOUND` 404, `SALES_CRM_TEMPLATE_NOT_FOUND` 404, `SALES_CRM_TEMPLATE_NAME_TAKEN` 409, `SALES_CRM_TEMPLATE_PLACEHOLDER_UNKNOWN` 400 (lists the keys), `SALES_CRM_TEMPLATE_CONTENT_REJECTED` 400, `SALES_CRM_AUDIT_NOT_FOUND` 404, plus the existing `SALES_CRM_ACTION_REQUIRED` / `SALES_CRM_ACCESS_DENIED` 403.

### 6.1 Settings (8 routes)

| # | Method and path | DTO / validation | Action | Response | Stale / idempotency | Audit |
|---|---|---|---|---|---|---|
| 1 | `GET /api/sales-crm/settings/configuration` | none | D5 (`crm.workspace.open` recommended) | `{ key, version, updatedAt, updatedBy:{id,name}\|null, editable:{...}, readOnly:{lead_statuses,...,service_lines} }`; version 0 + defaults when no row | — | none |
| 2 | `PUT /api/sales-crm/settings/configuration` | `{ expectedVersion:int≥0 (required), reason:string 3-500 (required), config:{editable keys only} }`; per-key schema (section 8.2) | `crm.settings.manage` | same as 1 | CAS on `version`; mismatch 409. The same payload retried after success gets 409 with `currentVersion` equal to its own new version, which the client treats as success | `crm.settings.configuration_updated` (changed keys, version, reason) in the same tx |
| 3 | `GET /api/sales-crm/settings/configuration/versions?cursor&limit≤50` | — | `crm.settings.manage` | `{ items:[{version, changedAt, changedBy, reason, changeType, restoredFromVersion}], nextCursor }` | keyset on version desc | none |
| 4 | `GET /api/sales-crm/settings/configuration/versions/:version` | int ≥1 | `crm.settings.manage` | `{ version, snapshot (editable keys), changedAt, changedBy, reason }` | — | none |
| 5 | `POST /api/sales-crm/settings/configuration/versions/:version/restore` | `{ expectedVersion (required), reason (required) }`, `Idempotency-Key` header | `crm.settings.manage` | same as 1 (new version N+1 equal to the snapshot) | CAS + idempotency claim | `crm.settings.configuration_restored` (fromVersion, newVersion, reason) |
| 6 | `GET /api/sales-crm/settings/company-profile` | — | D5 | `{ companyName, companyAddress, timezone, currency, contactDetails, updatedAt, updatedBy }` or `{ exists:false }` | — | none |
| 7 | `PUT /api/sales-crm/settings/company-profile` | `{ expectedUpdatedAt: ISO\|null (required), reason, companyName 1-250, companyAddress 1-5000, timezone IANA, currency ISO-4217 three letters, contactDetails 1-500 }`; trimmed; control characters rejected | `crm.settings.manage` | as 6 | `updateMany where updatedAt = expected` (or create when `null` and no row); 409 otherwise | `crm.settings.company_profile_updated` |
| 8 | `GET /api/sales-crm/settings/company-profile/versions?cursor&limit` | — | `crm.settings.manage` | as 3, with snapshots | keyset | none |

### 6.2 Templates (8 routes)

| # | Method and path | DTO / validation | Action | Response | Stale / idempotency | Audit |
|---|---|---|---|---|---|---|
| 9 | `GET /api/sales-crm/settings/templates/catalog` | — | `crm.settings.manage` | channels (D9), categories per channel, placeholders `{key,label,description,sensitivity}`, limits | — | none |
| 10 | `GET /api/sales-crm/settings/templates?channel&category&status&search&page&pageSize≤50` | enums; search ≤100 | `crm.settings.manage` | `{ items:[{id,name,channel,category,status,revision,updatedAt,updatedBy}], total, page, pageSize }` (no body in the list) | — | none |
| 11 | `GET /api/sales-crm/settings/templates/:id` | id | `crm.settings.manage` | full template incl. subject, body, placeholders used, revision | — | none |
| 12 | `POST /api/sales-crm/settings/templates` | `{ name 1-120 unique per channel (case-insensitive), channel, category ∈ channel set, subject (email/teams ≤250; must be empty for WhatsApp), body 1..limit, reason? }`, `Idempotency-Key` | `crm.settings.manage` | template (revision 1, status `inactive` until activated, D11) | idempotency claim; name conflict 409 | `crm.template.created` |
| 13 | `PUT /api/sales-crm/settings/templates/:id` | as 12 + `expectedRevision` (required) | `crm.settings.manage` | template (revision + 1) | per-template revision CAS under the document row lock | `crm.template.updated` (diff) |
| 14 | `POST /api/sales-crm/settings/templates/:id/status` | `{ status:'active'\|'inactive', expectedRevision, reason? }` | `crm.settings.manage` | template | CAS; repeating the same target status is a no-op 200 without a new revision | `crm.template.activated` / `crm.template.deactivated` |
| 15 | `GET /api/sales-crm/settings/templates/:id/versions?cursor&limit` | — | `crm.settings.manage` | `[{revision, changedAt, changedBy, changeType, name, subject, body, status}]` | keyset | none |
| 16 | `POST /api/sales-crm/settings/templates/preview` | `{ templateId?, channel?, subject?, body? }` (an id or an inline draft); sample data only, never a record id | `crm.settings.manage` | `{ subject, body, placeholdersUsed }` (unknown placeholders → 400) | pure, no write | none (read-only) |

No template delete route (D11 recommends deactivate only).

### 6.3 Audit (3 routes)

| # | Method and path | DTO / validation | Action | Response | Notes |
|---|---|---|---|---|---|
| 17 | `GET /api/sales-crm/audit?from&to&actorId&action&entityType&entityId&source&cursor&limit≤100` | ISO dates; range ≤ 366 days; `actorId` outside the caller's audit scope returns an empty page (never a 403 that reveals existence); `action`/`entityType` from the catalogue; `source` `apex\|legacy\|all` | `crm.audit.view` | `{ items:[AuditSummary], nextCursor, total, totalCapped:boolean }` | Scope applied in the `WHERE` of both data and count queries; keyset cursor on `(createdAt desc, source, id desc)`; summaries carry no before/after |
| 18 | `GET /api/sales-crm/audit/filter-options` | — | `crm.audit.view` | actors in scope (id, name, legacy label), actions and entity types from the catalogue (static, not derived from data), sources | No counts, no distinct-value scans over out-of-scope rows |
| 19 | `GET /api/sales-crm/audit/records/:recordId` | `recordId` = `apex.<cuid>` or `legacy.<cuid>` | `crm.audit.view` | `AuditDetail` = summary + redacted `before`, `after`, `metadata`; `ipAddress`/`userAgent` only for COMPANY scope | Same scope + catalogue predicate as 17; a miss or out-of-scope id is 404 `SALES_CRM_AUDIT_NOT_FOUND` |

`AuditSummary`: `{ recordId, source:'apex'|'legacy', occurredAt, action, actionLabel, entityType, entityId, status, actor:{ kind:'apex'|'legacy'|'unknown'|'system', id?, name } }`.

**Route total: 19** (8 settings, 8 templates, 3 audit).

---

## 7. Authorization and scope matrix

Derived from A32-A35. "Default" means without functions or overrides.

| Person | `crm.settings.manage` | `crm.audit.view` | Audit scope | Settings tabs visible |
|---|---|---|---|---|
| Super Admin | yes (all actions) | yes | COMPANY | Configuration, Company profile, Templates, Audit, Users & Access link, Import link |
| Admin | yes | yes | COMPANY | same |
| Manager | only via SYSTEM_ADMINISTRATION or an ALLOW override | via LEADERSHIP / SYSTEM_ADMINISTRATION / override | DEPARTMENT (own + managed departments), or the profile's scope override (D7) | per action |
| Team Lead | as Manager | as Manager | TEAM (led teams) or override | per action |
| Employee | as Manager | as Manager | OWN or override | per action |
| Intern | today **grantable** (not intern-excluded) | grantable | OWN | per action; D3 asks whether to exclude |
| Has `crm.settings.manage` only | — | — | — | Configuration, Company profile, Templates (incl. their version history) |
| Has `crm.audit.view` only | — | — | as the row above | Audit only |
| Neither | 403 on every settings/template/audit route; config/profile GET per D5 | — | — | Settings nav hidden; direct URL shows Forbidden |
| Inactive account / CRM revoked / expired | guard 403 `SALES_CRM_ACCESS_DENIED` / `ACCESS_EXPIRED` on the next request | | | workspace redirect |
| Explicit deny | guard 403 | | | workspace redirect |

Rules:

1. Mutation needs `crm.settings.manage`; audit reads need `crm.audit.view`. No role-name check anywhere (the A06 and S38 role checks are removed).
2. Audit scope is actor-based (who performed the event), as in the source: COMPANY sees all rows; DEPARTMENT/TEAM see rows by users resolved into that scope plus the caller; OWN sees the caller's rows. Rows with no Apex actor (legacy unmapped actors, legacy system events, failed logins) are COMPANY-only.
3. Scope is applied before counts, pagination, filter options and direct access. `actorId` filters outside scope return an empty page. A record id outside scope returns 404.
4. Admins do not bypass secret redaction (always `[REDACTED]`) or the IP/user-agent rule; admins hold the field-visibility actions, so contact/money/budget fields show for them as they do elsewhere.
5. Field redaction in nested `before/after/metadata` (both stores, any depth): contact fields (`email`, `phone`, `alternatePhone`, `whatsapp*`, contact-person email/phone) unless `leads.contact.view`; deal money (`amount`, `value`, `valueNext`, `dealValue`, `revenue`) unless `deals.amount.view`; requirement budget unless `requirements.budget.view`; trainer budget/cost unless `sourcing.trainer_budget.view`; secret keys always; legacy actor email never. Redacted values become `"[HIDDEN]"`, never removed silently, so the UI can say why.
6. Events that cannot be scoped safely (D13): `SalesCrmAccessAudit` (access changes about other people), `OperationalEvent` (Apex platform log), `ActivityLog` rows with `entityType: 'Department'` (`SALES_CRM_DEPARTMENT_DEFAULT_CHANGED`), and legacy `auth.*`, `user.*`, `rbac.*`, `department.create`, `team.create` rows, which describe the retired source identity system. Recommended: legacy identity rows visible to COMPANY scope only; the other three stay out of the CRM reader.
7. Revocation mid-session: the guard re-evaluates every call (A34); the frontend closes open dialogs and shows the access-changed message on the next 403, as WP-17 does.

---

## 8. Configuration and versioning design

### 8.1 Storage without a schema change (D1, recommended)

`SalesCrmConfiguration` holds current and snapshot rows, all within the existing unique `key` (VarChar 50):

| Key | Role |
|---|---|
| `default` | Current CRM configuration (source key kept, so a migrated row lands unchanged) |
| `communication-templates` | Current template document (D2) |
| `default@v000001` … | Immutable configuration snapshot; `version` = that version |
| `company-profile@v000001` … | Immutable company-profile snapshot |
| `communication-templates@v000001` … | Immutable template-document snapshot |

Snapshot `config` JSON: `{ kind:'snapshot', documentKey, changeType:'create'|'update'|'restore'|'status', reason, restoredFromVersion?, templateId?, snapshot }`; `updatedById` = actor. Why here and not only in `ActivityLog`: Apex deletes a user's `ActivityLog` rows and scrubs `details` on permanent deletion (A39), while `SalesCrmConfiguration.updatedById` is reassigned to the Deleted-account principal, so snapshots survive.

Immutability: the repository exposes no update/delete for `@v` keys; a unit test asserts no code path updates or deletes `@v` keys; snapshot ids are never reused.

Alternative (D1-B): new models `SalesCrmConfigurationVersion` and `SalesCrmCommunicationTemplate` (+ version). Cleaner queries and per-row constraints, but they need a Prisma change and migration, which doc 10 reserves to WP-03..06 and WP-23.

### 8.2 Validation (per key)

| Key | Treatment |
|---|---|
| `sla_profile_sharing`, `sla_req_response`, `sla_follow_up`, `sla_payment_follow_up`, `sla_sourcing` | integer hours 1-720 |
| `sla_rules`, `follow_up_rules`, `notification_rules` | arrays ≤ 100 of the typed shapes in A15; string fields ≤ 200 |
| `duplicate_rules` | array ≤ 20; `collection` ∈ CRM collections; `fields` from an allowlist; `action` `reject\|flag` |
| `import_mappings` | array ≤ 200; field names ≤ 100 |
| `form_templates`, `proposal_templates` | string arrays ≤ 50, each ≤ 200 |
| `invoice_settings` | `prefix` ≤ 10, `next_number` integer ≥ 1, `tax_rate` 0-100, `currency` ISO-4217, `payment_terms` ≤ 100 |
| `lead_statuses`, `pipeline_stages`, `requirement_statuses`, `deal_statuses`, `payment_statuses` | **read-only**, returned from Apex constants (A40); a write that includes them returns `SALES_CRM_SETTINGS_READ_ONLY_KEY` |
| `service_lines` | read-only, from `SalesCrmServiceLine` (A41) with a link to Database |
| `role_permissions` | retired: never returned, rejected on write |
| any other key | rejected (`SALES_CRM_SETTINGS_INVALID`) |
| any nested key matching the secret pattern | rejected; configuration never stores credentials |

Document size ≤ 256 KB after serialisation. The source never enforced any of these values (section 2); D4 decides whether the editable keys are shown as "Reference only: not yet enforced".

### 8.3 Write transaction (configuration)

1. Validate the DTO (reason and `expectedVersion` required).
2. `BEGIN`; `SELECT … FROM sales_crm_configurations WHERE key='default' FOR UPDATE` (new helper in `sales-crm-row-locks.ts`).
3. No row: require `expectedVersion = 0`, insert version 1. Otherwise require `version = expectedVersion`, `updateMany where {key, version}` with `version + 1`; `count ≠ 1` → 409.
4. Insert snapshot row `default@v{new}` with reason and changeType.
5. `SalesCrmAuditService.record(…, tx)` with the diff (changed keys only, sanitised).
6. `COMMIT`. Any failure rolls back all three writes. No event or notification is emitted (WP-20 owns real-time sync).

Restore: same transaction; the snapshot of version K becomes version N+1 with `changeType:'restore', restoredFromVersion:K`. History is never rewritten. Restoring a snapshot that contains keys now read-only or retired drops those keys and lists them in the response.

Company profile: same steps keyed on `updatedAt = expectedUpdatedAt`; snapshot number = highest existing `company-profile@v` + 1 under the profile row lock (or a transaction advisory lock on a constant when no profile row exists yet).

### 8.4 Concurrency tests

Two real PostgreSQL transactions with the same `expectedVersion`: exactly one 200, one 409, one snapshot row, one audit row. Same for the profile, template update and template status. Restore racing an update: one wins.

---

## 9. Template safety design

| Topic | Rule |
|---|---|
| Storage | D2: one `communication-templates` document `{ templates:[…] }` (max 200 templates); each template `{ id (cuid), name, channel, category, subject, body, status, revision, createdAt, createdById, updatedAt, updatedById }` |
| Channels | D9 recommends `email`, `whatsapp`, `teams` (the three with message bodies); `call` and `location` dropped |
| Categories | `CHANNEL_CATEGORY_OPTIONS` from S32; the category must belong to the channel |
| Placeholders | The 22 S32 keys minus `custom_field` (unbounded, D9). Syntax `{{key}}` with optional inner spaces; key `[a-z_]+`. Unknown key → 400 listing them. Unbalanced `{{` / `}}` → 400 |
| Sensitivity | Tagged: `contact` (email, phone, alternate_phone, whatsapp_number, owner_email, sender_email), `money` (deal_value), `normal`. WP-19 must redact per viewer when rendering real data; the WP-18 preview uses sample data only |
| Content | Plain text only. Reject `<script`, `<iframe`, `javascript:`, `data:` URLs, any HTML tag (`<[a-zA-Z/!]`), NUL and control characters other than newline and tab. The frontend renders as text (no `dangerouslySetInnerHTML`) |
| Limits | name 1-120; subject ≤ 250 (email, Teams), empty for WhatsApp; body ≤ 5,000 (email, Teams), ≤ 4,096 (WhatsApp); ≤ 50 placeholders per template |
| Escaping | The renderer substitutes values as text; values are not re-scanned for placeholders (no recursive expansion) |
| Preview | Fixed sample dataset in code (the source `SAMPLE_VARIABLES` values); accepts no record id; makes no DB write and no outbound call (a test asserts the email module and HTTP clients are never called) |
| Status | New templates start `inactive` (D11); inactive templates are listed for managers and will not be offered by WP-19 |
| Versions | Every create/update/status change writes a `communication-templates@v…` snapshot carrying `templateId`; template history reads those |
| Stale edits | `expectedRevision` per template, checked under the document row lock; unrelated templates do not conflict |
| Delete | none; deactivate instead (D11) |
| Audit | `crm.template.created/updated/activated/deactivated` with name, channel, category and a body change summary (length and placeholders, not the full text) |
| Scope | Company-wide, managed by `crm.settings.manage` (D8). The source `roleAccess` is role-name based and not ported; `departmentAccess`/`teamAccess` are not ported in WP-18 unless D8 says otherwise |
| Secrets | Templates never carry provider settings; responses contain none |

---

## 10. Unified audit-reader design

- **Sources.** Apex: `ActivityLog` where `action IN (catalogue)` (exact list, index-usable, never a prefix scan). Legacy: `SalesCrmLegacyAuditLog` (every row is CRM). Exclusions per rule 7.6.
- **Catalogue.** `audit-catalogue.ts` lists every Apex `crm.*` action (52 lifecycle + 11 in A31 + 6 new WP-18 actions) and the 44 legacy actions, each with label, entity type and scope class (`actor` or `company-only`). A unit test fails if any `audit.record({ action })` in the CRM module is missing from the catalogue.
- **Scope.** `buildAuditWhere(user, 'userId')` → actor id set (or `{}` for COMPANY). Legacy rows with `userId null` only under COMPANY. Applied to data, count and detail queries.
- **Paging.** Keyset cursor `base64({t: createdAt, s: source, id})`. Each page queries both stores with `(createdAt, sourceRank, id) < cursor`, ordered desc, `limit + 1` each, merges in memory and returns `limit`. Deterministic with ties.
- **Counts.** Count both stores with the same `WHERE`, capped at 10,001 each (`totalCapped`), D14.
- **Actors without N+1.** Collect the page's actor ids; one `user.findMany` for Apex ids; one `salesCrmLegacyUserMap.findMany` for legacy ids without an Apex user. Display: the Apex name; else "Legacy user: {legacyFullName}"; else "Unknown legacy user"; system rows "System". No email is returned.
- **Provenance.** `source`; original `legacyId` and `migrationBatchId` in the detail for COMPANY scope only.
- **Immutability.** Read-only service; no write path touches either store.
- **Redaction.** Section 7 rule 5, applied recursively at read time to both stores (legacy rows were never sanitised at write time).
- **Direct access.** `records/:recordId` decodes the source prefix and re-runs the scoped `WHERE` with the id; anything else is 404.
- **Export.** Not in WP-18 (D6): an export multiplies the redaction and scope surface, and there is no source export to keep parity with.

---

## 11. Frontend plan

- **Route activation.** `crm-routes.ts` Settings `migrated: true`; nav shows when the entitlement has either action (unchanged gate). Update `crm-routes.test.ts`.
- **Workspace.** Rewrite `SalesCrmSettings.tsx` as a tab shell (side list at ≥1024 px, horizontally scrollable tab bar below) whose tabs come from actions: Configuration, Company profile, Templates (`crm.settings.manage`); Audit (`crm.audit.view`); Users & Access link (shown with `crm.access.admin`, no role-name check); Import link to Database (`database.import`). Integrations and Backup tabs are absent (WP-19, D10). The overview is the first allowed tab.
- **Configuration tab.** Reuse A08's structured form, split into `configuration/SlaSection`, `RulesSection`, `ImportMappingsSection`, `InvoiceSection`, `VocabularyReadOnly`; version badge; "Save" opens a reason dialog (`CrmDialog`); a 409 opens a stale dialog offering "Reload latest" (after confirming that local edits are discarded) or "Keep my draft" (shows the draft beside the latest values).
- **Version history dialog.** `CrmDialog` listing versions with who, when and reason; view a snapshot (read-only diff against current); "Restore" with reason and confirmation.
- **Company profile tab.** Form with an IANA time-zone select, currency select, stale handling as above, history list.
- **Templates tab.** Port S20, split into `TemplateList`, `TemplateFilters`, `TemplateEditorDialog`, `PlaceholderPicker`, `TemplatePreviewDialog`, `TemplateHistoryDialog`; activate/deactivate toggle with confirmation; no delete; server validation errors shown per field; preview calls the preview route.
- **Audit tab.** Repoint A09's filters to the server query (date range, actor, action, entity type, entity id, source); cursor "Load more" plus count text ("1,234 events" or "10,000+ events"); a row opens `AuditDetailDialog` with a redacted JSON viewer ("Hidden" chips with the reason).
- **States.** `LoadingSkeleton`, `EmptyState`, `ErrorPanel` with retry, `ForbiddenPanel` on 403, toast on save.
- **Responsive.** 375/768/1280: no page overflow; tables scroll inside their container; dialogs full-screen below 640 px; WP-18 controls ≥ 44 px on mobile (shared dialog buttons stay with WP-20 unless WP-18 acceptance fails, section 16).
- **Keyboard.** Tabs use roving `tabindex` with arrow keys; dialogs via `CrmDialog` (focus trap, Escape, focus return, close on revocation).
- **Account switch.** Query keys include the user id; the workspace remounts on user change (WP-17 pattern), so nothing from the previous account remains.
- **Revocation.** The next 403 closes dialogs and shows the access message; drafts are not resent.
- **Browser stores.** Mounted tabs stop importing `settings-store` and `useAuditLogs`; the files remain until removal is approved (R28, R29).

---

## 12. File-level implementation map

Backend (`backend/src/modules/business/sales-crm/`):

| File | New/changed | Content |
|---|---|---|
| `settings/settings-documents.repository.ts` | new | current/snapshot read-write, key helpers, immutability guard |
| `settings/crm-configuration.defaults.ts` | new | ported defaults (minus `role_permissions`) |
| `settings/crm-configuration.schema.ts` | new | per-key validation, read-only/retired/secret rules |
| `settings/crm-configuration.service.ts` | new | get, update, versions, restore |
| `settings/company-profile.service.ts` | new | get, update, versions |
| `settings/settings.controller.ts` | new | routes 1-8 |
| `settings/dto/settings.dto.ts` | new | DTOs |
| `templates/template-catalog.ts` | new | channels, categories, placeholders, limits |
| `templates/template-renderer.ts` | new | pure render + placeholder scan |
| `templates/template-validation.ts` | new | content and limits |
| `templates/templates.service.ts` | new | CRUD, status, versions, preview |
| `templates/templates.controller.ts` | new | routes 9-16 |
| `templates/dto/template.dto.ts` | new | DTOs |
| `audit/audit-catalogue.ts` | new | catalogue |
| `audit/audit-redaction.ts` | new | read-time redaction |
| `audit/audit-reader.service.ts` | new | merged keyset reader |
| `audit/audit.controller.ts` | new | routes 17-19 |
| `audit/dto/audit-query.dto.ts` | new | DTOs |
| `common/sales-crm-errors.ts` | changed | new codes (cumulative per commit) |
| `common/sales-crm-row-locks.ts` | changed | configuration-row lock |
| `sales-crm.module.ts` | changed | register controllers/providers (cumulative per commit) |
| `backend/src/common/services/sales-access.service.ts` | changed (D7) | `buildAuditWhere` level from the entitlement scope |

Frontend:

| File | New/changed |
|---|---|
| `platforms/business/sales-crm/shared/frontend/api/sales-crm-settings-api.ts` | new (configuration, profile, templates) |
| `.../shared/frontend/api/sales-crm-audit-api.ts` | new |
| `.../shared/frontend/api/index.ts`, `shared/frontend/index.ts` | changed (exports) |
| `.../settings/frontend/components/SalesCrmSettings.tsx` | rewritten shell |
| `.../settings/frontend/components/configuration/*` | from A08, split |
| `.../settings/frontend/components/company/CompanyProfileTab.tsx`, `CompanyHistoryDialog.tsx` | new (from A07/S17) |
| `.../settings/frontend/components/templates/*` | ported from S20 |
| `.../settings/frontend/components/audit/AuditTab.tsx`, `AuditFilters.tsx`, `AuditDetailDialog.tsx` | from A09 |
| `.../settings/frontend/components/common/ReasonDialog.tsx`, `StaleEditDialog.tsx`, `VersionHistoryDialog.tsx` | new (on `CrmDialog`) |
| `.../settings/frontend/styles/settings.module.css` | changed (new classes only) |
| `.../settings/docs/README.md` | changed |
| `.../shell/frontend/lib/crm-routes.ts`, `__tests__/crm-routes.test.ts` | changed |

Tests: `backend/test/unit/sales-crm-wp18-{config,company-profile,settings-api,templates,template-render,templates-api,audit-scope,audit-redaction,audit-merge,audit-api,catalogue}.spec.ts`; `backend/test/integration-pg/s18-sales-crm-settings.int-spec.ts`; `shared/frontend/api/__tests__/settings-audit-api.test.ts`; `settings/frontend/__tests__/*.test.tsx`.

No change to `schema.prisma`, migrations, `package.json` or lockfiles.

---

## 13. Test and browser matrix

| Layer | Cases |
|---|---|
| Pure configuration | defaults parity with S03 (minus the retired key); every key's bounds; unknown key; read-only key; retired key; nested secret key; size cap |
| Pure templates | renderer parity with S31 for all 21 kept keys; unknown key error; unbalanced braces; no recursive expansion; HTML/script/`javascript:` rejection; control characters; per-channel length limits; WhatsApp subject must be empty |
| DTO | required `expectedVersion`/`expectedRevision`/`expectedUpdatedAt`/`reason`; unknown fields rejected; id format; date range ≤ 366 days; limit bounds |
| Authorization metadata | each controller method carries `RequireSalesCrmAccess` + the right action (reflection test, as in earlier WPs) |
| Scope and IDOR | the section 7 matrix for Super Admin, Admin, Manager (own + managed department), TL, Employee, Intern, settings-only, audit-only, neither, revoked, expired, explicit deny; out-of-scope `actorId` empty; out-of-scope `recordId` 404; legacy null-actor rows hidden below COMPANY; counts equal visible rows |
| Merge | interleaved timestamps across stores; equal timestamps; cursor stability across inserts; legacy-only and Apex-only pages; unmapped legacy actor labels; system rows |
| Redaction | contact/money/budget/trainer-budget fields at depth 1-4 in before/after/metadata for both stores, with and without each action; secrets always; IP/UA only for COMPANY; admin sees field values but never secrets |
| Concurrency (real PostgreSQL) | simultaneous configuration updates, profile updates, updates of the same template, updates of different templates (both succeed), restore vs update; snapshot and audit counts match the winners |
| Restore / history | restore produces N+1 and never edits K; restore drops now-read-only keys; snapshots survive deleting the editor (lifecycle simulation: `ActivityLog` rows removed, snapshots kept) |
| No outbound | preview and every template route with spies on the email module and HTTP adapters: zero calls |
| API (supertest) | every route: 200, 400, 403, 404, 409 shapes and codes |
| Frontend components | tab gating per action; stale dialog; reason dialog; history and restore; template editor validation; preview; audit filters to query; detail dialog "Hidden"; loading/empty/error/forbidden |
| Browser (375, 768, 1280) | no page overflow; 44 px WP-18 controls on mobile; focus trap/Escape/return in every dialog; account switch shows nothing from the previous user; mid-session removal of `crm.settings.manage` refuses the next save with the access message |
| Performance | section 14 |
| Parity | renderer and configuration defaults against the source (rows above) |
| Regression gates | full backend (four shards), frontend suites, backend typecheck + build, frontend typecheck + build, `prisma validate`, architecture boundaries, changed-file lint |

---

## 14. Performance targets

Measured on the local backend against a disposable PostgreSQL schema seeded with 1,000,000 `ActivityLog` rows (250,000 CRM catalogue rows across 300 users) and 10,000 legacy rows.

| Call | p95 target |
|---|---|
| `GET settings/configuration`, `company-profile`, `templates/catalog` | ≤ 150 ms |
| `GET templates` (200 templates) | ≤ 200 ms |
| Settings/template writes | ≤ 400 ms |
| Template preview | ≤ 100 ms |
| `GET audit`, page of 50, COMPANY, no filter, with capped count | ≤ 700 ms |
| `GET audit`, page of 50, DEPARTMENT (40 actors) | ≤ 500 ms |
| `GET audit/filter-options` | ≤ 300 ms |
| `GET audit/records/:id` | ≤ 150 ms |

If the audit targets fail with the existing single-column indexes, the fallback is a composite index `(action, createdAt, id)`. That is a schema change and comes back to you as a decision; it is not assumed.

---

## 15. Implementation slices (6 local commits)

Each commit: explicit-path staging, built and tested from an exported copy of that exact cumulative state before committing, nothing pushed. Shared files written in the cumulative variant for each commit: `sales-crm.module.ts`, `common/sales-crm-errors.ts`, `shared/frontend/api/index.ts`, `shared/frontend/index.ts`.

| # | Commit | Files | Prereq | Behaviour | Tests | Rollback |
|---|---|---|---|---|---|---|
| 1 | `feat(sales-crm): add settings configuration backend` | `settings/*`, `common/sales-crm-row-locks.ts`, `common/sales-crm-errors.ts` (settings codes), `sales-crm.module.ts` (settings), `test/unit/sales-crm-wp18-{config,company-profile,settings-api}.spec.ts`, `test/integration-pg/s18-sales-crm-settings.int-spec.ts` (configuration + profile cases) | D1, D4, D5 | routes 1-8 | unit, API, PG | revert the commit; nothing is written until the routes are used |
| 2 | `feat(sales-crm): add templates backend` | `templates/*`, errors (template codes), module (templates), `wp18-{templates,template-render,templates-api}.spec.ts`, PG spec (template cases) | 1, D2, D8, D9, D11 | routes 9-16 | unit, parity, no-outbound, PG | revert |
| 3 | `feat(sales-crm): add scoped audit reader` | `audit/*`, errors (audit codes), module (audit), `common/services/sales-access.service.ts` (D7), `wp18-{audit-scope,audit-redaction,audit-merge,audit-api,catalogue}.spec.ts`, WP-16 dashboard spec updates if D7 changes outcomes | D6, D7, D13, D14 | routes 17-19 | unit, API, performance seed run | revert; the dashboard returns to the role-based level |
| 4 | `feat(sales-crm): add settings api clients` | `shared/frontend/api/sales-crm-{settings,audit}-api.ts`, both index files, `__tests__/settings-audit-api.test.ts` | 1-3 | typed clients | client tests | revert |
| 5 | `feat(sales-crm): activate settings workspace` | `settings/frontend/**`, `settings/docs/README.md`, `shell/frontend/lib/crm-routes.ts`, `crm-routes.test.ts` | 4, D10, D12 | live Settings | component + browser | revert (route back to preview) |
| 6 | `docs(sales-crm): settings audit and template contract` | `docs/sales-crm-migration/phase-2/WP-18-CONTRACT.md` | 1-5 | documentation | — | revert |

Per-commit gate: backend typecheck/build (1-3), that commit's unit specs, the Sales CRM backend suites, `prisma validate`, architecture check, changed-file lint; frontend typecheck/build and suites (4-5). The full regression and browser run happen on commit 5's state before any commit is created, and each exported state reruns the suites it touches.

This plan file and a later pre-commit report stay untracked unless you say otherwise.

---

## 16. Risks and rollback

| Risk | Mitigation |
|---|---|
| Audit leaks via nested payloads | recursive read-time redaction for both stores; tests per field class and depth |
| Shared `ActivityLog` contains non-CRM rows | exact `action IN catalogue`; catalogue completeness test |
| D7 changes Dashboard duplicate counts for people with an overridden scope | rerun the WP-16 suites; listed in the pre-commit report |
| Audit performance on 1M rows without a composite index | measured; the fallback index is a separate decision |
| Snapshot rows in a "current config" table confuse later code | keys namespaced with `@v`; the repository is the only accessor; a test forbids direct `salesCrmConfiguration` access outside it |
| Editable configuration keys look authoritative but are not enforced | D4 label; vocabulary keys read-only |
| Template rendering with real data (WP-19) leaks contact fields | placeholder sensitivity tags handed to WP-19 |
| Shared dialog buttons are 38 px below 1024 px | WP-20 item; WP-18 checks its own controls; if a WP-18 acceptance check fails because of the shared dialog, I stop and ask |
| Rollback | every slice reverts independently; no schema or data migration; reverting 5 restores the preview |

---

## 17. Decisions required from you

| ID | Decision | Options | Recommendation |
|---|---|---|---|
| D1 | Where configuration and profile versions live | A: immutable snapshot rows in `SalesCrmConfiguration` (no schema change). B: new version model (schema change) | **A** |
| D2 | Where templates live | A: one `communication-templates` document in `SalesCrmConfiguration` with per-template revisions (no schema change). B: new `SalesCrmCommunicationTemplate` model (schema change) | **A** |
| D3 | Interns and the two actions | A: add both to `INTERN_EXCLUDED_ACTIONS`. B: leave both grantable. C: exclude `crm.settings.manage` only | **C** (interns may still read their own audit rows if granted) |
| D4 | Configuration keys nothing enforces (SLA, rules, mappings, form/proposal templates, invoice) | A: editable, labelled "Reference only: not yet enforced". B: hidden until a consumer exists | **A** |
| D5 | Who can read the configuration and company profile | A: any CRM user (`crm.workspace.open`, source parity). B: `crm.settings.manage` only | **A** |
| D6 | Audit export | A: defer (no export in WP-18). B: include, logged via WP-15 | **A** |
| D7 | Audit scope level | A: from the entitlement scope (honours scope overrides, no role-name check). B: keep the current role-name ladder | **A** |
| D8 | Template visibility | A: company-wide. B: add department/team targeting now | **A** |
| D9 | Template channels and placeholders | A: email, WhatsApp, Teams; 21 placeholders (drop `custom_field`). B: all five source channels and 22 placeholders | **A** |
| D10 | Backup tab | A: drop it (Apex backup-vault owns backups). B: link to backup-vault for admins | **A** |
| D11 | Template seeds, initial status and deletion | A: start empty, new templates inactive, no hard delete. B: as A but seed the 6 source sample templates as inactive | **A** (B is fine if you want examples) |
| D12 | "My profile" and "My password" sections | A: remove from CRM settings. B: replace with a link to the Apex profile page | **B** |
| D13 | Access-change audit, Apex operational events, legacy identity events | A: exclude the first two; legacy `auth/user/rbac/department/team` rows COMPANY-only. B: also include access changes for COMPANY scope | **A** |
| D14 | Audit totals | A: exact count capped at 10,000+. B: exact always | **A** |

None of these blocks starting once answered. D1 and D2 decide whether any schema change is needed (none under the recommendations).

### Answers recorded (17 November 2026)

| ID | Answer | Effect on the plan |
|---|---|---|
| D1 | A | Snapshot rows in `SalesCrmConfiguration`; no schema change |
| D2 | A | Template document in `SalesCrmConfiguration`; no schema change |
| D3 | B | `INTERN_EXCLUDED_ACTIONS` remains unchanged. Interns receive either action only when explicitly granted through Sales CRM access, and audit visibility follows their evaluated scope. Settings and templates are company-wide, so `crm.settings.manage` permits changes for everyone |
| D4 | A | Editable keys labelled "Reference only: not yet enforced" |
| D5 | A | Configuration and profile readable with `crm.workspace.open` |
| D6 | A | No audit export in WP-18 |
| D7 | A | `buildAuditWhere` uses entitlement scope; WP-16 suites rerun |
| D8 | A | Templates company-wide |
| D9 | A | Email, WhatsApp and Teams; 21 placeholders |
| D10 | A | No Backup tab; Apex backup-vault owns backups |
| D11 | A | Start empty, new templates inactive and no hard delete |
| D12 | B | Link to the Apex profile page in place of the two sections |
| D13 | A | Access changes and operational events excluded; legacy identity rows COMPANY-only |
| D14 | A | Count capped at 10,000+ |

---

## 18. Definition of done

1. Routes 1-19 implemented exactly as section 6, each with action metadata, scope, validation, error codes and tests.
2. No outbound communication possible from any WP-18 route (tested).
3. Every configuration, profile and template change is atomic with its snapshot and audit row; no blind last-write-wins; concurrency proven on real PostgreSQL.
4. Snapshots are immutable and survive permanent deletion of their author.
5. The audit reader merges both stores deterministically, applies entitlement scope before counts and paging, redacts nested sensitive data, returns 404 for out-of-scope ids and meets section 14.
6. Settings workspace live (`migrated: true`), tabs gated only by actions, all states, 375/768/1280 checks, keyboard and dialog behaviour, account switch and mid-session revocation verified in a browser.
7. No role-name authorization added; the two existing role-name checks in settings removed.
8. Full backend and frontend regression, typechecks, builds, `prisma validate`, architecture boundaries and changed-file lint pass; no Prisma, migration or dependency change.
9. Six local commits, each verified from its exported state; nothing pushed; untracked files untouched.
10. Carry-forward items below remain separate.

### Carry-forward (not in WP-18)

- `shell/frontend/lib/theme.tsx` lint error (unrelated, pre-existing).
- Shared dialog buttons at 38 px below 1024 px: WP-20 accessibility, unless WP-18 reuse fails its own acceptance.
- Older tests that depend on `backend/.env`.
- WP-19: communication adapters, outbound delivery, Integrations tab, template use in the composer with per-viewer redaction.
- WP-20: shell notification bell, real-time sync, shell completion, removal of the Topbar's browser `logAction`.
- WP-21/22: import of the 513 legacy audit rows and any legacy configuration/profile rows; reconciliation.
- WP-23: legacy-column contraction.
- WP-24: staging rehearsal and acceptance.
