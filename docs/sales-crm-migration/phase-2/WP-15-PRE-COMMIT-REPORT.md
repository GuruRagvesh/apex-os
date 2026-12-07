# WP-15 Imports and Exports: pre-commit report (final)

Date: 16 November 2026. State: **implemented and validated locally. Nothing is staged or committed.**

## 1. Git status
- Baseline: branch `feat/sales-crm-access-foundation`, HEAD `867b81c6`, tracked tree clean, nothing staged.
- Final: HEAD unchanged `867b81c6`, nothing staged. Changes are uncommitted (section 11).
- Untouched: the older plan documents and patch, the WP-16 report and `outputs/`.
- No schema, migration, package or lockfile change. The source CRM was only read.

## 2. Source-to-target reuse map
| Source behaviour | Apex target |
|---|---|
| Lead CSV import (`lead-import.service`) | `SalesCrmImportsService.lead`, canonical `LeadsService.create` and a new `validateImport` |
| Database CSV import and history | `SalesCrmImportsService.masterData` and `history`, canonical `SalesCrmMasterDataService.create` and a new `validateCreate` |
| csv-parse | `SalesCrmImportFileParser` on the installed `exceljs` (decision D-1, no new dependency) |
| Master CSV export | `SalesCrmExportsService.masterCsv` with an explicit column allow-list |
| Browser parsing | Removed. The server is the only parser; both screens use `ImportWorkflowDialog` |
| Export log | Existing `SalesCrmExportLog` via `recordGeneratedExport` (WP-17 foundation) |

## 3. Route matrix
| Route | Action |
|---|---|
| `POST /api/sales-crm/imports/leads?dryRun=` | `leads.import` |
| `POST /api/sales-crm/imports/master/:collection?dryRun=` | `database.import` |
| `GET /api/sales-crm/imports/history/leads` and `/master` | `leads.import` and `database.import` (actor's own batches) |
| `GET /api/sales-crm/exports/master/:collection` | `database.export` (admin only) |

Collections: clients, contacts, trainers, vendors, service-lines, leads-master.

## 4. File, row and header rules
- 5 MB, one file, filename up to 255 characters with no path or control characters. Lead: CSV only, 1,000 data rows. Master: CSV or XLSX, 5,000 data rows.
- Extension, MIME and content must agree. NUL bytes in a CSV, a non-ZIP XLSX, `.xls`/`.xlsm`/`.xlsb`, malformed workbooks and unreadable CSV are 400. XLSX formulas, error cells and data beyond the header columns are refused. Worksheets over 50,000 rows and files over 100 columns are refused.
- CSV: BOM removed, cells trimmed, blank lines skipped, no numeric or date coercion, strict RFC quoting. Short, long and stray-quote rows reject the whole file (matches the source).
- Headers: blank or duplicate (after lowercasing for Lead) are refused. Lead uses the 29 documented columns. Master uses the per-collection allow-list. Unknown headers are refused before any write.
- Row numbers are the real sheet line (header is line 1).
- `dryRun` accepts only `true` or `false` (default true); anything else is 400.

## 5. Dry-run and apply flows
Both: parse, claim a batch (key = actor + collection + mode + SHA-256), store the private file, then per row validate or create, write row history, set the batch status and audit.
- **Dry run** runs identity, owner, scope and every unique rule (see 7) including earlier rows of the same file. It writes only batch and row history, with no lead or master record, event or notification.
- **Apply** calls the canonical create for each row in its own transaction. Statuses CREATED, DUPLICATE, FAILED; batch COMPLETED, PARTIAL or FAILED; totals always equal row totals.
- Lead import suppresses the lifecycle event, delivery and activity logger. A duplicate row still writes the existing audit-only `crm.lead.creation_rejected_duplicate` entry (same as the source); no notification rows.
- Storage failure: no domain write, every row FAILED, batch FAILED, failure audited, replay key released so the same file can be retried.

## 6. RBAC and scope
Imported owner values do not exist: Lead rows are owned by the importer, master rows get `owner_id = actor` whatever the file says. Contacts recheck parent-client scope. History is per actor and split Lead/master. Export is admin only. UI controls follow entitlement actions; revocation closes the open dialog and the next call is 403.

## 7. Parity (IM01-IM03, EX01) against the standalone `csv-parse`
Same fixtures run through the source's parser options and the Apex adapter (22 checks, all pass, **0 unexplained**).
- Identical: basic, LF/CRLF, BOM, mixed-case headers, quotes, embedded newline, trim, leading zeros, formula-looking text, unicode, no trailing newline, EX01 filename and values (after parsing).
- Both reject: short row, long row, stray quote.
- Approved differences: blank line keeps its real line number (source used data index); an all-empty row is skipped (source counted it); whitespace inside quotes is trimmed (D-1); duplicate or blank header, and a header-only file, are refused; XLSX supported; formulas refused; unified durable history incl. dry runs; stricter server authorization; export quotes only when needed and adds a tab/CR/`=+-@` guard.

## 8. Defects found in review and fixed
1. `?dryRun=garbage` silently applied. Now 400.
2. Master dry-run missed duplicates and unique rules, including SQL-only case-insensitive ones (gst, email, service-line name) and in-file repeats; Lead dry-run missed in-file repeats. Added.
3. Blank optional cells (e.g. priority) failed Lead rows; now treated as not provided like the source.
4. XLSX or `application/csv` uploads were rejected by the file store's MIME list; stored with a canonical MIME.
5. Storage failure left the replay key, blocking any retry. Released, and audited.
6. Unexpected failure after rows ran could leave a batch stuck in APPLYING. Now FAILED.
7. Malformed workbook returned a server error. Now 400. Ragged rows and stray quotes silently accepted. Now rejected.
8. Messages aligned with the source (`; ` joins, source wording).
9. Export: tab/CR formula guard, `documents` column excluded.
10. Found in the browser: the file was sent as JSON (missing multipart header); the filename on download was lost (header not exposed, shared client drops headers); focus fell to the page after each step; the page Export/Import buttons were 22px on phones. All fixed.
11. Lead dialog lacked history, focus trap, retry and revocation handling; replaced with the shared dialog. Lead and Database dialogs are tied to the opening account. The leads list refreshes after an import.
12. Architecture: the new shared component is registered as a public entry.

## 9. Test totals
- WP-15 backend: 26. Frontend WP-15: 13 (dialog 11, API 2).
- WP-08 26, WP-09 161, WP-14 33, WP-16 59. Sales CRM backend complete: 58 suites, 1,505 passed.
- Full backend, four shards: 67/67/67/66 suites, 1,498 + 1,416 + 1,359 + 1,585 = 5,858 passed.
- Frontend complete: 52 suites, 532 passed.
- Real PostgreSQL (disposable schema, fake storage, no network): 34 passed. Covers Lead and every collection, mixed rows, CSV/XLSX parity, dry-run then apply, six simultaneous imports (1 batch), dry and apply as two batches, totals, file SHA/size/MIME, storage failure then retry, scoped history, per-row rollback, export content, row count, log and audit, export failure leaves no log, no outbound calls. **Control:** with the replay claim bypassed, six simultaneous requests made 6 batches and 18 records (versus 1 and 3), so the claim is load-bearing.
- Parity: 22 passed.
- Prisma validate and generate OK. Backend `npm run build` rc 0. Backend tsc OK. Frontend tsc OK, `next build` rc 0. Architecture 308/308 and check OK. Backend lint 0 errors. `git diff --check` clean.
- Frontend lint on changed files: 0 errors from WP-15 code. Two setState-in-effect errors remain at `SalesCrmDatabase.tsx` lines 73 and 77; these are existing code, untouched.

## 10. Prisma build gate
The earlier failure was `EPERM` renaming `query_engine-windows.dll.node`. Owner evidence: a repository `node ... apex-os\backend\dist\main` process (spawned by `nest start --watch`) had the DLL loaded (module list confirmed). It respawned when stopped alone, so I stopped the repository's own Nest watch tree (command lines under `apex-os`; no Codex process touched). `prisma generate` then passed and `npm run build` passed (rc 0). Afterwards I restarted `npm run start:dev` from `backend`, so it runs from my session rather than your terminal. The generated client was not deleted. Stray `query_engine-windows.dll.node.tmp*` files from older failed generates remain in `node_modules/.prisma/client`.

## 11. Browser matrix (disposable schema, fake storage, outbound blocked)
- Lead import opens only with `leads.import` (presales user yes; no Database import for them). Database import and export visible only with `database.import`/`database.export` (admin sees Export; the combined user does not). A system-admin-only user cannot open the Database page, which is existing RBAC.
- Validate, preview, row errors, confirm, completed, partial and failed (a race created the duplicate between validate and apply), history, corrected-file retry, CSV and XLSX, backend CSV download with filename `clients-2026-11-16.csv`.
- Account switch from another tab: the open dialog disappears and the new account gets a fresh one. Revocation: next request 403 and the dialog closes.
- 1280, 768 and 375: no horizontal overflow, error table scrolls inside its own box (2,884px of content in 238px), long filenames and messages wrap, dialog buttons 44px, full-screen on phones, Tab stays inside, Escape closes and focus returns to the opener.
- Not covered: sales-only user (covered by unit gating), mobile Safari.

## 12. Exact changed and new files
Modified: `backend/.../sales-crm/leads.service.ts`, `master-data/sales-crm-master-data.service.ts`, `sales-crm.module.ts`; `platforms/.../database/frontend/components/ImportDataModal.tsx`, `SalesCrmDatabase.tsx`, `database/frontend/styles/database.module.css`; `leads/frontend/screens/SalesCrmLeads.tsx`; `shared/frontend/api/index.ts`; `shell/frontend/components/Topbar.tsx`; `architecture-boundaries.json`.
New: `backend/.../imports/` (`dto/sales-crm-import.dto.ts`, `import-file.parser.ts`, `sales-crm-imports.controller.ts`, `sales-crm-imports.service.ts`), `exports/` (controller, service), `backend/test/unit/sales-crm-wp15-import-export.spec.ts`; `shared/frontend/api/sales-crm-import-export-api.ts`, `api/__tests__/import-export-api.test.ts`, `components/ImportWorkflowDialog.tsx`, `components/__tests__/ImportWorkflowDialog.test.tsx`, `styles/import-workflow.module.css`; this report. The real-PostgreSQL and parity specs live only in the session scratch folder, as in earlier packages.

## 13. WP-17 hand-off
`SalesCrmExportsService.recordGeneratedExport({collection, format, fileName, filters, rowCount, actorId})` writes the log and audit atomically and supports JSON (tested with format `json`). It is exported from `SalesCrmModule`. WP-15 adds no Analytics endpoint or calculation; WP-17 supplies the real data and calls it. The shared dialog frame and download pattern (`transformResponse` filename plus exposed `Content-Disposition`) are reusable.

## 14. Proposed local commits
1. `feat(sales-crm): add secure import pipeline` (parser, DTO, controller, service, lead and master validation, module, backend tests).
2. `feat(sales-crm): add master export foundation` (export controller and service).
3. `feat(sales-crm): activate server imports and master exports` (shared API, dialog, CSS, Database, Topbar, leads refresh, boundaries, frontend tests).
Report not committed unless you say so. Commits 1 and 2 share the module file, so the module registration goes with commit 1 and the export registration is split by hunk or placed in commit 1; I will confirm each state builds before committing.

## 15. Confirmation
Nothing staged, committed, pushed, deployed or applied to a shared database. No production, staging, Render, Vercel or Cloudinary contact. All disposable schemas dropped (none left), QA servers on 3100 and 3101 stopped, scratch copies are in the session folder. WP-17 not started.
