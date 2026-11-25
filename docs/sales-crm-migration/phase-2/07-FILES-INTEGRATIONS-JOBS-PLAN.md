# 07 — Files, Integrations and Jobs Plan

This plan contains no secret values; it uses environment variable **names** only. Voice notes (TQ-14) and location tracking (TQ-21) are **not approved** and stay blocked.

## 1. Files and documents

| Topic | Plan | Reused / extended |
| --- | --- | --- |
| Storage | `SalesCrmFile` rows. Bytes go through Apex `UploadsService` (Cloudinary `type: 'authenticated'`, references like `cloudinary:authenticated:<resource>:<publicId>:<format>`, `uploads.service.ts:32-110`). Add `storeCrmFile(folder, file)` with folders `apex/sales-crm/requirements/{id}`, `apex/sales-crm/trainers/{id}` and `apex/sales-crm/imports/{batchId}` | EXTEND_EXISTING_APEX (`UploadsService`) |
| External links | Source documents are URL links (`requirements.service.ts:689-730`). Keep link registration (`storageKind EXTERNAL_LINK`, `url`), validated as http/https (source DTO) | PORT (`RegisterRequirementDocumentDto`, `RegisterTrainerDocumentDto`) |
| Upload validation | Allowed MIME types: pdf, doc/docx, xls/xlsx, csv, png, jpg, txt. Max 10 MB per document and 5 MB per import file (source import limit). The filename is sanitised, and a SHA-256 checksum is stored | new (no binary upload existed in the source) |
| Download | `GET /api/sales-crm/files/:id/content` checks the parent record's view action and scope, then returns a short-lived signed URL (Cloudinary) or a redirect to the external link | EXTEND (`UploadsService.readAttachment` pattern) |
| Versioning | (parent, category, version) unique, version = max+1 (source) | PORT |
| Deletion | `DELETE /requirements/:id/documents/:documentId` removes the document row (source). The file row stays when it is still referenced; otherwise the Cloudinary asset is discarded via `discardStoredFile` | PORT + EXTEND |
| Migration | 0 `file_metadata` rows in the 2026-09-11 snapshot. The engine copies metadata, checks each URL with a HEAD request only during a rehearsal (no download), and records broken links as `BROKEN_FILE_LINK` exceptions | `08` §7 |
| Voice notes | **blocked (TQ-14)**. Reserved design in `01` §9. Apex already has `cloudinary` ^2.10, so no new dependency would be needed later | UNRESOLVED |

## 2. Integrations

All adapters live in `sales-crm/communications/providers/`. They are ported from `frontend/src/lib/server/integration-providers.ts` (provider HTTP calls unchanged) and called only from the backend with the JWT user as actor. The source Next route handlers are **rewritten** because they trust a body-supplied actor (Phase 1 `11` §3).

| Integration | Env names | Adapter | Failure | Retry | Logging | Staging-safe mode |
| --- | --- | --- | --- | --- | --- | --- |
| Email (Outlook / Graph) | `MICROSOFT_TENANT_ID`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `OUTLOOK_SENDER_EMAIL` | `OutlookAdapter`. Prefer Apex `modules/platform/email` if it already supports Graph; otherwise port the Graph calls | 502 with provider status; activity logged as failed | none automatic (source); manual resend | lead activity + `SalesCrmCommunicationLog` (new, optional) | `SALES_CRM_COMMS_MODE=disabled\|log-only\|live` (new name); staging = log-only |
| Microsoft Teams | `MICROSOFT_TEAMS_WEBHOOK_URL` | `TeamsAdapter` | 502 | none | same | log-only |
| WhatsApp Cloud | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | `WhatsAppAdapter` | 502 | none | same | log-only |
| Phone (Twilio) | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `TWILIO_TWIML_URL` | `TwilioAdapter`; the call outcome is still logged through `POST /leads/:id/call-logs` | 502 | none | call log activity | log-only |
| Location check-in | `LOCATION_CHECKIN_WEBHOOK_URL` | **not built until TQ-21** | — | — | — | — |
| External company suggestions (Clearbit) | `SALES_CRM_COMPANY_EXTERNAL_AUTOCOMPLETE_ENABLED` (server-side rename of the `NEXT_PUBLIC_` flag) | `CompanyLookupAdapter` behind `GET /api/sales-crm/companies/external-suggestions`; internal search stays primary | empty list | none | none | flag off |
| Integration status | the names above (presence only) | `GET /api/sales-crm/communications/status` | — | — | — | always safe |

## 3. Jobs, outbox and notification delivery

| Job | Plan | Source | Classification |
| --- | --- | --- | --- |
| Domain event outbox | Inline: business transactions write the CRM notification rows and an Apex `ActivityLog` entry (as the source does inside the transaction). A lightweight `SalesCrmEventsService` then emits gateway events to `user:{id}` rooms **after commit**, only to recipients and only with ids (no record data). No polling outbox is needed for delivery, which removes the source's 1 s poller | `orchestration.service.ts` (rewrite delivery; reuse outbox helpers) | REWRITE_REQUIRED (Phase 1 reason) |
| Notification fan-out | `LifecycleEventService` + `NotificationRecipientResolver`, ported. Recipients must still hold CRM workspace access at send time | `lifecycle-event.service.ts`, `notification-recipient.resolver.ts` | PORT |
| Apex bell / push | for new events, create an Apex `Notification` (`dedupeKey = sourceEventId`), which triggers the existing Apex push. Historical CRM notifications are never written there | Apex `operations/notifications` | EXTEND |
| Scheduled jobs | none in the source. No new cron is planned. Optional later: a daily follow-up reminder, which would need your approval because it is new behaviour | Apex `SchedulerService` (`@Cron`) available | — |
| Client refresh | react-query invalidation on gateway events; Deals 15 s polling dropped once events arrive | `deals/page.tsx`, `lib/data-sync.ts` | PORT |
| Retry behaviour | gateway emits are fire-and-forget (clients refetch on reconnect); Apex push keeps its own failure counters (`PushSubscription.failureCount`) | — | — |
| Health checks | Apex `modules/platform/health` covers the DB. Add a CRM readiness section reporting: comms mode, Cloudinary configured, pending migration batch | `health.controller.ts` (retired; Apex health extended) | EXTEND |

## 4. Staging-safe defaults

In staging and during every migration rehearsal: `SALES_CRM_COMMS_MODE=log-only`, the external autocomplete flag is off, push delivery for `entityType = 'sales_crm'` is disabled, and historical notifications are inserted only into `SalesCrmNotification`. A test asserts that no outbound HTTP call happens in these modes (`09` §2).
