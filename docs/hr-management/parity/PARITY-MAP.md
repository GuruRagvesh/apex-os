# Parity map: the 5 pages HR Management replaces

Status: **draft, read-only research. No code changed.** Repo `C:\src\apex-dashboards`, branch `feat/hr-people-tab` at 67b3df01.

Every **NO HOME** row is for you to decide. Nothing will be built or removed until you have.


## Owner decisions (recorded 5 Dec 2026)

- **All 5 pages are retired.** Sidebar: Analytics → HR Management (People · Attendance · Assets); Self-service → My attendance (unchanged), My assets.
- **No payroll for now:** no payroll workbook, no month close, no Accounts access in the new pages. `/attendance/payroll` stays untouched, with no link to it.
- **Retirement, behind the switch:**
  - The 5 sidebar items are removed.
  - Old URLs redirect to the matching tab or view; anything without a match goes to the Analytics home.
  - Deferred rows are hidden, not deleted. Code nothing calls is deleted only after sign-off on staging, and listed.
- **Conflicts:**
  1. Status-to-grant picker in Requests.
  2. Leave decided through the review queue.
  3. Monthly download = Console register export, plus the CSV package (.zip).
  4. Footnotes saying "stays in the Console" are dropped.
  5. "Other approvals" type in Requests.
  6. Imports button → `/attendance/import`; `/attendance/reviews` and notification links → Attendance → Requests.
  7. Assets is HR/admin only until the manager step is approved.
- **People:** managers and team leads see their own team only.
- **Questions:**
  - a) Imports: the Imports button.
  - b) My Team: retired; live work deferred to Team.
  - c) Rentals and Mobile & SIM: deferred.
  - d) Ticket analytics: unavailable until Work and Productivity.
  - e) Accounts: no.

Each row below now ends with its decision: **HOME**, **Deferred → <dashboard>**, **Retired**, **Out of scope** or **Open: not decided**.

## Overnight defaults for the 15 open rows (5 Dec 2026)

Rule applied (owner's written default): build it when an existing endpoint and the same permission allow it; otherwise "Deferred → <future dashboard>", with the old code kept hidden, not deleted.

| Page · row | Item | Decision | Why |
|---|---|---|---|
| Console 4 | Daily KPI "vs yesterday" delta | **Home exists: Daily register tiles** | The daily register endpoint already returns `vsYesterday` per tile and the tiles show it ("—" when the day before has no records). |
| Console 6 | "Needs attention" list | **Deferred → HR Attendance follow-up** | No single existing endpoint returns this list at company or team scope; it would need new aggregation. Tiles keep the counts. |
| Console 12 | Filter by the day a request is for | **Built** (`feat/hr-parity-defaults`) | Same requests endpoint and permission; rows now carry `forFrom`/`forTo`, and a "Request for" day picker keeps requests that cover the day. |
| Console 16 | Sort by request date | **Built** (`feat/hr-parity-defaults`) | Same data; "Oldest first / Newest first" in the requests header. Rows are not paged, so the sort is exact. |
| Console 19 | Creator confirms own recovery decision | **Deferred → Attendance imports/recovery follow-up** | Absent from the live Console too; manual recovery stays on `/attendance/import`. |
| Console 36 | Held corrections and apply | **Deferred → HR Attendance follow-up** | No UI exists today; the server behaviour is unchanged. |
| Console 37 | Unreported-absence decisions (3-day rule) | **Deferred → HR Attendance follow-up** | No UI exists today; the server rule keeps running. |
| Console 38 | Evaluate / finalize a day | **Deferred → HR Attendance follow-up** | No UI exists today; the scheduled evaluation is unchanged. |
| Inventory 19 | Import workbook | **Deferred → Assets import (later)** | Existing endpoints are admin-only with their own preview flow; the old screen stays in the code, hidden behind the retirement switch. |
| Inventory 23 | Edit an allocation with reason | **Deferred → Assets follow-up** | Possible with the existing endpoint, but not built tonight; old code kept. |
| Inventory 27 | Send again / cancel a waiting form | **Deferred → Assets forms builder** | Belongs to the forms builder, which needs the schema migration (not applied on staging tonight). **Correction (7 Dec 2026): still reachable with the switch on** from the asset ticket page `/tickets/:id` (asset-ticket-panel.tsx `OpenAssetForm`, `manage={data.canSendForms}`), which is not retired. Only the Inventory Forms-tab entry is lost. |
| Inventory 31 | Employee asks for one more asset | **Home: My assets → Request new** | Same ticket endpoint the employee already uses; no separate action needed. |
| Inventory 33 | Automatic form reminders | **No UI needed** | The server reminder job keeps running unchanged. |
| Inventory 34 | Who issues assets | **Issuer = the signed-in person** | The allocation flow already records who acted; no issuer list. |
| Inventory 37 | Partial approval and extra items on a ticket | **Home: the asset ticket page `/tickets/:id`** | **Correction (7 Dec 2026):** the UI is not on the Inventory page. It is on `/tickets/:id` (asset-ticket-panel.tsx: "Partially approve" and the extra-items decision), which is not retired, so it stays reachable with the switch on for admins and asset-ticket handlers. Only the Inventory Requests-list link to the ticket is lost. |


## How to read this

- **New home**: the HR Management tab and view. Tabs: People, Attendance, Assets. Attendance views: Analytics, Daily register, Requests, Monthly register. Assets and My assets are only placeholders today.
- **Same endpoint?**: does the new home call the endpoint the old page calls?
- **Same permission?**: compared with the new gate. The new gate has three parts:
  - The feature switches `analytics.hrManagement` and the tab's own switch, both off by default. When off, the endpoint returns 404.
  - Scope is **COMPANY** for Admin, Super Admin and the HR flag, and **TEAM** for Managers and Team Leads (their reporting line). Everyone else gets 403.
  - The "Testing" department is always excluded.
- **Test**: the existing test covering it, or "none".
- I have exact `file:line` and endpoint references for every row. Ask for any row and I'll add them.

## Before the tables: conflicts and findings that need you

1. **A defect in what #255 ships (not fixed, waiting for you).** On HR Attendance → Requests, approving an "incorrect attendance status" correction always fails. The server requires the status being granted (Present or Half Day; `correction-decision.service.ts:417-420`), and the Requests view has no picker for it. The old queue has the picker.
2. **Leave decisions use a different path.** The Console decides leave through the review queue (`PATCH /review-queue/LEAVE_REQUEST/:id/decision`), which re-routes the request to an eligible decider and respects the forward lock. HR Requests calls `PATCH /leave/:id/approve|reject` directly. So an HR person or manager who is not the routed approver gets 403, and the forward lock is bypassed. I chose this earlier because the review-queue leave path refused HR on an assigned request. **Which path do you want?**
3. **The "monthly report" is two different files.**
   - The Console's "Download Excel" is the console register export (`/attendance/console/register/export.xlsx`). Managers and team leads can download it for their team.
   - HR's Monthly register button downloads the payroll workbook (`/attendance/payroll/download`), which is HR/Admin only.
   - So managers lose their download, and the CSV package (.zip) has no home.
   - My code comment calling it "the console's helper" is wrong. I'll fix the comment with the next change.
4. **The design's own footnotes assumed the Console stays.** It says imports and the monthly report stay in the Console and that "transfer" uses the Console's actions. Retiring the Console breaks all three.
5. **Approval types with no other UI.** The review queue is the only place to decide:
   - department/role transfers
   - retention rules
   - legal holds
   - F&F adjustments
   - Sales CRM access requests
   - punch-evidence system alerts

   Retiring the Console leaves them undecidable.
6. **Orphan pages.**
   - `/attendance/import` (imports, manual recovery, data health) and `/attendance/payroll` (month close, send to Finance) have no sidebar link; they are reached through the Console.
   - The Console redirect `/attendance/reviews` is the target of live notification links (correction decisions, Sales CRM access).
7. **The Assets tab is wider than Inventory today.**
   - Today `/assets/*` is admin-only. HR edits only through `/asset-registry/*` and `/asset-forms/*`.
   - HR cannot see Requests at all today, even though HR decides asset tickets.
   - The new tab also admits managers and team leads (TEAM), who would get 403 from every inventory endpoint.
8. **Signatures are not stored anywhere today.** The current flow stores only an acknowledgement tick. The design keeps signatures in the browser (`localStorage` and memory). Your rule is "on the server", so it needs new fields: see the Assets schema list in section 5.
9. **People opens to managers.** Insights People was HR and admins only. HR People gives team leads and managers TEAM scope. Employees and interns lose Insights Attendance (their own view).
10. **`/analytics` must stay as a folder.** HR Management lives at `/analytics/hr`. Only `analytics/page.tsx` (ticket analytics) goes.
    - `/analytics` is in the "company-wide paths" list, so the top-bar department filter is ignored on HR pages today.
    - Removing that entry would change HR scope behaviour.
11. **Several existing checks will break or are already stale.**
    - Frontend scripts `verify-attendance-import.mjs` and `verify-attendance-register.mjs` read the Console files.
    - e2e `phase3-attendance-leave.spec.ts` targets `/attendance/admin` with outdated selectors.
    - e2e `wf10` clicks `/team`.
    - None of the 5 pages has frontend unit tests.

---

## 1. Attendance Console (`/attendance/admin`)

The page has three tabs: Analytics, Team Review Corrections and Team Attendance (which includes Import).
- These components are already dead code, imported nowhere: RegularizationQueue, HeldRegularizations, PunchReviewQueue and AttendanceExceptionQueue.
- Month close is on `/attendance/payroll`, not on the Console.

| # | Function | New home | Same endpoint? | Same permission? | Test |
|---|---|---|---|---|---|
| 1 | Sidebar entry (Team Lead and above; an EMPLOYEE with the HR flag doesn't see it) | Analytics → HR Management | – | No (switches; HR flag on any role counts) | hr-nav.test.ts |
| 2 | Analytics tab | Attendance → Analytics | No | Roughly (COMPANY/TEAM vs console scope) | none |
| 3 | Daily / Monthly / Yearly / Overall switch; date, month and FY selects | Date picker with presets; Department, Type and Search are new | No | Roughly | hr-attendance-compute.spec |
| 4 | Daily KPI tiles with "vs yesterday" delta | KPI cards; **the delta has NO HOME** | No | Roughly | attendance-views.test (empty state) — **Open: not decided (KPI delta)** |
| 5 | Daily roster: All / Present / Late / Leave / Absent / Needs action, search, paging | Daily register (tiles, prev/next) | No | Roughly | attendance-views.test |
| 6 | "Needs attention" list (no record, needs review, missing punch-out, outside geofence, corrections pending, setup incomplete) | **NO HOME** (tiles cover some counts) | – | – | none — **Open: not decided ("Needs attention" list)** |
| 7 | Day detail panel (official result, evidence: location, GPS, photo; sessions; HR-only flags) | **NO HOME** (rows can't be clicked) | – | – | attendance-console.spec — **HOME: click a person in Daily/Monthly register (reuse Console panel)** |
| 8 | Day panel: attendance history, prev/next person, "Review correction" | **NO HOME** | – | – | monthly-attendance-report.spec — **HOME: same day panel (history tab, prev/next)** |
| 9 | Monthly/Yearly analytics (department heatmap, stacked months, recurring issues) | Analytics charts | No | Roughly | hr-attendance-compute.spec |
| 10 | Review scope "My team / All pending" with counts | Requests "My team / All" | No | No (scope, not reviewer eligibility) | review-queue.date-and-scope.spec |
| 11 | Queue list | Requests table | No | No | review-queue.service.spec |
| 12 | Filter: the day the request is for (calendar, Today) | Partial: "Raised" filters on the date raised | No | – | review-queue.date-and-scope.spec — **Open: not decided (filter by the day a request is for)** |
| 13 | Filter: name | Global name search | No | – | none |
| 14 | Filter: type (correction, leave, transfer, retention, legal hold, F&F, Sales CRM, system) | Partial: All / Corrections / Leave only | No | – | system-alerts.presentation.spec |
| 15 | Filter: status, Reset | Status toggle, Reset | No | – | none |
| 16 | Sort by request date | **NO HOME** (fixed oldest first) | – | – | review-queue.date-and-scope.spec — **Open: not decided (sort by request date)** |
| 17 | Approve correction (with note) | Requests → Approve | **Yes** | Yes on the server | review-queue.service.spec, attendance-views.test |
| 18 | Approve a status correction with **Status to grant** | **NO HOME — fails today** (conflict 1) | Same path, missing field | – | status-correction-decision.spec — **HOME: "Status to grant" picker in Requests (#255)** |
| 19 | Creator confirms own recovery decision | **NO HOME** (also absent from the live Console) | – | – | manual-attendance-recovery.spec — **Open: not decided (creator confirm)** |
| 20 | Reject correction with reason | Requests → Reject (reason required) | **Yes** | Yes | attendance-views.test |
| 21 | Approve/reject leave | Requests → Approve/Reject | **No** (conflict 2) | **No** | leave-authority.spec — **HOME: via review-queue endpoint, as the Console** |
| 22 | **Transfer / forward to another reviewer** | **NO HOME** (deliberately left out) | – | – | review-queue.service.spec — **HOME: "Transfer to…" button, existing endpoint** |
| 23 | Department/role transfer approvals | **NO HOME** | – | – | phase4-rules.spec — **HOME: Requests type "Other approvals"** |
| 24 | Retention rule, legal hold, F&F approvals | **NO HOME** | – | – | phase1-remediation.spec — **HOME: Requests type "Other approvals"** |
| 25 | Sales CRM access approvals | **NO HOME** | – | – | none — **HOME: Requests type "Other approvals"** |
| 26 | System requests: punch-evidence alerts (mark reviewed, dismiss) | **NO HOME** | – | – | review-queue.system-alerts.spec — **HOME: Requests type "Other approvals"** |
| 27 | Monthly register (prev/next, working days, provisional banners) | Monthly register view | No | No | monthly-attendance-report.spec |
| 28 | Register row → employee days drawer (hours, **punch locations**) | **NO HOME** (day grid shows statuses only) | – | – | monthly-attendance-report.spec — **HOME: click a person in Monthly register (reuse Console drawer)** |
| 29 | Download Excel (console register export; managers and TLs too) | Monthly → "Download monthly report", but a **different file** (payroll workbook, HR only) | **No** (conflict 3) | **No** | monthly-attendance-report.spec — **HOME: Monthly "Download monthly report" = Console register export, same access** |
| 30 | Download CSV package (.zip) | **NO HOME** | – | – | monthly-attendance-report.spec — **HOME: second option "CSV package (.zip)"** |
| 31 | Daily register Excel | New in HR (no Console equivalent) | n/a | COMPANY only | attendance-views.test |
| 32 | Import / Update Data launcher (`?import=` deep link) | **NO HOME** | – | – | verify-attendance-import.mjs — **HOME: "Imports" button (Daily register header, HR/admin) → /attendance/import** |
| 33 | Manual recovery (find person, form, confirm) | **NO HOME** | – | – | manual-attendance-recovery.spec — **HOME: via /attendance/import** |
| 34 | Bulk import: template, upload/validate, preview, error workbook, re-preview, resume, approve, apply, history | **NO HOME** | – | – | attendance-import*.spec — **HOME: via /attendance/import** |
| 35 | Data health panel; historical recovery (disabled) | **NO HOME** (the design's "Data Health" is a different Insights dashboard) | – | – | attendance-data-manager.spec — **Deferred → Data Health** |
| 36 | Held corrections and apply | **NO HOME** (no UI today either) | – | – | status-correction-decision.spec — **Open: not decided (no UI today either)** |
| 37 | Unreported-absence decisions (3-day rule) | **NO HOME** (no UI today either) | – | – | phase3-leave-and-absence-rules.spec — **Open: not decided (no UI today either)** |
| 38 | Evaluate / finalize a day | **NO HOME** (no UI today either) | – | – | attendance-console.spec — **Open: not decided (no UI today either)** |
| 39 | Month close: preview, finalize, send to Finance, recipients (`/attendance/payroll`) | **NO HOME** (only the download is reused) | – | – | payroll-month-close.spec — **Out of scope: no payroll for now; /attendance/payroll untouched, no link** |
| 40 | `/attendance/reviews` redirect, notification deep links, breadcrumbs to `/attendance/admin` | **NO HOME** (links would break) | – | – | notification-bell.test — **HOME: redirect /attendance/reviews and notification links → Attendance → Requests** |

---

## 2. Inventory Management (`/assets`, plus the hidden `/asset-forms`)

New home: the HR Assets tab (not built) and My assets (not built). Permission today:
- **ADM**: `/assets/*`, admin only.
- **REG**: `/asset-registry/*`, HR flag or admin.
- **FORM**: `/asset-forms/*`, HR or admin manages; the recipient fills in.
- **DECIDE**: asset tickets, admin or an HR ticket handler.

| # | Function | New home in the design | Reuse endpoint? | Same permission? | Test |
|---|---|---|---|---|---|
| 1 | Page and menu (admin or HR flag) | Assets tab, plus My assets for everyone | n/a | **No** (TEAM scope added) | hr-nav.test |
| 2 | HR sees only Registry, Allocations and Forms | **NO HOME** (one view set for all) | n/a | No | none — **Decided: HR/admin full access through HR scope** |
| 3 | Registry list (14 columns) | Asset register: By asset / By person | Partly (new fields needed) | Admin/HR yes; TEAM no | assets.service.spec |
| 4 | Registry search | Header search | Yes | as #3 | none |
| 5 | Filter: employee name | Search / By person (no dedicated filter) | Yes | | none |
| 6 | Filter: ownership | "Owned or rented" | Yes | | none |
| 7 | Filter: asset type | Type plus a new Category | Partly (no category field) | | none |
| 8 | Filter: raw status | Derived Working / Spare / In repair / Damaged / Missing / With leavers | **No** (Damaged, Missing need fields) | | none |
| 9 | Clear filters | Reset | n/a | | none |
| 10 | "Check with HR" (unclear) badge | Partial: "Needs attention" has no unclear reason | Yes | | none |
| 11 | Edit an asset (all fields) | **NO HOME** | Yes | | assets.service.spec — **HOME: Edit button per register row (Add form, pre-filled)** |
| 12 | Manual status change (available, in repair, returned to vendor, scrapped) | Partial: Retire with reason | Partly (no reason field) | | assets.service.spec |
| 13 | **Assign** (manual allocation) | Issue form, plus "Give to" in Add asset (both print only; no allocation saved) | Yes, for a "handed over" step | **No** (admin-only today) | assets.service.spec |
| 14 | Record a repair | Repair form; My assets "Report problem" | Partly | No | none |
| 15 | Register an asset (one; auto ID) | Add asset | Yes for one (no bulk, specs or give-to) | HR/admin yes | assets.service.spec, asset-codes.spec |
| 16 | New type with ID prefix | "+ New type" (adds category, spec flag) | Partly | yes | asset-codes.spec |
| 17 | Asset summary (free / in use / in repair per type) | Analytics KPIs and charts | Partly | TEAM no | asset-stock.spec |
| 18 | Export current tab (.xlsx, every section) | Register **CSV** only | Partly | **No** (admin-only today) | asset-export.spec |
| 19 | Import workbook (analyse, preview, import), template, empty-state import | **NO HOME** | n/a | n/a | asset-workbook-*.spec — **Open: not decided (import workbook)** |
| 20 | Allocations list (held now plus 3 months of returns) | By person plus Recent movements (4 months) | Partly | TEAM no | assets.service.spec |
| 21 | History toggle and "Why in history" | **NO HOME** (only "One item's story") | n/a | n/a | asset-history.spec — **HOME: One item's story** |
| 22 | **Return** (manual close, optional repair) | Return form (prints); employee Return request | Yes, for a "received" step | **No** (admin-only) | assets.service.spec |
| 23 | Edit an allocation with reason | **NO HOME** | n/a | n/a | asset-records.service.spec — **Open: not decided (edit an allocation)** |
| 24 | **Resolve an unclear record** (still held, returned, reassign, vendor, scrapped; note required) | **NO HOME** | n/a | n/a | asset-records.service.spec — **HOME: "Resolve" on flagged register rows, existing endpoint** |
| 25 | Asset forms list | Requests & movements → Asset forms (different statuses) | Partly | HR/admin yes | none |
| 26 | Send asset form (assign/handover, emailed, employee fills in online) | "+ New asset forms" builder (print or save; no email, no online fill-in) | **No** (different model) | yes | asset-forms.service.spec — **HOME: forms builder + My assets** |
| 27 | Send again / cancel a waiting form | **Still on `/tickets/:id`** (asset ticket panel, not retired); lost only from the Inventory Forms tab | Yes | yes (HR flag or admin) | asset-forms.service.spec (cancel) — **HOME: forms builder + My assets (to confirm: resend/cancel)** |
| 28 | Employee fills in and submits a form online | **NO HOME** (design uses paper and a signature) | n/a | n/a | asset-forms.service.spec — **HOME: My assets (online form)** |
| 29 | HR review of a submitted form (assign/reject items; link or register unknown items) | **NO HOME** | n/a | n/a | asset-forms.service.spec — **HOME: forms builder (review)** |
| 30 | HR check-in of a handover (condition, send for repair) | Partial: "Handed over" plus the paper "Received by HR" box | Partly | yes | asset-forms.service.spec |
| 31 | Employee "ask for one more asset" from a form | **NO HOME** | n/a | n/a | none — **Open: not decided (ask for one more asset)** |
| 32 | My asset forms (hidden list) | **NO HOME** (My assets has no forms HR sent) | n/a | n/a | none — **HOME: My assets** |
| 33 | Automatic form reminders | **NO HOME** | n/a | n/a | asset-form-reminders.spec — **Open: not decided (reminders)** |
| 34 | Who issues assets (issuer list) | **NO HOME** (hard-coded in the design) | n/a | n/a | none — **Open: not decided (who issues assets)** |
| 35 | Requests list with waiting badge | Open requests (red after 3 days) | Partly (stage fields) | **No** (HR excluded today) | assets.service.spec |
| 36 | Approve/reject requests (old rows; tickets via decide) | Approve / Reject in-row | Yes (two endpoints) | No | asset-tickets.service.spec |
| 37 | Partial approval and extra items on a ticket | **`/tickets/:id`** (asset ticket panel, not retired; it never lived on the Inventory page) | Yes | yes (admin or asset-ticket handler) | asset-tickets.service.spec |
| 38 | Rentals list per item and month | Analytics only; **the list has NO HOME** | No | n/a | none — **Deferred → later Assets addition (rentals)** |
| 39 | Mark rent paid; edit a rental | **NO HOME** | n/a | n/a | assets.service.spec — **Deferred → later Assets addition (rentals)** |
| 40 | Mobile & SIM list (plan, amount, due) | **NO HOME** (just asset types) | n/a | n/a | none — **Deferred → later Assets addition (Mobile & SIM)** |
| 41 | Recharge; deactivate/reactivate; edit | **NO HOME** | n/a | n/a | assets.service.spec (partly) — **Deferred → later Assets addition (Mobile & SIM)** |
| 42 | Repairs list | Analytics only (cost, incidents, days out) | No | n/a | none |
| 43 | Complete a repair (back to available); edit a repair | **NO HOME** | n/a | n/a | assets.service.spec (partly) — **HOME: "Back from repair" action** |
| 44 | Activity (imports plus audit trail; used by the Activity Log) | Partial: "Handled by admin" chart | Partly | n/a | assets.service.spec |
| 45 | Any user: raise a ticket, see own allocations and requests | My assets | Yes | Yes (self) | asset-tickets.service.spec |

**The "unclear record" rule.** A record is unclear when it is open (`returned = false`) and `workflowStatus = CHECK_WITH_HR`. Only the workbook import sets this, in these cases:
1. More than one person is Active on the asset.
2. One person is Active with no open row while others hold it.
3. The Active person's last row says they returned it.
4. Someone holds it but nobody is Active, and it was not returned to the vendor.
5. The holder left but still holds it, or got it before joining.

Only "Resolve" clears it. Cases 1–4 are tested; case 5 isn't.

Other code that depends on `/assets`:
- the ticket asset panel and issue picker (they import dialogs from the assets folder);
- the `/asset-forms` pages;
- the user profile (allocations, history);
- the Activity Log (`?section=activity`);
- email and notification links to `/assets` and `/asset-forms/:id`.

---

## 3. My Team (`/team`)

| # | Function | New home | Same endpoint? | Same permission? | Test |
|---|---|---|---|---|---|
| 1 | Sidebar "My Team" (Team Lead and above) | **NO HOME** | n/a | No | e2e wf10 — **Retired** |
| 2 | Super Admin company directory by department (capped at 100) | People list "Everyone" | No | No | none |
| 3 | Directory search (name, email, dept) | People search (name only) | No | No | people-list.test |
| 4 | Department filter | People Department filter | No | No | none |
| 5 | "N total" | People KPI Headcount | No | No | none |
| 6 | Member role, email, open tickets, availability, workload | **NO HOME** | n/a | n/a | none — **Deferred → Team (workload, availability)** |
| 7 | Manager's team list (managed departments) | People list, TEAM scope | No | No (HR uses reporting line, not departments) | none |
| 8 | Team Lead/Employee cards for own department | People list (names only); availability, tickets and workload **NO HOME** | No | No | none — **Deferred → Team (availability, tickets, workload)** |
| 9 | Employee directory of other departments (Team Leads) | **NO HOME** for Team Leads; People for HR/admin | No | No | none — **Retired** |
| 10 | "Add" (ask for someone to join the team; notification only) | **NO HOME** | n/a | n/a | none — **Deferred → Team (Add)** |
| 11 | Pending requests table (browser only, nothing to approve) | **NO HOME** | n/a | n/a | none — **Deferred → Team (Add)** |
| 12 | Team / Live Status switch, deep links | Attendance view switch | n/a | No | e2e wf10 |
| 13 | Live status: working / on break / idle / ended, break details | Partial: Daily register for today (status, in/out, still in). **Live state and breaks have NO HOME** | No | Close (same hierarchy helper) | workday.team-scope.spec — **Deferred → Team (live work state)** |
| 14 | Stale-session banner; auto-closed badge | **NO HOME** | n/a | n/a | none — **Deferred → Team (live work state)** |
| 15 | Late and on-leave badges | Daily register statuses | No | ~ | none |
| 16 | `/team` links (command palette, quick actions, team request notification) | **NO HOME** (would 404 unless redirected) | n/a | n/a | none — **HOME: redirect /team → HR Management** |

What managers also use, but not on this page (not retired): leave approvals on `/leave`, ticket approvals on `/tickets`, and the Home calendar team picker (`/workday/team`, which stays).

---

## 4. Insights (`/insights`) and Analytics (tickets, `/analytics`)

**Insights** has 10 dashboards with no exports, buttons or drill-downs, and no frontend tests. Its sidebar item shows to employees and interns too, through Attendance (self).

| Dashboard | Who can read | New home | NO HOME parts | Test |
|---|---|---|---|---|
| 01 Attendance | self, team, company | Attendance tab (Analytics, Daily, Requests) | Late arrivals trend; hours vs late by department; pending approvals by department; day-level trend; the **self view** (employees get 403 in HR) | insights-attendance-*.spec |
| 02 Leave | team, company | Attendance tab | Off next week; leave days by type; approval-time trend; pending by approval stage | insights-leave*.spec |
| 03 Workday (**Deferred → Work and Productivity**) | team, company | none (Work & Productivity not built) | Everything except a partial "average hours present" | insights-workday*.spec |
| 04 Work and Output (**Deferred → Work and Productivity**) | team, company | none | **All** | insights-tickets-dashboard.spec |
| 05 Accounts and Projects (**Deferred → Accounts/Projects dashboard**) | team, company | none | **All** | insights-projects*.spec |
| 06 People | **company only** | People tab (wider: TEAM gets it too) | People on 3+ accounts; headcount trend; accounts vs hours | insights-people*.spec |
| 07 Assets (**Deferred → Assets tab analytics**) | company | Assets tab (not built) | **All** until Assets is built | insights-assets-dashboard.spec |
| 08 Sales (**Deferred → Sales dashboard**) | admin | none (`/sales-crm` is separate) | **All** | insights-sales-dashboard.spec |
| 09 Business Overview (**Deferred → Business dashboard**) | admin | none | **All** | insights-company-dashboard.spec |
| 10 Data Health (**Deferred → Data Health**) | company | none | **All** | insights-data-health*.spec |

I can add row-level mappings (each KPI and chart → HR card) on request.

**Analytics (tickets).** Seven tabs: Overview (cards, trend, category, workload, ageing table, Export CSV), Command Center, Productivity (per-employee drill-down), Review, Team, SLA, Rework.
- **Deferred → Work and Productivity.** All NO HOME until Work and Productivity and the Team dashboard exist.
- Only "Pending approvals" partly maps to HR "Decisions waiting".
- The ticket CSV export also exists on `/tickets`.

**Home page.** No rendered Home widget calls `/insights/*` or `/analytics/*`. Nothing on Home breaks. `/home/team-insights` is a Home endpoint, not Insights. Three orphan Home widgets link to `/team` and `/analytics`, but nothing renders them.

**Backend after the switch-over.** No frontend caller would remain for:
- the 10 Insights dashboard endpoints and `/insights/access`;
- the 7 `/analytics/*` endpoints;
- `/dashboard/ticket-trend` and `/dashboard/tickets-by-category`;
- `/users/my-team`;
- `/team/request`.

The Insights module can't be deleted whole, because HR Management imports its helpers (periods, attendance-day rules, definitions, probation).

---

## 5. Assets: fields and tables the design needs (input for the one schema proposal)

Nothing here is proposed yet. This is the list the proposal will cover. Until you approve it, the actions that need these fields stay disabled.

- **Type:**
  - category
  - "has CPU/RAM/storage" flag
- **Asset:**
  - brand and model separately (today one field)
  - structured specs
  - serial number (today `modelNumber` is used as the serial)
  - warranty end
  - rent start and renewal
  - condition
  - missing-since / last-seen
  - company entity
  - retired at / by / reason, plus SOLD and LOST statuses
- **Allocation:**
  - a real link to the user (today the employee ID is plain text; the department filter and the leavers view need it)
  - created-by / closed-by
- **Repair:** problem category.
- **Requests:**
  - new kinds: repair/damage, give to a colleague, lost or stolen
  - manager decision fields
  - ready at
  - handed over at / by
  - cancelled at / by
  - transfer-to person
  - lost last-seen date and place
  - photo (attachments today need a ticket)
- **Signatures and forms (server-side):**
  - employee signature file
  - signature method and signed-at
  - signed form upload
  - admin's saved signature
  - form purposes Transfer, Request new and Repair
  - batch forms
  - printed / signed-copy statuses
- **Possibly** a table mapping role to required laptop tier ("Right laptop for the job").
- **New endpoints** that need no new fields: bulk create, per-asset history, "next 30 days" (joiners needing kit, returns due), unassigned 90+ days.

---

## Questions for you

a) **Imports.** Where should attendance imports live after the Console goes? Options:
   - keep `/attendance/import` as its own page, with a link from HR Attendance;
   - add an Imports view inside HR Attendance;
   - leave it reachable only by URL.

   The same question covers manual recovery and data health, which sit inside imports today.

b) **My Team for managers.** Which My Team functions do managers still need before the Team dashboard exists? Candidates:
   - live work state (working / on break / idle) and breaks;
   - the stale-session warning;
   - availability and open-ticket workload;
   - the Team Lead's directory of other departments;
   - "Add" team request.

c) **Rentals, payments, Mobile & SIM.** Keep or drop the rentals list with "mark paid", and the Mobile & SIM screens (recharge, deactivate)? The design shows rent only in charts and treats Mobile/SIM as asset types.

d) **Ticket analytics.** Is it OK to lose ticket analytics (all 7 tabs) and Insights Work/Projects/Sales/Business/Data Health until Work and Productivity is built?

e) **Accounts and the Monthly register.** Should Accounts get the Monthly register? Today:
   - managers and team leads can download the console register for their team;
   - the payroll workbook is HR/Admin only;
   - the Monthly register view is COMPANY/TEAM scope.

   Should Accounts (which role or flag?) see the view, download the payroll workbook, or both?

Plus the conflicts above that need a decision:
- **Conflict 1:** add a "Status to grant" picker to Requests (fix in #255)?
- **Conflict 2:** which leave decision path?
- **Conflict 3:** which monthly file, and for whom?
- **Conflict 5:** where do transfer, retention, legal hold, F&F, Sales CRM and punch-evidence approvals go?
- **Conflict 6:** what happens to `/attendance/payroll` (month close) and `/attendance/reviews` links?
- **Conflict 7:** should managers and team leads see the Assets tab at all, and with what actions?
