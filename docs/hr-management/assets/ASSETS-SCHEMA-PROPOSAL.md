# Assets: the one schema proposal (draft for the owner's written OK)

**Status:** proposal only. No migration has been written or run. Until you approve it in writing, every action below that needs a new field stays **disabled** in the Assets tab and My assets, with the line "Needs the approved schema change".

**Scope:** HR Management → Assets and Self-service → My assets, built from `hr-assets.html` and the parity map (section 2 and section 5). Payroll, rentals and Mobile & SIM are out (rentals and Mobile & SIM are "Deferred → later Assets addition").

**Rules this proposal follows:**
- **Additive only.** New nullable columns and new tables. No rename, no drop, no type change, no NOT NULL on existing rows.
- **One migration.** `prisma migrate dev --create-only` on a local throwaway database, read before it is applied, CI applies it to a fresh Postgres. Never on a shared database without your separate OK (Tier 3).
- **No automatic data change.** Nothing is backfilled by the migration. The one backfill below (allocation → user link) is a separate dry-run-first script that needs its own OK.
- **Person links stay soft** where the existing tables chose that (`AssetForm` comment: "plain ids, so the user lifecycle is never blocked"). New person columns are plain `String?` ids, no foreign key, unless stated.
- **Signatures and uploads live on the server** (owner rule), using the existing evidence pattern (`LeaveEvidence`: storage key, sha256, mime type, size). They are never stored in the browser and never served from a public URL.

---

## 1. Changes to existing tables

### 1.1 `asset_types` (AssetType)

| Column | Type | Why (design) |
|---|---|---|
| `category` | `String?` | Register filter "Category" and the analytics split (Computers, Phones, Accessories…). Free text, picked from the categories already used |
| `hasSpecs` | `Boolean @default(false)` | "+ New type" flag: the Add form asks CPU / RAM / storage only for these types |

### 1.2 `company_assets` (CompanyAsset)

| Column | Type | Why |
|---|---|---|
| `brand` | `String?` | Brand and model are separate in the design. `brandModel` stays and is still filled, so nothing that reads it changes |
| `model` | `String?` | as above |
| `serialNumber` | `String?` | Today `modelNumber` is used as the serial. The new column is the serial; `modelNumber` is left as is |
| `specs` | `Json?` | Structured `{cpu, ramGb, storageGb, other}` for types with `hasSpecs`. `specification` (text) stays |
| `warrantyEndsOn` | `DateTime? @db.Date` | "Warranty ending" chip and the 30-day list |
| `rentStartsOn`, `rentRenewsOn` | `DateTime? @db.Date` | Rented items: renewal date on the register. (The rentals list itself stays deferred) |
| `condition` | `String?` | Working / Damaged on the register and the status filter |
| `missingSince` | `DateTime? @db.Date` | "Missing" status and the lost-or-stolen request |
| `lastSeenNote` | `String?` | Where it was last seen (lost-or-stolen request) |
| `entityName` | `String?` | Company entity on the letterhead forms. `AssetFormItem.entityName` already exists; this puts it on the asset |
| `retiredAt` | `DateTime?` | "Retire with reason (history kept)" |
| `retiredById` | `String?` | as above |
| `retiredReason` | `String?` | as above |

**Status values.** `status` is a plain string with no CHECK today (`AVAILABLE`, `ASSIGNED`, `IN_REPAIR`, `RETURNED_TO_VENDOR`, `SCRAPPED`). The design adds **`SOLD`** and **`LOST`**. No column change: the code adds them to `LEFT_COMPANY_STATUSES` so they can't be assigned or picked on a form. *Asked below:* whether to add a CHECK constraint now.

The design's derived statuses (Working / Spare / In repair / Damaged / Missing / With leavers) are computed from `status`, `condition`, `missingSince` and the holder's exit date. They are not stored.

### 1.3 `asset_allocations` (AssetAllocation)

| Column | Type | Why |
|---|---|---|
| `userId` | `String?` (soft link, indexed) | Today `employeeId` holds either a user id or an employee code (see `asset-allocation-user-match.ts`). The department filter, "By person", "With leavers" and My assets need a reliable link |
| `createdById` | `String?` | "Issued by" on the history and the Issue form |
| `closedById` | `String?` | "Received by" on the Return form and the history |
| `closedAt` | `DateTime?` | When the return was recorded (`toDate` is the date on paper) |

**Backfill (separate, needs its own OK):** a script that fills `userId` using the existing matcher (`matchAllocationUser`), dry run by default, prints counts only (matched / ambiguous / no match), refuses to run in production, safe to run twice. Rows it cannot match stay null and show under "Needs attention".

### 1.4 `asset_repairs` (AssetRepair)

| Column | Type | Why |
|---|---|---|
| `problemCategory` | `String?` | Repair form and the analytics "incidents by problem" chart |
| `reportedById` | `String?` | My assets "Report a problem": who raised it |

### 1.5 `asset_requests` (AssetRequest)

New request kinds are values of the existing `requestType` string (no CHECK today): **`REPAIR`** (already used), **`DAMAGE`**, **`GIVE_TO_COLLEAGUE`**, **`LOST_OR_STOLEN`**.

| Column | Type | Why |
|---|---|---|
| `managerId` | `String?` | **Manager step** (see section 3) |
| `managerDecision` | `String?` | APPROVED / REJECTED |
| `managerDecidedAt` | `DateTime?` | |
| `managerNote` | `String?` | (`managerRemark` stays for the old text) |
| `readyAt`, `readyById` | `DateTime?`, `String?` | "Mark ready" in Requests & movements |
| `handedOverAt`, `handedOverById` | `DateTime?`, `String?` | "Handed over" |
| `cancelledAt`, `cancelledById`, `cancelReason` | `DateTime?`, `String?`, `String?` | My assets "Cancel" |
| `transferToUserId` | `String?` | Give to a colleague |
| `lostOn`, `lostPlace` | `DateTime? @db.Date`, `String?` | Lost or stolen |

### 1.6 `asset_forms` (AssetForm)

Today purpose is `ASSIGN | HANDOVER` and status is `SENT | SUBMITTED | COMPLETED | CANCELLED`, both CHECK-constrained.

| Change | Why |
|---|---|
| Purpose CHECK widened to add `TRANSFER`, `REQUEST_NEW`, `REPAIR` | The design's form purposes. Old values unchanged |
| Status CHECK widened to add `PRINTED`, `SIGNED_COPY_RECEIVED` | Paper flow in the design (print → sign → upload). Old values unchanged |
| `batchId String?` (indexed) | Batch forms: one print run for many people |
| `signatureMethod String?` | `DRAWN` / `TYPED` / `UPLOADED_COPY` / `TICK_BOX` (today's acknowledgement) |
| `signedAt DateTime?` | |

Widening a CHECK means dropping and re-adding the constraint with more values in the same migration. Existing rows already satisfy it. This is the only non-pure-add step; it can't fail on existing data.

---

## 2. New tables

### 2.1 `asset_signatures`: signatures stored on the server

| Column | Type | Notes |
|---|---|---|
| `id` | `String @id @default(cuid())` | |
| `ownerUserId` | `String` (soft link, indexed) | The person who signed (employee, or the admin's saved signature) |
| `kind` | `String` | `EMPLOYEE_FORM` / `ADMIN_SAVED`. CHECK |
| `formId` | `String?` → `asset_forms.id`, `onDelete: Cascade` | Null for an admin's saved signature |
| `storageKey`, `mimeType`, `sizeBytes`, `sha256` | as `LeaveEvidence` | Image only (PNG/SVG converted to PNG), size cap 200 KB |
| `createdAt`, `revokedAt` | `DateTime`, `DateTime?` | An admin replaces a saved signature by revoking the old one; history is kept |

Unique: one live `ADMIN_SAVED` per admin (partial unique index `WHERE kind='ADMIN_SAVED' AND revokedAt IS NULL`).

### 2.2 `asset_form_documents`: signed form uploads

| Column | Type | Notes |
|---|---|---|
| `id` | `String @id` | |
| `formId` | → `asset_forms.id`, Cascade | |
| `uploadedById` | `String` | Employee (My assets "upload signed form") or HR |
| `fileName`, `storageKey`, `mimeType`, `sizeBytes`, `sha256` | | PDF or image, 10 MB cap. Unique `(formId, sha256)` |
| `createdAt` | | |

### 2.3 `asset_request_attachments`: photos on requests

Same shape as 2.2 but linked to `asset_requests.id`. Photos of damage or the item, without needing a ticket. Image only, 5 MB cap, at most 5 per request.

### 2.4 (Optional, asked below) `asset_role_tiers`

`role String @unique`, `laptopTier String`, `updatedById`, `updatedAt`. Only if you want the "Right laptop for the job" card; otherwise it is dropped from the build.

**File access for 2.1–2.3:** served only through authenticated endpoints that check HR scope or "own record"; `Cache-Control: no-store`; no public URL; files never placed in the browser's saved cache. Retention of signatures and signed copies: **asked below**.

---

## 3. The manager step (managers and team leads)

Your decision: managers and team leads don't see the Assets tab until this step is approved. With the fields in 1.5:
- A request from someone in a manager's reporting line goes to that manager first (`managerId` set from the reporting line at submit, through HrScopeService). The manager approves or rejects; then HR/admin decides as today.
- Managers see the Assets tab in **TEAM** scope: their reports' assets and requests only, no Add / Retire / Edit, no CSV.
- Until this is approved: requests go straight to HR/admin (today's behaviour), and the tab is hidden for TEAM.

---

## 4. What I can build now, with no new fields (HR/admin only)

These use the existing Inventory endpoints and tables. I can start them as soon as you say so.

**Permission gap (not a schema change, but needs your OK):** `/assets/*` (allocate, return, repair, the stock overview and the .xlsx export) is **admin and super admin only** at the controller level today. `/asset-registry/*` and `/asset-forms/*` already allow the HR flag. "HR/admin full access through HR scope" means letting HR-flag users call those `/assets/*` actions, checked through HrAccessService/HrScopeService. Until you OK that, an HR user who isn't an admin sees Issue, Return, Repair and Back from repair disabled.
- **Analytics:** stock per type (free / in use / in repair), assigned vs spare, repairs (cost, count, days out from `asset_repairs`), requests waiting (red after 3 days), handled by admin (audit events). Click a bar to filter the register.
- **Asset register:** By asset / By person, with search, type, owned or rented, status (Available / Assigned / In repair / Left the company), and "Needs attention" for unclear records. Edit button per row (Add form pre-filled, `PATCH /asset-registry/:id`). "Resolve" on flagged rows (`POST /asset-registry/allocations/:id/resolve`). Register CSV.
- **Add asset:** one at a time (`POST /asset-registry`, auto ID), plus "+ New type" with ID prefix. *Many at once* waits for the bulk endpoint (no new field, but a new endpoint, so I'll list it in the PR first).
- **Issue / Return / Repair:** the existing allocate, return and repair actions, and "Back from repair" (`PATCH /assets/repairs/:id`). The letterhead forms print from the same data.
- **Requests & movements:** list, approve/reject (`POST /asset-tickets/:id/decide`), recent movements (4 months), asset forms list. Mark ready / handed over wait for 1.5.
- **One item's story:** `GET /assets/users/:userId/asset-history` plus the audit events for one asset.
- **My assets (every signed-in user, own data):** What I have (`GET /assets/users/:me/allocations`), My requests tracker (`GET /assets/requests/mine`), raise a request through the existing ticket flow (`POST /asset-tickets`, today's request types), my asset forms (`GET /asset-forms/mine`) and filling them in online (`POST /asset-forms/:id/submit`, with today's tick box).

**Disabled until approved:** categories, specs, serial, warranty, condition, Damaged / Missing / Sold / Lost, retire with reason, the new request kinds, the manager step, mark ready / handed over / cancel, transfer to a colleague, drawn signatures, signed-copy upload, photos, batch forms, the new form purposes, laptop tiers, and the department filter on By person (it needs `userId`).

---

## 5. Questions for your written OK

1. **Approve this proposal** as written (one migration, sections 1–2)? Or name the parts to leave out.
2. **SOLD / LOST:** add a CHECK constraint on `company_assets.status` now? (Safer, but every current value must be listed. I'd check the local data first.)
3. **Allocation backfill (1.3):** OK to write the dry-run script? Running it anywhere shared would be a separate OK.
4. **Retention:** how long do we keep signatures and signed copies after someone leaves? (Default proposal: as long as the asset record, never auto-deleted.)
5. **Laptop tiers (2.4):** build it, or drop the card?
6. **Bulk add:** OK to add `POST /asset-registry/bulk` (no new fields)?
7. **HR on `/assets/*`:** OK to let HR-flag users (not only admins) issue, return, record repairs and see the stock overview, through HR scope? (Section 4, permission gap.)

Nothing is migrated, deployed or merged until you answer in writing.
