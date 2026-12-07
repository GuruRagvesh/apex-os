# 06 — Integrations, Files, Voice Notes and Jobs

No secret values appear in this document; only environment variable **names** are listed. Source paths: `Pre_Sales_CRM/frontend/src` (prefix `fe/`) and `Pre_Sales_CRM/backend/src` (prefix `be/`).

## 1. Integrations

| ID | Integration | Business purpose | Source implementation | Credential source (env names) | Frontend dependency | Backend dependency | Provider | Failure behaviour | Retry | Logging | Staging-safe test | Proposed Apex adapter | Migration risk |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| I01 | Email (Outlook) | Send email to lead/contact from CRM | Next route `fe/app/api/integrations/email/route.ts` → `fe/lib/server/integration-providers.ts:132-160` (client-credentials token, then Graph `sendMail`) | `MICROSOFT_TENANT_ID`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `OUTLOOK_SENDER_EMAIL` | `components/communication/MessageComposer.tsx`, templates in `lib/communication-store.ts` (localStorage) | none (Next server only) | Microsoft Graph | returns `{ ok:false }` → HTTP 502 | none | provider response only; message stored in browser localStorage | Apex email in sandbox/log-only mode; assert no outbound call | `SalesCrmCommunicationsAdapter.email` over `modules/platform/email` with JWT actor | **Route trusts `actor` object from the request body** (`route.ts:9-14`); anyone who can reach the Next server can send as the company |
| I02 | Microsoft Teams | Post a message to a Teams channel | `integration-providers.ts:202` (incoming webhook POST) | `MICROSOFT_TEAMS_WEBHOOK_URL` | `MessageComposer` | none | Teams webhook | 502 on non-2xx | none | none | Point to a test webhook / disabled | adapter with allow-listed channel | same actor issue |
| I03 | WhatsApp | Send WhatsApp message | `integration-providers.ts:236` (Graph v20.0 `/{phoneNumberId}/messages`) | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | `MessageComposer` | none | Meta WhatsApp Cloud | 502 | none | none | Meta test number or disabled | adapter | same; template approval rules |
| I04 | Phone (click-to-call) | Place call from CRM | `integration-providers.ts:284` (Twilio `Calls.json`) | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `TWILIO_TWIML_URL` | `components/communication/CallActionModal.tsx` | call outcome is then logged with `POST /leads/:id/call-logs` | Twilio | 502 | none | call log activity in DB | Twilio test credentials | adapter; call log stays in lead activity | same actor issue |
| I05 | Location services | Record user location check-in | `components/integration/AppLocationTracker.tsx` + `lib/user-location-store.ts` (localStorage) → `fe/app/api/integrations/location/route.ts` → webhook (`integration-providers.ts:326`) | `LOCATION_CHECKIN_WEBHOOK_URL` | layout-wide tracker | none | external webhook | 502 | none | none | disabled in staging | decide keep/drop (TQ-21); if kept, Apex attendance/location service | personal data (location) leaves the system |
| I06 | Integration status | Show which providers are configured | `fe/app/api/integrations/status/route.ts`; settings `components/settings/Integrations.tsx` + `lib/integration-store.ts` (localStorage) | reads presence of the env names above | Settings → Integrations | none | — | — | — | — | — | `GET /sales-crm/communications/status` | local config edits are browser-only |
| I07 | External company suggestions | Company autocomplete while creating a lead | `fe/app/api/companies/external-suggestions/route.ts:16-24` → `https://autocomplete.clearbit.com/v1/companies/suggest`; client `lib/company/clearbit-service.ts` | `NEXT_PUBLIC_COMPANY_EXTERNAL_AUTOCOMPLETE_ENABLED` (flag, no key) | `components/ui/CompanyAutocomplete.tsx` | internal search first: `GET /companies/search`, cache `POST /companies/cache` (`be/database/company-resolution.controller.ts`) | Clearbit | returns empty list | none | none | flag off | backend proxy behind flag, default off | third-party availability; internal search must remain primary |
| I08 | Cloudinary (voice notes, local-only) | Store voice recordings | `be/voice-notes/cloudinary-voice-note.service.ts` (upload `resource_type: 'video'`, folder from env) | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_VOICE_NOTE_FOLDER`, `VOICE_NOTES_ENABLED`, `VOICE_NOTE_MAX_BYTES` (default 10,485,760), `VOICE_NOTE_MAX_DURATION_SECONDS` (default 300) (`be/config/env.validation.ts:80-95`) | none wired | `VoiceNotesModule` **not imported** in `AppModule` | Cloudinary | upload errors raise | none | — | not testable until source ships | Apex `modules/platform/uploads` + `Attachment` | feature is uncommitted in source (TQ-14) |

Backend env names (no values): `NODE_ENV`, `PORT`, `DATABASE_URL`, `DIRECT_URL`, `FRONTEND_ORIGINS`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_TTL_MINUTES`, `JWT_REFRESH_TTL_DAYS`, `LOGIN_MAX_ATTEMPTS`, `LOGIN_LOCK_MINUTES` + the Cloudinary/voice names above (`backend/.env.example`). Frontend: `NEXT_PUBLIC_API_URL` + the integration names above. The auth/JWT settings are not migrated (Apex identity).

## 2. Files and documents

| Item | Upload location | Download route | Types | Size limit | DB metadata | Evidence | Target |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Requirement documents | **No binary upload.** UI registers an external URL (`POST /requirements/:id/document-links`), stored as `FileMetadata(storageKey = linked/requirements/{id}/{uuid}, url)` + `RequirementDocument(category, version, status UPLOADED)` | browser opens `url` directly (`fe/components/training-pipeline/RequirementDetail.tsx:634`) | categories CLIENT_PO, TRAINER_PO, CLIENT_INVOICE, TRAINER_INVOICE, EMPANELMENT_DOCUMENT, OTHER (`be/training-pipeline/pipeline.constants.ts:1-8`); mime free text | none (URL) | FileMetadata, RequirementDocument | `requirements.service.ts:689-730`; `dto/requirement.dto.ts:126-139` | Attachment (url + legacy storage key) + SalesCrmRequirementDocument; verify each URL during migration |
| Requirement attach by fileId | `POST /requirements/:id/documents` needs an existing `FileMetadata.id` | — | — | — | — | no endpoint creates FileMetadata for uploads, so this path is unusable from the UI | keep endpoint shape only if Apex upload is added |
| Trainer documents | `POST /trainers/:id/document-links` (URL) or `/documents` (fileId) | url | categories RESUME, CONTRACT, CERTIFICATE, IDENTITY, OTHER (`pipeline.constants.ts:13-19`) — DTO accepts any string ≤ 100 | none | FileMetadata, TrainerDocument | `dto/trainer.dto.ts:90-103` | same as above |
| Import files | multipart `file` to `/database/:collection/actions/import` and `/leads/import` | none | `.csv` only | 5 MB (`FileInterceptor` limits, controllers) | `FileMetadata(storageKey imports/{collection}/{uuid}-{name})` — **bytes are not stored anywhere** | `database.service.ts:354-362` | store the uploaded file as Attachment so batch history is auditable (decision 30) |
| Browser import | parsed in the browser | — | .csv, .xlsx, .xls (`ImportDataModal.tsx:142-146`, `xlsx` library) | none | none | — | move to server-side batch import |
| Voice notes (local-only) | Cloudinary | Cloudinary URL | audio uploaded as `video` resource | 10 MB / 300 s defaults | FileMetadata + VoiceNoteAttachment | `be/voice-notes/*` | Apex uploads; only after source feature ships |
| Exports | generated in memory | response body / browser download | csv, json (and client-side xlsx/pdf for mock reports) | 10,000 rows for master export | DataExportLog (master export only) | `database.service.ts:416-440` | server-side exports with log |

Physical-file migration (decision 29): Production snapshot 2026-09-11 has **0** `file_metadata` rows, so today there is nothing physical to move; the migration engine must still verify every `url`, record broken links as exceptions, and never drop a document relationship.

## 3. Jobs and background processing

| ID | Job | Schedule | Retry | Failure handling | Evidence | Apex treatment |
| --- | --- | --- | --- | --- | --- | --- |
| J01 | DomainEvent outbox poller | every 1 s, 100 rows per tick | up to 10 attempts, no backoff | FAILED + `lastError` | `be/orchestration/orchestration.service.ts:27-133` | Replace with Apex events/scheduler; claim rows atomically; never replay migrated events |
| J02 | SSE heartbeat | every 25 s on each open stream | browser `retry: 5000` | — | `orchestration.service.ts:80-85` | Apex gateway heartbeat |
| J03 | Frontend polling | Deals page every 15 s (`deals/page.tsx:25`), other pages refresh on SSE `crm-change` via `lib/data-sync.ts` | — | — | — | Use Apex real-time channel scoped per user |

No cron jobs, no follow-up reminder scheduler, no email digests exist in the source. Overdue and missed follow-ups are computed at read time.

## 4. Failure handling summary for the target

1. All external sends go through the Apex backend with the JWT user as actor; the request body never names the actor.
2. Each adapter has an explicit "disabled" mode used by staging; staging rehearsals never send (Phase 1 testing rule 3).
3. Each send is logged as a lead activity or a communication log row with provider status.
4. Retries are limited and idempotent (provider message id stored).
