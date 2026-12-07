# WP-19 Sales CRM Communications Layer: implementation plan

Status: **PLAN ONLY. Not approved. No code, schema, staging or commit has been made for WP-19.**
Implementation must not start until the user answers the named decisions in section 19.

Default and only enabled behaviour in WP-19: **LOG_ONLY**. Nothing in WP-19 sends a real email, WhatsApp message or
Teams message. LIVE delivery is designed here as an interface only and needs a later, explicit decision, credentials
and its own work package.

---

## 1. Baseline

| Check | Result | How it was checked |
|---|---|---|
| Working location | Main checkout `C:\Users\LENOVO\Downloads\apex-os` (folder access to the device). Not a `.claude\worktrees` path. Worktree OFF. | Device folder listing |
| Branch | `feat/sales-crm-access-foundation` | `.git/HEAD` = `ref: refs/heads/feat/sales-crm-access-foundation` |
| HEAD | `39b244465ded243f4b2cc28bbf5e4eac1a8db884` (`39b24446`) | `.git/refs/heads/feat/sales-crm-access-foundation` |
| Local `staging` | `39b24446` (same commit) | `.git/refs/heads/staging` |
| WP-18 commits | Present: settings configuration backend, templates backend, Next.js upgrade, audit reader, settings API clients, settings workspace, and `docs(sales-crm): settings audit and template contract` as the last entry | `.git/logs/HEAD` tail |
| WP-18 contract | Present: `docs/sales-crm-migration/phase-2/WP-18-CONTRACT.md` and `WP-18-IMPLEMENTATION-PLAN.md` | File listing |
| Next.js | `16.4.6` (`next` and `eslint-config-next`) | `frontend/package.json` |
| Tracked tree and index | Clean at file-stat level: the index (v2, 2,188 entries, no conflict stages) was parsed and compared by size and mtime against the working files in `backend/src`, `platforms/`, `backend/test`, `docs` and `frontend/components`; 0 modified. No mtime later than the index write time was found. | Index parser over staged copies |
| Untracked files | `outputs/`, `phase1-ticket-time-engine.patch`, existing untracked plans and reports, local SQL bootstrap files. **Not opened for edit, not moved, not staged.** | Root listing compared with the index |
| Remote, server, database | None needed for planning. No fetch, pull, push, deploy, PR, server start or database call was made. | n/a |

**Limitation to state plainly:** git commands could not be run against the Windows checkout from this session, so
"clean" is a stat-level comparison of the index with the working files, not `git status`. Before slice 1 begins, the
implementer must run `git status --porcelain=v1 --untracked-files=all` and `git log -1 --format=%H` locally and stop if
either differs from this section.

`origin/staging` has divergent history (WP-18 contract §15). It must not be pushed or force-pushed. Nothing in this plan
changes that.

---

## 2. Source CRM inventory (`C:\Users\LENOVO\Downloads\Pre_Sales_CRM`, read only)

Classification key: **active** (wired and reachable), **browser-only** (localStorage or client-side only),
**mock** (fake or hard-coded data), **unsafe** (security defect), **integration-dependent** (needs third-party
credentials), **unused/unreachable**, **replaced by Apex**, **deferred** (out of WP-19).

| # | Source item | What it does | Classification |
|---|---|---|---|
| S1 | `frontend/src/components/communication/MessageComposer.tsx` (44 KB) | Composer for `teams`, `email`, `whatsapp`; recipient selection; template picker; renders templates **in the browser** from `templateRecordData` (raw email, phone, `sender_email = user.email`); calls the provider **first**, then writes the activity, then writes the local message store; `wa.me` fallback via `window.open`; opt-out check on `recordData` keys | active, unsafe, integration-dependent |
| S2 | `MessageComposer` → `persistLinkedActivity` / `buildChannelDetails` | Activity types `Email Sent`/`Email Failed`, `WhatsApp Sent`/`WhatsApp Opened`/`WhatsApp Failed`, `Teams Share`/`Teams Failed`; `stageDetails` stores recipient email, phone, preview, provider, location and a full `recordSnapshot` | active, unsafe (over-collection of personal data) |
| S3 | `MessageComposer` follow-up block | Optional follow-up from `followupDate` at fixed 09:00 | active |
| S4 | `LeadList.tsx` composer usage (line ~638) | Passes `canViewSensitive={true}` hard-coded and a mock `owner_email: "owner@salescrm.io"` | mock, unsafe |
| S5 | `LeadInfoPanel.tsx` composer usage (line ~726) | Opens the composer from lead detail | active |
| S6 | `frontend/src/components/ui/TemplatePicker.tsx` | Active templates by channel from localStorage; category options; browser render | browser-only; replaced by Apex (WP-18 store) |
| S7 | `frontend/src/lib/communication-store.ts` | localStorage templates and messages, seed templates; `renderTemplateWithVariables` is **two-pass** (catalogue replace then a regex over `{{key}}`), so a value containing `{{...}}` can expand again | browser-only, unsafe; replaced by Apex WP-18 single-pass renderer |
| S8 | `frontend/src/lib/integration-store.ts` | localStorage `salescrm_integration_settings` (Outlook, Teams, WhatsApp `businessApiEnabled`, `defaultCountryCode`, phone, location flags) | browser-only |
| S9 | `frontend/src/lib/server/integration-providers.ts` | `getIntegrationRuntimeStatus` sets mode `live` **automatically whenever env vars are present**; real `fetch` to Microsoft identity token endpoint, Graph `sendMail` (`saveToSentItems`), Teams incoming webhook, Meta Graph `v20.0/{phoneNumberId}/messages` (one call per phone in a loop), Twilio `Calls.json`, location webhook; returns provider error payloads to the client; no retries, no idempotency | integration-dependent, unsafe |
| S10 | `frontend/src/lib/server/integration-auth.ts` | `parseActor` trusts an actor object **from the request body** (spoofable role); `canUseCommunication` only checks `role !== "SYSTEM"`; `canShareBroadly` is role-name based | unsafe |
| S11 | `frontend/src/app/api/integrations/email/route.ts` | Next route handler, no session auth; needs `to`, subject, body; 502 on failure | active, unsafe, integration-dependent |
| S12 | `.../integrations/whatsapp/route.ts` | 10–15 digit validation; Meta Cloud or manual fallback | active, unsafe, integration-dependent |
| S13 | `.../integrations/teams/route.ts` | Needs at least one recipient, team or department; webhook POST | active, unsafe, integration-dependent |
| S14 | `.../integrations/phone/route.ts` | Twilio click-to-call | integration-dependent; deferred (calls are WP-09/10 in Apex) |
| S15 | `.../integrations/location/route.ts` | Location check-in webhook | integration-dependent; deferred |
| S16 | `.../integrations/status/route.ts` | **Unauthenticated**; exposes `requiredEnv` and `missingEnv` names | unsafe |
| S17 | `frontend/src/lib/integration-api.ts` | Client wrapper; `actorFromUser` defaults to `anonymous`/`SYSTEM` | active, unsafe |
| S18 | `frontend/src/types/integration-api.ts` | `IntegrationRuntimeMode = "live" \| "not-configured" \| "manual"`; `IntegrationResult`; request types | active (types only) |
| S19 | `frontend/src/components/settings/Integrations.tsx` (16 KB) | Status UI showing "Missing env: …" names; toggles localStorage settings | active, browser-only, unsafe (leaks env names) |
| S20 | `frontend/src/components/settings/CommunicationTemplates.tsx` | Template management | replaced by Apex (WP-18) |
| S21 | `frontend/src/components/communication/CallActionModal.tsx` + test; `tel:` links | Call outcome dialog | replaced by Apex (WP-09/WP-10 call logs) |
| S22 | `frontend/src/lib/user-location-store.ts`, `components/integration/AppLocationTracker.tsx` | `navigator.geolocation`, localStorage `salescrm_current_user_location`; mounted in the protected layout | browser-only, deferred |
| S23 | Env var names (names only, values never read): `MICROSOFT_TENANT_ID`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `OUTLOOK_SENDER_EMAIL`, `MICROSOFT_TEAMS_WEBHOOK_URL`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `TWILIO_TWIML_URL`, `LOCATION_CHECKIN_WEBHOOK_URL` | Provider configuration | integration-dependent |
| S24 | Source backend (NestJS) | **No communication module.** The activity DTO accepts any `activityType` string | unused for communications |
| S25 | Attachments | None in the communication path (no attachment field in requests or provider calls) | unused/unreachable |
| S26 | Retries and delivery receipts | None; a failure is logged as a `… Failed` activity and the user retries manually | absent |
| S27 | Audit | Only the lead activity row and the local message store; no server audit of sends | absent |
| S28 | Tests | Only `CallActionModal.test.tsx`; no composer, provider or route tests | absent |

**Actual outbound calls in the source:** 6 distinct HTTP destinations (Microsoft token, Graph `sendMail`, Teams
webhook, Meta Graph messages, Twilio calls, location webhook), plus browser hand-offs `wa.me` (`window.open`),
`mailto:` and `tel:`. None is ported by WP-19.

---

## 3. Apex inventory (main checkout, HEAD `39b24446`)

| # | Apex item | Finding relevant to WP-19 |
|---|---|---|
| A1 | `sales-crm/templates/template-catalog.ts` | Channels `email`, `whatsapp`, `teams`; 8 categories per channel; 21 placeholders with sensitivity `normal`/`contact`/`money`; limits (body 5000/5000/4096, subject ≤250 and empty for WhatsApp, ≤50 placeholders) |
| A2 | `templates/template-renderer.ts` | Single-pass render; `scanPlaceholders` reports unknown and unbalanced; empty value renders `[Label]` |
| A3 | `templates/template-validation.ts` | Plain-text rules: rejects tags, `javascript:`/`vbscript:`/`data:`, NUL and control chars; single-line name/subject |
| A4 | `templates/templates.controller.ts` | 8 routes, **class-level `crm.settings.manage`**; preview uses sample values only. Ordinary composer users cannot read templates today |
| A5 | `templates/templates.service.ts` | Create/update/status with `expectedRevision`, advisory lock, snapshots; no delete; new templates start `inactive` |
| A6 | `settings/settings-documents.repository.ts` | `TEMPLATES_DOCUMENT = 'communication-templates'` in `sales_crm_configurations`; snapshot keys `communication-templates@vNNNNNN` |
| A7 | `leads.controller.ts` | `POST :id/activities`, `POST :id/call-logs`, `POST :id/notes` need `leads.activity.create`; `PATCH`/`DELETE :id/activities/:activityId` need `leads.sensitive.edit` |
| A8 | `leads/lead-activity.service.ts` + `dto/create-activity.dto.ts` | **Generic route accepts any `activityType` (1–100 chars)**, so a user can forge "Email Sent"; event `lead.activity_added` (auditOnly) plus `eventLogger` `LEAD_ACTIVITY_ADDED` |
| A9 | `leads/lead-call-log.service.ts` | The pattern to copy: required key, one transaction (claim key → `LeadActivity` with `containsSensitiveData: true` and `stageDetails.idempotencyKey` → optional `FollowUp` + `recalculateNextFollowUpAt` → `recordActivityMonotonically` → event `lead.call_logged` auditOnly), then `deliverAfterCommit`; P2002/409 race re-reads the winner; fingerprint mismatch → `SALES_CRM_IDEMPOTENCY_CONFLICT` |
| A10 | `leads/lead-access.policy.ts` | `canMutate` = isAdmin OR owner (isAdmin from `AccessPolicyService.isAdmin`); `canViewContact` = admin OR owner OR former owner with live grant OR `leads.contact.view`; `canViewActivitySensitive` = admin OR owner |
| A11 | `leads/lead-response.mapper.ts` | `toLeadView` nulls email/phone/alternatePhone without contact visibility; `toActivityView` redacts `comment`, `message`, `stageDetails` to `******` when `containsSensitiveData` and viewer is not admin/owner |
| A12 | `deals/deal-view.ts` | Deal money visible with `deals.amount.view` or as lead owner |
| A13 | `SalesAccessService.findAccessibleLead(id, user, include, 'read'\|'write')` | Established scope check; out-of-scope → existing 404 behaviour |
| A14 | `common/sales-crm-idempotency.service.ts`, `sales-crm-idempotent-run.ts`, `sales-crm-idempotency-key.ts` | `SalesCrmIdempotencyKey` (key, scope, `responseHash` = sha256 of canonical payload); header `X-Idempotency-Key`, 8–200 chars `[A-Za-z0-9._:-]`; no result-reference column |
| A15 | `common/sales-crm-events.service.ts`, `sales-crm-lifecycle-events.ts` | Writes audit (`crm.<event>`, entity `sales_crm.<type>`) and optional notifications; auditOnly list includes `lead.activity_added`, `lead.call_logged` |
| A16 | `common/sales-crm-notification.service.ts`, `sales-crm-realtime.service.ts` | Notification rows + websocket via `EventsGateway` only; no push or email on this path |
| A17 | `common/sales-crm-errors.ts`, `sales-crm-row-locks.ts`, `sales-crm-record-access.ts` (`userActions`) | Error envelope, row locks, action lookup |
| A18 | `common/sales-crm-requirement-read.port.ts` + default provider | Port for scoped requirement reads (for `requirement_title`) |
| A19 | `access/sales-crm-access.constants.ts` | Has `leads.activity.create`, `leads.contact.view`, `deals.amount.view`, `crm.settings.manage`, `crm.audit.view`; **no communication-specific action**. `leads.activity.create` comes from PRESALES, SALES, SOURCING, CLIENT_MEETING, FOLLOW_UP baselines; `deals.amount.view` from DEAL_CLOSING, leadership and TEAM_LEAD |
| A20 | `access/sales-crm-access.guard.ts` | `@RequireSalesCrmAccess()` / `@RequireSalesCrmAction()`; entitlement evaluated per request (revocation applies on the next request) |
| A21 | `audit/audit-catalogue.ts`, `audit-redaction.ts`, `audit-reader.service.ts` | WP-18 audit reader; new event needs a catalogue label and redaction rule |
| A22 | `platform/email/email.service.ts` | **Real outbound**: Resend `emails.send` (env names `RESEND_API_KEY`, `RESEND_FROM_EMAIL`; `SMTP_*` also listed). Must not be imported by WP-19 |
| A23 | `operations/notifications/push-notification.service.ts`, `notification-event.service.ts` | **Real outbound**: web-push `sendNotification` (`VAPID_*`). Sales CRM path bypasses it |
| A24 | `backend/.env.example` (names only) | `MICROSOFT_TENANT_ID`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` already exist for the OneDrive backup vault, **the same names the source used for Graph email**. Env presence must never imply LIVE |
| A25 | Prisma `LeadActivity` (`sales_lead_activities`) | id, leadId, activityType, comment, previousStage, newStage, createdById, occurredAt, createdAt, stage, `message`, `stageDetails Json`, actorDepartmentId, actorTeamId, `containsSensitiveData`, legacy fields, indexes |
| A26 | Prisma `FollowUp`, `SalesCrmIdempotencyKey`, `SalesCrmConfiguration`, `ActivityLog` | Reusable as they are; `FollowUp.creationRequestId @unique` |
| A27 | Prisma `Lead`, `Deal`, `Requirement` | Lead: `company`, `poc`, `email` (required), `phone`, `alternatePhone`, `leadStage`, `serviceInterest`, `initialNotes`, `ownerId`, `nextFollowUpAt`, `deletedAt`, `customFields`, `phones` relation. Deal: `value`/`valueNext`, `paymentStatus`. Requirement: `title`, optional `leadId`. **No opt-out field, no meeting-link field, no communication model** |
| A28 | `platforms/business/sales-crm/leads/frontend/components/LeadList.tsx` | Existing `mailto:` "Send Email" action (`handleEmail`, disabled without contact) and `tel:` via `CallActionModal`; no composer |
| A29 | `leads/frontend/components/LeadInfoPanel.tsx` | `tel:` and `mailto:` anchors (lines ~290, ~293), `CallActionModal` |
| A30 | `leads/frontend/components/ActivityTab.tsx` | Filters custom tabs by `activityType` substring; renders `activityType` text |
| A31 | `leads/frontend/components/CallActionModal.tsx` + test | Apex call logging (WP-09/10); untouched by WP-19 |
| A32 | `shared/frontend/api/sales-crm-leads-api.ts` | `logCall(id, data, idempotencyKey)` sends `X-Idempotency-Key` (pattern to copy) |
| A33 | `shared/frontend/api/sales-crm-settings-api.ts`, `index.ts`, `api-connector.ts` | API client conventions; public subpath `@apex/sales-crm-shared/api` |
| A34 | `shared/frontend/components/CrmDialog.tsx`, `shared/frontend/lib/crm-errors.ts` | Shared dialog (focus trap, Escape) and error classification |
| A35 | `settings/frontend/components/Integrations.tsx` | Placeholder "No integrations have been configured yet."; **not mounted** |
| A36 | `settings/frontend/components/SalesCrmSettings.tsx` | Tabs configuration, company, templates, audit, keyed by action; remounted on account switch |
| A37 | `shell/frontend/lib/crm-routes.ts` | Settings route `anyOf ['crm.settings.manage','crm.audit.view']` |
| A38 | `architecture-boundaries.json` | Enforced roots apps/platforms/database/shared; rule `frontend-no-backend`; aliases `@apex/sales-crm-*` |
| A39 | `sales-crm.module.ts` | Controllers list includes `TemplatesController`, `SettingsController`, `AuditController`; providers grouped (`LEAD_PROVIDERS`, `SETTINGS_PROVIDERS`, …) |
| A40 | Existing tests to copy | `backend/test/unit/sales-crm-wp18-*.spec.ts` (incl. the no-outbound-import test), `sales-crm-wp09-*.spec.ts`, `sales-crm-wp10b-create-idempotency.spec.ts`, `backend/test/integration-pg/s18-sales-crm-settings.int-spec.ts`, `s18b-…audit-reader.int-spec.ts`, `t15-external-service-isolation.int-spec.ts`, helper `helpers/sales-crm-wp18-fixtures.ts`; frontend `CallActionModal.test.tsx`, `settings-audit-api.test.ts` |
| A41 | Phase-2 plans `07-FILES-INTEGRATIONS-JOBS-PLAN.md`, `10-IMPLEMENTATION-SEQUENCE.md` | 07 proposes `sales-crm/communications/providers/`, a mode name `SALES_CRM_COMMS_MODE=disabled\|log-only\|live`, an optional `SalesCrmCommunicationLog`, and "zero outbound HTTP in log-only". 10 says `schema.prisma` is touched only by WP-03..06 and WP-23 |

**Schema change needed?** **No** for the recommended design (section 10). A dedicated table is an alternative that
would need a Prisma change and conflicts with the sequencing rule in `10-IMPLEMENTATION-SEQUENCE.md`; it is decision
D-19.1. Prisma was not edited.

---

## 4. Gap analysis

| Need | Source | Apex today | Gap WP-19 closes |
|---|---|---|---|
| Server-side authorisation of a message | Body-supplied actor, no session | Guard + scope exist for activities | New routes behind the guard, actor from JWT only |
| Composer users can read active templates | localStorage | Only `crm.settings.manage` can read | Read-only active-template path gated by `leads.activity.create` |
| Real-data rendering | Browser, raw contact data | Sample-only preview | Backend render with per-viewer placeholder authorisation |
| Mode control | Auto-LIVE on env presence | None | Mode resolver, LOG_ONLY default, fail-closed |
| Record of the message | Activity with raw recipient and record snapshot | Generic activity, forgeable | Dedicated log-only dispatch writing a minimised, immutable activity |
| Idempotency | None | Pattern exists (call logs) | Required key on dispatch |
| Audit | None | Events service | New auditOnly event `lead.communication_logged` |
| History | Local store | Activity list (all types) | Filtered communication history with redaction |
| Integration status | Unauthenticated, leaks env names | Unmounted placeholder | Authenticated status route and Settings tab with no env names |
| Outbound proof | None | WP-18 static test, T15 isolation test | Static, runtime-spy and real-backend tests |
| Composer UI | Exists (unsafe) | None | Port UI, replace data/logic with backend calls |
| Forged communication activities | n/a | Possible via generic route | Reserved types (D-19.7) |
| Edit/delete of communication records | n/a | Possible with `leads.sensitive.edit` | Immutability (D-19.8) |
| Opt-out | `recordData` keys | No field | Not honoured in WP-19 (D-19.12) |

---
## 5. Reuse map

Target root abbreviations: **BE** = `backend/src/modules/business/sales-crm/`, **FE** = `platforms/business/sales-crm/`.
Source root: `frontend/src/` of `Pre_Sales_CRM`.

| Source path | Target path | Classification | Reason | API route | Required action | Scope rule | Model/storage | Outbound behaviour | Test ownership | Dependency | Risk |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `components/communication/MessageComposer.tsx` (layout, channel tabs, fields, preview pane, follow-up block) | FE `leads/frontend/components/MessageComposer.tsx` (+ `.module.css`) | PORT_WITH_ADAPTERS | Keep the familiar UI; replace browser rendering, provider calls and local store with the API client | R2–R5 | `leads.activity.create` (UI gate) | write relationship (server) | none in browser | none (no `window.open`, no deep link) | FE component test | slice 3 client | Medium: large file, must drop all raw-contact assembly |
| `MessageComposer` `templateRecordData` / browser render | BE `communications/communication-render-context.service.ts` | REWRITE_REQUIRED | Browser rendering exposes contact data and is two-pass | R4, R5 | `leads.activity.create` | write relationship + per-placeholder visibility | none | none | BE unit + int | A2, A10, A12 | High if wrong: data leak |
| `MessageComposer` `persistLinkedActivity` / `buildChannelDetails` | BE `communications/communications.service.ts` (dispatch) | REWRITE_REQUIRED | Send-before-log order, raw recipient and `recordSnapshot` in `stageDetails` | R5 | `leads.activity.create` | write relationship | `LeadActivity` (minimised) | none | BE int | A9 pattern | Medium |
| `MessageComposer` follow-up block | Dispatch body `followup` (same transaction) | PORT_WITH_ADAPTERS | Same behaviour, atomic with the record | R5 | `leads.activity.create` | write relationship | `FollowUp` | none | BE int | A9 | Low |
| `MessageComposer` `isOptedOut` | none | DEFER | No Apex opt-out field (D-19.12) | — | — | — | — | — | — | schema/field decision | Low |
| `components/ui/TemplatePicker.tsx` | FE `leads/frontend/components/CommunicationTemplatePicker.tsx` | PORT_WITH_ADAPTERS | Keep channel/category filter UI; data from R3 | R3 | `leads.activity.create` | none (company-wide templates) | WP-18 document | none | FE component test | slice 2 | Low |
| `lib/communication-store.ts` | none (WP-18 store + renderer) | RETIRE_WITH_APPROVAL (not ported) | Replaced by WP-18; two-pass renderer unsafe | — | — | — | — | — | — | — | None for Apex |
| `lib/integration-store.ts` | none | RETIRE_WITH_APPROVAL (not ported) | Browser toggles must not control delivery | — | — | — | — | — | — | — | None |
| `lib/server/integration-providers.ts` (status logic) | BE `communications/communication-mode.resolver.ts` | REWRITE_REQUIRED | Source auto-enables LIVE on env presence | R1 | — | — | env name `SALES_CRM_COMMS_MODE` only | none | BE unit | — | High if copied |
| `lib/server/integration-providers.ts` (provider HTTP calls) | BE `communications/providers/communication-provider.port.ts` (interface only) | DEFER | LIVE is design-only; no adapter code in WP-19 | — | — | — | — | **none in WP-19** | static test | later LIVE WP | High if ported early |
| `lib/server/integration-auth.ts` | none (Apex guard + `LeadAccessPolicy`) | REWRITE_REQUIRED (already done by Apex) | Spoofable actor, role-name checks | all | per route | `findAccessibleLead` | — | — | BE int | A10, A13, A20 | — |
| `app/api/integrations/{email,whatsapp,teams}/route.ts` | BE `communications/communications.controller.ts` | REWRITE_REQUIRED | No session auth; replaced by backend routes | R2–R7 | per route | per route | `LeadActivity` | none | BE int | — | — |
| `app/api/integrations/status/route.ts` | BE `communications/communication-status.controller.ts` | REWRITE_REQUIRED | Unauthenticated, leaks env names | R1 | `leads.activity.create` or `crm.settings.manage` | none | none | none | BE int | — | Low |
| `app/api/integrations/{phone,location}/route.ts` | none | DEFER | Calls are WP-09/10; location is out of scope | — | — | — | — | — | — | — | — |
| `lib/integration-api.ts` | FE `shared/frontend/api/sales-crm-communications-api.ts` | REWRITE_REQUIRED | Must use the Apex connector and session, never a body actor | R1–R7 | — | — | — | — | FE API test | A33 | Low |
| `types/integration-api.ts` | FE `shared/frontend/api/sales-crm-communications-api.ts` (types) | PORT_WITH_ADAPTERS | Reuse request/result shapes; replace mode union | — | — | — | — | — | FE API test | — | Low |
| `components/settings/Integrations.tsx` | FE `settings/frontend/components/Integrations.tsx` (replace placeholder) | PORT_WITH_ADAPTERS | Keep the status-card layout; drop env names and local toggles | R1 | `crm.settings.manage` (tab) | none | none | none | FE component test | slice 5 | Low |
| `components/settings/CommunicationTemplates.tsx` | WP-18 templates tab | REUSE_AS_IS (Apex) | Already replaced | WP-18 routes | `crm.settings.manage` | — | — | — | WP-18 | — | — |
| `components/communication/CallActionModal.tsx` | `leads/frontend/components/CallActionModal.tsx` | REUSE_AS_IS (Apex) | Already replaced by WP-09/10 | call-logs | `leads.activity.create` | — | — | — | existing | — | — |
| `lib/user-location-store.ts`, `AppLocationTracker.tsx` | none | DEFER | Out of WP-19 | — | — | — | — | — | — | — | — |
| — | BE `templates/template-renderer.ts`, `template-catalog.ts`, `template-validation.ts` | REUSE_AS_IS | Single-pass, catalogue, sensitivity tags | R3–R5 | — | — | — | none | existing WP-18 tests | — | Low |
| — | BE `settings/settings-documents.repository.ts` | REUSE_AS_IS (read) | Active-template read from the same document | R3 | — | — | `SalesCrmConfiguration` | none | BE int | — | Low |
| — | BE `leads/lead-call-log.service.ts` | WRAP_LEGACY_LOGIC (pattern copy, not call) | Same transaction shape | R5 | — | — | — | — | — | — | Low |
| — | BE `common/sales-crm-lifecycle-events.ts`, `audit/audit-catalogue.ts`, `common/sales-crm-errors.ts` | EXTEND_EXISTING_APEX | New auditOnly event, catalogue label, error codes | R5 | — | — | `ActivityLog` | none | BE unit | — | Low (shared files) |
| — | BE `leads/lead-activity.service.ts` (reserved types) and activity PATCH/DELETE | EXTEND_EXISTING_APEX | Block forging and edits of communication records | existing routes | existing | existing | — | — | BE int | D-19.7, D-19.8 | Medium (behaviour change) |
| — | FE `LeadList.tsx`, `LeadInfoPanel.tsx` (entry points) | EXTEND_EXISTING_APEX | Add "Message" action | — | `leads.activity.create` | — | — | none | FE component | slice 4 | Medium (shared files) |
| — | FE `ActivityTab.tsx` | EXTEND_EXISTING_APEX | Show "Logged only — not sent" badge | — | — | — | — | — | FE component | slice 4 | Low |
| — | FE existing `mailto:`/`tel:` anchors in `LeadList.tsx`, `LeadInfoPanel.tsx` | UNRESOLVED (keep unchanged; retire only with approval) | Existing behaviour, user hand-off (D-19.6) | — | — | — | — | browser hand-off | — | D-19.6 | Low |
| — | FE `settings/frontend/components/SalesCrmSettings.tsx` | EXTEND_EXISTING_APEX | Add Integrations tab | — | `crm.settings.manage` | — | — | — | FE component | slice 5 | Low |

---

## 6. Mode contract

Three modes. The resolved mode is the same for all three channels in WP-19 (per-channel modes are a LIVE-phase
concern).

| Mode | Dispatch route | Record written | Status stored | UI label | Outbound |
|---|---|---|---|---|---|
| `DISABLED` | 409 `SALES_CRM_COMMUNICATION_DISABLED`; nothing written; key not claimed | none | — | "Messaging is turned off" (composer opens read-only, Send disabled) | none |
| `LOG_ONLY` (**default**) | Validates, renders on the backend, writes the activity, follow-up and audit in one transaction | `LeadActivity` | `logged_not_sent` | **"Logged only — not sent"** (banner, confirmation step and result) | **zero** |
| `LIVE` | **Not available in the WP-19 build.** Design only (section 7.6) | — | — | — | — |

**Resolution (`CommunicationModeResolver`, evaluated per request, no caching beyond process start):**

1. A code constant `LIVE_DELIVERY_SUPPORTED = false` is compiled into WP-19. While it is false, LIVE cannot be the
   result, whatever the configuration says.
2. The only configuration read is the **name** `SALES_CRM_COMMS_MODE` (value parsed, never logged or returned):
   - missing or empty → `LOG_ONLY`;
   - `log-only` → `LOG_ONLY`;
   - `disabled` → `DISABLED`;
   - `live` → `LOG_ONLY` with status reason `live_not_available` (fail closed, never silently LIVE);
   - any other value → `DISABLED` with status reason `invalid_configuration` (misconfiguration is visible, never
     permissive).
3. Provider credentials (any `MICROSOFT_*`, `WHATSAPP_*`, `RESEND_*`, Teams webhook names) are **never consulted** by
   the resolver. Their presence cannot change the mode. A unit test sets every one of those names to dummy values
   and asserts the mode is still `LOG_ONLY`.
4. A future LIVE enablement needs all of: a later approved WP that flips the code constant, a per-channel adapter,
   `SALES_CRM_COMMS_MODE=live`, and a per-channel allow-list. Never automatic.

Nothing is ever marked `sent` in WP-19. The status vocabulary in WP-19 is `logged_not_sent` only.

---

## 7. Channel contract

### 7.1 Common rules (all channels)

- Plain text only. Body and subject go through `template-validation.ts` rules (no tags, no `javascript:`/`vbscript:`/
  `data:` schemes, no NUL/control characters other than tab and newline; CR LF normalised). The rendered result is
  validated again after rendering, because placeholder values come from user-entered lead data.
- Rendering is single pass (`template-renderer.ts`). Values are inserted verbatim as text; the UI displays them as
  text (no `dangerouslySetInnerHTML`).
- The destination is chosen by **reference**, never by free text: the client sends a `destinationRef` such as
  `lead.email`, `lead.phone`, `lead.alternatePhone`, `lead.phones:<phoneId>`; the server resolves the value. This
  stops IDOR-by-address and stops the client asserting an address the viewer cannot see.
- WP-19 emits **no deep link** (`mailto:`, `wa.me`, `https://api.whatsapp.com`, `msteams:`,
  `https://teams.microsoft.com/l/...`). See 7.5.

### 7.2 Email

| Item | Rule |
|---|---|
| Fields | `destinationRef` (lead email only in WP-19: `lead.email`), `subject`, `body`, optional `templateId` + `templateRevision`, optional `followup` |
| Subject | Required, 1–250 chars after render, single line |
| Body | Required, 1–5000 chars after render |
| Destination validation | Lead `email` must be present and match a conservative RFC 5321 shape (`local@domain.tld`, ≤254 chars); otherwise 400 `SALES_CRM_COMMUNICATION_DESTINATION_INVALID` (no value echoed) |
| Categories | WP-18 email categories |
| Escaping | Plain text; a future LIVE adapter sends `text/plain` only |
| Log-only behaviour | Activity type `Email Logged`, status `logged_not_sent`, provider `none` |
| Future live interface | `deliver({channel:'email', to, subject, text, idempotencyKey}) → {status, providerRef?, failureCategory?}` |

### 7.3 WhatsApp

| Item | Rule |
|---|---|
| Fields | `destinationRef` (`lead.phone`, `lead.alternatePhone`, `lead.phones:<id>`), `body`, optional template, optional follow-up |
| Subject | Must be empty (400 if present) |
| Body | 1–4096 chars after render |
| Destination validation | Digits only after stripping spaces, `+`, `-`, `(`, `)`; 10–15 digits (source rule). No country-code guessing in WP-19 (the source `defaultCountryCode` is not ported) |
| Categories | WP-18 WhatsApp categories |
| Escaping | Plain text; WhatsApp formatting characters (`*`, `_`, `~`, backtick) are left as typed; a future adapter decides on escaping |
| Log-only behaviour | Activity type `WhatsApp Logged`, status `logged_not_sent` |
| Future live interface | Same `deliver` signature; business-initiated messages outside the 24-hour window need approved provider templates, which is a LIVE-phase decision |

### 7.4 Teams

| Item | Rule |
|---|---|
| Purpose | Internal share of a lead with Apex colleagues (as in the source) |
| Fields | `recipients: [{type:'user'\|'team'\|'department', id}]` (1–25), optional `subject` (≤250), `body`, optional template, optional follow-up |
| Body | 1–5000 chars after render |
| Destination validation | Each id must exist and be active in Apex; unknown or inactive ids → 400 listing positions only. No role-name "cross-team" gate (the source `canShareBroadly` is not ported); D-19.9 |
| Categories | WP-18 Teams categories |
| Escaping | Plain text; a future webhook adapter must escape Markdown |
| Log-only behaviour | Activity type `Teams Logged`, status `logged_not_sent`; recipient ids stored (internal ids, not personal contact data) |
| Future live interface | Same `deliver` signature with internal recipient resolution |

### 7.5 Deep links (`mailto:`, `wa.me`, Teams URLs)

**Decision recommended (D-19.6): a deep link is an outbound hand-off.** It moves lead contact data and message text
into a third-party client the moment it opens, and Apex cannot tell whether anything was sent. Therefore:

- WP-19 emits no deep link and never records a hand-off as sent.
- The composer has no "Open in WhatsApp/Outlook/Teams" button in LOG_ONLY.
- The existing `mailto:` "Send Email" action in `LeadList.tsx` and the `mailto:`/`tel:` anchors in `LeadInfoPanel.tsx`
  stay **unchanged** (they predate WP-19); retiring or keeping them is a separate approval.

### 7.6 Future LIVE design (not built)

- `CommunicationProviderPort` interface per channel; adapters live in `BE communications/providers/` in a later WP.
- Order: transaction 1 claims the key and writes the record as `queued`; commit; adapter call with the idempotency key
  passed to the provider where supported; transaction 2 sets `sent`/`failed` + provider reference. A crash between
  the two leaves `queued`, which a reconciler resolves (never a blind resend).
- Delivery-status vocabulary for later: `logged_not_sent`, `queued`, `sent`, `delivered`, `read`, `failed`,
  `unknown` (timeout with no receipt). WP-19 uses only `logged_not_sent`.
- Safe errors: failure categories only (`provider_unavailable`, `provider_rejected`, `destination_invalid`,
  `timeout_unknown`, `rate_limited`, `configuration_missing`); provider response bodies are never returned to the
  browser or stored.

---

## 8. Template and placeholder matrix

### 8.1 Template rules for the composer

1. The composer lists **active** templates only, filtered by channel and optionally category (R3).
2. Rendering happens only on the backend with real lead data (R4 preview, R5 dispatch).
3. Dispatch with a template sends `templateId` + `templateRevision`. The server re-reads the template inside the
   transaction: missing → 404 `SALES_CRM_TEMPLATE_NOT_FOUND`; inactive → 409 `SALES_CRM_TEMPLATE_INACTIVE`; revision
   differs → 409 `SALES_CRM_TEMPLATE_STALE` (the client re-fetches and re-previews).
4. Channel mismatch → 400.
5. One rendering pass; unknown or malformed placeholders → 400 `TEMPLATE_PLACEHOLDER_UNKNOWN` (keys listed, no values).
   This applies to manually typed text too.
6. The record keeps `templateId` and `templateRevision`; WP-18 snapshots allow the exact template text to be found
   later.
7. No hard-delete assumption: templates are never deleted (WP-18 D11), but a missing template on read is still handled
   (history shows "Template no longer available").
8. **Manual mode**: the user may edit the rendered text or type freely. The edited text is validated, scanned for
   placeholders (re-rendered in one pass, so `{{email}}` typed by hand still goes through authorisation) and stored
   with `templateEdited: true`.

### 8.2 21-placeholder source matrix

Columns: **Source** (Apex field), **Action/scope** (what the viewer must have; dispatch already requires the write
relationship), **Fallback** (empty or hidden), **Preview** (may it appear in preview), **Persist** (may the rendered
value be stored in the record body), **Audit** (is it redacted from audit metadata).

The audit row never contains rendered text, so every placeholder is "redacted from audit" by construction; the column
states the reason.

| # | Placeholder | Sensitivity | Source | Action / scope | Fallback | Preview | Persist | Audit |
|---|---|---|---|---|---|---|---|---|
| 1 | `lead_name` | normal | `Lead.company` (source: `company_name ?? lead_name ?? recordName`) | lead read | `[Lead Name]` | yes | yes | not in audit |
| 2 | `company_name` | normal | `Lead.company` | lead read | `[Company Name]` | yes | yes | not in audit |
| 3 | `contact_person` | normal | `Lead.poc` | lead read | `[Contact Person]` | yes | yes | not in audit |
| 4 | `lead_owner` | normal | Owner's display name (`ownerId` → user name) | lead read | `[Lead Owner]` (unowned) | yes | yes | not in audit |
| 5 | `email` | contact | `Lead.email` | `canViewContact` | `[Hidden]` if not visible; `[Email]` if empty | only if visible | yes (record is `containsSensitiveData`) | not in audit |
| 6 | `phone` | contact | `Lead.phone`; for WhatsApp the selected destination | `canViewContact` | `[Hidden]` / `[Phone]` | only if visible | yes (sensitive record) | not in audit |
| 7 | `alternate_phone` | contact | `Lead.alternatePhone` | `canViewContact` | `[Hidden]` / `[Alternate Phone]` | only if visible | yes (sensitive record) | not in audit |
| 8 | `whatsapp_number` | contact | `Lead.phones` entry marked WhatsApp, else the selected WhatsApp destination | `canViewContact` | `[Hidden]` / `[WhatsApp Number]` | only if visible | yes (sensitive record) | not in audit |
| 9 | `latest_note` | normal (but activity-sensitive) | Latest note activity text if `canViewActivitySensitive`, else `Lead.initialNotes`, else latest visible requirement title (source order) | lead read; sensitive notes need admin/owner | `[Latest Note]` | yes (only what the viewer can already see) | yes | not in audit |
| 10 | `owner_name` | normal | same as `lead_owner` | lead read | `[Owner Name]` | yes | yes | not in audit |
| 11 | `owner_email` | contact | Owner user's email (Apex user directory) | `canViewContact` on the lead (owner/admin always) | `[Hidden]` / `[Owner Email]` | only if visible | yes (sensitive record) | not in audit |
| 12 | `requirement_title` | normal | Latest requirement linked to the lead **that the viewer can read** via `sales-crm-requirement-read.port.ts` | requirement read scope | `[Requirement Title]` | yes | yes | not in audit |
| 13 | `deal_value` | money | Latest open deal value on the lead | `deals.amount.view` or lead owner (`deal-view.ts`) | `[Hidden]` / `[Deal Value]` | only if visible | yes (sensitive record) | not in audit |
| 14 | `follow_up_date` | normal | `followup.dueAt` from the request if present, else `Lead.nextFollowUpAt`; formatted in the company time zone | lead read | `[Follow-up Date]` | yes | yes | not in audit |
| 15 | `meeting_link` | normal | **No Apex field found** | — | always `[Meeting Link]` (D-19.11) | yes (fallback) | yes | not in audit |
| 16 | `payment_status` | normal | Latest deal `paymentStatus` | deal read scope | `[Payment Status]` | yes | yes | not in audit |
| 17 | `lead_stage` | normal | `Lead.leadStage` | lead read | `[Lead Stage]` | yes | yes | not in audit |
| 18 | `service_interest` | normal | `Lead.serviceInterest` | lead read | `[Service Interest]` | yes | yes | not in audit |
| 19 | `sender_name` | normal | JWT user display name | self | `[Sender Name]` | yes | yes | not in audit |
| 20 | `sender_email` | contact | JWT user's own email | self | `[Sender Email]` | yes (own data) | yes | not in audit |
| 21 | `current_date` | normal | Server date in the company time zone | none | never empty | yes | yes | not in audit |

**Hidden-value rule (D-19.10):** preview renders `[Hidden]` and returns `hiddenPlaceholders: ['email', …]` (keys
only). Dispatch **rejects** with 403 `SALES_CRM_COMMUNICATION_PLACEHOLDER_FORBIDDEN` listing the keys, so a record is
never stored with `[Hidden]` in it. In practice, dispatch requires admin or owner (`canMutate`), who can see contact
and deal money, so the rejection is a defence for future rules, for `requirement_title` scope, and for preview by a
viewer who cannot dispatch (preview requires the same gate, see R4, so this is belt and braces). The render context
is evaluated **per placeholder from the policy**, never assumed from the dispatch gate.

Error messages, logs and audit never contain a placeholder value. `TEMPLATE_PLACEHOLDER_UNKNOWN` lists keys only.

---

## 9. Authorisation and scope matrix

Rules applied to every route: the guard runs `@RequireSalesCrmAccess()` and the route action; the entitlement is
re-read per request (revocation takes effect on the next request); lead scope uses
`SalesAccessService.findAccessibleLead` with its established 404 behaviour for out-of-scope leads; **no new role-name
check is added by WP-19**. `canMutate` today contains `AccessPolicyService.isAdmin`, which is role-based; WP-19
inherits it unchanged, the same as call logs (D-19.14).

Legend: Y = allowed, N = denied, R = allowed with redaction, 404/403 = established responses.

| Viewer | Workspace access | `leads.activity.create` | Contact view | `deals.amount.view` | Writable relationship (`canMutate`) | Templates (R3) | Preview/dispatch (R4/R5) | History (R6/R7) |
|---|---|---|---|---|---|---|---|---|
| Super Admin | Y | Y | Y | Y | Y (admin) | Y | Y | Y full |
| Admin | Y | Y | Y | Y | Y (admin) | Y | Y | Y full |
| Manager (with activity action) | Y | by entitlement | by entitlement | by entitlement | only if owner | Y if action | owner only, else 403 | R (body redacted unless owner) |
| Team Lead | Y | by entitlement | by entitlement | Y (baseline) | only if owner | Y if action | owner only | R |
| Employee (owner) | Y | Y | Y (owner) | Y (owner) | Y | Y | Y | Y full |
| Employee (not owner, in scope) | Y | Y | only with `leads.contact.view` | by entitlement | N | Y | established write-denied response (same as call logs) | R |
| Intern | Y if granted | by entitlement | by entitlement | N by default | only if owner | Y if action | owner only | R |
| Former owner with read grant | Y | by entitlement | Y (grant) | by entitlement | **N** | Y if action | **403 (a read grant never allows sending)** | R |
| Department/team scoped user | Y | by entitlement | by entitlement | by entitlement | only if owner | Y if action | owner only; out-of-scope 404 | R / 404 |
| Explicit grant (action added) | Y | Y | as granted | as granted | only if owner/admin | Y | owner/admin | R |
| Explicit deny (action removed) | Y | **N** | — | — | — | 403 | 403 | history: needs `leads.view` only; R |
| Revoked user (workspace removed) | **N** | — | — | — | — | 403 on next request | 403 on next request | 403 |
| Inactive user | N (auth rejects) | — | — | — | — | 401/403 | 401/403 | 401/403 |
| Out-of-scope lead (any non-admin) | — | — | — | — | — | — | 404 (no existence leak) | 404 |
| Archived lead (`deletedAt` set) | — | — | — | — | — | — | 404 for context/preview/dispatch (same as other writes) | 404 for non-admins; admin history only if existing archived-read path allows it |

Route actions: R1 status `leads.activity.create` **or** `crm.settings.manage`; R2–R5 `leads.activity.create`
+ write relationship; R6–R7 `leads.view` + lead read scope, with `toActivityView` redaction. Template access (R3) is
company-wide for anyone with `leads.activity.create` (D-19.5), returning active templates only and never revision
history or actor ids.

---

## 10. Storage design

### 10.1 Options

| Option | Fit | Personal data | Schema change | Verdict |
|---|---|---|---|---|
| A. `LeadActivity` with a minimised `stageDetails` | Already shown in the timeline, redaction via `containsSensitiveData`, transaction pattern exists | Controlled | **None** | **Recommended** |
| B. Existing communication model | None exists in Apex | — | — | not available |
| C. New `SalesCrmCommunicationLog` table | Clean columns and indexes for LIVE receipts | Controlled | **Yes** (Prisma + migration; conflicts with the rule that only WP-03..06 and WP-23 touch `schema.prisma`) | Alternative for the LIVE phase (D-19.1) |
| D. Audit-only (`ActivityLog`) | Not shown on the lead; audit is not meant to hold message content | Poor (body in audit) | None | Rejected |

### 10.2 Recommended record (Option A)

`LeadActivity` row:

| Field | Value |
|---|---|
| `id` | cuid (record id) |
| `leadId` | lead |
| `activityType` | `Email Logged` \| `WhatsApp Logged` \| `Teams Logged` (reserved, D-19.7) |
| `comment` | Subject for email/Teams (≤250), else null |
| `message` | Rendered body (D-19.2: retained, ≤5000) |
| `containsSensitiveData` | `true` always (non-admin non-owner viewers get `******` for `comment`, `message`, `stageDetails`) |
| `createdById`, `actorDepartmentId`, `actorTeamId` | actor from JWT |
| `occurredAt` / `createdAt` | server time |
| `stage` / `newStage` / `previousStage` | current stage / null / null (no stage change) |
| `stageDetails` | JSON below |

`stageDetails` (schema-versioned, `kind: 'communication'`, `v: 1`):

| Key | Content |
|---|---|
| `channel` | `email` \| `whatsapp` \| `teams` |
| `mode` | `LOG_ONLY` |
| `status` | `logged_not_sent` |
| `provider` | `none` |
| `providerRef` | `null` |
| `failureCategory` | `null` |
| `destination` | `{ class: 'lead_email' \| 'lead_phone' \| 'lead_alternate_phone' \| 'lead_phone_entry' \| 'internal_recipients', ref: 'lead.email' \| 'lead.phones:<id>' \| …, masked: 'j***@e***.com' \| '******1234' }` for email/WhatsApp; **never the raw address or number** |
| `recipients` | Teams only: `[{type, id}]` |
| `templateId`, `templateRevision`, `templateEdited` | template reference or null |
| `contentHash` | `sha256(channel + '\n' + subject + '\n' + body)` of the rendered text |
| `bodyLength` | number |
| `placeholdersUsed` | keys only |
| `idempotencyKey` | the request key (used for replay lookup, as in call logs) |
| `followupId` | id or null |
| `loggedAt` | ISO time |

Not stored: raw recipient address or phone, record snapshot, provider payloads, tokens, signed URLs, env values,
location, browser data.

`ActivityLog` (audit, via `SalesCrmEventsService`, auditOnly event `lead.communication_logged`, entity
`sales_crm.lead` / leadId): metadata `{ activityId, channel, mode, status, templateId, templateRevision, contentHash,
destinationClass, recipientCount, followupId }`. **No body, subject, address, phone, rendered value, secret, token or
signed URL.** `audit-redaction.ts` gains a rule that strips any unexpected key from this event.

Timestamps: `occurredAt`, `createdAt`, `stageDetails.loggedAt`. Retention follows `LeadActivity` (no separate purge in
WP-19).

---
## 11. API contract

Seven routes. None duplicates a WP-18 route: WP-18 template routes stay management-only under `crm.settings.manage`;
WP-19 adds a read-only, active-only, composer-facing list. The optional follow-up is part of dispatch (no separate
route). Settings integration status reuses R1 (no separate route). All responses use the existing Sales CRM error
envelope. All bodies are DTO-validated with `whitelist` + `forbidNonWhitelisted`.

| # | Method and path | DTO | Action | Scope | Validation | Idempotency | Transaction | Response | Errors | Audit | Outbound | Redaction |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| R1 | `GET /sales-crm/communications/status` | none | `leads.activity.create` **or** `crm.settings.manage` | none | — | n/a | none | `{ mode, reason?, channels: [{channel, mode, liveAvailable:false, configured:'not_applicable'}] }` | 401/403 | none | none | **No env names, no values, no provider hosts** |
| R2 | `GET /sales-crm/leads/:id/communications/context` | query `channel?` | `leads.activity.create` | write relationship (`findAccessibleLead(...,'write')`) | id format | n/a | none | `{ mode, canDispatch, channels, destinations:[{ref, class, label, masked, valid}], teamsRecipientsAllowed:true, followupDefaults }` | 401/403/404 | none | none | Destinations masked; full values never returned (the composer shows masked labels; the owner already sees full values on the lead page) |
| R3 | `GET /sales-crm/communications/templates` | query `channel` (required), `category?` | `leads.activity.create` | company-wide | channel enum, category in catalogue | n/a | none | `{ templates:[{id, name, channel, category, subject, body, revision, placeholders:[{key, sensitivity}]}] }` | 400/401/403 | none | none | Active only; no actor ids, no history |
| R4 | `POST /sales-crm/leads/:id/communications/preview` | `{ channel, destinationRef?, recipients?, templateId?, templateRevision?, subject?, body?, followupDueAt? }` | `leads.activity.create` | write relationship | channel rules (section 7), template rules (8.1), limits after render | not required (no writes) | read-only | `{ subject, body, length, limit, hiddenPlaceholders, unknownPlaceholders:[], template:{id, revision, stale:false} }` | 400 / 403 / 404 / 409 stale or inactive | none | none | Hidden values as `[Hidden]`; errors list keys only |
| R5 | `POST /sales-crm/leads/:id/communications` (dispatch) | R4 body + `confirm: true` + optional `followup: { dueAt, nextAction, type? }` | `leads.activity.create` | write relationship, lead not archived | everything in R4 + mode not `DISABLED` + no hidden placeholder + `confirm === true` | **`X-Idempotency-Key` required** (400 `SALES_CRM_IDEMPOTENCY_KEY_REQUIRED` if missing) | one transaction: claim key → lock lead → re-read template → render → insert `LeadActivity` → optional `FollowUp` + `recalculateNextFollowUpAt` → `recordActivityMonotonically` → event `lead.communication_logged` (auditOnly); after commit `deliverAfterCommit` (realtime refresh only) | 201 `{ record, status:'logged_not_sent', label:'Logged only — not sent', followup? }`; exact replay 200 with the same body and `idempotentReplay:true` | 400, 403 (incl. `…_PLACEHOLDER_FORBIDDEN`), 404, 409 `…_DISABLED`, `…_TEMPLATE_STALE`, `…_TEMPLATE_INACTIVE`, `SALES_CRM_IDEMPOTENCY_CONFLICT` | `crm.lead.communication_logged` (metadata per 10.2) | **none** | Response body is the actor's own record (admin/owner) |
| R6 | `GET /sales-crm/leads/:id/communications` (history) | query `channel?`, `cursor?`, `limit` (1–50, default 20) | `leads.view` | read scope (`'read'`) | — | n/a | none | `{ items:[record], nextCursor }` filtered to the three reserved types | 401/403/404 | none | none | `toActivityView` redaction; destination stays masked for everyone |
| R7 | `GET /sales-crm/leads/:id/communications/:activityId` | path ids | `leads.view` | read scope + activity belongs to lead and is a communication type | ids | n/a | none | `{ record }` | 404 if not on that lead or not a communication (no IDOR) | none | none | same as R6 |

`record` shape: `{ id, leadId, channel, status, statusLabel, mode, subject|null, body|null, destination:{class,
masked}, recipients?, template:{id, revision, edited, available}, contentHash, followupId, actor:{id, name},
loggedAt, redacted:boolean }`.

New error codes (added to `common/sales-crm-errors.ts` and `shared/frontend/lib/crm-errors.ts`):
`SALES_CRM_COMMUNICATION_DISABLED`, `SALES_CRM_COMMUNICATION_DESTINATION_INVALID`,
`SALES_CRM_COMMUNICATION_PLACEHOLDER_FORBIDDEN`, `SALES_CRM_COMMUNICATION_CONFIRM_REQUIRED`,
`SALES_CRM_TEMPLATE_STALE`, `SALES_CRM_TEMPLATE_INACTIVE`, `SALES_CRM_COMMUNICATION_IMMUTABLE` (D-19.8),
`SALES_CRM_ACTIVITY_TYPE_RESERVED` (D-19.7). Existing codes reused: `SALES_CRM_IDEMPOTENCY_CONFLICT`,
`SALES_CRM_IDEMPOTENCY_KEY_REQUIRED` (or the existing equivalent name used by call logs), `TEMPLATE_PLACEHOLDER_UNKNOWN`,
`TEMPLATE_CONTENT_REJECTED`.

---

## 12. Idempotency and concurrency

| Case | Behaviour |
|---|---|
| Missing key on R5 | 400; nothing written |
| Key scope | `lead-communication:<leadId>:<actorId>` |
| Fingerprint | sha256 of canonical JSON `{leadId, channel, destinationRef, recipients(sorted), templateId, templateRevision, subject, body (as sent by the client, before render), followup, confirm}` |
| Exact replay (same key, same fingerprint) after commit | 200, same record, **exactly one `LeadActivity`, one follow-up, one audit row**; record found by `leadId` + `stageDetails.idempotencyKey` (call-log pattern) |
| Conflicting replay (same key, different fingerprint) | 409 `SALES_CRM_IDEMPOTENCY_CONFLICT`; nothing written |
| Simultaneous identical requests | Both try to claim; one wins, the other hits P2002/409, waits for the winner's commit and returns the winner's record (call-log race path) |
| Simultaneous different requests, same key | The loser gets 409 conflict |
| Simultaneous different requests, different keys | Both succeed; the lead row lock (`sales-crm-row-locks.ts`) serialises `recordActivityMonotonically` and follow-up recalculation |
| Activity + follow-up atomicity | Same transaction; a follow-up failure rolls back the activity, the audit row and the key claim |
| Rollback | Any error before commit leaves no key, no activity, no follow-up, no audit; the client may retry with the same key |
| Template changed between preview and dispatch | Revision check inside the transaction → 409 stale |
| Lead archived or ownership lost between preview and dispatch | Scope check inside the transaction → 404/403 |
| Access revoked mid-session | Guard re-evaluates on R5 → 403; the client shows the revocation message |
| Future LIVE ordering | Section 7.6: record `queued` → commit → provider call with the key → second transaction. Timeout → `unknown`, never auto-retried; a retry needs the provider's idempotency support or a human decision. Provider receipts update by `providerRef` and are idempotent per receipt id. Duplicate delivery is prevented by never re-calling a provider for a key whose record is not `failed` with a retry-safe category |

---

## 13. Outbound safety proof

### 13.1 Inventory of outbound paths in the codebase

| Path | Type | WP-19 use |
|---|---|---|
| `platform/email/email.service.ts` (Resend `emails.send`, SMTP names) | Email | **Must not be imported** |
| `operations/notifications/push-notification.service.ts` (web-push) | Push | Must not be imported |
| `operations/notifications/notification-event.service.ts` | Push trigger | Must not be imported |
| Global `fetch`, `node:http`/`node:https` `request`, `axios`/`got`/`undici` if present | Generic HTTP | Must not be called |
| Any webhook, queue or job producer (Bull/BullMQ or similar, if present) | Async outbound | Must not be called |
| `EventsGateway` websocket via `SalesCrmRealtimeService` | Internal websocket to signed-in browsers | Allowed only through `deliverAfterCommit` as for call logs (internal, not third-party); the event is auditOnly so no notification row is created |
| Browser `window.open`, `location.href` to `mailto:`/`wa.me`/`msteams:`/`teams.microsoft.com` | Hand-off | Not emitted by WP-19 components |

### 13.2 Proof plan

1. **Static import test** (`backend/test/unit/sales-crm-wp19-no-outbound.spec.ts`), copying the WP-18 test: every
   file under `BE communications/**` must not import email, push, notification-event, HTTP clients, `node:http(s)`,
   queue modules, or any `providers/*` implementation; and must not contain `fetch(`, `.request(`, `sendMail`,
   `emails.send`, `sendNotification`, `graph.microsoft.com`, `graph.facebook.com`, `wa.me`, `webhook`.
2. **Frontend static test**: `MessageComposer.tsx`, the template picker and the API client contain no `window.open`,
   `mailto:`, `wa.me`, `msteams:` or `teams.microsoft.com`.
3. **Runtime spies** (unit + integration): spy on `globalThis.fetch`, `http.request`, `https.request`,
   `EmailService` methods, the Resend client, web-push `sendNotification` and `NotificationEventService`; run preview,
   dispatch (each channel, with and without follow-up, replay, conflict) and assert **zero calls**.
4. **Real-backend test** (`backend/test/integration-pg/s19b-sales-crm-communications-no-outbound.int-spec.ts`,
   modelled on `t15-external-service-isolation.int-spec.ts`): Nest app on local PostgreSQL with network egress
   blocked by a test-level interceptor that throws on any outbound socket; every provider env **name** set to a dummy
   value; assert mode `LOG_ONLY`, dispatch 201, zero outbound attempts, no notification rows, no push.
5. **No live credential validation** is authorised: the status route never contacts a provider.

---

## 14. Frontend plan

### 14.1 Components and files

- `FE leads/frontend/components/MessageComposer.tsx` (+ `MessageComposer.module.css`): adapted from the source
  layout (channel tabs, destination/recipient selector, template picker, subject, body, live preview pane, optional
  follow-up). Inside `CrmDialog` (focus trap, Escape, focus return).
- `FE leads/frontend/components/CommunicationTemplatePicker.tsx`: adapted from `TemplatePicker.tsx`, data from R3.
- `FE leads/frontend/components/CommunicationHistory.tsx`: compact list (R6) used in lead detail.
- `FE shared/frontend/api/sales-crm-communications-api.ts`: R1–R7, generates the idempotency key once per composer
  submit attempt (`crypto.randomUUID()`), reuses it on retry.
- `FE settings/frontend/components/Integrations.tsx`: replace placeholder with status cards (R1).

### 14.2 Behaviour

| Area | Rule |
|---|---|
| Entry points | "Message" action in `LeadList.tsx` row actions and `LeadInfoPanel.tsx` actions; shown only with `leads.activity.create`; disabled with a reason when the lead is not writable (server `canDispatch` from R2 is the source of truth) |
| Gating | Hidden without the action; read-only composer in `DISABLED` |
| Channel selection | Email, WhatsApp, Teams tabs; WhatsApp hides subject |
| Templates | Active only, filtered by channel and category; selection fills subject/body as template text (with `{{…}}`), never pre-rendered in the browser |
| Preview | Debounced server preview (R4, 400 ms) showing rendered text as plain text; `hiddenPlaceholders` shown as a warning chip; unknown placeholders listed |
| Manual mode | User may edit; edited flag sent; preview re-runs |
| LOG_ONLY banner | Persistent at the top of the composer: "Logged only — not sent. Messages are recorded on this lead; nothing is delivered." |
| Confirmation | Second step summarising channel, masked destination, subject, length, follow-up; button "Log message" (not "Send") |
| Result | Toast and inline result "Logged only — not sent"; history refreshes |
| Duplicate submit | Button disabled while pending; same key reused on retry; replay response treated as success |
| Stale template | 409 stale → message "This template changed. Review the updated preview." and reload of R3/R4 |
| Revocation | 403 → close composer with "You no longer have access to message this lead." |
| Archived/inaccessible lead | 404 → "This lead is no longer available." |
| Follow-up | Optional date and next action, validated client-side, enforced server-side |
| History | Badge "Logged only — not sent"; redacted entries show "Details hidden"; `ActivityTab.tsx` shows the same badge for the three reserved types |
| Settings Integrations tab | New tab in `SalesCrmSettings.tsx` gated by `crm.settings.manage`; per-channel card: mode, "Live delivery is not available in this build", no env names, no toggles, no secrets |
| Secrets | None in the browser; no env names, provider hosts or tokens in any response |

### 14.3 Browser matrix

| Check | 375 px | 768 px | 1280 px |
|---|---|---|---|
| No page-level horizontal overflow | ✓ | ✓ | ✓ |
| Controls ≥ 44×44 px (tabs, buttons, chips) | ✓ | ✓ | ✓ |
| Composer fits (full-screen sheet at 375) | ✓ | ✓ | ✓ |
| Focus trap, Escape closes, focus returns to the "Message" trigger | ✓ | ✓ | ✓ |
| Keyboard-only: open, choose channel, template, edit, preview, confirm, close | ✓ | ✓ | ✓ |
| Account switch while composer open → composer closes, no data from the previous account remains | ✓ | ✓ | ✓ |
| Mid-session revocation (action removed between preview and dispatch) → 403 path | ✓ | ✓ | ✓ |
| Screen reader labels for banner, status and errors (`role="status"`/`alert`) | ✓ | ✓ | ✓ |

Shared dialog button sizing below 1024 px remains WP-20 (WP-18 carry-forward); WP-19 only checks its own controls.

---
## 15. File-level implementation map

### 15.1 Backend, new (`backend/src/modules/business/sales-crm/communications/`)

| File | Purpose | Slice |
|---|---|---|
| `communication.constants.ts` | Channels, modes, status `logged_not_sent`, reserved activity types, destination classes, limits (reusing catalogue limits) | 1 |
| `communication-mode.resolver.ts` | Section 6 resolution; `LIVE_DELIVERY_SUPPORTED = false` | 1 |
| `communication-destination.ts` | `destinationRef` resolution, validation, masking | 1 |
| `providers/communication-provider.port.ts` | LIVE interface and status vocabulary (types only, no implementation) | 1 |
| `dto/dispatch-communication.dto.ts`, `dto/preview-communication.dto.ts`, `dto/communication-history-query.dto.ts`, `dto/communication-templates-query.dto.ts` | DTOs | 1–2 |
| `communication-response.mapper.ts` | `record` view on top of `toActivityView` | 1 |
| `communications.service.ts` | context, dispatch (manual text in slice 1, templates in slice 2), history, detail | 1–2 |
| `communications.controller.ts` | R2, R4–R7 under `sales-crm/leads/:id/communications` | 1–2 |
| `communication-status.controller.ts` | R1 and R3 under `sales-crm/communications` | 1–2 |
| `communication-templates.reader.ts` | Active-template read from `settings-documents.repository.ts` | 2 |
| `communication-render-context.service.ts` | 21-placeholder values per viewer (section 8.2) | 2 |
| `communications.providers.ts` | `COMMUNICATION_PROVIDERS` array | 1 |

### 15.2 Backend, modified (shared files)

| File | Change | Slice |
|---|---|---|
| `sales-crm.module.ts` | Register the two controllers and `COMMUNICATION_PROVIDERS` | 1 (R3 controller method added in 2) |
| `common/sales-crm-lifecycle-events.ts` | Add `lead.communication_logged` to auditOnly events | 1 |
| `common/sales-crm-errors.ts` | New codes (section 11) | 1, 2 |
| `audit/audit-catalogue.ts`, `audit/audit-redaction.ts` | Label and allow-list for the new event | 1 |
| `leads/lead-activity.service.ts` | Reject reserved types on create/update; reject PATCH/DELETE of communication records (only if D-19.7/D-19.8 approved) | 1 |

No change to `schema.prisma`, migrations, WP-18 template files, `email.service.ts` or notification modules.

### 15.3 Frontend

| File | New/modified | Slice |
|---|---|---|
| `platforms/business/sales-crm/shared/frontend/api/sales-crm-communications-api.ts` | new | 3 |
| `platforms/business/sales-crm/shared/frontend/api/index.ts` | modified (export) | 3 |
| `platforms/business/sales-crm/shared/frontend/lib/crm-errors.ts` | modified (codes and messages) | 3 |
| `platforms/business/sales-crm/leads/frontend/components/MessageComposer.tsx` (+ `.module.css`) | new (adapted from source) | 4 |
| `platforms/business/sales-crm/leads/frontend/components/CommunicationTemplatePicker.tsx` | new (adapted) | 4 |
| `platforms/business/sales-crm/leads/frontend/components/CommunicationHistory.tsx` | new | 4 |
| `platforms/business/sales-crm/leads/frontend/components/LeadList.tsx` | modified (entry point only; `mailto:` untouched) | 4 |
| `platforms/business/sales-crm/leads/frontend/components/LeadInfoPanel.tsx` | modified (entry point and history; anchors untouched) | 4 |
| `platforms/business/sales-crm/leads/frontend/components/ActivityTab.tsx` | modified (badge) | 4 |
| `platforms/business/sales-crm/settings/frontend/components/Integrations.tsx` | rewritten (status cards) | 5 |
| `platforms/business/sales-crm/settings/frontend/components/SalesCrmSettings.tsx` | modified (tab) | 5 |

### 15.4 Tests and docs

| File | Slice |
|---|---|
| `backend/test/unit/sales-crm-wp19-mode-resolver.spec.ts` | 1 |
| `backend/test/unit/sales-crm-wp19-destination.spec.ts` | 1 |
| `backend/test/unit/sales-crm-wp19-no-outbound.spec.ts` | 1 (extended in 2) |
| `backend/test/unit/sales-crm-wp19-render-context.spec.ts` | 2 |
| `backend/test/integration-pg/s19-sales-crm-communications.int-spec.ts` | 1 (extended in 2) |
| `backend/test/integration-pg/s19b-sales-crm-communications-no-outbound.int-spec.ts` | 1 |
| `backend/test/helpers/sales-crm-wp19-fixtures.ts` | 1 |
| `platforms/business/sales-crm/shared/frontend/api/__tests__/communications-api.test.ts` | 3 |
| `platforms/business/sales-crm/leads/frontend/components/__tests__/MessageComposer.test.tsx` | 4 |
| `platforms/business/sales-crm/leads/frontend/components/__tests__/CommunicationHistory.test.tsx` | 4 |
| `platforms/business/sales-crm/settings/frontend/components/__tests__/Integrations.test.tsx` | 5 |
| `docs/sales-crm-migration/phase-2/WP-19-CONTRACT.md` | 6 |

---

## 16. Test, browser and performance matrix

| Area | Cases | Level |
|---|---|---|
| Mode | missing/`log-only`/`disabled`/`live`/garbage; all provider env names set to dummies → still `LOG_ONLY`; `DISABLED` writes nothing | unit + int |
| Rendering | single pass (value containing `{{email}}` is not expanded); unknown/malformed/unbalanced placeholders; limits after render; control characters in lead data; WhatsApp subject rejected | unit |
| Placeholder authorisation | every row of 8.2 for owner, admin, non-owner with/without `leads.contact.view`, with/without `deals.amount.view`, former owner; `[Hidden]` in preview; 403 on dispatch; no value in any error | unit + int |
| IDOR | other lead's `destinationRef`/`phones:<id>`; R7 with an activity id from another lead or a non-communication activity → 404; Teams recipient ids from another tenant/inactive | int |
| Archived lead | context/preview/dispatch 404; history per existing archived-read rules | int |
| Inactive/revoked user | 401/403; revocation between preview and dispatch | int |
| Former owner with read grant | preview/dispatch denied; history visible with redaction | int |
| Idempotency | missing key; exact replay = one activity/one follow-up/one audit; conflicting replay 409 | int |
| PostgreSQL concurrency | 10 parallel identical requests → 1 record; 10 parallel different keys → 10 records and a correct `nextFollowUpAt` | int-pg |
| Rollback / atomicity | forced failure in follow-up insert → no activity, no audit, key released | int-pg |
| Forging and immutability | generic activity route rejects reserved types; PATCH/DELETE of a communication record rejected (if D-19.7/8 approved) | int |
| No outbound | static backend and frontend tests; runtime spies; real-backend egress block (section 13) | unit + int |
| API client | headers, key reuse on retry, error mapping | FE unit |
| Components | composer flows, banner text, confirmation, replay, stale template, revocation, 404, Escape/focus return, template picker filtering, history redaction, Integrations tab with no env names | FE component |
| Browser | section 14.3 matrix on the local dev servers, same method as the WP-18 verification | manual/Playwright local |
| Parity | source channels and fields, follow-up, activity visible in timeline; documented differences (no send, no deep link, no opt-out, server render) | checklist in the contract |

**Performance targets** (local PostgreSQL, seeded lead with 10,000 activities and 200 templates; measured over 50
runs inside the integration suite):

| Route | p95 target |
|---|---|
| R2 context | ≤ 250 ms |
| R3 templates | ≤ 150 ms |
| R4 preview | ≤ 250 ms |
| R5 dispatch (with follow-up) | ≤ 400 ms |
| R6 history (20 items) | ≤ 250 ms |

**Regression gates per slice:** backend `tsc`/build, backend lint, the slice's new tests, the WP-18 unit and
`s18`/`s18b` integration suites, the WP-09/10 call-log tests, `t15` isolation test; frontend `tsc`, lint, Next.js
16.4.6 production build, the architecture-boundary check, and the existing Sales CRM component tests.

---

## 17. Implementation slices

Six commits, created only after approval. Each slice builds and passes its gate on its own.

### Slice 1: `feat(sales-crm): add communication contracts and log-only backend`

- **Files:** 15.1 rows for slice 1; 15.2 (module, lifecycle events, errors, audit catalogue/redaction, and
  `lead-activity.service.ts` only if D-19.7/D-19.8 approved); tests: mode resolver, destination, no-outbound (static),
  `s19` (manual-text dispatch, history, detail, idempotency, concurrency, rollback), `s19b`, fixtures.
- **Prerequisites:** decisions D-19.1, D-19.2, D-19.3, D-19.4, D-19.7, D-19.8, D-19.9, D-19.14; baseline re-checked
  with git.
- **Behaviour:** R1, R2, R5 (manual text, no templates), R6, R7; LOG_ONLY; zero outbound.
- **Rollback:** revert the commit; no schema, no data migration. Records written in a local test database are
  ordinary activities.
- **Shared-file variants:** if D-19.7/D-19.8 are declined, `lead-activity.service.ts` is not touched and the related
  tests are dropped.
- **Build gate:** backend build, lint, new + regression tests.

### Slice 2: `feat(sales-crm): add communication templates and preview context`

- **Files:** `communication-templates.reader.ts`, `communication-render-context.service.ts`, R3 and R4 handlers,
  template support in dispatch, `sales-crm-wp19-render-context.spec.ts`, `s19` extensions, no-outbound extension.
- **Prerequisites:** slice 1; D-19.5, D-19.10, D-19.11.
- **Behaviour:** active templates for composers, server preview, template revision capture, stale/inactive rejection.
- **Rollback:** revert; slice 1 keeps working with manual text.
- **Build gate:** as slice 1 plus WP-18 template tests.

### Slice 3: `feat(sales-crm): add communication api client`

- **Files:** `sales-crm-communications-api.ts`, `index.ts` export, `crm-errors.ts`, API test.
- **Prerequisites:** slices 1–2.
- **Rollback:** revert; nothing imports it yet.
- **Build gate:** frontend `tsc`, lint, API test, boundary check.

### Slice 4: `feat(sales-crm): activate lead message composer`

- **Files:** `MessageComposer.tsx` (+ CSS), `CommunicationTemplatePicker.tsx`, `CommunicationHistory.tsx`,
  `LeadList.tsx`, `LeadInfoPanel.tsx`, `ActivityTab.tsx`, component tests.
- **Prerequisites:** slice 3; D-19.6.
- **Shared-file variants:** `LeadList.tsx`/`LeadInfoPanel.tsx` are also touched by other lead WPs; changes are limited
  to an import, one action button and one dialog mount, so a later conflict is a small manual merge.
- **Rollback:** revert; entry points disappear, backend unaffected.
- **Build gate:** frontend build, component tests, browser matrix 14.3.

### Slice 5: `feat(sales-crm): add integration status settings`

- **Files:** `Integrations.tsx`, `SalesCrmSettings.tsx`, `Integrations.test.tsx`.
- **Prerequisites:** slice 3; D-19.13.
- **Rollback:** revert; tab disappears.
- **Build gate:** frontend build, component tests, WP-18 settings tests.

### Slice 6: `docs(sales-crm): communication adapter contract`

- **Files:** `docs/sales-crm-migration/phase-2/WP-19-CONTRACT.md` (final route matrix, mode contract, storage,
  placeholder matrix, verification evidence, LIVE adapter contract, carry-forward).
- **Prerequisites:** slices 1–5 verified.
- **Rollback:** revert.

---

## 18. Risks and rollback

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Accidental LIVE via env presence (Apex already has `MICROSOFT_*` names) | Medium if source logic copied | High | Resolver never reads provider names; code constant; dummy-env test |
| Contact data leak through preview/errors/history | Medium | High | Per-placeholder policy, `[Hidden]`, keys-only errors, masked destinations, `containsSensitiveData` |
| Forged "sent" activities through the generic route | Present today | Medium | D-19.7 reserved types |
| Users mistake "logged" for "sent" | Medium | Medium | Banner, confirmation wording "Log message", status label everywhere |
| Two-pass rendering reintroduced | Low | High | Reuse WP-18 renderer; recursion test |
| Composer port drags in source unsafe code (`window.open`, raw record data) | Medium | High | Frontend static test, review checklist |
| Shared-file conflicts (`LeadList.tsx`, `sales-crm.module.ts`, errors) | Medium | Low | Small, isolated edits |
| Body retention holds personal data | Certain if D-19.2 = retain | Medium | Sensitive flag, redaction, no raw destination, audit holds no body |
| Role-based `isAdmin` inside `canMutate` | Existing | Low | Inherited unchanged; flagged D-19.14 |
| Baseline drift before implementation | Low | Medium | Git check at slice 1 |

**Rollback:** every slice is a plain revert with no schema or data migration. Turning delivery off at runtime needs
no deploy: `SALES_CRM_COMMS_MODE=disabled` makes dispatch return 409 without writing.

---

## 19. Named decisions required from the user

| ID | Question | Recommended answer |
|---|---|---|
| D-19.1 | Where are communication records stored? | **`LeadActivity` with minimised `stageDetails`; no schema change.** A dedicated `SalesCrmCommunicationLog` table is reconsidered only for the LIVE phase (it needs a Prisma change and breaks the "only WP-03..06/WP-23 touch schema" rule). |
| D-19.2 | Keep the rendered body in the record? | **Yes**, in `message`, marked sensitive (redacted for non-owner, non-admin viewers); destination stored masked only. Alternative: hash only (loses what was written). |
| D-19.3 | How is the mode configured? | **Env name `SALES_CRM_COMMS_MODE`**: missing/`log-only` → LOG_ONLY, `disabled` → DISABLED, `live` → LOG_ONLY (not available), anything else → DISABLED; LIVE also blocked by a code constant. |
| D-19.4 | Which action gates messaging? | **Reuse `leads.activity.create` + write relationship** (same as call logs); no new action. Alternative: add `leads.communicate` (touches access constants and baselines). |
| D-19.5 | Who can read active templates in the composer? | **Anyone with `leads.activity.create`**, active templates only, read-only. |
| D-19.6 | Do `mailto:`, `wa.me` and Teams links count as outbound? | **Yes.** WP-19 emits none; existing `mailto:`/`tel:` in LeadList/LeadInfoPanel stay unchanged until a separate retire decision. |
| D-19.7 | Reserve communication activity types on the generic activity route? | **Yes**: reject `Email Logged`, `WhatsApp Logged`, `Teams Logged` and the source names `Email Sent`, `Email Failed`, `WhatsApp Sent`, `WhatsApp Opened`, `WhatsApp Failed`, `Teams Share`, `Teams Failed` on create/update (behaviour change to an existing route). |
| D-19.8 | Make communication records immutable? | **Yes**: PATCH/DELETE return 409 `SALES_CRM_COMMUNICATION_IMMUTABLE`, even with `leads.sensitive.edit`. |
| D-19.9 | Teams in LOG_ONLY: what is recorded? | **Internal Apex user/team/department ids (1–25), validated active; no role-name cross-team gate.** Alternative: defer Teams to the LIVE phase. |
| D-19.10 | Hidden placeholder on dispatch? | **Reject (403, keys listed)**; preview shows `[Hidden]`. |
| D-19.11 | `meeting_link` has no Apex source field. | **Render `[Meeting Link]` fallback** in WP-19; a source field is a later decision. |
| D-19.12 | Opt-out: no Apex field exists. | **Do not enforce in WP-19** (LOG_ONLY sends nothing); a consent field becomes a blocker for LIVE WhatsApp. |
| D-19.13 | Integrations tab visibility and content? | **`crm.settings.manage` only; shows mode and "Live delivery not available"; no env names, no toggles.** |
| D-19.14 | `canMutate` uses role-based `isAdmin`. | **Inherit unchanged for WP-19** (consistent with call logs); any change belongs to an access-foundation WP. |
| D-19.15 | Composer for non-lead records (clients, deals)? | **Leads only in WP-19.** |

---

## 20. Definition of done

- All decisions in section 19 answered and reflected in the contract.
- Six slices committed locally on `feat/sales-crm-access-foundation` (after approval); nothing pushed or deployed.
- Seven routes (R1–R7) implemented as in section 11; no WP-18 route duplicated or changed.
- Mode resolves to `LOG_ONLY` by default and with every provider env name set; `DISABLED` writes nothing; LIVE
  unreachable.
- Every dispatch writes exactly one `LeadActivity` (+ optional follow-up) and one audit row; exact replay returns the
  same record; conflicting replay 409; concurrency and rollback tests pass on PostgreSQL.
- No raw destination, secret, token, signed URL or env value is stored or returned; audit metadata has no body.
- Placeholder matrix (8.2) tested for every viewer type in section 9.
- Static, runtime-spy and real-backend no-outbound tests pass; zero outbound calls proven.
- Composer reachable from Lead list and Lead detail with "Logged only — not sent" banner, confirmation and result;
  browser matrix 14.3 passes at 375/768/1280 px.
- Integrations tab shows mode without env names.
- Performance targets in section 16 met locally.
- Regression gates green; Next.js stays 16.4.6; no Prisma change.
- `WP-19-CONTRACT.md` written; carry-forward recorded: WP-20 (bell, realtime, shell a11y), WP-21/22 (legacy
  communication history import and reconciliation), WP-23 (contraction), WP-24 (staging rehearsal), remote staging
  reconciliation, LIVE activation, provider credentials and live delivery tests, all **outside WP-19**.
