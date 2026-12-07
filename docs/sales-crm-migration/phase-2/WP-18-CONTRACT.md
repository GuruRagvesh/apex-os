# WP-18 Sales CRM Settings, Audit and Templates: final contract

Status: **implemented** (slices 1-5). This document records the contract as it is in the code, not as it was planned.
Where the code differs from `WP-18-IMPLEMENTATION-PLAN.md`, the code is authoritative and the difference is called out.

| Commit on `feat/sales-crm-access-foundation` | Slice |
|---|---|
| `eb342628 feat(sales-crm): add settings configuration backend` | 1: routes 1-8 |
| `a80050c6 feat(sales-crm): add templates backend` | 2: routes 9-16 |
| `93880338 feat(sales-crm): add scoped audit reader` | 3: routes 17-19, D7 |
| `f4331c47 feat(sales-crm): add settings api clients` | 4: frontend clients |
| `9bf4fc71 feat(sales-crm): activate settings workspace` | 5: live `/sales-crm/settings` |

The unrelated `a14a1af1 chore(frontend): upgrade Next.js security patch` sits between slices 2 and 3 in that chain.

---

## 1. Scope and ownership

WP-18 owns:

- the Sales CRM configuration (reference settings and read-only vocabularies), its version history and restore;
- the shared company profile and its version history;
- communication-template configuration (catalogue, CRUD without delete, status, revisions, preview);
- the scoped, merged audit reader over current and legacy audit rows;
- the live Settings workspace and its tabs;
- the actions `crm.settings.manage` and `crm.audit.view` as used by these routes.

Explicitly **not** in WP-18:

| Area | Owner |
|---|---|
| Outbound delivery (email, WhatsApp, Teams), communication adapters, Integrations tab, template use in a composer with per-viewer redaction of real data | WP-19 |
| Shell notification bell, real-time sync of settings, shell completion and accessibility, removal of the Topbar's browser `logAction` | WP-20 |
| Import of the 513 legacy audit rows and any legacy configuration/profile rows; reconciliation | WP-21 / WP-22 |
| Contraction of legacy columns | WP-23 |
| Staging rehearsal and acceptance | WP-24 |

No WP-18 route sends, schedules or queues any message, and no WP-18 route calls an outbound HTTP adapter.

---

## 2. Final route matrix

Every route is under the global `/api` prefix, carries `@RequireSalesCrmAccess()` (JWT + Sales CRM workspace access,
evaluated per request) plus the action shown, and runs through the global `ValidationPipe`
(`whitelist`, `transform`, `forbidNonWhitelisted`), so unknown body or query fields are a 400.

"Generic 400" below means a class-validator rejection (no `SALES_CRM_*` code).

### 2.1 Settings (`settings/settings.controller.ts`)

| # | Method and path | Action | DTO | Stale guard | Idempotency | Response | Errors |
|---|---|---|---|---|---|---|---|
| 1 | `GET /sales-crm/settings/configuration` | `crm.workspace.open` (D5) | none | — | — | `{ key, version, updatedAt, updatedBy:{id,name}\|null, editable, readOnly, defaultedKeys }`; version 0 and defaults before the first save | 403 access codes |
| 2 | `PUT /sales-crm/settings/configuration` | `crm.settings.manage` | `UpdateConfigurationDto { expectedVersion:int 0-999999 (required), reason? (single line, ≤500), config:object (required) }` | `expectedVersion` must equal the current version (0 when no row) | — (a retry after success is a 409 whose `currentVersion` is the caller's own new version) | as route 1 | `SALES_CRM_REASON_REQUIRED`, `SALES_CRM_SETTINGS_READ_ONLY_KEY`, `SALES_CRM_SETTINGS_INVALID`, `SALES_CRM_SETTINGS_STALE`, generic 400 |
| 3 | `GET /sales-crm/settings/configuration/versions?cursor&limit` | `crm.settings.manage` | `SettingsVersionsQueryDto { cursor?:int ≥1, limit:int 1-50 = 20 }` | — | — | `{ items:[{version, changedAt, changedBy, reason, changeType, restoredFromVersion}], nextCursor }` newest first | generic 400 |
| 4 | `GET /sales-crm/settings/configuration/versions/:version` | `crm.settings.manage` | `SettingsVersionParamDto { version:int 1-999999 }` | — | — | history entry + `snapshot` (editable keys, revalidated) | `SALES_CRM_VERSION_NOT_FOUND`, generic 400 |
| 5 | `POST /sales-crm/settings/configuration/versions/:version/restore` (200) | `crm.settings.manage` | `RestoreConfigurationDto { expectedVersion (required), reason? }` | `expectedVersion` | optional `X-Idempotency-Key` (8-200 chars `[A-Za-z0-9._:-]`) | as route 1 plus `droppedKeys` | `SALES_CRM_REASON_REQUIRED`, `SALES_CRM_VERSION_NOT_FOUND`, `SALES_CRM_SETTINGS_STALE`, `SALES_CRM_IDEMPOTENCY_CONFLICT`, generic 400 |
| 6 | `GET /sales-crm/settings/company-profile` | `crm.workspace.open` (D5) | none | — | — | `{ exists:true, companyName, companyAddress, timezone, currency, contactDetails, updatedAt, updatedBy }` or `{ exists:false }` | 403 access codes |
| 7 | `PUT /sales-crm/settings/company-profile` | `crm.settings.manage` | `UpdateCompanyProfileDto` (section 5) | `expectedUpdatedAt` (ISO, or `null` when no profile exists) | — | as route 6 | `SALES_CRM_REASON_REQUIRED`, `SALES_CRM_SETTINGS_INVALID` (time zone), `SALES_CRM_SETTINGS_STALE` (with `currentUpdatedAt`), generic 400 |
| 8 | `GET /sales-crm/settings/company-profile/versions?cursor&limit` | `crm.settings.manage` | `SettingsVersionsQueryDto` | — | — | history entries with `snapshot` | generic 400 |

### 2.2 Templates (`templates/templates.controller.ts`, class-level `crm.settings.manage`)

| # | Method and path | DTO | Stale guard | Idempotency | Response | Errors |
|---|---|---|---|---|---|---|
| 9 | `GET /sales-crm/settings/templates/catalog` | none | — | — | `{ channels:[{key,label,hasSubject,bodyMax,categories:[{key,label}]}], placeholders:[{key,label,description,sensitivity}], limits }` | — |
| 10 | `GET /sales-crm/settings/templates?channel&category&status&search&page&pageSize` | `TemplateListQueryDto` (enums; `search` trimmed ≤100; `page` 1-10000 = 1; `pageSize` 1-50 = 25) | — | — | `{ items:[{id,name,channel,category,status,revision,updatedAt,updatedBy}], total, page, pageSize }` (no body) | generic 400 |
| 11 | `GET /sales-crm/settings/templates/:id` | `TemplateIdParamDto { id: IsCrmId }` | — | — | full template incl. `subject`, `body`, `placeholders`, `createdBy` | `SALES_CRM_TEMPLATE_NOT_FOUND`, generic 400 |
| 12 | `POST /sales-crm/settings/templates` (201) | `CreateTemplateDto { name 1-120, channel, category, subject?, body, reason? }` | — | optional `X-Idempotency-Key` | template, `status:'inactive'`, `revision:1` | `SALES_CRM_SETTINGS_INVALID`, `SALES_CRM_TEMPLATE_CONTENT_REJECTED`, `SALES_CRM_TEMPLATE_PLACEHOLDER_UNKNOWN` (`keys`), `SALES_CRM_TEMPLATE_NAME_TAKEN`, `SALES_CRM_IDEMPOTENCY_CONFLICT`, generic 400 |
| 13 | `PUT /sales-crm/settings/templates/:id` | `UpdateTemplateDto` = create fields + `expectedRevision:int ≥1` (required) | per-template `expectedRevision` | — | template (revision + 1, or unchanged on a no-op) | as 12 plus `SALES_CRM_TEMPLATE_NOT_FOUND`, `SALES_CRM_SETTINGS_STALE` (`currentRevision`) |
| 14 | `POST /sales-crm/settings/templates/:id/status` (200) | `TemplateStatusDto { status:'active'\|'inactive', expectedRevision (required), reason? }` | `expectedRevision`, unless the status is already the target (no-op 200) | — | template | `SALES_CRM_TEMPLATE_NOT_FOUND`, `SALES_CRM_SETTINGS_STALE`, generic 400 |
| 15 | `GET /sales-crm/settings/templates/:id/versions?cursor&limit` | `TemplateVersionsQueryDto { cursor?, limit 1-50 = 20 }` | — | — | `{ items:[{revision, changedAt, changedBy, changeType, reason, name, channel, category, subject, body, status}], nextCursor }`; the cursor is opaque | `SALES_CRM_TEMPLATE_NOT_FOUND`, generic 400 |
| 16 | `POST /sales-crm/settings/templates/preview` (200) | `PreviewTemplateDto { templateId? } \| { channel, subject?, body }` | — | — | `{ subject, body, placeholdersUsed }` | `SALES_CRM_SETTINGS_INVALID` (both or neither given), `SALES_CRM_TEMPLATE_NOT_FOUND`, `SALES_CRM_TEMPLATE_CONTENT_REJECTED`, `SALES_CRM_TEMPLATE_PLACEHOLDER_UNKNOWN`, generic 400 |

There is no template delete route (D11). `catalog` and `preview` are declared before `:id`.

### 2.3 Audit (`audit/audit.controller.ts`, class-level `crm.audit.view`)

| # | Method and path | DTO | Response | Errors |
|---|---|---|---|---|
| 17 | `GET /sales-crm/audit?from&to&actorId&action&entityType&entityId&source&cursor&limit` | `AuditQueryDto`: `from`/`to` strict ISO; `actorId` IsCrmId; `action` ∈ catalogue (Apex or legacy); `entityType` ∈ catalogue entity types; `entityId` ≤100 `[A-Za-z0-9_.:-]`; `source` `all\|apex\|legacy` = `all`; `cursor` ≤400 base64url; `limit` 1-100 = 50 | `{ items:[AuditSummary], nextCursor, total, totalCapped }` | `SALES_CRM_AUDIT_QUERY_INVALID` (range > 366 days, `from` after `to`, bad cursor), generic 400 |
| 18 | `GET /sales-crm/audit/filter-options` | none | `{ actors, actions, entityTypes, sources }` | — |
| 19 | `GET /sales-crm/audit/records/:recordId` | `AuditRecordParamDto { recordId: ^(apex\|legacy)\.[A-Za-z0-9_-]{1,64}$ }` | `AuditSummary` + redacted `before`, `after`, `metadata`, `ipAddress`, `userAgent` | `SALES_CRM_AUDIT_NOT_FOUND`, generic 400 |

`AuditSummary = { recordId, source, occurredAt, action, actionLabel, entityType, entityId, status, actor:{ kind:'apex'|'legacy'|'unknown'|'system', id?, name } }`.
There is no export route (D6).

**Route total: 19** (8 settings, 8 templates, 3 audit).

---

## 3. Access-control matrix

| Capability | Requirement | Notes |
|---|---|---|
| Any WP-18 route | Sales CRM workspace access (guard re-evaluates the entitlement from the database on every request) | No access, scheduled or expired: 403 `SALES_CRM_ACCESS_DENIED` / `_SCHEDULED` / `_EXPIRED` |
| Read configuration and company profile (routes 1, 6) | `crm.workspace.open` | Every CRM user (D5, source parity) |
| Change configuration, profile, templates; read their histories (2-5, 7-16) | `crm.settings.manage` | Missing: 403 `SALES_CRM_ACTION_REQUIRED` |
| Read the audit trail (17-19) | `crm.audit.view` | Rows limited by the audit scope below |
| Users & Roles link in Settings | `crm.access.admin` | Admin-only action (`ADMIN_ONLY_ACTIONS`); the old role-name check was removed |
| Import link in Settings | `database.import` | Intern-excluded action; the import itself is the WP-15 Database flow |

Where the actions come from (unchanged by WP-18): Admin and Super Admin hold every action with COMPANY scope;
`crm.settings.manage` comes from the SYSTEM_ADMINISTRATION function; `crm.audit.view` from LEADERSHIP or
SYSTEM_ADMINISTRATION; both can also be granted by an `ALLOW` override and removed by a `DENY` override, and an
explicit deny of workspace access removes everything.

**Audit scope (D7).** `SalesAccessService.resolveAuditScope` returns the evaluated entitlement scope (overrides
included) when the person holds `crm.audit.view`, otherwise null (fail closed; the reader answers 404).
`buildAuditWhere` (also used by the WP-16 dashboard) now uses it. No role name is read. `auditScopeLevel` remains only
as a documented source-parity reference.

| Scope | Sees rows performed by |
|---|---|
| COMPANY | everyone, plus legacy rows without an Apex actor (unmapped former users, system rows) and legacy identity events |
| DEPARTMENT | users whose Apex department is one of the scope departments, and the caller |
| TEAM | members and team leads of the scope teams, and the caller |
| OWN | the caller only |

**Interns (D3 B).** `INTERN_EXCLUDED_ACTIONS` is unchanged. An intern gets `crm.settings.manage` or `crm.audit.view`
only when explicitly granted, and then sees audit rows only within their evaluated scope.

**Mid-session revocation.** The guard re-reads the entitlement on every call, so the next request after a change is
refused. In the browser, every WP-18 dialog is a `CrmDialog` with `requiredAction` and closes when the action
disappears; the Sales CRM layout re-reads access after a refused request, updates the menu and shows
"Your Sales CRM permissions changed"; Settings tabs are recomputed from the new actions.

---

## 4. Configuration contract

Storage: the current document is the `SalesCrmConfiguration` row with `key='default'`.

| Group | Keys | Behaviour |
|---|---|---|
| Editable, reference only (D4) | `sla_profile_sharing`, `sla_req_response`, `sla_follow_up`, `sla_payment_follow_up`, `sla_sourcing`, `sla_rules`, `duplicate_rules`, `follow_up_rules`, `notification_rules`, `import_mappings`, `form_templates`, `proposal_templates`, `invoice_settings` | Stored and versioned; no Sales CRM workflow enforces them yet; the UI labels them "Reference only: not yet enforced" |
| Read-only | `lead_statuses`, `pipeline_stages`, `requirement_statuses`, `deal_statuses`, `payment_statuses`, `service_lines` | Served from Apex constants (`LEAD_STAGES`, the source pipeline list, `REQUIREMENT_STATUSES`, `DEAL_STAGES`, `DEAL_PAYMENT_STATUSES`) and, for service lines, the non-archived `SalesCrmServiceLine` names (up to 500). A write that includes one is 400 `SALES_CRM_SETTINGS_READ_ONLY_KEY` with `keys` |
| Retired | `role_permissions` | Never returned; a write is 400 `SALES_CRM_SETTINGS_READ_ONLY_KEY` |

Defaults are the source `default-crm-config.ts` values minus `role_permissions`.

Strict validation (`crm-configuration.schema.ts`), all errors returned together as `SALES_CRM_SETTINGS_INVALID` with
`errors:[{path,message}]`:

- SLA hours: whole numbers 1-720.
- Rule lists: objects with exactly the declared fields (all required, no others); rule ids `[A-Za-z0-9_-]{1,64}`,
  unique per list; text single-line ≤200 without control characters. Limits: `sla_rules`, `follow_up_rules`,
  `notification_rules` ≤100; `duplicate_rules` ≤20 (`collection` ∈ leads/clients/trainers/requirements/deals,
  `fields` from email/phone/company_name/contact_name/linkedin_url/website, `action` reject|flag — `merge` is not
  accepted); `import_mappings` ≤200.
- `form_templates`, `proposal_templates`: ≤50 non-empty strings ≤200.
- `invoice_settings`: `prefix` ≤10, `next_number` 1-999999999999, `tax_rate` 0-100, `currency` three letters
  (upper-cased), `payment_terms` ≤100.
- Any nested key that looks like a credential is refused; unknown keys are refused; the whole document is capped at
  256 KB.

Writes:

- **Partial updates.** `config` carries only the keys being changed; they are merged into the current editable keys.
- **First-save cleanup.** The stored current row always holds exactly the editable keys, so the first save drops any
  legacy read-only or retired keys a migrated row carried.
- **Stored values that fail validation** (for example from a migrated row) are shown with their default and listed in
  `defaultedKeys`; they are not silently kept.
- **`expectedVersion`** is required; a mismatch is 409 `SALES_CRM_SETTINGS_STALE` with `currentVersion`. The first
  save needs 0 and creates version 1. The version check runs before the no-op check.
- **No-op.** A save whose merged result equals the current editable keys writes nothing (no version, snapshot or audit
  row) and returns the current state.
- **Snapshots.** Every write inserts an immutable row `default@vNNNNNN` (version number zero-padded to six digits)
  whose `config` is `{ kind:'snapshot', documentKey, changeType, reason, restoredFromVersion?, snapshot }`; nothing
  updates or deletes a snapshot (a unit test guards the code paths).
- **Restore.** Snapshot K becomes version N+1 with `changeType:'restore'` and `restoredFromVersion:K`, even when the
  content is identical; K is never edited. Keys of K that are now read-only, retired or unknown are dropped and
  returned in `droppedKeys`.
- **Transaction.** Advisory lock `sales-crm-settings:default`, then `FOR UPDATE` on the current row, then the
  compare-and-set write, the snapshot and the audit row (`crm.settings.configuration_updated` or
  `crm.settings.configuration_restored`, entity `sales_crm.settings`/`default`, before/after of the changed keys,
  metadata `reason`, `changedKeys`, `version`, and for restore `fromVersion`, `newVersion`) in one transaction.
  No event is emitted.
- **Reason.** Required for configuration writes and restore: 3-500 characters, single line; missing or short is 400
  `SALES_CRM_REASON_REQUIRED` before any database work.

---

## 5. Company-profile contract

Table: `SalesCrmCompanyProfile`, `key='default'`; it has no version column.

| Field | Validation |
|---|---|
| `companyName` | trimmed, 1-250, single line |
| `companyAddress` | trimmed, 1-5000, tab/newline allowed, other control characters refused |
| `timezone` | trimmed, 1-100, `[A-Za-z0-9_+\-/]`, and must be accepted by the runtime's IANA zone database (else 400 `SALES_CRM_SETTINGS_INVALID`) |
| `currency` | trimmed and upper-cased, exactly three letters |
| `contactDetails` | trimmed, 1-500, tab/newline allowed |
| `expectedUpdatedAt` | required: the `updatedAt` last read (strict ISO), or `null` when no profile existed |
| `reason` | as for configuration (`SALES_CRM_REASON_REQUIRED`) |

- **Stale check.** Under the advisory lock `sales-crm-settings:company-profile`, the stored `updatedAt` is compared
  with `expectedUpdatedAt` at millisecond precision (the precision the API returns). `null` with an existing row, a
  value with no row, or a different value is 409 `SALES_CRM_SETTINGS_STALE` with `currentUpdatedAt`. The write is an
  `update` by key (the plan's `updateMany where updatedAt` was not used, so a migrated row with microsecond precision
  can never be stuck as permanently stale).
- **No-op.** Identical values write nothing.
- **History.** Each change inserts an immutable `company-profile@vNNNNNN` snapshot (next number under the same lock)
  and an audit row `crm.settings.company_profile_updated` with the changed fields. Route 8 lists the versions with
  their snapshots. **There is no profile restore route**; restore exists for the configuration only.
- **Actor deletion.** On permanent user deletion Apex moves `SalesCrmConfiguration.updatedById` and
  `SalesCrmCompanyProfile.updatedById` to the Deleted-account principal instead of deleting rows, so current documents
  and every snapshot (including template snapshots) survive; the deleted user's `ActivityLog` rows are removed by the
  Apex lifecycle, which is why history is read from snapshots, not from the audit log.

---

## 6. Template contract

- **Storage (D2).** One `SalesCrmConfiguration` row `key='communication-templates'` holding `{ templates:[…] }`; each
  template `{ id ('tpl_' + 32 hex), name, channel, category, subject, body, status, revision, createdAt, createdById,
  updatedAt, updatedById }`. At most 200 templates (a 201st is 400 `SALES_CRM_SETTINGS_INVALID`).
- **Channels (D9).** `email`, `whatsapp`, `teams` only; each has its own category list (eight each, from the source).
- **Placeholders.** The 21 source keys without `custom_field`; `email`, `phone`, `alternate_phone`, `whatsapp_number`,
  `owner_email`, `sender_email` are tagged `contact`, `deal_value` `money`, the rest `normal` (for WP-19 redaction).
- **Visibility (D8).** Company-wide; everyone with `crm.settings.manage` manages all templates.
- **Lifecycle (D11).** New templates start `inactive`; there is no delete; no seed templates (the store starts empty).
- **Names.** Unique per channel, case-insensitively (`TEMPLATE_NAME_TAKEN` 409); the same name may exist on another
  channel.
- **Revisions.** Updates need `expectedRevision`; status changes need it unless the template already has the target
  status (no-op 200). Different templates can be changed concurrently; each write is serialised by the document's
  advisory lock and row lock and compare-and-set on the document version.
- **Snapshots.** Each create, update or status change inserts an immutable `communication-templates@vNNNNNN` row
  holding only the changed template (with `templateId` and `changeType` `create|update|status`), not the whole
  document. Route 15 filters these by `templateId`.
- **Content.** Plain text only: tags (`<` followed by a letter, `/` or `!`), `javascript:`, `vbscript:` and `data:` are
  refused (`TEMPLATE_CONTENT_REJECTED`), as are NUL and control characters other than tab and newline (CR LF is
  normalised); name and subject are single line. Limits: name 1-120; subject ≤250 for email and Teams and must be
  empty for WhatsApp; body ≤5000 (email, Teams) or ≤4096 (WhatsApp); ≤50 placeholder occurrences.
- **Placeholders.** `{{key}}` with optional inner spaces; unknown or malformed keys are 400
  `TEMPLATE_PLACEHOLDER_UNKNOWN` listing them; unbalanced `{{`/`}}` is `TEMPLATE_CONTENT_REJECTED`.
- **Rendering.** One pass: a substituted value is never scanned again (no recursive expansion); a known key without a
  value renders `[Label]` as in the source.
- **Preview.** Fixed, obviously fictitious sample values; never a record id; writes nothing; rendered as text in the UI.
- **Audit.** `crm.template.created|updated|activated|deactivated`, entity `sales_crm.communication_template`/id,
  before/after of the changed fields, metadata `reason`, `revision`, `channel`.
- **Outbound.** None. A unit test asserts no template source imports an email, HTTP, WhatsApp, Teams, notification,
  realtime or gateway module, and none calls `fetch`, `http(s).request` or `sendMail`.

---

## 7. Audit-reader contract

- **Sources.** Apex `activity_logs` rows whose `action` is in the exact CRM catalogue **and** whose `entityType`
  starts with `sales_crm.`, merged with `sales_crm_legacy_audit_logs`.
- **Catalogue.** 67 Apex actions (`crm.<code>` for all 52 lifecycle events; `crm.master_data.created|updated|
  archived|restored`; `crm.export.generated`; `crm.import.validated|failed` (completed is a lifecycle code);
  `crm.lead.columns_updated`; the 3 settings and 4 template actions) and 42 legacy source actions with labels.
  Canonical entity types: lead, followup, requirement, deal, client, trainer, system, master_data, export,
  import_batch, lead_column_preference, settings, communication_template, identity.
- **D13 exclusions.** `SalesCrmAccessAudit`, Apex operational events and `SALES_CRM_DEPARTMENT_DEFAULT_CHANGED`
  never appear. Legacy identity events (`auth.*`, `user.*`, `rbac.*`, `department.create`, `team.create`, and
  collections users/roles/sessions/departments/teams) are COMPANY only.
- **Ordering.** `occurred_at DESC, source ASC ('apex' before 'legacy'), id DESC` with `COLLATE "C"` on ids, so the
  order does not depend on database collation.
- **Cursor.** Opaque base64url of `{ t, s, id }` where `t` is the row time with microseconds produced by SQL
  (`HH24:MI:SS.US`), never a JavaScript Date; each store is limited separately on its indexed time column and the
  two short lists are merged. Rows inserted after the first page never shift or repeat later pages.
- **Scope.** Applied in the WHERE of every data, count, option and detail query (section 3). Legacy rows without an
  Apex actor and system rows are COMPANY only. An `actorId` outside scope returns an empty page, never a 403.
- **Detail (IDOR-safe).** Same scope and catalogue predicate as the list, plus the id; out of scope, non-CRM and
  missing ids are all 404 `SALES_CRM_AUDIT_NOT_FOUND`.
- **Totals (D14).** Counted over the same predicate with each store limited to 10,001 rows; `total` is at most 10,000
  and `totalCapped` says when there are more.
- **Actors.** Apex users by name (or "Unknown user"); legacy mapped actors as Apex users; unmapped former users by
  their legacy full name or "Former CRM user"; rows with no actor as "System". The legacy e-mail column is never
  selected, so no actor e-mail is ever returned.
- **Redaction (read time, any depth).** Secrets always `[REDACTED]`, admins included; contact keys (any key containing
  email, phone, mobile or whatsapp) unless `leads.contact.view`; `amount`, `value`, `valueNext`, `dealValue`,
  `revenue`, `dealAmount` unless `deals.amount.view`; `requirementBudget`, `commercialValue`, `costPerUnit`,
  `budget` unless `requirements.budget.view`; `trainerBudget`, `trainerCost` unless `sourcing.trainer_budget.view`.
  Hidden values become `[HIDDEN]` (null stays null).
- **IP and user agent.** Returned for COMPANY scope only; otherwise `null`.
- **Filter options.** Actors in scope (COMPANY: up to 1,000 human users plus unmapped legacy names); actions, entity
  types and sources are the static catalogue, never derived from data.
- **No export** (D6).

---

## 8. Frontend contract

Route `/sales-crm/settings` is `migrated: true` in `shell/frontend/lib/crm-routes.ts` (opened with either
`crm.settings.manage` or `crm.audit.view`). Clients are published only through `@apex/sales-crm-shared/api`
(`salesCrmSettingsApi`, `salesCrmAuditApi`); the root barrel stays free of HTTP code.

- **Tabs by action only.** CRM configuration, Company profile, Templates (`crm.settings.manage`); Activity log
  (`crm.audit.view`); "Users, import and profile" (anyone who can open Settings). Without either settings action the page shows
  "Settings is not part of your Sales CRM access" and reads nothing.
- **Links.** "Open my Apex profile" → `/profile` for everyone (D12 B); "Open Apex OS Users & Roles" → `/users` only with
  `crm.access.admin`; "Go to Database" → `/sales-crm/database` only with `database.import`.
- **Configuration tab.** SLA, rule lists (one schema-driven editor), templates lists, invoice settings, read-only
  vocabularies; saves only changed keys; reason dialog; stale-edit dialog ("Reload latest" / "Keep my edits open");
  version history with restore (fresh idempotency key per restore) and `droppedKeys` notice.
- **Company profile tab.** Form, reason dialog, stale-edit dialog, version history (read-only).
- **Templates tab.** Filters, paging, editor dialog (channel-dependent subject and categories, placeholder insertion,
  server preview rendered as text, one idempotency key per create dialog), activate/deactivate with revision,
  per-template history. No delete control.
- **Activity log.** Server-side filters (last 30 days by default, range ≤366 days checked before sending), keyset
  "Load more", "More than 10,000 entries" when capped, detail dialog showing payloads as text and explaining
  `[HIDDEN]` and `[REDACTED]`.
- **Responsive and accessibility.** No page overflow at 375, 768 and 1280 px; WP-18 controls are at least 44 px tall
  below 1024 px; the audit table stacks into labelled rows below 640 px; every dialog traps focus, closes on Escape
  (except while saving) and returns focus to its opener; after a save the success notice takes focus.
- **Account switch.** The workspace is keyed by the signed-in user id and every query key includes it, so nothing of
  the previous person is shown.
- **Revocation.** Dialogs close on loss of their action; tabs are recomputed; the layout shows the access message.

The standalone CRM's browser-only panels (`ProfileSettings`, `CRMConfiguration`, `AuditLogs`, `BackupRestore`,
`ImportData`, `Integrations`, `UserManagement`, `RolePermissions`, `UserFormModal`, `lib/settings-store.ts`) remain on
disk, unmounted; removing them needs approval.

---

## 9. Error codes

| Code | HTTP | Meaning |
|---|---|---|
| `SALES_CRM_SETTINGS_STALE` | 409 | The configuration version, profile `updatedAt` or template revision changed since it was read; body carries `currentVersion`, `currentUpdatedAt` or `currentRevision` |
| `SALES_CRM_SETTINGS_INVALID` | 400 | A configuration value, the profile time zone, the template shape or count, or the preview request is not valid; `errors:[{path,message}]` |
| `SALES_CRM_SETTINGS_READ_ONLY_KEY` | 400 | The write included a read-only or retired configuration key; `keys` |
| `SALES_CRM_REASON_REQUIRED` | 400 | A configuration, restore or profile change without a reason of 3+ characters |
| `SALES_CRM_VERSION_NOT_FOUND` | 404 | The configuration version does not exist |
| `SALES_CRM_TEMPLATE_NOT_FOUND` | 404 | The template does not exist |
| `SALES_CRM_TEMPLATE_NAME_TAKEN` | 409 | Another template on the same channel has this name (case-insensitive) |
| `SALES_CRM_TEMPLATE_PLACEHOLDER_UNKNOWN` | 400 | Unknown or malformed placeholders; `keys` |
| `SALES_CRM_TEMPLATE_CONTENT_REJECTED` | 400 | HTML, script URL, control character, unbalanced braces or too many placeholders |
| `SALES_CRM_AUDIT_NOT_FOUND` | 404 | The audit record does not exist, is not a CRM row, or is outside the caller's audit scope |
| `SALES_CRM_AUDIT_QUERY_INVALID` | 400 | Date range over 366 days, `from` after `to`, or an invalid cursor |
| `SALES_CRM_IDEMPOTENCY_CONFLICT` | 409 | The idempotency key was already used for different work (existing code, reused by restore and template create) |
| `SALES_CRM_ACTION_REQUIRED` | 403 | The person lacks the route's action (existing guard code) |
| `SALES_CRM_ACCESS_DENIED` / `SALES_CRM_ACCESS_SCHEDULED` / `SALES_CRM_ACCESS_EXPIRED` | 403 | No current Sales CRM workspace access (existing guard codes) |

The first eleven were added by WP-18 (`common/sales-crm-errors.ts`). DTO rejections are plain 400s without a
`SALES_CRM_*` code. `SALES_CRM_AUDIT_QUERY_INVALID` was not in the plan; it was added for query errors the DTO cannot
express.

---

## 10. Concurrency and transaction rules

- **Lock order (never reversed):** settings advisory lock (`pg_advisory_xact_lock(hashtextextended('sales-crm-settings:'
  || name, 0))`) → `FOR UPDATE` on the document row (`lockSettingsName`, `lockSettingsDocument` in
  `common/sales-crm-row-locks.ts`). The advisory lock also serialises the very first write, when no row exists yet,
  and snapshot numbering.
- **One winner.** Concurrent writes with the same expected version or revision produce exactly one success; the rest
  are 409 with no partial write. Proven on real PostgreSQL with eight-way first saves, two-connection updates,
  eight-way profile creates, eight-way same-name template creates, same-template updates and status races.
- **Independent templates.** Concurrent updates of two different templates both succeed and neither is lost.
- **Atomicity.** Current row, snapshot and audit row commit together; a failing audit write rolls back all three
  (proven on PostgreSQL and in unit tests).
- **Idempotency.** Restore and template create accept `X-Idempotency-Key`; the key is claimed inside the write
  transaction (`runIdempotently`), so a rolled-back write never consumes it; an identical retry returns the first
  result; the same key with different content is 409 `SALES_CRM_IDEMPOTENCY_CONFLICT`.
- **No-ops.** Unchanged configuration, unchanged profile, unchanged template content and repeating a template's
  current status write nothing.

---

## 11. Idempotency header decision

The implementation uses **`X-Idempotency-Key`**. The original plan named the header `Idempotency-Key`. The existing
Sales CRM convention (lead creation, call logs, client and trainer child writes) is `X-Idempotency-Key`, the
shared parser `parseIdempotencyKey` validates it, and the backend CORS allow-list already permits it, so WP-18 follows
that convention. The difference is recorded in the controller comments and in the slice commits.

---

## 12. Data and schema

- No Prisma schema change, no migration, no dependency or lockfile change by WP-18.
- Configuration, company-profile snapshots and templates live in the existing `SalesCrmConfiguration` table (D1, D2)
  using the key scheme `default`, `communication-templates`, `default@vNNNNNN`, `company-profile@vNNNNNN`,
  `communication-templates@vNNNNNN`; the company profile stays in `SalesCrmCompanyProfile`.
- `SalesCrmLegacyAuditLog` is read only; WP-18 never writes, updates or deletes legacy audit rows.

---

## 13. Verification evidence

| Gate | Result |
|---|---|
| Slice 1 unit and API (configuration, company profile, settings API) | 122 passed |
| Slice 2 unit and API (template render, templates, templates API) | 106 passed |
| Slice 3 unit and API (audit scope, redaction, catalogue, audit API) | 46 passed; WP-02 and WP-16 suites unchanged and passing |
| All WP-18 backend unit specs together (re-run for this contract) | 10 suites, 274/274 |
| Real PostgreSQL `s18-sales-crm-settings` (configuration, profile, templates) | 15/15 |
| Real PostgreSQL `s18b-sales-crm-audit-reader` (merge, scope, paging, redaction, cap) | 14/14 |
| Sales CRM backend suites (after slice 3) | 1,824/1,826; the 2 failures are listed below |
| Frontend clients (slice 4) | 10 passed |
| Settings workspace and route tests (slice 5) | 16 + route test passed |
| Full frontend suite (main checkout) | 57 suites, 574/574 |
| Next.js 16.4.6 production build, Turbopack (main checkout) | passed, 53 routes |
| Frontend typecheck, backend typecheck and build | clean |
| Architecture test and check | 308/308, no boundary violations |
| Changed-file lint | 0 errors |

Browser matrix (local backend on a disposable PostgreSQL database, Next dev server): 375, 768 and 1280 px on all five
tabs with no page overflow; WP-18 controls ≥44 px below 1024 px; dialog focus in, Escape, focus return; a real save,
a real stale conflict (nothing overwritten), a refused HTML template body, template create and preview; mid-session
removal of `crm.settings.manage` refused the next save, closed the dialog and showed the access message; an audit-only
person (OWN) saw only the Activity log and none of the admin's rows; a settings-only person saw no Activity log.

Performance (disposable PostgreSQL, 1,000,000 `activity_logs` rows of which 250,000 CRM rows across 300 users,
10,000 legacy rows, 200 templates; p95 over 40 runs, writes over 20; existing indexes only, no composite index needed):

| Call | p95 | Target |
|---|---|---|
| GET configuration / company profile / catalog | 3.8 / 4.1 / 0.0 ms | 150 ms |
| GET templates (200) | 28.4 ms | 200 ms |
| PUT configuration / company profile / template | 15.2 / 25.5 / 39.5 ms | 400 ms |
| POST preview | 0.0 ms | 100 ms |
| GET audit, COMPANY, page 1 / page 2 | 10.7 / 11.2 ms | 700 ms |
| GET audit, DEPARTMENT (40 actors) | 86.4 ms | 500 ms |
| GET audit filter options | 4.2 ms | 300 ms |
| GET audit record | 1.0 ms | 150 ms |

Known unrelated failures (worktree only, unchanged in source): `sales-crm-wp07-common.spec.ts` "fails closed when
authenticated CRM storage is unavailable" and `sales-crm-wp12-uploads-read.spec.ts` "is 503 when storage is not
configured, and calls nothing" fail with `ExternalNetworkBlockedError` where a 503 is expected, because the worktree
has no `backend/.env` (the existing `.env` test dependence).

---

## 14. Carry-forward

- **WP-19:** communication adapters and outbound delivery, Integrations tab, template use in the composer with
  per-viewer redaction of real values (using the placeholder sensitivity tags).
- **WP-20:** shell notification bell, real-time sync, shell completion and accessibility (including the shared
  dialog buttons below 1024 px), removal of the Topbar's browser `logAction`.
- **WP-21 / WP-22:** import of the 513 legacy audit rows and any legacy configuration/profile rows; reconciliation.
- **WP-23:** legacy-column contraction.
- **WP-24:** staging rehearsal and acceptance.
- **Removal of the unmounted legacy settings panels** (needs approval).
- **Remote staging reconciliation** (section 15).

---

## 15. Operational safety

- Nothing from WP-18 has been pushed or deployed.
- `origin/staging` has diverged from the local line (48 commits not in it); local `staging` points at the feature
  head and must not be pushed, and never force-pushed, until both histories are reconciled through a reviewed
  integration PR.
