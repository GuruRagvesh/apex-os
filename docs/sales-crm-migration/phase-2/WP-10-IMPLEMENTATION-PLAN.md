# WP-10 — Leads frontend parity: implementation plan

Status: **PLAN ONLY. Not approved. Nothing implemented, staged or committed.**
Date: 2026-11-05. Baseline: `4f767188 feat(sales-crm): follow-ups and ownership backend` (tree clean except the four planning documents and `WP-11A-EXACT-DIFF.patch`).
Depends on: WP-09 (leads backend, committed), WP-11a (follow-up and ownership backend, committed).
Companion documents: Phase 2 docs 00–11, `WP-09-IMPLEMENTATION-PLAN.md`, `WP-09-PRE-COMMIT-REPORT.md`, `WP-11-IMPLEMENTATION-PLAN.md`, `WP-11A-PRE-COMMIT-REPORT.md`.

Path shorthand: `FE/` = `platforms/business/sales-crm/leads/frontend/`; `SH/` = `platforms/business/sales-crm/shared/`; `SHELL/` = `platforms/business/sales-crm/shell/frontend/`; `SRC/` = `Pre_Sales_CRM/frontend/src/app/(protected)/leads/`; `SRCLIB/` = `Pre_Sales_CRM/frontend/src/lib/`; `BE/` = `backend/src/modules/business/sales-crm/`. Decision IDs `D10-n` are in section 12.

---

## 0. Findings that shape the plan

1. **The Apex Leads screen is an older, smaller port of the source.** Every Apex component is shorter than its source twin (for example `ActivityModal` 407 vs 746 lines, `LeadCreate` 364 vs 606, `ActivityTab` 282 vs 578). The source page (`SRC/page.tsx`, 900 lines) already has server paging, server column preferences, idempotency keys, stale-load protection, an identity-check popover and `lead.access` flags; the Apex screen (421 lines) has none of these and branches between `MOCK_LEADS` and the backend on a build-time flag. WP-10 therefore **extends the Apex files with the source behaviour**; it does not recreate designs.
2. **Authority is still computed in the browser.** Apex components decide edit, delete, contact visibility and owner change from the mapped role (`canEditRecord`, `canDeleteRecord`, `canChangeLeadOwner`, `isContactFieldVisible`, `userRole === ADMIN/MANAGER` in `SalesCrmLeads.tsx`). Doc 04 §4 forbids this. WP-10 replaces every one with the server's `lead.access` object and the session's entitlement actions.
3. **The backend response differs from what the adapter reads.** `mapBackendLead` reads `owner`, `score`, `followups[].note` and drops `access`, `notes`, `duplicateWarnings`, `nextFollowUpAt`, `isOverdue`, `tags`, `entryType`, `technologies`, and the later fields. The Apex `LeadStage` type lacks `Level 3(A)` and `Level 4(B)` (the backend allows 17 stages).
4. **Backend gaps found while mapping (not WP-10 code, decisions needed in section 12):**
   - There is **no endpoint for assignable lead owners.** The source used `/users/assignable/lead-owners`. Apex today calls `usersApi.getAll()` (`GET /users`), which returns only the caller for an Employee and only managed departments for a Manager, so the owner filter and reassign picker would be wrong for non-admins. `GET /users/directory` has the same department scoping.
   - There is **no lead statistics endpoint.** The KPI cards (total, active, pending follow-ups, qualified) need the whole set, which the plan gets by walking all pages (D10-2).
   - The list returns the **legacy array unless `page` or `pageSize` is sent** (D09-1). The frontend must switch to the envelope.
5. **Other work-package ownership that WP-10 must respect:** `FollowupTab` and the owner-request dialog belong to WP-11b; the requirement tab and the Level 3(A)/4(A) requirement capture belong to WP-12 (the stage-change route answers 501 `SALES_CRM_REQUIREMENT_CAPTURE_PENDING` when a requirement title is sent); the message composer belongs to WP-19; location tracking (TQ-21) is not approved.
6. **No frontend test runner exists** (`frontend/package.json` has no jest, Testing Library or Playwright). The source has 8 component tests that would need one (section 7).

## 1. Purpose and business result

People with Sales CRM access can run the day-to-day lead workflow on real Apex data: find a lead, create it with duplicate protection, read it with correct redaction, move its stage, log activities, calls and notes, hand it over, and archive it. The screen shows only what the server allows and says clearly when something is forbidden, missing, stale or broken. The mock branch and the build-time flag are gone.

## 2. Verified dependencies

| Dependency | State | Used for |
| --- | --- | --- |
| WP-09 leads backend | committed | list, detail, create, update, archive, stage change, activities, call logs, notes, columns, identity check, redaction, `lead.access` |
| WP-11a | committed | follow-up routes (read for the detail list; mutation UI is WP-11b), ownership routes (UI is WP-11b) |
| WP-08 master data | committed | `GET /sales-crm/companies/search`, `POST /companies/cache` for company autocomplete |
| Phase 0 access | committed | `useSalesCrmAccess`, typed actions, forbidden event, layout gate |
| WP-12 / WP-13 / WP-19 / WP-20 | not started | requirement capture, clients, message composer, notification bell and realtime. WP-10 leaves clearly gated placeholders and does not touch them. |

## 3. Current Apex state (verified)

| Area | Today |
| --- | --- |
| Route | `frontend/app/(workspaces)/sales-crm/leads/page.tsx` renders `SalesCrmLeads` from `@apex/sales-crm-leads`. Detail and add-lead are query-string modes (`?leadId=`, `?action=add`), not routes. No change planned. |
| Flag | `NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED` is read in 6 Leads files (`isSalesLeadsBackendEnabled`), in `SHELL/lib/crm-routes.ts` (`leadsBackendEnabled`, `isRouteLive`), in `frontend/app/(workspaces)/sales-crm/layout.tsx`, and documented in 4 README files. |
| Data | `SalesCrmLeads.tsx`: `MOCK_LEADS`/`MOCK_USERS` fallback; `useQuery(['sales-crm-leads'])` fetches the legacy array; `mapBackendLead` adapter; columns kept in `localStorage`; role-based bulk/delete rights; `logAction` writes to a browser audit store. |
| API client | `SH/frontend/api/sales-crm-leads-api.ts` (33 lines): getAll, getOne, create, update, reassignOwner, bulkUpdate, addActivity, addFollowup, addRequirement, addDeal, remove. Missing: paged list, stage change, call log, notes, activity edit/delete, columns, identity check. |
| Shared UI | `Badge`, `Card`, `Chart`, `ConfirmModal`, `EmptyState`, `ExportModal`, `Toast`. No `LoadingSkeleton`, `ErrorPanel` or `ForbiddenPanel`. |
| Styles | `FE/styles/leads.module.css` (1,407 lines) and `SH/frontend/styles/primitives.module.css`. |
| Access | `layout.tsx` gates the workspace from the backend entitlement, re-reads on page change, and returns the person to Apex Home on revocation (`SALES_CRM_FORBIDDEN_EVENT`). This already covers mid-session revocation at page level. |

## 4. Source CRM state (read-only)

`SRC/page.tsx` (900) with `components/`: `ActivityModal` 746, `ActivityTab` 578, `ActivityTabManager` 228, `ColumnManager` 327, `FollowupTab` 336, `LeadCreate` 606, `LeadDetail` 107, `LeadFilters` 129, `LeadInfoPanel` 771, `LeadList` 684, `LeadStats` 86, `LeadTabs` 109, `OwnershipPipeline` 175, `RequirementTab` 197, `config/stage-forms.ts` 237, 8 tests. Also `components/communication/CallActionModal.tsx` (214 lines, self-contained) and `MessageComposer.tsx` (1,132 lines, integration-heavy), `lib/leads-api.ts` (443), `lib/lead-calculations.ts` (210), `lib/data-sync.ts` (152).

Behaviours the Apex screen lacks and WP-10 adds: sequential page walk (100 per page, `sortBy=lastActivityAt`) with abort and generation guards; `getLead` fetch for the detail view with its own loading/error state; server-stored column preferences; `X-Idempotency-Key` on create and call logs; `stageChangeRequestId` on stage change; identity-check popover on the phone field; `lead.access` (canEdit, canViewSensitive, isFormerOwner) driving read-only state and contact masking; KPI card filters; overdue filter; LinkedIn lead mode (`?action=add-linkedin`); typed error messages for 401/403/5xx/network.

## 5. Exact reuse map

Categories: REUSE_AS_IS, PORT_WITH_ADAPTERS, EXTEND_EXISTING_APEX, WRAP_LEGACY_LOGIC, DEFER (owned by a later package). Normalised line difference between Apex and source (imports removed) is shown to justify the category.

| # | Source | Apex target | Category | Adapters and changes | Auth / permission gate | Backend data | API client | Tests | Risk |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `SRC/page.tsx` | `FE/screens/SalesCrmLeads.tsx` (421) | EXTEND_EXISTING_APEX | Replace mock branch and flag; adopt paged load, abort/generation guards, server columns, KPI/overdue filters, LinkedIn mode, typed errors, idempotent create; remove `logAction` browser audit (server audits); remove role-based bulk/delete checks | `leads.view` (page), `leads.create`, `leads.delete`, `leads.bulk` from entitlement; record rights from `lead.access` | list, detail, create, delete, bulk | new methods | logic spec + browser | high: largest file, central |
| 2 | `SRC/components/LeadList.tsx` (684) | `FE/components/LeadList.tsx` (612, diff 340) | EXTEND_EXISTING_APEX | Remove `MOCK_USERS`, `isContactFieldVisible`, role helpers, flag; contact cells render server `null` as a masked placeholder; call button opens ported `CallActionModal`; message button hidden until WP-19; selection and bulk bar keyed to `leads.bulk` | `leads.bulk`, `leads.activity.create` | list rows with `access` | call-log | browser | medium |
| 3 | `SRC/components/LeadCreate.tsx` (606) | `FE/components/LeadCreate.tsx` (364, diff 522) | EXTEND_EXISTING_APEX | Add identity-check popover (`POST /leads/identity-check`), `idempotencyKey` pass-through, LinkedIn mode, field limits from the DTO, show `duplicateWarnings` after save; owner picker only when the caller is Admin/Super Admin (backend rule); company autocomplete from master data | `leads.create`; owner assignment: Admin only (server) | create, identity-check, companies search | new methods | browser | medium |
| 4 | `SRC/components/LeadDetail.tsx` (107) | `FE/components/LeadDetail.tsx` (55) | EXTEND_EXISTING_APEX | Own loading, not-found, forbidden, error and retry states; archive (soft delete) confirm using shared `ConfirmModal`; delete button only if `leads.delete` | `leads.view`, `leads.delete` | detail | getOne | browser | low |
| 5 | `SRC/components/LeadInfoPanel.tsx` (771) | `FE/components/LeadInfoPanel.tsx` (638, diff 651) | EXTEND_EXISTING_APEX | Drive edit/read-only/contact masking from `lead.access`; former-owner banner; direct owner change through the existing `PATCH /leads/:id/owner` (picker from the owner list, see D10-4); call modal; **owner-request dialog stays unimplemented (WP-11b)**; message composer hidden (WP-19) | `leads.update`, `leads.reassign`, `lead.access.canEdit` | update, owner, call-log | new methods | browser | high |
| 6 | `SRC/components/LeadTabs.tsx` (109) | `FE/components/LeadTabs.tsx` (127, diff 45) | EXTEND_EXISTING_APEX | Remove flag and `alert()`, call real activity API, tab query param kept; Followup tab mounts the unchanged (flag-free) `FollowupTab`; Requirement tab renders the gated placeholder (section 9) | — | activities | addActivity | browser | low |
| 7 | `SRC/components/ActivityTab.tsx` (578) | `FE/components/ActivityTab.tsx` (282, diff 391) | EXTEND_EXISTING_APEX | Add activity edit/delete (admin only, `leads.sensitive.edit`), redacted text display (`******`), stage-change history rows, note rows | `leads.activity.create`, `leads.sensitive.edit` | activities CRUD, notes | new methods | browser | medium |
| 8 | `SRC/components/ActivityModal.tsx` (746) | `FE/components/ActivityModal.tsx` (407, diff 832) | EXTEND_EXISTING_APEX | Stage change through `POST /leads/:id/stage-change` with a per-open `stageChangeRequestId` (UUID ref, reset on success); follow-up due as a zoned instant; completed-follow-up link; **remove location capture (TQ-21 not approved)**; **requirement fields on Level 3(A)/4(A) disabled with an explanatory note (WP-12)** | `leads.update` (stage), `leads.activity.create` | stage-change, activities | new methods | logic + browser | high |
| 9 | `SRC/config/stage-forms.ts` (237) | `leads/shared/types/stage-forms.ts` (225) | EXTEND_EXISTING_APEX | Add `Level 3(A)` and `Level 4(B)` entries and the optional-requirement wording; extend `LeadStage` union to the 17 backend stages | — | — | — | logic | low |
| 10 | `SRC/components/ColumnManager.tsx` (327) | `FE/components/ColumnManager.tsx` (329, diff 67) | REUSE_AS_IS (+ API swap in parent) | Parent passes server columns; no component change expected | `leads.view` | columns | getColumns/saveColumns | browser | low |
| 11 | `SRC/components/ActivityTabManager.tsx` (228) | `FE/components/ActivityTabManager.tsx` (231, diff 55) | REUSE_AS_IS | none expected | — | — | — | — | low |
| 12 | `SRC/components/LeadFilters.tsx` (129) | `FE/components/LeadFilters.tsx` (103, diff 105) | EXTEND_EXISTING_APEX | Owner options from the owner list (remove `MOCK_USERS`); add overdue toggle and date-from; sort options map to backend sort keys | — | list | — | logic + browser | low |
| 13 | `SRC/components/LeadStats.tsx` (86) | `FE/components/LeadStats.tsx` (47, diff 114) | EXTEND_EXISTING_APEX | Clickable KPI cards (active / pending follow-ups / qualified) set `?kpi=` | — | list | — | logic | low |
| 14 | `SRC/components/FollowupTab.tsx` (336) | `FE/components/FollowupTab.tsx` (254) | EXTEND_EXISTING_APEX (minimal) | **Only** remove the flag/mock fallback and send the legacy body to the live route; list from the detail response. List/complete/reschedule/delete UI is WP-11b | `followups.manage` | detail followups, create | addFollowup | browser | medium |
| 15 | `SRC/components/RequirementTab.tsx` (197) | `FE/components/RequirementTab.tsx` (152) | EXTEND_EXISTING_APEX (minimal) | Remove flag/mock; keep the read-only list; "Add requirement" keeps the existing free-form route; capture-from-stage stays gated (section 9) | `requirements.manage` | existing route | addRequirement | browser | low |
| 16 | `SRC/components/OwnershipPipeline.tsx` (175) | — | DEFER (WP-11b) | not created | `leads.owner.approve` | ownership routes | — | — | — |
| 17 | `components/communication/CallActionModal.tsx` (214) | `FE/components/CallActionModal.tsx` (new) | PORT_WITH_ADAPTERS | Replace `@/types`, `@/lib/date-utils`; follow-up date+time converted to a zoned `followupDueAt` (Asia/Kolkata); no outbound telephony beyond a `tel:` link | `leads.activity.create` | call-logs | logCall | browser | low |
| 18 | `components/communication/MessageComposer.tsx` (1,132) | — | DEFER (WP-19) | not created; the Message button is hidden | — | — | — | — | — |
| 19 | `SRCLIB/leads-api.ts` (443) | `SH/frontend/api/sales-crm-leads-api.ts` (33) | EXTEND_EXISTING_APEX | Add paged `listPage`, `listAll` (sequential walk), `getOne`, `changeStage`, `logCall`, `addNote`, `updateActivity`, `deleteActivity`, `getColumns`, `saveColumns`, `checkIdentity`; keep every existing method and path; `/api/v1/...` becomes `/sales-crm/...` | — | all WP-09 routes | this file | logic | medium |
| 20 | `SRCLIB/lead-calculations.ts` (210) | `FE/api/lead-calculations.ts` (125) | EXTEND_EXISTING_APEX | Add KPI filter, overdue filter, default sort; keep the exported names | — | — | — | logic | low |
| 21 | source `normalizeLead` | `FE/api/lead-adapter.ts` (129) | EXTEND_EXISTING_APEX | Rewrite mapping to the real response (section 4 finding 3); map `access`, `notes`, `duplicateWarnings`, `nextFollowUpAt`, `isOverdue`; `canViewContact` ↔ `canViewSensitive` | — | — | — | logic | medium |
| 22 | (none) | `SH/frontend/lib/crm-errors.ts` (new) | NEW | One function that turns an axios error into `{ kind, status, code, message }` (forbidden, not-found, conflict, stale, pending-feature, network, session) and the user-facing text | — | — | — | logic | low |
| 23 | (doc 04 §1) | `SH/frontend/components/{LoadingSkeleton,ErrorPanel,ForbiddenPanel}.tsx` (new) | NEW | Shared states; `ForbiddenPanel` driven by the `SALES_CRM_*` code | — | — | — | browser | low |
| 24 | `SRCLIB/data-sync.ts` | — | DEFER (WP-20) | not created; the list refreshes on mutation and on a manual refresh button | — | — | — | — | — |

## 6. Route and component architecture

- **Route**: unchanged: `/sales-crm/leads` and its query-string modes (`leadId`, `action=add|add-linkedin`, `tab`, `search`, `owner`, `stage`, `source`, `kpi`, `overdue`, `alert`). Back-button behaviour stays as the source. No new route is added (WP-11b adds no route either).
- **Data flow**: `SalesCrmLeads` owns the list (react-query key `['sales-crm','leads', userId]`), the owner list (`['sales-crm','lead-owners', userId]`) and the columns; the selected lead is its own query (`['sales-crm','lead', userId, id]`) so a deep link works without the list. Mutations invalidate by key prefix.
- **Account switch**: every key above includes the signed-in user id, and `SalesCrmLeads` clears local drafts (create form, selection, bulk notice, open modals) when the id changes. The layout already re-reads the entitlement when the user id changes.
- **Authority**: components receive `lead.access` and an `actions: string[]` set from `useSalesCrmAccess`; no component imports `Role` for a decision. `canDeleteRecord`, `canEditRecord`, `canChangeLeadOwner` and `isContactFieldVisible` stop being imported by Leads (they stay in `SH/shared/constants/permissions.ts` for other screens until their own packages).
- **Flag removal**: delete `isSalesLeadsBackendEnabled` call sites in the 6 Leads files; remove `leadsBackendEnabled()` from `layout.tsx` and `crm-routes.ts` (`isRouteLive` becomes `route.migrated`), keep the exports as deprecated no-ops for one release if another package imports them (check with the architecture validator); update the 4 README mentions; no env file changes.
- **Mock removal**: the Leads files stop importing `MOCK_LEADS` and `MOCK_USERS`. The mock data file itself is **not** deleted: `dashboard-calculations`, `database` and `analytics` still import it and need removal approval (doc 11 §3).
- **Boundary rules**: Leads imports shared code only through `@apex/sales-crm-shared` and `@apex/sales-crm-shared/api`; new shared files are published through those entry points and nothing imports across component internals (`npm run architecture:check` is a gate).

## 7. API contract matrix (frontend client to backend, all existing)

| UI action | Method and route | Request | Response fields used | Errors the UI handles |
| --- | --- | --- | --- | --- |
| List | `GET /sales-crm/leads?page&pageSize=100&sortBy=lastActivityDate&sortDirection=desc[&overdueOnly=true]` | query | `{ items, total, page, pageSize }`; each lead has `access`, `owner`, `tags`, `nextFollowUpAt` | 400 bad query, 403 + code, network |
| Detail | `GET /sales-crm/leads/:id` | — | lead + `activities`, `followups` (`isOverdue`), `notes`, `phones` (only if contact visible), `access` | 404 (hidden or archived), 403, network |
| Identity check | `POST /sales-crm/leads/identity-check` | `{ phone }` | `{ duplicate }` | 403 |
| Create | `POST /sales-crm/leads` | create DTO (Apex field names) | lead view, `duplicateWarnings` `[{type:'EMAIL'\|'COMPANY_CONTACT', count}]` | 400 validation, 409 duplicate phone, 403 owner assignment |
| Update | `PATCH /sales-crm/leads/:id` | changed fields only | lead view | 403, 404, 409 duplicate phone |
| Archive | `DELETE /sales-crm/leads/:id` | — | `{ success }` | 403, 404 |
| Stage change | `POST /sales-crm/leads/:id/stage-change` | `{ stage, comment, stageDetails?, followupDueAt?, followupType?, followupAction?, followupNote?, completedFollowupId?, stageChangeRequestId }` | lead detail | 400 (missing due date), 403, 404, 409 `SALES_CRM_STAGE_CONFLICT` (reload), 501 `SALES_CRM_REQUIREMENT_CAPTURE_PENDING` (never sent: the UI blocks it first) |
| Activity add / edit / delete | `POST`, `PATCH`, `DELETE /sales-crm/leads/:id/activities[/:activityId]` | activity DTO | activity view | 400, 403 (edit/delete admin only), 404 |
| Call log | `POST /sales-crm/leads/:id/call-logs` + `X-Idempotency-Key` | call DTO (`followupDueAt` zoned) | activity view | 409 idempotency conflict, 400 |
| Note | `POST /sales-crm/leads/:id/notes` | `{ body }` | note view | 403, 404 |
| Columns | `GET` / `PUT /sales-crm/leads/columns` | `{ columns }` | `{ columns }` | falls back to defaults |
| Direct owner change | `PATCH /sales-crm/leads/:id/owner` | `{ ownerId, reason? }` | lead view | 400, 403, 409 (owner changed meanwhile) |
| Bulk | `PATCH /sales-crm/leads/bulk` | `{ leadIds, ownerId? \| leadStage? }` | `{ updated, skipped }` | 403 |
| Follow-up list (read only in WP-10) | from the detail response | — | `followups[]` | — |
| Company search | `GET /sales-crm/companies/search` | `{ search, limit }` | items | silent fallback to free text |

**Pagination and the legacy-array transition.** The backend still answers a bare array when neither `page` nor `pageSize` is present. WP-10: (1) `listAll` always sends `page`/`pageSize` and walks pages sequentially (same as the source, 100 per page, page 1 first so `total` is known), (2) a small normaliser accepts either shape during rollout so an older backend cannot break the screen, (3) the array branch in the backend is **not** removed here. Filtering, search, KPI cards and sorting stay client-side over the loaded set (source behaviour); because the server already redacts contact data, client search cannot match hidden emails or phones. Server-side filtering and a paged table are a later option (D10-2).

## 8. Permission and action matrix

| UI control | Shown / enabled when | Server rule it mirrors |
| --- | --- | --- |
| Leads page | entitlement action `leads.view` | route guard |
| Add lead / Add LinkedIn lead | `leads.create` | route guard |
| Edit fields, stage change | `lead.access.canEdit` and `leads.update` | owner or Admin; former owner read-only |
| Add activity / note / call | `leads.activity.create` and `lead.access.canEdit` | write path refuses grant-only access (403) |
| Edit or delete an activity | `leads.sensitive.edit` | Admin / Super Admin only |
| Direct owner change | `leads.reassign` and `lead.access.canEdit`; target list from D10-4 | Admin, in-scope Manager, or the owner |
| Archive lead | `leads.delete` | Admin / Super Admin only |
| Bulk assign / stage | `leads.bulk` | Manager, Admin, Super Admin |
| Contact fields | shown when the server sends them; `null` renders as "Hidden" | server redaction (owner, Admin, former owner, or `leads.contact.view`) |
| Request ownership transfer, approvals queue | **not mounted** (WP-11b) | `leads.reassign`, `leads.owner.approve` |
| Message / WhatsApp / email | **hidden** (WP-19) | — |
| Follow-up edit, complete, delete | **not mounted** (WP-11b) | `leads.sensitive.edit`, `followups.manage` |
| Requirement capture on Level 3(A)/4(A) | **disabled with note** (WP-12) | 501 gate |

### Who may own a lead (permission-driven, not role-driven)

A person is an eligible lead owner only if they are active, not a system account, and their Sales CRM
entitlement is ACTIVE with **both `leads.view` and `leads.update`**. The same service
(`LeadOwnerEligibilityService`) feeds the owner picker and re-validates the target on direct owner change,
bulk reassignment, create-for-another-owner and ownership-transfer requests and final approval.

Consequence: a Manager whose only CRM function is LEADERSHIP (which grants approvals and oversight but not
`leads.update`) is **not** an eligible lead owner, and no role alone makes anyone eligible. When such a
Manager genuinely needs to own leads, an Admin grants an appropriate CRM function (for example one that
includes `leads.update`) in the Sales CRM access settings. Picker, direct change and transfer then accept them.
Rule: the buttons are a convenience. The server decides, and every 403 shows the forbidden state rather than failing silently.

## 9. WP-11b mounting points and WP-12 placeholders that stay unimplemented

WP-11b (ownership and follow-up UI), left exactly as marked, with no code and no stubs that call the API:

| Location | What WP-11b adds later |
| --- | --- |
| `SalesCrmLeads.tsx`, below the list | `OwnershipPipeline` |
| `LeadInfoPanel.tsx`, next to the owner field | request-transfer dialog (the direct-change control from WP-10 stays) |
| `FollowupTab.tsx` | list actions: complete, reschedule, delete |
| `LeadTabs.tsx` | callbacks for the above |

WP-12 (requirements), gated in WP-10:

| Location | WP-10 behaviour |
| --- | --- |
| `ActivityModal.tsx`, stages `Level 3(A)` and `Level 4(A)` | requirement title, details, priority and owner inputs are disabled and a note says requirement capture is coming; the request body never carries `requirementTitle` (the server would answer 501) |
| `RequirementTab.tsx` | read-only list; "Add requirement" keeps today's existing route and wording |
| `LeadInfoPanel.tsx`, requirement summary | read-only |

## 10. Responsive layout requirements

Tested at 375, 768 and 1280 px. List: card list below 640 px, table with in-container horizontal scroll from 640 px, no page-level horizontal scroll; sticky selection bar; filters wrap to a single column below 768 px. Detail: info panel above tabs below 1024 px, side by side above. Create form and modals: full-screen below 640 px, focus returns to the trigger on close, Escape closes, touch targets at least 44 px. Overdue and masked states are never colour-only (text or icon too). The sidebar behaviour is the existing shell's and is not changed.

## 11. UI states

| State | Behaviour |
| --- | --- |
| Loading | `LoadingSkeleton` rows for the list (page 1 shows as soon as it arrives while later pages load, with a "Loading more…" line), skeleton for the detail |
| Empty | "No leads yet" with Add lead only if `leads.create`; "No leads match these filters" with Clear filters |
| Forbidden | `ForbiddenPanel` for 403 with `SALES_CRM_*` codes; the layout then re-reads the entitlement and returns the person to Home if workspace access ended |
| Not found | detail 404: "This lead doesn't exist or you can't see it" with Back to leads (never says which) |
| Error | `ErrorPanel` with the typed message (session expired, access denied, server failure, backend unavailable) and Retry; a failed page 2+ keeps the pages already loaded and offers Retry |
| Stale / conflict | 409 on stage change or owner change: notice "This lead changed while you were editing" and reload the detail; the form is not cleared |
| Pending feature | 501 never reaches the user because requirement fields are disabled; if it did, show the server message |
| Read-only (former owner) | banner, inputs disabled, write buttons hidden, activities and follow-ups readable |
| Redaction | contact cells and activity text show the server's masked value with a "Hidden" tooltip |
| Duplicate | phone popover (warning), post-save banner for `duplicateWarnings`, 409 error under the phone field |
| Account switch | all keys per user id; drafts and selection cleared; no previous person's rows visible at any moment |
| Mid-session revocation | next request returns `SALES_CRM_*`; the layout (existing) leaves the workspace; open modals unmount; no stale data is shown after the redirect |
| Save in progress | buttons disabled, spinner, double-submit prevented by the idempotency key |

## 12. Questions requiring your approval

| ID | Question | Recommendation |
| --- | --- | --- |
| D10-1 | Frontend test tooling. The Leads screens are DOM-heavy and the source has 8 component tests for them. Apex has no frontend runner. Adding `jest`, `jest-environment-jsdom`, `ts-jest` (or `next/jest`), `@testing-library/react`, `@testing-library/dom`, `@testing-library/jest-dom`, `@testing-library/user-event`, `@types/jest` is a dependency change. **Nothing is installed by this plan.** | A: approve now (the same set the source uses, versions in `Pre_Sales_CRM/frontend/package.json`) and port the 8 tests. B: no install; pure logic tests run in backend Jest (the pattern of `sales-crm-frontend-gating.spec.ts`), components are verified in the browser pane with screenshots. I recommend A, because D12-8 already approved this stack for WP-12 and WP-10 is the first DOM-heavy package; if you prefer to wait, B is acceptable and WP-10 still ships. |
| D10-2 | List strategy: keep the source behaviour (load all pages, filter and count client-side) or build server-side filtering and a paged table. | Keep the source behaviour for parity. Re-evaluate when a user's visible set passes about 2,000 leads (20 pages). Server filtering is a separate package. |
| D10-3 | KPI cards need whole-set counts. With D10-2 they are computed from the loaded set. | Accept for WP-10. A `GET /leads/stats` endpoint would be a backend change and is not in scope. |
| D10-4 | **Owner list for filters and direct reassignment.** No suitable endpoint exists (section 0). Options: (a) add a small backend route `GET /sales-crm/lead-owners` (active users with workspace access and an owner-capable function, id and name only) as a backend step before WP-10; (b) reuse `GET /users/directory`, which is department-scoped for non-admins; (c) show the owner picker to Admin, Super Admin and Manager only (as `usersApi.getAll()` effectively does today) and the owner filter from the loaded leads' owners. | (a) is correct and small, but it touches the backend, which this plan does not do: approve it as **WP-10a** (one controller method, one spec) before the UI. Without it, use (c) and say so on screen. |
| D10-5 | Call logging UI: port `CallActionModal` (log-only, `tel:` link) now, hide the message composer until WP-19. | Yes. |
| D10-6 | Location capture on stage change and activities (source `user-location-store`, TQ-21) is not approved. | Leave it out. |
| D10-7 | Company autocomplete: replace the `localStorage` `company-repository` with the WP-08 company endpoints now. | Yes, in this package (it is the Leads create form's own dependency). |
| D10-8 | Flag removal: also remove `leadsBackendEnabled()` from the shell and layout. This changes `isRouteLive` and the "pending migration" notice for the Leads route. | Yes. Keep the exports for one release only if another package imports them. |
| D10-9 | Browser audit (`logAction`) calls in the Leads screens: stop writing to the browser audit store (the server audits). | Yes. |
| D10-10 | Keep the legacy array branch in the backend for old clients. | Yes, no backend change. |

## 13. Test plan

Existing tooling: backend Jest ^30 and supertest ^7 only. Claims below are limited to what can run.

| Type | What | Where | Needs D10-1 A? |
| --- | --- | --- | --- |
| Logic (backend Jest, pure `.ts`) | `lead-adapter` (response mapping incl. `access`, redaction `null`, duplicate warnings, stage union), `lead-calculations` (search, filters, KPI, overdue, sort stability), `crm-errors` (every status/code), `normalisePage` (array vs envelope), `crm-routes` after flag removal (extend `sales-crm-frontend-gating.spec.ts`), IST due-date conversion | `backend/test/unit/sales-crm-wp10-*.spec.ts` | no |
| Source-level checks (existing pattern) | no `MOCK_`, `isSalesLeadsBackendEnabled`, `canEditRecord`, `canDeleteRecord`, `isContactFieldVisible` or `logAction` import left in `leads/frontend/**`; no `localStorage` key `salescrm_lead_columns`; no WP-11b/WP-12 file added | same spec | no |
| Component tests | port `LeadCreate`, `LeadDetail`, `LeadFilters`, `LeadInfoPanel`, `ActivityModal`, `FollowupTab`, `CallActionModal`, `page-sync` tests, rewritten to mock the Apex client | `frontend/**/__tests__` | **yes** |
| Boundary | `npm run architecture:check` | repo | no |
| Regression | frontend typecheck and build, backend `tsc`, backend suites unchanged | — | no |
| Browser verification | the matrix below, with screenshots | in-app browser against local backend + disposable DB | no |

### Browser verification matrix

Run against the local backend (disposable schema, seeded users: Admin, Manager, Employee owner, Employee non-owner, former owner, Intern, no-access user).

| # | Scenario | Widths |
| --- | --- | --- |
| B1 | Load with several pages (more than 100 seeded leads); counts and KPI equal the data; no mock rows | 375 / 768 / 1280 |
| B2 | Search, owner, stage, source, overdue, KPI card, sort; clear filters | all |
| B3 | Create lead; duplicate phone popover; 409 on save; duplicate email shows warning banner after save | all |
| B4 | Lead detail deep link; back button; unknown id shows not-found; hidden lead (other department) shows the same not-found | all |
| B5 | Stage change with follow-up; conflict (two tabs) shows the stale notice; Level 3(A) requirement fields disabled | 1280 |
| B6 | Activity, call log (retry sends one record), note; admin edits and deletes an activity; non-admin cannot | all |
| B7 | Contact redaction: owner, Admin, former owner see contacts; a colleague in scope sees "Hidden"; activity text with a phone number shows `******` | 1280 |
| B8 | Former owner: banner, read-only, no write buttons | 1280 |
| B9 | Direct owner change (Admin, Manager, owner); target list per D10-4 | 1280 |
| B10 | Archive (Admin); non-admin has no button; archived lead disappears from list and deep link | 1280 |
| B11 | Column preferences saved on the server, survive reload and a second browser | 1280 |
| B12 | Forbidden: Employee without `leads.view` (menu hides Leads; direct URL shows the layout notice); 403 panel on a forbidden action | 1280 |
| B13 | Error: stop the backend; error panel with Retry; restart and retry | 1280 |
| B14 | Account switch (sign out, sign in as another user): no previous rows, drafts or selection | 1280 |
| B15 | Mid-session revocation: admin removes access; next click returns to Apex Home with the notice | 1280 |
| B16 | Responsive: no horizontal page scroll, modals full-screen below 640 px, 44 px touch targets, keyboard path through create form and a modal | 375 / 768 / 1280 |
| B17 | Not present: no ownership queue, no owner-request dialog, no follow-up actions, no message composer, no location prompt | 1280 |

## 14. Exact intended file list

New: `FE/components/CallActionModal.tsx`; `SH/frontend/lib/crm-errors.ts`; `SH/frontend/components/{LoadingSkeleton,ErrorPanel,ForbiddenPanel}.tsx`; `backend/test/unit/sales-crm-wp10-{adapter,calculations,errors,paging,gating}.spec.ts`. With D10-1 A also: frontend jest config and setup, `FE/components/__tests__/*.test.tsx`.

Changed: `FE/screens/SalesCrmLeads.tsx`; `FE/components/{LeadList,LeadCreate,LeadDetail,LeadInfoPanel,LeadTabs,ActivityTab,ActivityModal,LeadFilters,LeadStats,FollowupTab,RequirementTab}.tsx`; `FE/api/{lead-adapter,lead-calculations}.ts`; `leads/shared/types/stage-forms.ts`; `SH/shared/types/index.ts` (stage union and lead access fields); `SH/frontend/api/sales-crm-leads-api.ts`; `SH/frontend/api/index.ts`, `SH/frontend/index.ts` (exports); `FE/lib/company/company-repository.ts` (D10-7); `FE/styles/leads.module.css` (state and responsive rules only); `SHELL/lib/crm-routes.ts`, `frontend/app/(workspaces)/sales-crm/layout.tsx` (flag removal); `backend/test/unit/sales-crm-frontend-gating.spec.ts` (extended); READMEs in `leads/docs`, `shared/docs`, `platforms/business` (flag text). With D10-4 (a): `BE/leads/…` one route and spec as the separate WP-10a.

Not touched: `backend/prisma/**`, any migration, WP-11b files (`OwnershipPipeline`, owner-request or follow-up dialogs), WP-12 requirement screens, WP-13 clients and trainers, `mock-data.ts` and the dashboard/database/analytics screens, the shell's Sidebar and Topbar, any dependency file (unless D10-1 A is approved).

## 15. Local commit boundary

1. Optional **WP-10a** `feat(sales-crm): lead owner list endpoint` (only if D10-4 (a) is approved): backend only.
2. **WP-10** `feat(sales-crm): leads ui on apex data`: everything in section 14. If D10-1 A is approved, the test-tooling setup goes in its own earlier commit `chore(frontend): add component test tooling` so the dependency change is reviewable alone.

No push, fetch, PR, merge or deploy. Docs 04, 06 and 10 get a short correction in the same commit (Leads screen live, flag removed, owner-list endpoint decision).

## 16. Risks and blockers

| # | Risk or blocker | Mitigation |
| --- | --- | --- |
| R1 | Owner list endpoint missing (D10-4) | decide before starting; fallback (c) is honest but limited |
| R2 | Large visible sets make the page walk slow | sequential 100-row pages, progressive render, D10-2 re-evaluation threshold |
| R3 | Apex `Lead` type is narrower than the response | extend types additively; adapter tests lock the shape |
| R4 | `LeadInfoPanel` and `ActivityModal` are the largest and most divergent files | take the source behaviour in small, separately verified steps (stage change first) |
| R5 | Removing the flag changes the shell's "pending migration" logic for other environments | gating spec extended; only Leads is affected |
| R6 | Mock data still used by other screens | do not delete `mock-data.ts` |
| R7 | Frontend tests cannot run without D10-1 | logic tests in backend Jest plus the browser matrix |
| R8 | Browser verification needs a seeded disposable backend and several users | seed script lives in the scratchpad, never against a shared database |
| R9 | WP-11b and WP-12 will edit the same files after WP-10 | mounting points listed in section 9 are left untouched so those packages add, not rewrite |
| B1 | **Blocker for full parity:** D10-4 and D10-1 answers | request approval |

## 17. Definition of done

1. `/sales-crm/leads` shows real Apex data only; no mock rows or mock users anywhere in the Leads files; the flag is gone from Leads, the shell and the layout.
2. Every control in section 8 shows and hides from `lead.access` and the entitlement; no Leads file imports a role-based authority helper.
3. List loads all pages with the envelope, counts and KPI cards are correct, filters, search and sort match the source, and an old array response still works.
4. Create (with identity check, idempotency and duplicate warnings), detail, stage change (with conflict handling), activities, call logs, notes, column preferences, contact redaction, archive, direct owner change and bulk actions all work as the source does within the permissions above.
5. Former-owner read-only state, loading, empty, forbidden, not-found, error, stale, account-switch and revocation states are verified in the browser at 375, 768 and 1280 px (B1–B17) with screenshots.
6. Requirement capture is visibly gated, and no WP-11b, WP-12, WP-13 or WP-19 UI exists.
7. Logic specs and source-level checks pass; backend suites unchanged; frontend typecheck and build, backend typecheck, architecture check and lint (no new errors; warning delta reported) pass.
8. No schema, migration, database or dependency change (unless D10-1 A or WP-10a was separately approved), nothing pushed.
9. Decisions D10-1 to D10-10 recorded. One local commit (plus the optional tooling and WP-10a commits), not pushed.
