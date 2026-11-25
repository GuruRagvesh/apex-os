# WP-20 — Sales CRM Shell Completion: Implementation Plan

**Status:** PLAN ONLY. Nothing in this document has been implemented, staged, committed, pushed, fetched or deployed. No database was touched and no external service was contacted.
**Date:** 2026-11-18
**Branch of record:** `feat/sales-crm-access-foundation` (main checkout `C:\Users\LENOVO\Downloads\apex-os`, no worktree)
**Prepared from:** read-only reads of the Apex checkout, the standalone CRM (`C:\Users\LENOVO\Downloads\Pre_Sales_CRM`) and the PreSalesCRM documents folder.

---

## 1. Baseline and verified Git state

### 1.1 What was verified

| Check | Result | How it was verified |
|---|---|---|
| Working folder | `C:\Users\LENOVO\Downloads\apex-os` (main checkout, `.git` is a directory, not a worktree link) | Device folder listing |
| Current branch | `feat/sales-crm-access-foundation` | `.git/HEAD` = `ref: refs/heads/feat/sales-crm-access-foundation` |
| HEAD | `2062bcd4d4c191269dc49b8dd58d553400aba499` | `.git/refs/heads/feat/sales-crm-access-foundation` |
| HEAD subject | `feat(sales-crm): add integration status settings` (WP-19 Slice 5) | `.git/COMMIT_EDITMSG` and last `.git/logs/HEAD` entry (`commit:` 2026-11-18 15:55:09 +0530) |
| Preceding commits | `1dd0cedd` activate lead message composer, `3cc2555f` communication api client, `08d3d16e` communication templates and preview context, `a2dbdeab` settings route gating contract | `.git/logs/HEAD` |
| Index | DIRC v2, 2,224 tracked entries, written 2026-11-18 10:25:09 UTC (same second as the Slice 5 commit) | Parsed `.git/index` |
| Tracked tree clean (sampled) | **189 of 189** tracked files read from the device hash-match the index blob ids (git blob SHA-1). 0 differ. | Staged each file read-only, computed `sha1("blob <n>\0" + bytes)` and compared with the index entry |
| Tracked tree clean (listing) | No file under `platforms/business/sales-crm/**`, `backend/src/modules/business/sales-crm/**` or `docs/sales-crm-migration/**` has a modification time later than the index write | Device directory listings (mtime) |
| Untracked files seen in audited areas | `docs/sales-crm-migration/phase-2/WP-15-PRE-COMMIT-REPORT.md`, `WP-16-PRE-COMMIT-REPORT.md`, `WP-17-PRE-COMMIT-REPORT.md`, `WP-19-IMPLEMENTATION-PLAN.md`, `WP-19-SLICE-5-PRE-COMMIT-REPORT.md` | Not in the index. Read only, not modified |

### 1.2 What could not be verified

- **`git status` could not be run.** This thread had no working command line on the device during the audit (the device shell bridge reported "not connected" on two attempts). The cleanliness evidence above covers 189 of 2,224 tracked files by content hash plus every file in the three Sales CRM folders by timestamp. The remaining tracked files were not individually checked.
- **Required before Slice 1:** run `git status --short --untracked-files=no` in the main checkout and confirm it prints nothing, and `git log -1 --oneline` prints `2062bcd4 feat(sales-crm): add integration status settings`.
- `WP-19-CONTRACT.md` was not found in `docs/sales-crm-migration/phase-2/`. WP-19 Slice 1–3 pre-commit reports exist only in the project files folder, not in the repository docs folder.
- The remote branch `feat/sales-crm-access-foundation` does not exist on GitHub (`origin/main` is `7998c22`). Nothing was fetched into the local repository; this was checked against a separate read-only clone in the cloud workspace.

### 1.3 Files this plan adds

- `docs/sales-crm-migration/phase-2/WP-20-IMPLEMENTATION-PLAN.md` (this file, **untracked, not staged**).

---

## 2. Exact WP-20 scope and explicit exclusions

### 2.1 In scope

1. **Bell integration.** The CRM workspace shows the existing Apex notification bell (same data, same mark-read, same unread count). The CRM Topbar's mock bell is removed.
2. **CRM notification creation and navigation.** Notifications that the CRM already creates are made scope-safe (recipients, copy, link), and clicking one opens a real CRM route that re-authorizes on load.
3. **Real-time cache refresh** over the one existing authenticated Socket.IO connection, carrying only safe identifiers and topic names.
4. **Import entry** in the CRM shell: reuse the WP-15 `ImportWorkflowDialog` and existing endpoints; hidden without `leads.import` / `database.import`.
5. **Removal of obsolete browser-only shell logging** (`logAction` in the CRM Topbar).
6. **Shell accessibility and responsive cleanup** (Topbar, Sidebar, overlays, notice modal, `theme.tsx` lint issue).
7. **Shared dialog mobile button sizing:** 44 px minimum below 1024 px for every shared dialog and modal action.
8. **Safe handling of access revocation, account switching and stale socket events.**

### 2.2 Explicit exclusions

- No Prisma schema change and no migration (section 14 shows none is needed).
- No new npm dependency (Socket.IO client, TanStack Query, zustand, lucide are already present).
- No change to the standalone CRM source or its documents.
- No live outbound communication; `SALES_CRM_COMMS_MODE` stays log-only; WP-19 rule "communication logging never creates a delivered notification" is preserved (`lead.communication_logged` stays audit-only).
- No import of historical CRM notifications (WP-21/22). Historical rows stay in `SalesCrmNotification` only.
- No push activation for CRM notifications (Decision D2).
- No new notification-preferences UI for CRM event keys (carry-forward).
- No redesign of the Apex TopBar; its visible behaviour stays the same.
- No refactor of the ticket pages' own sockets (Decision D1).
- No global search wiring for CRM pages that do not support it yet (existing no-op stays).
- No removal of the unmounted legacy settings panels or the analytics local stores that still use their own local `logAction` (needs separate approval, carried forward).
- No remote, staging or production action of any kind.

---

## 3. Source CRM inventory (read-only)

| # | Source file | What it does | Relevance |
|---|---|---|---|
| S1 | `frontend/src/components/layout/Topbar.tsx` | Bell with 30-item list, unread count, **15 s `setInterval` poll + window focus refetch + BroadcastChannel refetch**, mark-read, mark-all (+ `logAction`), click navigation by `metadata.actionUrl` or entity type; import button (role check `canImport(userRole)`) | Behaviour reference for bell and import; polling and role gate are **not** ported |
| S2 | `frontend/src/components/layout/Topbar.test.tsx` | Bell and import tests | Test ideas only |
| S3 | `frontend/src/lib/notifications-api.ts` | `GET /api/v1/notifications?limit=30` → `{items, unreadCount}`, `PATCH /:id/read`, `POST /read-all` | Replaced by Apex `notificationsApi` |
| S4 | `frontend/src/lib/data-sync.ts` | SSE stream `/api/v1/events/stream`, maps `aggregateType` → domain (`lead/followup/requirement/deal/ownership_transfer` → leads + dashboard; `user`, `database`, `settings`), re-broadcasts with `window` events and `BroadcastChannel` | The aggregate→domain mapping is ported as a topic map; the SSE transport and BroadcastChannel are not |
| S5 | `frontend/src/lib/api.ts` | Token refresh and request wrapper | Not ported (Apex authenticated client) |
| S6 | `frontend/src/components/layout/ProtectedRoute.tsx` | Role-based route gate | Not ported (Apex evaluated entitlement) |
| S7 | `frontend/src/app/(protected)/layout.tsx` | Mounts shell and opens the data stream once | Pattern: one realtime connection per shell |
| S8 | `frontend/src/lib/audit-log.ts` | localStorage audit log (`logAction`) | Retired (section 12) |
| S9 | `frontend/src/app/(protected)/database/components/ImportDataModal.tsx` | Old client-side import modal | Already superseded by WP-15 `ImportWorkflowDialog` |
| S10 | `backend/src/notifications/notifications.service.ts` / `.controller.ts` | List by `targetUserId`, read, read-all; includes actor email in list | Not ported; Apex notifications module is reused |
| S11 | `backend/src/orchestration/lifecycle-events.ts` | Event catalogue with priority, `notifySuperAdmin`, `notifyStakeholders` | Already ported in WP-07 as `sales-crm-lifecycle-events.ts` |
| S12 | `backend/src/orchestration/lifecycle-event.service.ts` | Writes notifications in the business transaction | Ported in WP-07 |
| S13 | `backend/src/orchestration/notification-recipient.resolver.ts` | Stakeholders + super admins by **role** | Ported in WP-07; WP-20 removes the role gate |
| S14 | `backend/src/orchestration/orchestration.service.ts` | Stream fan-out | Not ported |
| S15 | `backend/src/leads/ownership-transfer.service.ts` | Ownership request/decision notifications | Apex WP-11 made these audit-only (D09-10); see D7 |
| S16 | `backend/src/leads/followup-lifecycle.service.ts` | Follow-up notifications | Ported (WP-11) |
| S17 | `backend/src/leads/lead-import.service.ts` | Lead import | Superseded by WP-15 |
| S18 | `lead-requirement-notification-implementation-plan.md` | Requirement notification audience and "one notification per user" rule | Audience reference for the event catalogue |
| S19 | `backend/src` listing (notifications, orchestration, leads, training-pipeline modules) | Module map | Inventory only |

**Source items audited: 19.**

Behaviours deliberately **not** carried over: source bell navigation to `/leads?search=<company>` (puts a company name in the URL and history), 15 s interval polling plus focus polling, role-name gates, client-side audit log, actor email in notification lists.

---

## 4. Current Apex inventory

### 4.1 Frontend: Sales CRM shell and shared

| File | Current state | WP-20 finding |
|---|---|---|
| `shell/frontend/components/SalesCrmShell.tsx` | One Sidebar + Topbar, CRM-scoped theme, collapse state in localStorage, mobile overlay | Needs a bell slot and a session guard host; overlay is `aria-hidden` div with click only |
| `shell/frontend/components/Topbar.tsx` | **Mock bell** (two hard-coded items), **3 `logAction` calls**, "Phase 1 · Local data" badge (dead: every route is `migrated: true`), page labels miss Clients/Trainers, 36 px buttons, dropdowns without `aria-expanded`/menu semantics, notice modal without focus management, profile items "Location coming soon" and a no-op "My Profile", role label from `ROLE_LABELS[user.role]` (display only), WP-15 lead import wired to `ImportWorkflowDialog` and database import via `salescrm:open-database-import`; Import button shown even without the action (refused by notice) | Main WP-20 rewrite target |
| `shell/frontend/components/Sidebar.tsx` | Entitlement-driven nav, collapse button with `aria-label` | Add `id`, `aria-expanded` link with hamburger, 44 px targets < 1024 px |
| `shell/frontend/lib/crm-routes.ts` | Routes from evaluated actions only | Reused for labels, icons and navigation-target allow-list |
| `shell/frontend/lib/theme.tsx` | `setThemeState` inside `useEffect` → existing `react-hooks/set-state-in-effect` lint error (reported in WP-16) | Fix in WP-20 (D8) |
| `shell/frontend/styles/shell.module.css` | Topbar icon buttons 36 px; mobile rules only at ≤ 768 px | 44 px < 1024 px |
| `shared/frontend/components/CrmDialog.tsx` | role=dialog, aria-modal, focus entry, Tab trap, Escape (unless busy), focus return, self-closes when `requiredAction` is revoked | **Reuse as is**; becomes the only modal frame in the shell |
| `shared/frontend/styles/crm-dialog.module.css` | 44 px controls only at **≤ 768 px**; close button 32 px above that | Change breakpoint to ≤ 1023 px (WP-18 carry-forward) |
| `shared/frontend/components/ConfirmModal.tsx` + `confirm-modal.module.css`, `primitives.module.css` `.ui-modal*`, `.ui-btn-sm` | Raw `ui-modal` frames; footer buttons ~38 px | Button sizing < 1024 px; ConfirmModal moves onto CrmDialog behaviour |
| `shared/frontend/components/ImportWorkflowDialog.tsx` | WP-15 single import flow (validate → preview → apply → history), on CrmDialog with `requiredAction` | **Reuse as is** |
| `shared/frontend/api/sales-crm-access-api.ts` | zustand entitlement store, generation-guarded `refresh`, `clear`, not persisted | Reused by the session guard |
| `shared/frontend/api/sales-crm-import-export-api.ts` | `leadImport`, master import, `history` | Reused |
| `shared/frontend/api/audit-log.ts` | localStorage audit log, `logAction` | Topbar usages retired; module stays for legacy panels (section 12) |
| `shared/frontend/api/index.ts` | Public `@apex/sales-crm-shared/api` entry | New realtime helpers exported here (no boundary-file change) |
| CRM screens (leads, clients, trainers, requirements, deals, dashboard, analytics, settings) | All server reads use TanStack Query keys rooted at `["sales-crm", …]`; account-switch cleanup exists only in `SalesCrmLeads.tsx` and assumes the user id is at key index 2 (not true for requirements queue/fulfilled keys) | Central cleanup in the layout (section 10) |
| `database/frontend/components/SalesCrmDatabase.tsx` | Opens master import on `salescrm:open-database-import`, re-checks `canImport` | Reused |

### 4.2 Frontend: Apex shell

| File | Current state | WP-20 finding |
|---|---|---|
| `frontend/app/(workspaces)/sales-crm/layout.tsx` | Entitlement gate, 403-event re-read (throttled 3 s), page-change re-read, leaves to `/dashboard` on a definite "no" | Host for the single socket, bell injection, session guard |
| `frontend/components/layout/topbar.tsx` (Apex TopBar) | Bell: `['notifications-count']` poll 15 s and `['notifications']` poll 60 s (both `pollWhileHealthy`), mark-all, mark-one, href by entity type or `n.link`, one `useSocket` with `notification:new` (prepends row, toasts title), `SalesCrmAccess` refresh, announcements | **Not mounted under `/sales-crm`** (workspace pages sit outside the dashboard shell). The bell is extracted (unchanged) so the CRM shell can render the same component |
| `frontend/hooks/useSocket.ts` | **Every call opens its own Socket.IO connection** (TopBar, tickets list, ticket detail). Token read once at mount (effect deps `[queryClient]`). Handlers: `ticket:*`, `notification:new`, `leave:status_changed`. No Sales CRM handler | Extend (D1). In the CRM workspace exactly one call is made |
| `shared/auth/frontend/query-polling.ts` | `pollWhileHealthy`, `onSocketReconnect` coordinator (one failed-read refetch per 30 s) | Reused for missed-event recovery |
| `shared/auth/frontend/authenticated-api-client.ts` | 401 → clears token, redirects; 403 with `SALES_CRM_*` code → `apex:sales-crm-forbidden` event | Reused |
| `apps/web/components/providers.tsx` + `session-boundary.ts` | On login/logout/user change: `queryClient.clear()` + clear saved caches; other-tab sign-in reloads | Account switch already wipes all queries; WP-20 adds revocation-time CRM wipe |
| `apps/web/components/query-cache-persistence.ts` | **Saves every successful query to localStorage for 24 h** unless `meta.persist === false` | CRM records (lead contacts, client details) are currently persisted in the browser; exclude `["sales-crm", …]` (D10) |
| `frontend/store/auth.store.ts` | `logout()` clears token and push subscription | Reused |
| `frontend/lib/api.ts` `notificationsApi` | `getAll`, `getUnreadCount`, `markRead`, `markAllRead`, `remove`, push config/subscribe | Reused |
| `frontend/components/notifications/DesktopNotificationManager.tsx`, `hooks/useDesktopNotifications.ts`, `lib/push-notifications.ts`, `public/push-sw.js` | Desktop/push plumbing | Unchanged |

### 4.3 Backend

| File | Current state | WP-20 finding |
|---|---|---|
| `platform/gateway/events.gateway.ts` | JWT handshake, account gate (inactive, revoked, separated), joins `user:{id}`; `disconnectUser`; `emitNotificationToUser` (`notification:new`, full row); **`emitSalesCrmNotificationToUser` (`sales-crm:notification`, full row)** | The CRM emit sends title/message/link/entityId, and **no client listens to it**. Replace with a safe envelope |
| `operations/notifications/notification-event.service.ts` | Preferences → channels (`effectiveChannels`), creates row (dedupe on `userId+dedupeKey`), quiet hours gate popup, push best-effort | Reuse its channel + quiet-hours decision for CRM popups |
| `operations/notifications/notifications.service.ts` / `.controller.ts` | `GET /notifications` (50 newest), `unread-count`, read, read-all, delete — **no CRM visibility filter** | Add read-time visibility filter (D4) |
| `operations/notifications/push-notification.service.ts` | `deliver()` sends title/body/url to the browser push service; **`deliverPending` cron every minute pushes any unread notification < 24 h old with no `pushDeliveredAt`** | **CRM rows written directly by `persistNew` are picked up by this cron**, so CRM notifications are pushed (with record text) whenever VAPID is configured. Contradicts plan 07 §3 "push for `entityType = 'sales_crm'` is disabled". Must be gated (D2) |
| `operations/notifications/notification-channels.ts` | Channel resolution | Reused |
| `sales-crm/common/sales-crm-events.service.ts` | Audit row + recipients + `persistNewBatch` inside the business transaction; `deliverAfterCommit` | Reused; envelope changes |
| `sales-crm/common/sales-crm-notification.service.ts` | `persistHistorical` (CRM table only, no Apex row), `persistNew` (CRM row + Apex row, `dedupeKey = sourceEventId`, both upserts idempotent) | Reused; Apex row gets data-free copy and a safe link |
| `sales-crm/common/sales-crm-recipient-resolver.service.ts` | Stakeholders + **admins by role name `ADMIN`/`SUPER_ADMIN`**; filter only `hasWorkspaceAccess`; no record-scope check | Rewrite the admin selection and add record scope (D5) |
| `sales-crm/common/sales-crm-lifecycle-events.ts` | 19 notifying codes, 35 audit-only codes | Catalogue extended with copy, topics, target, push flag |
| `sales-crm/common/sales-crm-realtime.service.ts` | Calls the gateway emit | Rewritten to build the safe envelope |
| `sales-crm/common/sales-crm-idempotent-run.ts` | Delivery after commit for client/trainer writes | Reused |
| `sales-crm/access/sales-crm-authorization.service.ts` | `snapshot`, `notifyChange` → `NotificationsService.create(… 'SalesCrmAccess')` **without any socket emit** | The Apex TopBar's `SalesCrmAccess` live refresh therefore never fires; add a signal (D12) |
| `common/services/sales-access.service.ts` | `buildLeadWhereForUser`, `buildRequirementWhere` | Reused for recipient and read-time scope |
| `sales-crm/leads/lead-access.policy.ts`, `requirements/requirement-access.policy.ts` (`viewWhere`) | Record policies | Reused |
| Producers: `leads.service.ts`, `followups/followup-lifecycle.service.ts`, `ownership/ownership-transfer.service.ts`, `requirements/requirements.service.ts`, `requirements/requirement-creation.service.ts`, `sourcing/sourcing.service.ts`, `sourcing/requirement-files.service.ts`, `sourcing/requirement-post-commit.service.ts`, `clients/clients.service.ts`, `clients/client-children.service.ts`, `trainers/*` | All call `events.record` in the transaction and `deliverAfterCommit` after it | Messages contain record text: company (`lead.created`, `followup.created`), requirement title (`requirement.received`), trainer name (`requirement.trainer_selected`); `actionUrl` `/sales-crm/leads/<id>` **has no route** (Leads uses `?leadId=`) |
| `sales-crm/imports/sales-crm-imports.service.ts` | Lead import uses `leads.create(..., { suppressEvents: true })`; master import audited only | Imports create **no** notifications today: keep |
| `prisma/schema.prisma` `Notification` | `dedupeKey`, `@@unique([userId, dedupeKey])`, `pushAttemptedAt`, `pushDeliveredAt`, `entityType`, `entityId`, `link` | Sufficient; no schema change |
| `prisma/schema.prisma` `SalesCrmNotification` | `sourceEventId`, `@@unique([sourceEventId, targetUserId])`, `legacyId @unique`, `migrationBatchId` | Sufficient |

### 4.4 Planning sources read

`07-FILES-INTEGRATIONS-JOBS-PLAN.md`, `10-IMPLEMENTATION-SEQUENCE.md` (WP-20 row), `04-FRONTEND-WORKSPACE-PLAN.md`, `06-WORKFLOW-IMPLEMENTATION-PLAN.md`, `WP-18-CONTRACT.md` (§14 carry-forward), `WP-19-IMPLEMENTATION-PLAN.md`, `WP-19-SLICE-5-PRE-COMMIT-REPORT.md`, `WP-15/16/17-PRE-COMMIT-REPORT.md`, `docs/features/notifications/NOTIFICATION_SYSTEM_REPORT.md`, and the project-files copies of WP-09 to WP-19 plans and reports.

**Apex items audited:** 189 files read directly from the device (hash-verified) plus targeted searches across 1,566 further tracked files whose content is identical to `origin/main` (index blob ids equal). **Source items audited:** 19.

### 4.5 Key findings (ranked)

| # | Severity | Finding |
|---|---|---|
| F1 | High (privacy) | CRM notifications are pushed by the Apex push cron with title and body text (company names, trainer names, requirement titles) whenever push is configured, despite plan 07 saying CRM push is disabled. |
| F2 | High (scope) | CRM notification rows stay visible in the bell after the recipient loses workspace access or record scope; recipients are checked only for workspace access at send time. |
| F3 | High (RBAC rule) | Admin fan-out uses role names `ADMIN`/`SUPER_ADMIN`. |
| F4 | High (privacy) | The CRM socket emit sends full notification text; nobody listens to it. |
| F5 | High (privacy) | CRM query data is saved to browser localStorage for 24 h by the Apex query-cache persistence. |
| F6 | Medium | `useSocket` opens one connection per caller and keeps the first token for the life of the component. |
| F7 | Medium | Navigation targets for lead and follow-up notifications point to a route that does not exist. |
| F8 | Medium | Access changes create a notification but no live signal, so revocation is noticed only on the next refused call or page change. |
| F9 | Medium | CRM Topbar bell is a mock; three `logAction` calls write fake audit rows into localStorage. |
| F10 | Medium (a11y) | Shared dialog controls are 44 px only ≤ 768 px; shell controls 36 px; Topbar menus and notice modal lack keyboard semantics; `theme.tsx` lint error. |

---

## 5. Reuse map

| Category | Item | Notes |
|---|---|---|
| **REUSE_AS_IS** | `CrmDialog.tsx` | Focus entry, trap, Escape, focus return, revocation close |
| | `ImportWorkflowDialog.tsx`, `salesCrmImportExportApi`, import endpoints (`POST /sales-crm/imports/leads`, `/master/:collection`, history) | Import entry |
| | `useSalesCrmAccess` store, `describeNoAccess`, `SALES_CRM_FORBIDDEN_EVENT` | Session guard |
| | `crm-routes.ts` (`CRM_ROUTES`, `canOpenRoute`, `routeForPath`) | Labels, nav, target allow-list |
| | `SessionBoundary` (`queryClient.clear()` on user change) | Account switch |
| | `onSocketReconnect`, `pollWhileHealthy` | Missed-event recovery, one existing poll |
| | `notificationsApi`, `NotificationsController` routes | Bell data |
| | `SalesCrmEventsService.record` transaction model, `persistNew` idempotent upserts, `persistHistorical` | Creation and history |
| | `EventsGateway` handshake, account gate, `user:{id}` rooms, `disconnectUser` | Transport |
| | `effectiveChannels`, `isInQuietHours` | Popup decision |
| | `LeadAccessPolicy`, `RequirementAccessPolicy.viewWhere`, `SalesAccessService.buildLeadWhereForUser` / `buildRequirementWhere` | Scope |
| **PORT_WITH_ADAPTERS** | Source `data-sync.ts` aggregate→domain map | Becomes `SALES_CRM_TOPIC_KEYS` (topic → query-key prefixes) over the Apex socket |
| | Source Topbar bell click routing | Becomes server-built safe `link` + client allow-list |
| | Source requirement audience rule "one notification per user" | Already satisfied by `Set` + `@@unique` |
| **EXTEND_EXISTING_APEX** | `useSocket.ts` | Add `onSalesCrmChanged`, `onSalesCrmAccessChanged`; reconnect when token/user changes |
| | Apex TopBar bell | Extract to `NotificationBell.tsx`, unchanged behaviour, reused by CRM shell |
| | `events.gateway.ts` | `emitSalesCrmChanged(userId, envelope)`, `emitSalesCrmAccessChanged(userId)` |
| | `push-notification.service.ts` | Skip `entityType = 'sales_crm'` in `deliver` and `deliverPending` unless enabled |
| | `notifications.service.ts` | Optional visibility filter port for list and count |
| | `query-cache-persistence.ts` | Never save `["sales-crm", …]` queries |
| | `crm-dialog.module.css`, `primitives.module.css` | 44 px < 1024 px |
| **WRAP_LEGACY_LOGIC** | `SALES_CRM_LIFECYCLE_EVENTS` | Wrapped by a WP-20 descriptor (copy, topics, target, push) without changing codes |
| | `ConfirmModal.tsx` | Keeps its API; renders inside `CrmDialog` |
| **REWRITE_REQUIRED** | CRM `Topbar.tsx` | Mock bell, logging, badge, menus |
| | `sales-crm-realtime.service.ts` | Safe envelope |
| | `sales-crm-recipient-resolver.service.ts` | Evaluated actions + record scope |
| | `theme.tsx` | `useSyncExternalStore` |
| **RETIRE_WITH_APPROVAL** | Topbar `logAction` calls (3) | Approved in WP-18 contract as WP-20 work; proof in section 12 |
| | `EventsGateway.emitSalesCrmNotificationToUser` | Replaced; no listener exists |
| | Topbar "Phase 1 · Local data" badge, "Location coming soon", no-op "My Profile" | D9 |
| | Account-switch cleanup in `SalesCrmLeads.tsx` | Replaced by the central guard |
| **UNRESOLVED** | Legacy `audit-log.ts` users: `settings-store.ts`, `ReportsView.tsx`, `DashboardGrid.tsx` (unmounted/preview panels) | Out of WP-20; carried forward with the legacy-panel removal |
| | CRM event keys in Apex notification preferences UI | Carry-forward (WP-24 or later) |
| | Real-time refresh for viewers who are not recipients (e.g. a manager looking at a list) | Not in WP-20 (section 8.6) |

---

## 6. Notification event catalogue

Rules for every row: the Apex `Notification` row and the `SalesCrmNotification` row are written in the business transaction; `dedupeKey = sourceEventId`; recipients pass workspace access **and** record scope at send time; the actor is excluded unless stated; the socket envelope carries only ids and topics; imported or historical rows are excluded (imports run with `suppressEvents: true`, history uses `persistHistorical`, which never writes an Apex row). Copy is fixed text with no record data (D3).

| Event code | Originating operation | Recipients (after scope filter) | Title / message (proposed fixed copy) | Safe navigation target | Socket topics | Push | Imported history excluded |
|---|---|---|---|---|---|---|---|
| `lead.created` | `LeadsService.create` | Lead owner when not the actor | "New lead assigned" / "A lead was assigned to you." | `/sales-crm/leads?leadId=<id>` | leads, dashboard, analytics | No (D2) | Yes (`suppressEvents`) |
| `lead.stage_changed` | Stage change (if wired) | Lead owner | "Lead stage changed" / "A lead you own moved to a new stage." | `/sales-crm/leads?leadId=<id>` | leads, dashboard, analytics | No | Yes |
| `lead.transferred` | Reserved (not emitted today) | New owner | "Lead transferred to you" / "A lead was transferred to you." | `/sales-crm/leads?leadId=<id>` | leads, ownership | No (candidate if D2 B) | Yes |
| `followup.created` | `FollowupLifecycleService` | Follow-up creator, lead owner | "Follow-up scheduled" / "A follow-up was scheduled on one of your leads." | `/sales-crm/leads?leadId=<id>&tab=followups` | followups, leads, dashboard | No | Yes |
| `followup.completed` | Follow-up completion | Creator, lead owner | "Follow-up completed" / "A follow-up on one of your leads was completed." | same | followups, leads, dashboard | No | Yes |
| `requirement.received` | `RequirementCreationService` | Requirement owner, creator, sourcing lead, lead owner, oversight users (D5) | "New requirement" / "A new training requirement needs attention." | `/sales-crm/requirements-sourcing/<id>` | requirements, leads, dashboard | No (candidate if D2 B) | Yes |
| `requirement.matched` / `unmatched` / `matching_failed` | `RequirementPostCommitService` | Stakeholders + oversight; actor included | "Trainer matching finished" / "Trainer matching finished for a requirement." (failed: "Trainer matching could not run") | `/sales-crm/requirements-sourcing/<id>` | requirements | No | Yes |
| `requirement.trainer_selected` | `SourcingService` | Stakeholders + oversight | "Trainer selected" / "A trainer was selected for a requirement." (today includes the trainer's name) | same | requirements, dashboard | No | Yes |
| `requirement.status_changed` | `RequirementsService` | Stakeholders + oversight | "Requirement status changed" / "A requirement you follow changed status." | same | requirements, dashboard, analytics | No | Yes |
| `requirement.training_confirmed` | Reserved | Stakeholders + oversight | "Training confirmed" / "Training was confirmed for a requirement." | same | requirements, deals, dashboard | No | Yes |
| `requirement.activity_added` | `RequirementsService` | Stakeholders + oversight | "Requirement activity" / "New activity was added to a requirement." | same | requirements | No | Yes |
| `requirement.document_added` | `SourcingService`, `RequirementFilesService` | Stakeholders + oversight | "Requirement document added" / "A document was added to a requirement." (no file name, no address) | same | requirements | No | Yes |
| `requirement.client_po_added` / `trainer_po_added` | Reserved | Stakeholders + oversight | "Purchase order added" / "A purchase order was added to a requirement." | same | requirements, deals | No | Yes |
| `requirement.sourcing_lead_changed` | `RequirementsService` | Previous and new sourcing lead + stakeholders | "Sourcing lead changed" / "The sourcing lead of a requirement changed." | same | requirements | No (candidate if D2 B) | Yes |
| `system.alert` | Reserved | Oversight users | "Sales CRM alert" / "Sales CRM needs attention." | `/sales-crm/dashboard` | dashboard | No | Yes |
| `import.completed` | Reserved; imports do not emit it today | Actor only | "Import finished" / "Your import finished." | `/sales-crm/leads` or `/sales-crm/database` | leads or database | No | Yes, by definition (never for historical batches) |
| `lead.owner_changed`, `lead.owner_transfer_requested`, `…_partially_approved`, `…_rejected` | Ownership services | **Audit only today (D09-10)**. D7 proposes: new owner; approvers; requester | "Lead ownership changed" / "Ownership request needs your decision" / "Your ownership request was decided" | `/sales-crm/leads?leadId=<id>&tab=ownership` | ownership, leads | No | Yes |
| `lead.communication_logged` | WP-19 composer | **Audit only, never notifies** (WP-19 rule) | — | — | leads (actor's own tabs only) | No | Yes |
| All other audit-only codes (35) | Various | None | — | — | actor's own tabs only (topic of the entity) | No | Yes |
| `SalesCrmAccess` change | `SalesCrmAuthorizationService.notifyChange` | The affected user | Existing access copy (no record data) | `/sales-crm` | access | No | n/a |

"Oversight users" (D5) are users whose **evaluated** entitlement holds `crm.access.admin` (recommended) and who pass the record scope check; never selected by role name.

---

## 7. Bell integration design

1. **One bell component.** Move the bell markup, its two queries (`['notifications-count']` 15 s, `['notifications']` 60 s, both `pollWhileHealthy`), mark-read and mark-all from `frontend/components/layout/topbar.tsx` into `frontend/components/notifications/NotificationBell.tsx`. The Apex TopBar renders it in the same place; pixel and behaviour parity is tested (section 20).
2. **Injection, not import.** `platforms/**` may not import `frontend/**`. The CRM layout (`frontend/app/(workspaces)/sales-crm/layout.tsx`) passes `<NotificationBell variant="crm" />` to `SalesCrmShell` through a new `notificationBell?: ReactNode` prop, which `Topbar` renders where the mock bell was. No second bell exists on any page: the Apex TopBar never mounts under `/sales-crm`.
3. **Rows.** CRM rows (`entityType = 'sales_crm'`) show the stored fixed copy and relative time. No actor name, no email.
4. **Click.** Mark read (existing API), then `router.push(link)` only when `link` passes `isSafeCrmTarget(link)`: same-origin path, starts with `/sales-crm/`, matches a `CRM_ROUTES` href or the detail patterns `/sales-crm/requirements-sourcing/<cuid>`, `/sales-crm/clients/<cuid>`, `/sales-crm/trainers/<cuid>`, query keys limited to `leadId`, `tab`, `view`. Anything else opens `/sales-crm`. The target page performs its own authorized read; a 403/404 shows the existing "not available" panel. Navigation never carries names, companies or search text.
5. **Keyboard.** The bell is a `button` with `aria-haspopup="dialog"`, `aria-expanded`, `aria-controls`; the panel is a non-modal `role="dialog"` with a heading, list items as buttons, Escape closes and returns focus to the bell, outside click closes. Count announced as "Notifications, 3 unread".
6. **Live updates.** `notification:new` (non-CRM Apex rows) keeps its current behaviour, handled by the existing handler moved next to the bell (`handleApexNotificationNew`). CRM rows arrive as `sales-crm:changed` with `n` set: the client invalidates `['notifications-count']` and `['notifications']` and shows a generic toast "New Sales CRM notification" only when the server set the popup flag (quiet hours and preferences respected). The CRM row text is always fetched through the authorized API, never taken from the socket.
7. **No new polling.** The bell's two existing polls are the only polling; under `/sales-crm` they replace nothing and add nothing, because the Apex TopBar is not mounted there.
8. **Read-time scope** (D4): the backend list and count omit CRM rows the user may no longer see (section 14.3).

---

## 8. Real-time / data-sync design

### 8.1 Transport

- The existing `EventsGateway` and `user:{id}` rooms. No new namespace, no SSE, no BroadcastChannel, no polling loop.
- Frontend: exactly one `useSocket` call in the CRM workspace (in the CRM layout). D1 (recommended A) keeps the hook per-caller but the CRM workspace mounts it once.

### 8.2 Envelope (server → client)

```
event: "sales-crm:changed"
payload: { v: 1, id: "<sourceEventId uuid>", n: "<apex notification id>" | null, t: ["leads","dashboard"], p: 0 | 1 }
event: "sales-crm:access-changed"
payload: { v: 1 }
```

- `id` is an opaque event id used only for duplicate suppression. `n` is present only for the recipient row. `t` is a fixed vocabulary: `leads, lead-owners, followups, ownership, requirements, deals, clients, trainers, database, dashboard, analytics, settings, audit, communications, access`. `p` is the popup flag.
- Never present: entity ids (D6 recommendation), titles, messages, names, companies, contact data, money, budgets, rates, file names or addresses, URLs, actor ids.
- Size limit 256 bytes, enforced by a unit test over every catalogue entry.

### 8.3 Emission

- `SalesCrmEventsService.record` returns one envelope per recipient plus one **actor echo** (`n: null`, topics of the entity) so the actor's other tabs refresh. Audit-only codes produce only the actor echo.
- `deliverAfterCommit` emits after the transaction resolves, inside `try/catch`; a throw is logged at warn and swallowed.
- The popup flag is computed with the existing `effectiveChannels(prefs, 'salesCrm.<code>')` and `isInQuietHours`.

### 8.4 Client handling (`applySalesCrmRealtime` in `@apex/sales-crm-shared/api`)

1. Drop the event unless: auth store user id equals the socket's bound user id, `useSalesCrmAccess` state is `ready`, `hasWorkspaceAccess` is true, and the store's user id equals the signed-in id.
2. Drop duplicates: an LRU set of the last 200 `id` values per tab.
3. Coalesce: collect topics for 250 ms, then `invalidateQueries({ queryKey: ["sales-crm", topicKey, userId], refetchType: "active" })` per mapped prefix. Inactive queries are only marked stale.
4. `n` present → invalidate bell queries; `p === 1` → generic toast.
5. `sales-crm:access-changed` → `refresh(userId)` (generation-guarded); the layout decides to stay, update the menu or leave.

### 8.5 Missed events

- On `reconnect`: the existing `onSocketReconnect` refetches failed reads (30 s cooldown), and WP-20 adds one `invalidateQueries({ queryKey: ["sales-crm"], refetchType: "active" })` plus an entitlement refresh, through the same coordinator (once per 30 s).
- Between reconnects, the bell's existing 15 s count poll picks up any notification whose emit was lost; CRM screens refresh on navigation (existing behaviour) and on their own mutations.

### 8.6 Not in WP-20

Live refresh for users who are neither recipient nor actor (for example a manager watching a list another person edits). That needs a scope-aware broadcast and is carried forward to WP-24 tuning.

---

## 9. Query invalidation matrix

User id is part of every key; prefixes below are applied with the signed-in `userId` where the key has it at index 2, and by predicate `key[0] === 'sales-crm' && key.includes(userId)` for the requirements keys that carry it at index 3.

| Topic | Package | Query-key prefixes invalidated |
|---|---|---|
| leads | Leads | `["sales-crm","leads",uid]`, `["sales-crm","lead",uid]`, `["sales-crm","lead-columns",uid]` (not on every event: only `settings`) |
| lead-owners | Leads | `["sales-crm","lead-owners",uid]` |
| followups | Leads | `["sales-crm","followups",uid]` |
| ownership | Leads | `["sales-crm","ownership-requests",uid]`, `["sales-crm","lead",uid]` |
| communications | Leads | Communication history is component state (WP-19): handled by a `salescrm:communications-changed` window event the component already can listen to; no query key |
| requirements | Requirements & Sourcing, Clients, Trainers | `["sales-crm","requirements"]` (predicate on uid), `["sales-crm","client-requirements"]`, `["sales-crm","trainer"]` requirement tab |
| deals | Deals | `["sales-crm","deals",uid]` |
| clients | Clients | `["sales-crm","clients",uid]`, `["sales-crm","client",uid]` |
| trainers | Trainers | `["sales-crm","trainers",uid]`, `["sales-crm","trainer",uid]` |
| database | Database | Component state in `SalesCrmDatabase` (`load()`): handled by a `salescrm:database-changed` window event; no query key |
| dashboard | Dashboard | `["sales-crm","dashboard",uid]` |
| analytics | Analytics | `["sales-crm","analytics",uid]` |
| settings | Settings | `["sales-crm","settings",uid]`, `["sales-crm","lead-columns",uid]` |
| audit | Settings → Audit | `["sales-crm","audit",uid]` |
| access | All | entitlement `refresh(uid)`; if functions shrank, `removeQueries(["sales-crm"])` for routes no longer open |
| (bell) | Apex | `["notifications-count"]`, `["notifications"]` |

---

## 10. Access-revocation and account-switch sequence

### 10.1 Central guard (`useSalesCrmSessionGuard` in the CRM layout)

Triggers: auth user id change, logout, `sales-crm:access-changed`, `apex:sales-crm-forbidden`, page-change re-read, socket disconnect by the server (`disconnectUser` on deactivation/revocation).

```
1. Event arrives
2. If auth user id changed or is null:
     queryClient.removeQueries(["sales-crm"]); useSalesCrmAccess.clear();
     close every CRM dialog (owner-id rule already exists), close bell panel;
     socket effect tears down and reconnects with the new token (D1 change).
     (SessionBoundary also clears the whole cache - unchanged.)
3. Else refresh entitlement (generation-guarded, throttled 3 s as today)
4. Result:
   a. no workspace access (definite answer):
        removeQueries(["sales-crm"]); close dialogs and bell panel; toast; router.replace('/dashboard')
   b. fewer actions:
        dialogs whose requiredAction is gone close themselves (CrmDialog);
        removeQueries for routes no longer open; current route shows "not part of your functions"
   c. check failed (network): stay; server keeps failing closed; no data shown from a refused call
5. Bell list is refetched; server-side visibility filter hides rows outside scope
```

### 10.2 Additional rules

- CRM queries are excluded from localStorage persistence (D10), so nothing survives a revocation or a reload.
- Socket events received while the guard is in step 2–4 are dropped by rule 8.4(1).
- Inactive user: the gateway already refuses or drops the socket; the 401 interceptor already signs out.

---

## 11. Import-entry design and permission rules

- **Where:** Topbar on Dashboard and Leads (lead import, `leads.import`) and Database (master import, `database.import`). Same placement as today.
- **Gate:** the button renders only when the evaluated entitlement contains the action for that page; no role check. Without the action there is no button (today it shows and then refuses).
- **Flow:** Leads/Dashboard opens the existing `ImportWorkflowDialog` (`id="lead-import"`, `requiredAction="leads.import"`); Database dispatches the existing `salescrm:open-database-import`, and `SalesCrmDatabase` opens its own `ImportWorkflowDialog` after its own `canImport` check. No new import code.
- **Server:** unchanged guards `@RequireSalesCrmAction('leads.import' | 'database.import')`.
- **After apply:** existing `salescrm:leads-imported` refresh, plus the actor echo `t: ["leads","dashboard"]` from the backend is **not** produced (imports suppress events) — the local event is enough for the importing tab.
- **Revocation while open:** `CrmDialog requiredAction` closes it; an in-flight apply finishes server-side and its result is visible only after re-authorized reads.
- **Keyboard and size:** 44 px < 1024 px, visible label "Import" at ≥ 1024 px, `aria-label` "Import leads" / "Import master data".

---

## 12. Removal map for browser-only shell logic

| Item | Location | Backend owner of the matching record | Action |
|---|---|---|---|
| `logAction` "Marked all notifications as read." | CRM Topbar | Apex `PATCH /notifications/mark-all-read` updates `isRead`. Marking read is not an auditable CRM business action in the audit catalogue (`audit-catalogue.ts`), and Apex does not audit it for any module | Remove, no replacement |
| `logAction` "Refreshed dashboard from My Dashboards." | CRM Topbar | None needed: a UI refresh, no data change | Remove |
| `logAction` "Opened dashboard from My Dashboards." | CRM Topbar | None needed: navigation | Remove |
| Mock notifications state | CRM Topbar | `notifications` table | Replace with the Apex bell |
| "Phase 1 · Local data" badge | CRM Topbar | n/a (every route is migrated) | Remove |
| Local account-switch `removeQueries` predicate | `SalesCrmLeads.tsx` | n/a | Replace with central guard |
| `emitSalesCrmNotificationToUser` | Gateway | n/a | Replace with safe emit |
| `logAction` in `settings-store.ts`, `ReportsView.tsx`, local analytics `logAction` in `DashboardGrid.tsx` | Unmounted legacy/preview panels | WP-18/WP-17 backend audit owns live writes | **Not in WP-20**; carried forward with the legacy-panel removal (needs approval) |

Proof step in Slice 6: a test asserts `localStorage["salescrm_audit_logs"]` is unchanged after every Topbar interaction, and a static check asserts the Topbar no longer imports `logAction`.

---

## 13. Accessibility and responsive repair list

| # | Item | Fix |
|---|---|---|
| A1 | Shared dialog controls 44 px only ≤ 768 px | `crm-dialog.module.css`: move the 44 px rule to `@media (max-width: 1023px)`; close button 44 px there |
| A2 | `ConfirmModal` and raw `.ui-modal` footers ~38 px | `primitives.module.css`: `.ui-modal-footer .ui-btn` min-height 44 px < 1024 px; `ConfirmModal` renders through `CrmDialog` (focus entry, trap, Escape, return) |
| A3 | Topbar icon buttons and hamburger 36 px | `shell.module.css`: 44 × 44 px < 1024 px |
| A4 | Hamburger has no state | `aria-expanded`, `aria-controls="sales-crm-sidebar"`; Sidebar gets `id` and, when open on mobile, focus moves to the first link; Escape closes and returns focus |
| A5 | Overlay is a click-only div | Keep `aria-hidden`, close also on Escape (keyboard path exists) |
| A6 | Bell/profile dropdowns lack semantics | Bell: section 7.5. Profile: `aria-haspopup="menu"`, `aria-expanded`, `role="menu"` with `menuitem`s, arrow keys, Home/End, Escape returns focus |
| A7 | Topbar notice modal has no focus handling | Use `CrmDialog` |
| A8 | `theme.tsx` `set-state-in-effect` | Read the theme with `useSyncExternalStore(subscribe, getSnapshot, () => "light")`; no effect, no hydration mismatch; changed-file ESLint clean |
| A9 | Page labels missing Clients/Trainers | Derive title and icon from `CRM_ROUTES` |
| A10 | Search field unlabeled | `aria-label` on the input |
| A11 | Bell count colour-only | Text count + accessible name |
| A12 | Page overflow | Acceptance at 375, 768, 1280 px: `document.documentElement.scrollWidth <= innerWidth` on every CRM route with the bell panel, profile menu and import dialog open |
| A13 | Focus visibility | 2 px outline on all Topbar/Sidebar controls (matches CrmDialog) |

---

## 14. Backend changes

No schema, no migration, no dependency.

### 14.1 Safe realtime and push gate (Slice 1)

- `common/sales-crm-common.types.ts`: `SalesCrmDeliveryEnvelope` becomes `{ userId, eventId, notificationId: string | null, topics: SalesCrmTopic[], popup: boolean }`.
- New `common/sales-crm-realtime-topics.ts`: topic vocabulary and entity → topics map.
- `common/sales-crm-realtime.service.ts`: builds `{v:1,id,n,t,p}`; emits through `gateway.emitSalesCrmChanged`; never throws.
- `common/sales-crm-events.service.ts` / `sales-crm-notification.service.ts`: return recipient envelopes plus actor echo; compute `popup` via `NotificationEventService` helpers.
- `platform/gateway/events.gateway.ts`: add `emitSalesCrmChanged`, `emitSalesCrmAccessChanged`; remove `emitSalesCrmNotificationToUser`.
- `operations/notifications/notification-event.service.ts`: expose `popupAllowed(userId, eventKey)` (existing prefs + quiet hours code, no behaviour change for existing callers).
- `operations/notifications/push-notification.service.ts`: `deliver` returns false and `deliverPending` filters out `entityType = 'sales_crm'` unless `SALES_CRM_PUSH_ENABLED === 'true'` (default off). Rows skipped are not marked attempted.
- `access/sales-crm-authorization.service.ts`: after `sendAccessMessage`, `gateway.emitSalesCrmAccessChanged(userId)` (best effort).

### 14.2 Recipients, copy, targets (Slice 2)

- `common/sales-crm-recipient-resolver.service.ts`: oversight users = active, non-system users whose `authorization.snapshot()` holds `crm.access.admin` (D5), found from users with an active CRM access profile (no role names); every candidate must pass record scope: lead → `buildLeadWhereForUser` count on that id; requirement → `buildRequirementWhere`; follow-up → its lead. Snapshot results cached per `record()` call.
- New `common/sales-crm-notification-copy.ts`: fixed title/message per code (D3) and `targetFor(code, ids)`.
- Producers stop passing free-text title/message/actionUrl (they pass ids; copy and target come from the catalogue): `leads.service.ts`, `followups/followup-lifecycle.service.ts`, `requirements/requirements.service.ts`, `requirements/requirement-creation.service.ts`, `sourcing/sourcing.service.ts`, `sourcing/requirement-files.service.ts`, `sourcing/requirement-post-commit.service.ts`, `clients/*`, `trainers/*`, `ownership/ownership-transfer.service.ts`. Audit metadata is unchanged.
- If D7 is accepted: ownership codes move from audit-only to notifying with `explicitTargetUserIds`.

### 14.3 Read-time visibility (Slice 3)

- New `operations/notifications/notification-visibility.port.ts`: token `NOTIFICATION_VISIBILITY_FILTERS`, interface `filter(userId, rows) => Promise<Set<string> /* hidden ids */>`.
- `notifications.service.ts`: `findByUser` and `getUnreadCount` apply registered filters (optional injection, so non-CRM behaviour is byte-identical when no filter matches). Count: `count(all unread) − hidden unread CRM rows` (CRM unread rows capped at 200 per check).
- New `sales-crm/common/sales-crm-notification-visibility.provider.ts`, registered by `SalesCrmModule`: one entitlement snapshot per request; no workspace access → hide all `sales_crm` rows; else group `entityId` by `SalesCrmNotification.entityType` and run at most one scoped `findMany({ select: { id } })` per type (lead, requirement, follow-up→lead, client, trainer).

---

## 15. Frontend files

| Action | File |
|---|---|
| Add | `frontend/components/notifications/NotificationBell.tsx` |
| Add | `platforms/business/sales-crm/shared/frontend/api/sales-crm-realtime.ts` (topic map, `applySalesCrmRealtime`, dedupe, coalescer, `isSafeCrmTarget`) |
| Add | `platforms/business/sales-crm/shell/frontend/lib/use-session-guard.ts` (or inside the layout) |
| Extend | `frontend/hooks/useSocket.ts` (two handlers; token/user dependency) |
| Extend | `frontend/components/layout/topbar.tsx` (uses `NotificationBell`, same behaviour) |
| Extend | `frontend/app/(workspaces)/sales-crm/layout.tsx` (one `useSocket`, guard, bell injection) |
| Extend | `apps/web/components/query-cache-persistence.ts` (skip `["sales-crm"]`) |
| Extend | `platforms/business/sales-crm/shared/frontend/api/index.ts` (exports) |
| Rewrite | `platforms/business/sales-crm/shell/frontend/components/Topbar.tsx` |
| Extend | `shell/frontend/components/SalesCrmShell.tsx`, `Sidebar.tsx`, `styles/shell.module.css`, `lib/theme.tsx` |
| Extend | `shared/frontend/styles/crm-dialog.module.css`, `primitives.module.css`, `confirm-modal.module.css`, `components/ConfirmModal.tsx` |
| Extend | `leads/frontend/screens/SalesCrmLeads.tsx` (drop local cleanup), `database/frontend/components/SalesCrmDatabase.tsx` (listen to `salescrm:database-changed`), `leads/frontend/components/CommunicationHistory.tsx` (listen to `salescrm:communications-changed`) |
| Reuse | `CrmDialog.tsx`, `ImportWorkflowDialog.tsx`, `crm-routes.ts`, `sales-crm-access-api.ts`, `sales-crm-import-export-api.ts` |
| Retire | Topbar `logAction` usages, mock bell, local-data badge |
| Tests (add) | `shell/frontend/__tests__/Topbar.test.tsx`, `SalesCrmShell.test.tsx`, `theme.test.tsx`; `shared/frontend/api/__tests__/realtime.test.ts`; `shared/frontend/components/__tests__/ConfirmModal.test.tsx`; `frontend/__tests__/notification-bell.test.tsx`, `use-socket.test.ts`, `sales-crm-layout-session.test.tsx`, `query-cache-persistence-crm.test.ts`; `e2e/tests/sales-crm-shell.spec.ts` |

No `architecture-boundaries.json` change is expected (new helpers ship through the existing public `@apex/sales-crm-shared/api` entry; the bell is injected by the app layer).

---

## 16. API and socket contracts

| Contract | Shape | Change |
|---|---|---|
| `GET /api/notifications` | Array of up to 50 `Notification` rows | CRM rows outside current scope omitted; CRM rows carry fixed copy and safe `link` |
| `GET /api/notifications/unread-count` | `{ count }` | Excludes hidden CRM rows |
| `PATCH /api/notifications/:id/read`, `PATCH /mark-all-read` | unchanged | Mark-all also marks hidden rows read (unchanged query) — acceptable; nothing is revealed |
| `GET /api/auth/me` → `salesCrm` | Entitlement | unchanged |
| Socket `notification:new` | `{ notification }` | unchanged for non-CRM; never used for CRM |
| Socket `sales-crm:changed` | `{ v:1, id, n, t[], p }` | new, replaces `sales-crm:notification` |
| Socket `sales-crm:access-changed` | `{ v:1 }` | new |
| Window event `salescrm:open-database-import`, `salescrm:leads-imported` | unchanged | reused |
| Window events `salescrm:database-changed`, `salescrm:communications-changed` | no detail | new, local only |
| Env `SALES_CRM_PUSH_ENABLED` | `'true'` enables CRM push | new, default off, documented in `.env.example` |

---

## 17. RBAC / scope matrix

| Capability | Requirement (evaluated, never role names) | Enforced where |
|---|---|---|
| See the bell in the CRM shell | Signed-in Apex user inside an open CRM workspace (`crm.workspace.open`) | Layout gate |
| See a CRM row in the bell | Workspace access now + record in scope now | Backend visibility filter |
| Receive a CRM notification | Stakeholder relation or oversight (`crm.access.admin`) + workspace access + record scope at send time | Recipient resolver |
| Open a notification target | The target route's `anyOf` actions + server read authorization | `canOpenRoute` + API guards |
| Lead import entry | `leads.import` | Topbar render + `@RequireSalesCrmAction` |
| Master import entry | `database.import` | Topbar render + Database screen + `@RequireSalesCrmAction` |
| Realtime handling | `ready` entitlement with `hasWorkspaceAccess` for the signed-in user | Client rule 8.4(1); server room per user |
| Receive any socket at all | Active, not revoked, not separated account | Gateway account gate |
| Push of CRM rows | `SALES_CRM_PUSH_ENABLED` and (if D2 B) code allow-list | Push service |

---

## 18. Failure, retry, idempotency and concurrency

| Case | Behaviour |
|---|---|
| Business transaction fails | No audit row, no CRM row, no Apex row, no emit (all inside the transaction; emit only after resolve) |
| Notification write fails inside the transaction | Transaction fails (durable notification is part of the business write, as today); caller sees an error; nothing partial |
| Socket emit throws or no client connected | Logged at warn, swallowed; business result returned; row stays durable; bell count poll shows it within 15 s |
| Push failure | Already swallowed; CRM push is off by default |
| Duplicate request with idempotency key | Existing `runIdempotently` / lead create replay; `persistNew` upserts on `(sourceEventId, targetUserId)` and `(userId, dedupeKey)`; replay returns no new envelopes |
| Same event delivered twice to a tab | LRU dedupe on `id`; invalidation is idempotent anyway |
| Two tabs of the same user | Both receive; each refetches its active queries; dedupe per tab |
| Event arrives during account switch | Dropped (bound socket user ≠ auth user, or entitlement not ready) |
| Event arrives after revocation but before refresh | Invalidation triggers re-authorized reads, which 403 → guard leaves the workspace; no data is shown from the socket |
| Reconnect storm | One coordinator cycle per 30 s |
| Recipient loses access between send and read | Read-time filter hides the row |
| Historical import / rehearsal | `persistHistorical` only; never an Apex row; `suppressEvents` on imports; push gate default off |

---

## 19. Security and privacy threat model

| Threat | Mitigation | Test |
|---|---|---|
| Socket payload leaks record data | Envelope schema of ids/topics only; 256-byte cap; serializer test over every code | B-U3, B-U4 |
| Push sends record text to a third-party push service | CRM push off by default and skipped in cron; fixed copy if ever enabled | B-U6, B-PG4 |
| Bell shows records outside scope | Send-time scope + read-time filter | B-U8, B-PG2, B-PG3 |
| Role-name privilege | Evaluated actions only; static test forbids `role: { name` in `sales-crm/common` | B-U7 |
| Stale socket after logout/account switch | Socket re-created on token change; client drop rule; gateway account gate | F-U4, F-U5, E-5 |
| Open redirect / data in URL via `link` | Server builds targets from ids; client allow-list | F-U8 |
| CRM data at rest in the browser | Exclude from persistence; remove on revocation | F-U10 |
| Forged socket event from page script | Socket events only trigger re-authorized reads; nothing rendered from payload | F-U6 |
| Notification flooding | Recipients capped at 200 per event; coalescing 250 ms | B-U9, F-U7 |
| Communication logging misread as delivery | `lead.communication_logged` stays audit-only | B-U10 |
| Fake browser audit rows | Topbar `logAction` removed | F-U12 |

---

## 20. Test matrices

### 20.1 Backend unit (`backend/test/unit/sales-crm-wp20-*.spec.ts`)

| Id | Proves |
|---|---|
| B-U1 | `deliverAfterCommit` runs only after the transaction resolves; a throwing gateway does not reject the service call |
| B-U2 | Notification/push failure does not roll back the CRM transaction (gateway and push mocked to throw; lead, audit and notification rows committed) |
| B-U3 | Every catalogue code yields an envelope with only `v,id,n,t,p`, ≤ 256 bytes, no strings outside the topic vocabulary |
| B-U4 | No title, message, name, company, email, phone, amount, budget, rate, file name, URL in any envelope (fixture with sentinel values) |
| B-U5 | Duplicate `record()` with the same idempotency key creates one Apex row per recipient and no second envelope |
| B-U6 | `deliverPending` and `deliver` skip `entityType='sales_crm'` with the flag off; non-CRM rows still pushed |
| B-U7 | Recipient resolver selects oversight by evaluated action; static scan finds no role-name filter |
| B-U8 | Recipient outside record scope is dropped; inactive or workspace-less user dropped |
| B-U9 | Recipient cap and dedupe across groups (one row per user) |
| B-U10 | `lead.communication_logged` produces no notification and only an actor echo |
| B-U11 | Quiet hours / preferences set `p=0`, row still created |
| B-U12 | Access change emits `sales-crm:access-changed` after commit; failure swallowed |
| B-U13 | `persistHistorical` never writes `notifications`; import path (`suppressEvents`) creates no rows and no emit |
| B-U14 | Non-CRM notification list and count unchanged when no CRM rows exist (snapshot) |

### 20.2 Backend real-PostgreSQL (`backend/test/integration-pg/sales-crm-wp20-notifications.int-spec.ts`, disposable local database only)

| Id | Proves |
|---|---|
| B-PG1 | Concurrent identical lead creates produce one lead and one notification per recipient (`@@unique` holds) |
| B-PG2 | List/count hide a row after the recipient's lead is reassigned out of scope |
| B-PG3 | List/count hide all CRM rows after workspace access removal; reappear after restoration |
| B-PG4 | Pending-push query excludes CRM rows; imported/historical batch rows never in `notifications` |
| B-PG5 | Rollback test: forced failure after `persistNew` leaves no rows in either table |
| B-PG6 | Visibility filter uses ≤ 5 queries for 50 rows (query counter) |

### 20.3 Frontend unit/integration (Jest + Testing Library)

| Id | Proves |
|---|---|
| F-U1 | Exactly one `io()` call in the CRM workspace (layout + Topbar + bell mounted; `socket.io-client` mocked) |
| F-U2 | Apex TopBar renders the extracted bell with identical behaviour (existing bell tests moved, plus mark-read and href cases) |
| F-U3 | Duplicate `sales-crm:changed` with the same `id` invalidates once and adds no bell entry |
| F-U4 | Account switch: queries `["sales-crm",…]` and bell data removed; event for the previous user dropped |
| F-U5 | Token change re-creates the socket with the new token and disconnects the old one |
| F-U6 | Event for an inaccessible record renders nothing new; only re-authorized reads happen; 403 leads to the guard path |
| F-U7 | Coalescing: 10 events in 250 ms → one invalidation per prefix; only active queries refetch |
| F-U8 | `isSafeCrmTarget` accepts catalogue targets, rejects external, `javascript:`, `//host`, unknown query keys |
| F-U9 | Revocation with the bell open or a CRM dialog open: both close, CRM queries removed, user sent to `/dashboard` |
| F-U10 | `["sales-crm"]` queries are not written to localStorage; non-CRM queries still are |
| F-U11 | Import button hidden without `leads.import`/`database.import`; shown and opening `ImportWorkflowDialog` with it |
| F-U12 | No Topbar action changes `localStorage["salescrm_audit_logs"]`; Topbar does not import `logAction` |
| F-U13 | Missed event recovery: reconnect triggers one CRM invalidation + entitlement refresh per 30 s, no interval timers added (fake timers assert no new `setInterval`) |
| F-U14 | Keyboard: bell, profile menu, hamburger, import: Tab order, Enter/Space, Escape, focus return; dialogs trap focus |
| F-U15 | `theme.tsx` without effect state; SSR snapshot `light`; stored `dark` applied without mismatch warning |
| F-U16 | Existing non-CRM `notification:new` toast and `SalesCrmAccess`/announcement handling unchanged |

### 20.4 Browser (Playwright, local only, `e2e/tests/sales-crm-shell.spec.ts`)

| Id | Proves |
|---|---|
| E-1 | 375, 768, 1280 px: no page-level horizontal overflow on every CRM route, with bell panel, profile menu and import dialog open |
| E-2 | Every interactive control in Topbar, Sidebar and shared dialogs ≥ 44 × 44 px at 375 and 768 px (and at 1023 px) |
| E-3 | Keyboard-only: open bell, move through items, open a notification, open import, cancel, close with Escape, focus returns |
| E-4 | One WebSocket per page in the CRM workspace (`page.on('websocket')` count) |
| E-5 | Logout → login as another user in the same tab: no previous bell rows or CRM rows visible; socket re-authenticated |
| E-6 | Revoke access in a second session while the bell or a dialog is open: UI closes, data gone, Apex Home shown |
| E-7 | Non-CRM pages: bell, toast and ticket live updates unchanged |

---

## 21. Performance targets and limits

| Item | Target |
|---|---|
| Sockets per tab in the CRM workspace | exactly 1 |
| Socket payload | ≤ 256 bytes |
| Emits per business write | recipients + 1 actor echo, recipients capped at 200 |
| Client invalidation | coalesced 250 ms; active queries only |
| New polling | none; existing bell polls (15 s / 60 s with backoff) only |
| Reconnect recovery | ≤ 1 CRM-wide invalidation per 30 s |
| `GET /notifications` with filter | ≤ 5 extra queries, p95 < 150 ms locally for 50 rows |
| `GET /notifications/unread-count` | ≤ 3 queries, p95 < 80 ms locally |
| Recipient resolution | ≤ 1 entitlement snapshot per distinct candidate per event |
| CRM shell First Load JS | no increase > 3 kB gzip versus baseline build |

---

## 22. Local commit slices

Every slice: local only, staged by exact paths, gate green before commit, nothing pushed. Gates use the commands already used by WP-15 to WP-19: backend `npx tsc --noEmit -p tsconfig.json`, `npx jest <slice specs>` then the Sales CRM unit suite; frontend `npx tsc --noEmit`, `npx jest <slice tests>`, changed-file `npx eslint <files>`, `npm run build` (Next.js stays 16.4.6); architecture `node scripts/architecture/validate-boundaries.test.mjs` and the boundary check; `git diff --check`.

| Slice | Commit message | Contents | Gate |
|---|---|---|---|
| S1 | `feat(sales-crm): safe realtime envelope and push gate` | 14.1 + B-U1..B-U4, B-U6, B-U11, B-U12 | backend typecheck, slice + Sales CRM unit suites, existing notification specs (`p1.notification-event`, `push-notification.service`, `p1d.notification-monitoring`) |
| S2 | `feat(sales-crm): scope-checked recipients and safe notification copy` | 14.2 + B-U5, B-U7..B-U10, B-U13 | same + all producer specs from WP-09..WP-19 |
| S3 | `feat(notifications): hide out-of-scope sales crm rows` | 14.3 + B-U14, B-PG1..B-PG6 | same + integration-pg suite on a disposable local database |
| S4 | `refactor(notifications): shared notification bell and socket handlers` | `NotificationBell.tsx`, `topbar.tsx`, `useSocket.ts` + F-U2, F-U5, F-U16 | frontend typecheck, tests, lint, build |
| S5 | `feat(sales-crm): realtime refresh and session guard` | realtime helper, layout, guard, persistence exclusion, SalesCrmLeads cleanup, Database/Communication listeners + F-U1, F-U3, F-U4, F-U6, F-U7, F-U9, F-U10, F-U13 | same + architecture |
| S6 | `feat(sales-crm): shell bell, import entry and topbar cleanup` | Topbar rewrite, shell bell slot + F-U8, F-U11, F-U12, F-U14 (Topbar part) | same |
| S7 | `fix(sales-crm): shell accessibility and dialog sizing` | 13 (A1–A13), theme fix, ConfirmModal + F-U14, F-U15, E-1..E-7 | same + local Playwright run at 375/768/1280 |

**Proposed commits: 7.** Each slice compiles and passes on its own; S4 has no CRM dependency, S5 depends on S1 (event names), S6 on S4 and S5.

---

## 23. Rollback per slice

All rollbacks are local, before any push, and need your instruction at that moment.

| Slice | Rollback | Side effects |
|---|---|---|
| S1 | `git revert <S1>` | Old `sales-crm:notification` emit returns (no listener); CRM push returns to "pushed by cron" — prefer setting `SALES_CRM_PUSH_ENABLED` unset over reverting |
| S2 | `git revert <S2>` | Old copy/targets/admin selection return; existing rows keep whatever copy they were written with |
| S3 | `git revert <S3>` | Bell shows all CRM rows again; no data change |
| S4 | `git revert <S4>` (after S5/S6 reverts if they are present) | Apex TopBar back to inline bell |
| S5 | `git revert <S5>` | No CRM socket; persistence of CRM queries resumes |
| S6 | `git revert <S6>` | Mock bell and `logAction` return |
| S7 | `git revert <S7>` | Sizing and a11y back to WP-19 state |

No slice writes data or schema, so no database rollback exists or is needed.

---

## 24. Decisions required from you (recommendation first)

| # | Question | Recommended | Alternative |
|---|---|---|---|
| D1 | How should the CRM workspace use the socket? | **A.** Extend `useSocket` (CRM handlers, reconnect on token change) and call it once in the CRM layout; leave ticket pages as they are | B. Turn `useSocket` into one shared app-wide connection now (also removes the extra sockets on ticket pages; wider blast radius) |
| D2 | CRM push notifications in WP-20? | **A.** Off: skip `sales_crm` rows in push and in the pending-push cron; flag `SALES_CRM_PUSH_ENABLED` default off | B. Allow push, flag-gated, only for `lead.transferred`, ownership decisions, `requirement.received`, `requirement.sourcing_lead_changed`, with fixed data-free text |
| D3 | Notification text | **A.** Fixed copy per event code with no names, companies, titles or amounts | B. Keep the current text (company, trainer and requirement names appear in the bell) |
| D4 | Rows the user can no longer see | **A.** Hide them from the list and the unread count | B. Show a generic "This item is no longer available" row |
| D5 | Who replaces the `ADMIN`/`SUPER_ADMIN` role lookup for "notify admins" events? | **A.** Users whose evaluated entitlement includes `crm.access.admin`, each record-scope checked | B. Drop admin fan-out; notify stakeholders only |
| D6 | Entity ids in socket events | **A.** No: topics only, wider but safe refetch | B. Include the opaque record id for targeted refetch |
| D7 | Ownership changes are audit-only today (D09-10). Notify? | **A.** Yes, notify only the directly affected people: new owner, approvers of a request, the requester on a decision | B. Keep D09-10: audit only |
| D8 | Fix the `theme.tsx` lint error in WP-20? | **A.** Yes, in S7 (shell file, small, removes a standing lint failure) | B. Leave it for a separate lint clean-up |
| D9 | Topbar placeholders ("Location coming soon", no-op "My Profile", role badge) | **A.** Remove Location; "My Profile" opens Apex `/profile`; show CRM function names instead of the role label | B. Keep them as they are |
| D10 | Stop saving Sales CRM data in the browser's 24-hour query cache? | **A.** Yes, exclude `["sales-crm", …]` from persistence | B. Keep it and only clear on revocation |

### Blockers

- None that stop planning. Before Slice 1: a clean `git status` must be confirmed on the device (section 1.2).

---

## 25. Definition of done

- Every decision D1–D10 answered and reflected.
- S1–S7 committed locally one by one after their gates, each with your explicit commit instruction at that time.
- One bell and one socket in the CRM workspace; mock bell and Topbar `logAction` gone.
- All CRM socket payloads match the envelope; no record data in any socket or push payload.
- CRM push off (or as decided), including the pending-push cron.
- Recipients and bell rows respect evaluated actions and record scope; no role-name gate in `sales-crm/common`.
- Revocation, logout and account switch clear CRM data and close CRM UI immediately; CRM data not persisted in the browser.
- Import entry hidden without its action and reuses WP-15.
- 44 px controls below 1024 px; keyboard paths for bell, menus, import and dialogs; no overflow at 375/768/1280.
- `lead.communication_logged` still audit-only; historical/imported rows never become Apex notifications.
- Backend and frontend suites green; build green on Next.js 16.4.6; architecture checks green; no schema, migration or dependency change.
- `WP-20-CONTRACT.md` and pre-commit reports written (untracked unless you ask to commit them).
- Nothing pushed, deployed or changed remotely.

---

## 26. Carry-forward

- **WP-21:** legacy notification import into `SalesCrmNotification` only (`persistHistorical`, `legacyId`, `migrationBatchId`); never into `notifications`; never pushed; never emitted.
- **WP-22:** reconciliation of legacy notifications and audit rows; check that zero Apex `notifications` rows reference a migration batch.
- **WP-23:** legacy column contraction; remove `audit-log.ts` and the unmounted legacy settings/analytics panels that still call it (with approval).
- **WP-24:** staging rehearsal with `SALES_CRM_PUSH_ENABLED` unset and comms log-only; decide push activation (if D2 B); scope-aware live refresh for non-recipient viewers; CRM event keys in Apex notification preferences; optional app-wide single socket (if D1 A was chosen); performance tuning against section 21.
- **Outside WP-20:** remote staging reconciliation and any push, PR or deployment, each only on your explicit instruction.
