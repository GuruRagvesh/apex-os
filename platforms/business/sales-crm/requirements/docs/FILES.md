# Requirement files (WP-12 file slice)

Upload, list, authorised download and removal of the files attached to a requirement (client and trainer purchase orders,
invoices, empanelment documents). Link registration (`POST /requirements/:id/document-links`) is unchanged and remains the
way to attach a document that lives elsewhere. Nothing here is mounted yet: the Requirements routes, the client "New
requirement" button and the Leads stage capture stay inactive until the activation slice.

## Routes

All under `/api/sales-crm/requirements`, always addressed through the requirement.

| Method and path | Needs | Notes |
|---|---|---|
| `POST /:id/documents` | `sourcing.work` + sourcing lead or scope | multipart: `file`, `category`, `declaredSize`, optional `uploadRequestId` |
| `GET /:id/documents` | workspace + requirement in scope | safe metadata; `canDownload` per document |
| `GET /:id/documents/:documentId/content` | requirement in scope + the document's category | the bytes, as an attachment |
| `DELETE /:id/documents/:documentId/file` | `sourcing.work` + sourcing lead or scope | stored files only |
| `POST /:id/document-links`, `DELETE /:id/documents/:documentId` | `sourcing.work` + sourcing lead or scope | links only; the delete refuses a stored file |

Out-of-scope requirement is 404, a missing action is 403, a document id from another requirement is 404 (a document id never
grants anything on its own).

## What may be uploaded

PDF, Word (`.doc`, `.docx`), Excel (`.xls`, `.xlsx`), PNG and JPEG, at most 10 MB, not empty. `application/octet-stream`, text,
CSV, HTML, SVG and archives are refused. PNG and JPEG are allowed for scanned purchase orders; removing those two entries from
`REQUIREMENT_FILE_TYPES` in `requirements/requirement-file.rules.ts` (and from `frontend/lib/file-rules.ts`) makes the list documents-only.

Checked before storage is called, in this order: file present and not empty; at most 10 MB; the size the browser declared equals the
bytes received; declared type on the list; no executable signature (PE, ELF, script, Java class, Mach-O); the bytes really are that
type (PDF header, OLE header, ZIP with the Word or Excel package parts, PNG and JPEG headers); no PDF scripts or launch actions and
no Office macro project; a safe file name (no path, control or direction characters, one extension that matches the type, no
second extension such as `po.pdf.docx` or `po.exe.pdf`); SHA-256 of the bytes.

## Storage rules

- The folder is `apex/sales-crm/requirements/<requirement id>`, built on the server. No request field can name a folder, key or public id.
- Objects are private (`type: authenticated`); the reference is stored in `SalesCrmFile.storageKey` and is never sent to the browser.
- The checksum and verified size are stored with the file row and checked again on every read.
- Nothing about the object (reference, address) is copied into the audit record or notifications.
- No file bytes, credentials or signed addresses are logged. A cleanup failure logs the requirement id and the error name only.

## Flows

**Upload.** Resolve the requirement from the caller's scope (404) → check `sourcing.work` and the sourcing-lead relationship or
scope (403) → verify the bytes → replay check → store the object → one transaction under the requirement row lock: next version in
the category, file row, document row, activity, audit/event → return metadata. If the object store fails, nothing is written. A confirmed rejection of the file's own content by the store (for example an invalid PDF) is a 400 file error; authentication, rate-limit, network and server failures, and any 400 with an unrecognised message, are a generic 503. If
the transaction fails for any reason (including the audit write), the object is removed. If that removal also fails, the original error
still surfaces, no row exists, and the leftover object is logged with the requirement id for manual clean-up.

**Replay.** `uploadRequestId` (8 to 100 safe characters) makes a retry one upload. An exact replay (same person, requirement,
category, name, type, size and hash) returns the first document and does not call storage. The same key with a different file or category
is 409. Simultaneous identical requests create one document; the surplus objects are removed. A failed first attempt does not consume the key.

**Versions.** Stored files and links share one version sequence per category, allocated under the requirement row lock, so
concurrent uploads and link registrations get distinct, consecutive versions.

**Download.** Resolve the requirement from the caller's scope → the document must belong to it → the caller must be allowed to read that
category now (client purchase orders and invoices follow the budget rule; trainer purchase orders and invoices follow the trainer-rate
rule, with one approved exception below; other categories follow the requirement) → read through Cloudinary's authenticated download API (a signed request valid for one minute, made on the server; it does not depend on the account's public delivery settings, so files stay private) and never returning or logging the address → verify the checksum → stream with `Content-Disposition: attachment`, `Cache-Control: private, no-store`,
`X-Content-Type-Options: nosniff` and a restrictive `Content-Security-Policy`. A missing object is 404; every other provider failure (rejected or expired authorization, rate limit, server error, network, timeout) is a generic 503 with no provider detail; a
failed integrity check is 502. Entitlement is read from the current session on every request, so a revoked person is refused at once.

**Uploader exception (Trainer PO only).** The person who uploaded a Trainer PO may read that file back, but only while they are, right now, an active user, hold `sourcing.work` in their current entitlement, and have the requirement in their current scope. These are checked live on every list, detail and download request, so a revoked entitlement, an inactive account or a lost scope ends the access at once, and "I uploaded it" never overrides requirement visibility (an out-of-scope uploader gets 404). It does not apply to another person's upload, to trainer invoices, or to client purchase orders and invoices. Everyone else still needs the trainer-rate rule; administrators and category-authorised people are unchanged. A file or document id alone never authorizes anything.

**Removal of a stored file.** In one transaction under the row lock: delete the document and file rows, write the activity and the audit
record, and only then remove the object. If anything before the removal fails, nothing changed. If the removal fails, the transaction rolls
back and the document stays. The one window left is a commit that fails after the object was removed; repeating the request heals it,
because an object that is already gone counts as removed. Links are removed only through the link route, which never touches storage;
the stored-file route refuses a link.

## Tests

- `backend/test/unit/sales-crm-wp12-file-rules.spec.ts`: allow-list, sizes, content checks, names.
- `backend/test/unit/sales-crm-wp12-files-api.spec.ts`: multipart handling, validation, response headers, route actions.
- Real PostgreSQL on a disposable schema with a fake object store (outside the repository): upload, rollback and clean-up, replay, versions under concurrency, authority and IDOR, download rules, removal.
- `frontend/__tests__/PoUploadModal.test.tsx`, `file-rules.test.ts`, API client tests.

## Live validation (not run; needs explicit approval)

One disposable object, one requirement, one run:

1. Create a disposable QA requirement (own schema or a clearly named QA record) and a tiny non-sensitive PDF of a few hundred bytes.
2. Upload it through the real upload route as a sourcing user. The object lands in `apex/sales-crm/requirements/<QA requirement id>`.
3. Read it through the content route as the same user; confirm the response bytes hash to the stored SHA-256 and the size matches.
4. Confirm an out-of-scope user gets 404 and a user without the category right gets 403.
5. Remove it through the stored-file route.
6. A second read must fail (404).
7. Ask Cloudinary directly for that public id: it must report the resource missing.
8. Confirm no document row, file row or object remains, then delete the QA requirement and record the cleanup.

Stop at the first failure and report; never retry against Cloudinary without a new approval.
