# Assets: build plan for the parts that need no new fields

Branch `feat/hr-assets-tab`, stacked on #255 (`feat/hr-people-tab`). Nothing is committed or pushed until you ask.

## Access
- Assets tab: COMPANY scope only (admin, super admin, HR flag). Managers and team leads get 403 and no Assets tab, until the manager step is approved (your decision 7). The tab stays behind `analytics.hrManagement` + `analytics.hrManagement.assets`, OFF by default.
- My assets: every signed-in user, own data only, behind `selfService.myAssets`, OFF by default.
- Actions use the existing Inventory endpoints and their own guards. `/assets/*` (Issue, Return, Repair, Back from repair, + New type, old-style request decisions) is admin-only today, so for HR users who aren't admins these buttons are disabled with "Admins only until you approve HR access (proposal question 7)".

## Backend (reads only, `/api/hr-analytics/assets*`, assertTab + COMPANY)
1. `GET /hr-analytics/assets`: cards and analytics, filters (dates, department, type, search) applied on the server.
2. `GET /hr-analytics/assets/register?view=asset|person&attention=1`: the register rows.
3. `GET /hr-analytics/assets/register/export.csv`: the register as CSV (formula-safe, no-store).
4. `GET /hr-analytics/assets/requests`: open requests, asset forms, recent movements (4 months).
5. `GET /hr-analytics/assets/items/:id/story`: one item's story (allocations, repairs, audit events).

The rules sit in a pure `hr-assets.compute.ts` with a hand-counted unit spec; a PostgreSQL integration spec checks the numbers against SQL counts, scope, 404/403, and that nothing is written.

## Figures, and how each is counted today
- **Total assets:** every asset except Returned to vendor / Scrapped.
- **In use:** open allocation held by a current employee. **Spare:** Available with no open allocation. **With leavers:** open allocation whose holder has left.
- **Needs attention:** In repair + With leavers + unclear records (Check with HR). Damaged and Missing show "—" (they need the condition and missing fields).
- **Health rate:** (total − needs attention) ÷ total, labelled "without damaged/missing until the schema change".
- **Unassigned 90+ days:** spare items whose last return (or registration, if never given) is more than 90 days ago.
- **Monthly rent:** rent rows for this month; bars for the last 6 months. **Repair cost:** final cost, or the estimate when there is no final cost, of repairs reported in the dates.
- **Analytics built:** Next 30 days (joiners with no item, leavers holding items), by type, condition by type (without Damaged/Missing), by department, top holders, available stock, needing attention, repairs by month, age by type, repairs per 10 by age, common configurations (from the text spec), came in / left by year, why items left (status), given out / returned by month, value by type, rent by month, rented vs owned, by vendor, handled by admin, data completeness.
- **Shown as "Needs the approved schema change":** health and repair rate by company, repairs by problem, right laptop for the job, Damaged / Missing columns.

## Frontend
- `components/hr-management/assets/`: tab (header filters, 8 KPI cards, 4 view tiles), analytics, register (By asset / By person, Needs attention, CSV, Edit, Resolve, Issue, Return, Repair, Back from repair), requests and movements (approve/reject asset tickets, forms list, movements), add asset (one, auto ID; + New type), one item's story. Reuses the People/Attendance styles.
- `app/(dashboard)/my-assets`: What I have, My requests, raise a request (existing ticket options), my asset forms (fill in online with today's tick box). Download / upload signed copy and Cancel stay disabled.

## Not in this pass
Pixel audit against `hr-assets.html` (after you've seen it working), forms builder (print on letterhead), many-at-once add (needs the bulk endpoint, question 6).
