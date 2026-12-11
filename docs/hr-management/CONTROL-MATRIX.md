# HR Management control matrix

Every control on HR Management (People, Attendance: 4 views, Assets: analytics, register, requests), My assets (both tabs, every raise step), the employee asset forms list, Tickets, My Team, the sidebar and the retired-page redirects, for every role: super admin, admin, HR (employee with the HR flag), manager, team lead, employee and intern.

**Owner rule (8 Dec 2026):** every control either works or is disabled with a visible reason the owner has approved.

## How it was made
- **Data:** a local full stack (backend, frontend and a throwaway Postgres with every migration applied), filled by the synthetic seed `backend/scripts/local/seed-hr-world.ts`. The seed has 46 users, 140 assets across 9 types, rent, repairs, every asset status, leavers, warranties, joiners, returns due, forms and requests at every stage, and 3+ months of attendance. All names and addresses are made up (`@integration.invalid`).
- **Two passes (run 3):** one with every HR switch on, and one with the HR switches off (People, Attendance, Assets, My assets). Before the off pass, the switches were read back from the local database: every HR switch read `false`; Work and Productivity and Tickets stay on.
- **Audit:** `e2e/audit/hr-audit.mjs` (Playwright) logs in as each role and opens every page. For each page it checks console errors, failed API calls, load time (< 3 s), sideways scroll at 1680/1280/1024/820/390 and keyboard reach. It then clicks every enabled control that does not change data, and records each disabled control with the reason it shows. Controls that change data (approve, reject, submit, delete, handed over…) are listed but not clicked; unit and integration tests cover them.
- **Rows:** `e2e/audit/build-matrix.mjs` turns the raw run into the rows below.
- **Numbers:** `e2e/audit/hr-parity.mjs` compares the Assets and People KPIs with SQL on the same seed: 12/12 match.
- **Expected column:** cites `00-design-inventory.md`, the owner's HTML designs and the owner's 8 Dec list.

## Totals

| Status | Before (57d12c6a) | After (d275b726) | Run 2 final (bab54128) | **Run 3, switches on (dd9c8dac)** | **Run 3, switches off (dd9c8dac)** |
|---|---:|---:|---:|---:|---:|
| WORKS | 3233 | 3142 | 2969 | 3387 | 1647 |
| BROKEN | 165 | 3 | 0 | **0** | **0** |
| DISABLED-WITH-REASON | 17 | 70 | 82 | 67 | 3 |
| DATA-GAP | 0 | 0 | 0 | 0 | 0 |
| MISSING | 0 | 0 | 0 | 0 | 0 |
| DECISION | 0 | 0 | 0 | 0 | 0 |
| CHECK | 16 | 0 | 0 | **0** | **0** |
| Rows | 3431 | 3215 | 3051 | 3454 | 1650 |
| Pages (role × page) | | | | 98 | 98 |

- **Run 3** covers 14 pages × 7 roles in each pass, including Tickets and My Team. No page has a console error. The slowest page is 2.4 s (the home dashboard); every HR page loads in under 1.7 s. The only failed calls are `net::ERR_ABORTED`: a request cancelled when the audit moves on, which the matrix ignores.
- **Switches off:** HR pages are retired with a redirect, so most rows are page health and sidebar rows. My Team is the real page and WORKS for every role that has it.
- **Re-runs in run 3 (audit faults, not product faults):** the first switches-on pass had 125 BROKEN and 1 CHECK, the switches-off pass 105 BROKEN. (1) Employee and intern: an earlier audit run had clicked "Call" in the work-status widget, so the synthetic employee and intern were on a call and the product's break overlay covered every page. The audit now ends a leftover break ("Resume work", clicked twice as the product asks) before probing. (2) Super admin, Assets requests: the local backend was still starting, so calls were refused. Those rows were re-run on the same commit and all WORK.
- Retired pages that land on the home dashboard (for example `/team` for an employee with switches on) are checked for page health only, like the dashboard itself.

## Disabled with a reason, grouped (run 3, switches on: 67)

| Group | Reason shown | Rows |
|---|---|---:|
| Nothing to reset | "Nothing to reset: no filter is set" | 9 |
| Request not at a stage with a form | "Approve the request first" · "Cancelled: no form" · "Not approved: no form" | 9 |
| No form for this request type (by design) | "No asset form for Repair or damage / Lost or stolen / Give to a colleague…" | 9 |
| Nothing later to go to | "This is today: there are no later days yet" · "This is this month: there are no later months yet" | 10 |
| Waiting for the manager (on-behalf rule) | Form "Waiting for ‹manager› (manager) first"; HR Approve/Reject "Waiting for ‹manager›" | 10 |
| The form is not filled in yet | "Pick what you need first" | 7 |
| Import sheet is admin-only (10 Dec change) | HR-flag employee: "Admin or Super Admin only" on the Attendance and Assets Import sheet buttons | 7 |
| Day not processed yet | "This day has not been processed yet, so there is nothing to download" | 3 |
| No real reason (later list, outside this scope) | Dashboard "Edit latest announcement" repeats its own label | 3 |

Switches off (3): the dashboard "Edit latest announcement" rows above.

The probation and contract-end group from run 2 (22 rows) is gone: #328 stores those dates, and People shows "Not recorded" when they are empty.

## BROKEN after the fixes (0)

None, in either pass.

## Fixed during this work
| PR | Fixes |
|---|---|
| #306 | Requests: approve/reject on the manager's behalf with a reason (HR cannot skip the manager step), Form opens or creates the form, "+ New asset forms" opens the builder |
| #307 | #287 regressions: `/asset-forms` shows the employee's own forms; Leave back in the menu |
| #308 | Sidebar groups by role and switches |
| #309 | All 8 Assets header filters work, combine and live in the address bar |
| #310 | KPI cards: held by, monthly rent, spare worth, "not working", repair cost |
| #311 | Next 30 days chart; Joiner and Return forms open with people filled in |
| #312 | Every disabled control says why |
| #313 | Health by company, repair rate, repairs by problem, configuration explorer, "have no laptop or PC", "items per holder" |
| #314 | Health cards with more than 4 types use a dropdown, so no type button hides under the chart |
| #322 | Attendance Download Excel and Assets Reset say why they are off |
| #328 | Probation and contract end dates stored (additive migration); People shows "Not recorded" when empty |
| #341 | My Team team dropdown; `/team` redirects by role when switches are on |
| #346 | Tickets KPI cards: chart beside the number, no overflow at 390 |
| #347 | Assets layout gaps at every width (pixel run) |
| #348 | Team reads daily attendance through a public read-only method; HR Attendance unchanged |
| #349 | Attendance requests header wraps on narrow screens |
| #350 | Assets register shows job title; forms and movements show department |

## Notes
- The seed writes two synthetic placeholder files (a 1×1 PNG and an empty PDF) to the backend's local private store, so signature images and signed copies open locally.
- The audit types into text boxes and note fields and checks that the text stays: a note box works even when nothing else on the page moves. It also retries a sign-in once.
- On the home dashboard (outside this scope), "Edit latest announcement" is disabled with its own label as the tooltip rather than a reason.
- Run the final audit with the local backend in plain start mode (no watch), or edit nothing in that checkout during a pass: a watch restart refuses calls mid-pass.

## All rows, run 3, switches on
| id | page | role | control | expected (spec) | actual | status |
|---|---|---|---|---|---|---|
| C0001 | people | admin | (page) load | 00-design-inventory §People; < 3 s | 1313 ms → /analytics/hr/people | WORKS |
| C0002 | people | admin | (page) console errors | none | none | WORKS |
| C0003 | people | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0004 | people | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0005 | people | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0006 | people | admin | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C0007 | people | admin | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C0008 | people | admin | button[button] "Department filter" | 00-design-inventory §People | updates the page | WORKS |
| C0009 | people | admin | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C0010 | people | admin | button "Notifications" | 00-design-inventory §People | updates the page | WORKS |
| C0011 | people | admin | a "People" | 00-design-inventory §People | updates the page | WORKS |
| C0012 | people | admin | a "Attendance" | 00-design-inventory §People | goes to /analytics/hr/attendance | WORKS |
| C0013 | people | admin | a "Assets" | 00-design-inventory §People | goes to /analytics/hr/assets | WORKS |
| C0014 | people | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §People | opens a dialog | WORKS |
| C0015 | people | admin | button[button] "Department" | 00-design-inventory §People | updates the page | WORKS |
| C0016 | people | admin | button[button] "Employment type" | 00-design-inventory §People | updates the page | WORKS |
| C0017 | people | admin | input "Search employee by name" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C0018 | people | admin | button[button] "Reset" | 00-design-inventory §People | updates the page | WORKS |
| C0019 | people | admin | button[button] "Last working days 2" | 00-design-inventory §People | updates the page | WORKS |
| C0020 | people | admin | button[button] "Probation ending 0" | 00-design-inventory §People | updates the page | WORKS |
| C0021 | people | admin | button[button] "Internships / contracts ending 0" | 00-design-inventory §People | updates the page | WORKS |
| C0022 | people | admin | button[button] "Joining 3" | 00-design-inventory §People | updates the page | WORKS |
| C0023 | people | admin | button[button] "Birthdays 7" | 00-design-inventory §People | updates the page | WORKS |
| C0024 | people | admin | button[button] "Work anniversaries 3" | 00-design-inventory §People | updates the page | WORKS |
| C0025 | people | admin | button[button] "Show all 15 events" | 00-design-inventory §People | updates the page | WORKS |
| C0026 | people | admin | button[button] "Joined, left or leaving 18" | 00-design-inventory §People | already the selected option; clicking it again keeps the view | WORKS |
| C0027 | people | admin | button[button] "Everyone 42" | 00-design-inventory §People | updates the page | WORKS |
| C0028 | people | admin | button[button] "Download the list as CSV" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C0029 | att-analytics | admin | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 1481 ms → /analytics/hr/attendance#analytics | WORKS |
| C0030 | att-analytics | admin | (page) console errors | none | none | WORKS |
| C0031 | att-analytics | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0032 | att-analytics | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0033 | att-analytics | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0034 | att-analytics | admin | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C0035 | att-analytics | admin | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0036 | att-analytics | admin | button[button] "Department filter" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0037 | att-analytics | admin | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0038 | att-analytics | admin | button "Notifications" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0039 | att-analytics | admin | a "People" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/people | WORKS |
| C0040 | att-analytics | admin | a "Attendance" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance | WORKS |
| C0041 | att-analytics | admin | a "Assets" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/assets | WORKS |
| C0042 | att-analytics | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0043 | att-analytics | admin | button[button] "Department" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0044 | att-analytics | admin | button[button] "Employment type" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0045 | att-analytics | admin | input "Search employee by name" | 00-design-inventory §Attendance view 1 | loads data (1 calls) | WORKS |
| C0046 | att-analytics | admin | button[button] "Reset" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0047 | att-analytics | admin | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 1 | already the selected option; clicking it again keeps the view | WORKS |
| C0048 | att-analytics | admin | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#daily | WORKS |
| C0049 | att-analytics | admin | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 1 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0050 | att-analytics | admin | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#monthly | WORKS |
| C0051 | att-analytics | admin | button[button] "Leave balances Days left per person, from HR's sheet" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#balances | WORKS |
| C0052 | att-analytics | admin | button[button] "Import sheet HR's attendance Excel, any layout" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0053 | att-daily | admin | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 1496 ms → /analytics/hr/attendance#daily | WORKS |
| C0054 | att-daily | admin | (page) console errors | none | none | WORKS |
| C0055 | att-daily | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0056 | att-daily | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0057 | att-daily | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0058 | att-daily | admin | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C0059 | att-daily | admin | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0060 | att-daily | admin | button[button] "Department filter" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0061 | att-daily | admin | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0062 | att-daily | admin | button "Notifications" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0063 | att-daily | admin | a "People" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/people | WORKS |
| C0064 | att-daily | admin | a "Attendance" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance | WORKS |
| C0065 | att-daily | admin | a "Assets" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/assets | WORKS |
| C0066 | att-daily | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0067 | att-daily | admin | button[button] "Department" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0068 | att-daily | admin | button[button] "Employment type" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0069 | att-daily | admin | input "Search employee by name" | 00-design-inventory §Attendance view 2 | loads data (2 calls) | WORKS |
| C0070 | att-daily | admin | button[button] "Reset" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0071 | att-daily | admin | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#analytics | WORKS |
| C0072 | att-daily | admin | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 2 | already the selected option; clicking it again keeps the view | WORKS |
| C0073 | att-daily | admin | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0074 | att-daily | admin | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#monthly | WORKS |
| C0075 | att-daily | admin | button[button] "Leave balances Days left per person, from HR's sheet" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#balances | WORKS |
| C0076 | att-daily | admin | button[button] "Import sheet HR's attendance Excel, any layout" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0077 | att-daily | admin | a "Imports" | 00-design-inventory §Attendance view 2 | goes to /attendance/import | WORKS |
| C0078 | att-daily | admin | button[button] "Download Excel" | 00-design-inventory §Attendance view 2 | disabled: "This day has not been processed yet, so there is nothing to download" | DISABLED-WITH-REASON |
| C0079 | att-daily | admin | button[button] "Previous" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0080 | att-daily | admin | button[button] "Next" | 00-design-inventory §Attendance view 2 | disabled: "This is today: there are no later days yet" | DISABLED-WITH-REASON |
| C0081 | att-daily | admin | button[button] "No record yet 39" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0082 | att-daily | admin | button[button] "Corrections waiting 8" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#requests | WORKS |
| C0083 | att-requests | admin | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 1463 ms → /analytics/hr/attendance#requests | WORKS |
| C0084 | att-requests | admin | (page) console errors | none | none | WORKS |
| C0085 | att-requests | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0086 | att-requests | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0087 | att-requests | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0088 | att-requests | admin | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C0089 | att-requests | admin | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0090 | att-requests | admin | button[button] "Department filter" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0091 | att-requests | admin | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0092 | att-requests | admin | button "Notifications" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0093 | att-requests | admin | a "People" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/people | WORKS |
| C0094 | att-requests | admin | a "Attendance" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance | WORKS |
| C0095 | att-requests | admin | a "Assets" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/assets | WORKS |
| C0096 | att-requests | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0097 | att-requests | admin | button[button] "Department" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0098 | att-requests | admin | button[button] "Employment type" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0099 | att-requests | admin | input "Search employee by name" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C0100 | att-requests | admin | button[button] "Reset" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0101 | att-requests | admin | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#analytics | WORKS |
| C0102 | att-requests | admin | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#daily | WORKS |
| C0103 | att-requests | admin | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0104 | att-requests | admin | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#monthly | WORKS |
| C0105 | att-requests | admin | button[button] "Leave balances Days left per person, from HR's sheet" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#balances | WORKS |
| C0106 | att-requests | admin | button[button] "Import sheet HR's attendance Excel, any layout" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0107 | att-requests | admin | button[button] "Raised" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0108 | att-requests | admin | input[date] "Request for" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0109 | att-requests | admin | button[button] "Sort" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0110 | att-requests | admin | button[button] "My team" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C0111 | att-requests | admin | button[button] "All" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0112 | att-requests | admin | button[button] "Pending" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C0113 | att-requests | admin | button[button] "Approved" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0114 | att-requests | admin | button[button] "Rejected" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0115 | att-requests | admin | button[button] "All types" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C0116 | att-requests | admin | button[button] "Corrections" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C0117 | att-requests | admin | button[button] "Leave" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C0118 | att-requests | admin | button[button] "Other approvals" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C0119 | att-requests | admin | button[button] "Approve" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0120 | att-requests | admin | button[button] "Reject" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0121 | att-requests | admin | button[button] "Transfer to…" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0122 | att-monthly | admin | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 1582 ms → /analytics/hr/attendance#monthly | WORKS |
| C0123 | att-monthly | admin | (page) console errors | none | none | WORKS |
| C0124 | att-monthly | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0125 | att-monthly | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0126 | att-monthly | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0127 | att-monthly | admin | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C0128 | att-monthly | admin | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0129 | att-monthly | admin | button[button] "Department filter" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0130 | att-monthly | admin | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0131 | att-monthly | admin | button "Notifications" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0132 | att-monthly | admin | a "People" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/people | WORKS |
| C0133 | att-monthly | admin | a "Attendance" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance | WORKS |
| C0134 | att-monthly | admin | a "Assets" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/assets | WORKS |
| C0135 | att-monthly | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0136 | att-monthly | admin | button[button] "Department" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0137 | att-monthly | admin | button[button] "Employment type" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0138 | att-monthly | admin | input "Search employee by name" | 00-design-inventory §Attendance view 4 | loads data (2 calls) | WORKS |
| C0139 | att-monthly | admin | button[button] "Reset" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0140 | att-monthly | admin | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#analytics | WORKS |
| C0141 | att-monthly | admin | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#daily | WORKS |
| C0142 | att-monthly | admin | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 4 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0143 | att-monthly | admin | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C0144 | att-monthly | admin | button[button] "Leave balances Days left per person, from HR's sheet" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#balances | WORKS |
| C0145 | att-monthly | admin | button[button] "Import sheet HR's attendance Excel, any layout" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0146 | att-monthly | admin | button[button] "Summary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C0147 | att-monthly | admin | button[button] "Day by day" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0148 | att-monthly | admin | button[button] "Download for people shown" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C0149 | att-monthly | admin | button[button] "CSV package (.zip)" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C0150 | att-monthly | admin | button[button] "Previous" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C0151 | att-monthly | admin | button[button] "Next" | 00-design-inventory §Attendance view 4 | disabled: "This is this month: there are no later months yet" | DISABLED-WITH-REASON |
| C0152 | att-monthly | admin | button[button] "Open Aditya Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0153 | att-monthly | admin | button[button] "Open Alex Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0154 | att-monthly | admin | button[button] "Open Anika Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0155 | att-monthly | admin | button[button] "Open Arjun Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0156 | att-monthly | admin | button[button] "Open Bhavna Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0157 | att-monthly | admin | button[button] "Open Chetan Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0158 | att-monthly | admin | button[button] "Open Diya Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0159 | att-monthly | admin | button[button] "Open Ela Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0160 | att-monthly | admin | button[button] "Open Emery Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0161 | att-monthly | admin | button[button] "Open Farhan Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0162 | att-monthly | admin | button[button] "Open Gauri Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0163 | att-monthly | admin | button[button] "Open Hari Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0164 | att-monthly | admin | button[button] "Open Harper Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0165 | att-monthly | admin | button[button] "Open Indra Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0166 | att-monthly | admin | button[button] "Open Ishaan Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0167 | att-monthly | admin | button[button] "Open Jaya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0168 | att-monthly | admin | button[button] "Open Kavya Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0169 | att-monthly | admin | button[button] "Open Kiran Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0170 | att-monthly | admin | button[button] "Open Leela Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0171 | att-monthly | admin | button[button] "Open Manav Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0172 | att-monthly | admin | button[button] "Open Meera Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0173 | att-monthly | admin | button[button] "Open Morgan Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0174 | att-monthly | admin | button[button] "Open Neel Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0175 | att-monthly | admin | button[button] "Open Nikhil Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0176 | att-monthly | admin | button[button] "Open Nisha Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0177 | att-monthly | admin | button[button] "Open Pooja Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0178 | att-monthly | admin | button[button] "Open Pranav Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0179 | att-monthly | admin | button[button] "Open Ritu Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0180 | att-monthly | admin | button[button] "Open Riya Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0181 | att-monthly | admin | button[button] "Open Rohan Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0182 | att-monthly | admin | button[button] "Open Sahil Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0183 | att-monthly | admin | button[button] "Open Sam Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0184 | att-monthly | admin | button[button] "Open Sneha Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0185 | att-monthly | admin | button[button] "Open Tanvi Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0186 | att-monthly | admin | button[button] "Open Tara Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0187 | att-monthly | admin | button[button] "Open Taylor Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0188 | att-monthly | admin | button[button] "Open Uday Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0189 | att-monthly | admin | button[button] "Open Varun Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0190 | att-monthly | admin | button[button] "Open Vikram Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0191 | att-monthly | admin | button[button] "Open Yash Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0192 | att-monthly | admin | button[button] "Open Zoya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0193 | assets-analytics | admin | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 1472 ms → /analytics/hr/assets#analytics | WORKS |
| C0194 | assets-analytics | admin | (page) console errors | none | none | WORKS |
| C0195 | assets-analytics | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0196 | assets-analytics | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0197 | assets-analytics | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0198 | assets-analytics | admin | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C0199 | assets-analytics | admin | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0200 | assets-analytics | admin | button[button] "Department filter" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0201 | assets-analytics | admin | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0202 | assets-analytics | admin | button "Notifications" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0203 | assets-analytics | admin | a "People" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/people | WORKS |
| C0204 | assets-analytics | admin | a "Attendance" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C0205 | assets-analytics | admin | a "Assets" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets | WORKS |
| C0206 | assets-analytics | admin | button[button] "All time Feb 2023 – Dec 2026" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0207 | assets-analytics | admin | button[button] "Department" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0208 | assets-analytics | admin | button[button] "Category" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0209 | assets-analytics | admin | button[button] "Asset type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0210 | assets-analytics | admin | input "Search by person, asset tag or model" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets?search=a#analytics | WORKS |
| C0211 | assets-analytics | admin | button[button] "Company" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0212 | assets-analytics | admin | button[button] "Model" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0213 | assets-analytics | admin | button[button] "Status" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0214 | assets-analytics | admin | button[button] "Owned or rented" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0215 | assets-analytics | admin | button[button] "Year added" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0216 | assets-analytics | admin | button[button] "Warranty" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0217 | assets-analytics | admin | button[button] "Age" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0218 | assets-analytics | admin | button[button] "Reset" | 00-design-inventory §Assets; owner list 8 Dec | disabled: "Nothing to reset: no filter is set" | DISABLED-WITH-REASON |
| C0219 | assets-analytics | admin | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0220 | assets-analytics | admin | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C0221 | assets-analytics | admin | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0222 | assets-analytics | admin | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#requests | WORKS |
| C0223 | assets-analytics | admin | button[button] "Asset summary Free, in use, in repair by type" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0224 | assets-analytics | admin | button[button] "Add asset New item or type" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0225 | assets-analytics | admin | button[button] "Import sheet HR's Excel workbook" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0226 | assets-analytics | admin | button[button] "Joiner forms" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0227 | assets-analytics | admin | button[button] "Return form" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0228 | assets-analytics | admin | button[button] "Total" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C0229 | assets-analytics | admin | button[button] "Per person" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0230 | assets-analytics | admin | select "Type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0231 | assets-analytics | admin | button[button] "View in register" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0232 | assets-analytics | admin | button[button] "RAM" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C0233 | assets-analytics | admin | button[button] "Storage" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0234 | assets-analytics | admin | button[button] "Processor" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0235 | assets-analytics | admin | button[button] "Open the register" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0236 | assets-register | admin | (page) load | 00-design-inventory §Assets register; < 3 s | 1411 ms → /analytics/hr/assets#register | WORKS |
| C0237 | assets-register | admin | (page) console errors | none | none | WORKS |
| C0238 | assets-register | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0239 | assets-register | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0240 | assets-register | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0241 | assets-register | admin | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C0242 | assets-register | admin | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0243 | assets-register | admin | button[button] "Department filter" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0244 | assets-register | admin | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0245 | assets-register | admin | button "Notifications" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0246 | assets-register | admin | a "People" | 00-design-inventory §Assets register | goes to /analytics/hr/people | WORKS |
| C0247 | assets-register | admin | a "Attendance" | 00-design-inventory §Assets register | goes to /analytics/hr/attendance | WORKS |
| C0248 | assets-register | admin | a "Assets" | 00-design-inventory §Assets register | goes to /analytics/hr/assets | WORKS |
| C0249 | assets-register | admin | button[button] "All time Feb 2023 – Dec 2026" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0250 | assets-register | admin | button[button] "Department" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0251 | assets-register | admin | button[button] "Category" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0252 | assets-register | admin | button[button] "Asset type" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0253 | assets-register | admin | input "Search by person, asset tag or model" | 00-design-inventory §Assets register | goes to /analytics/hr/assets?search=a#register | WORKS |
| C0254 | assets-register | admin | button[button] "Company" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0255 | assets-register | admin | button[button] "Model" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0256 | assets-register | admin | button[button] "Status" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0257 | assets-register | admin | button[button] "Owned or rented" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0258 | assets-register | admin | button[button] "Year added" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0259 | assets-register | admin | button[button] "Warranty" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0260 | assets-register | admin | button[button] "Age" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0261 | assets-register | admin | button[button] "Reset" | 00-design-inventory §Assets register | disabled: "Nothing to reset: no filter is set" | DISABLED-WITH-REASON |
| C0262 | assets-register | admin | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets register | goes to /analytics/hr/assets?rent=missing#register | WORKS |
| C0263 | assets-register | admin | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets register | goes to /analytics/hr/assets#analytics | WORKS |
| C0264 | assets-register | admin | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets register | already the selected option; clicking it again keeps the view | WORKS |
| C0265 | assets-register | admin | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets register | goes to /analytics/hr/assets#requests | WORKS |
| C0266 | assets-register | admin | button[button] "Asset summary Free, in use, in repair by type" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0267 | assets-register | admin | button[button] "Add asset New item or type" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0268 | assets-register | admin | button[button] "Import sheet HR's Excel workbook" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0269 | assets-register | admin | button[button] "By person" | 00-design-inventory §Assets register | already the selected option; clicking it again keeps the view | WORKS |
| C0270 | assets-register | admin | button[button] "By asset" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C0271 | assets-register | admin | button[button] "CSV" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C0272 | assets-register | admin | button[button] "Story HS-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0273 | assets-register | admin | button[button] "Story KB-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0274 | assets-register | admin | button[button] "Story L-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0275 | assets-register | admin | button[button] "Story PH-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0276 | assets-register | admin | button[button] "Story MON-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0277 | assets-register | admin | button[button] "Story CH-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0278 | assets-register | admin | button[button] "Story SIM-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0279 | assets-register | admin | button[button] "Form form for Emery Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0280 | assets-register | admin | button[button] "Story DK-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0281 | assets-register | admin | button[button] "Story L-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0282 | assets-register | admin | button[button] "Story PH-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0283 | assets-register | admin | button[button] "Story MON-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0284 | assets-register | admin | button[button] "Story CH-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0285 | assets-register | admin | button[button] "Story SIM-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0286 | assets-register | admin | button[button] "Form form for Morgan Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0287 | assets-register | admin | button[button] "Story KB-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0288 | assets-register | admin | button[button] "Story L-23" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0289 | assets-register | admin | button[button] "Story PH-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0290 | assets-register | admin | button[button] "Story MS-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0291 | assets-register | admin | button[button] "Story SIM-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0292 | assets-register | admin | button[button] "Form form for Hari Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0293 | assets-register | admin | button[button] "Story KB-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0294 | assets-register | admin | button[button] "Story L-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0295 | assets-register | admin | button[button] "Story MON-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0296 | assets-register | admin | button[button] "Story MS-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0297 | assets-register | admin | button[button] "Story CH-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0298 | assets-register | admin | button[button] "Form form for Taylor Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0299 | assets-register | admin | button[button] "Story DK-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0300 | assets-register | admin | button[button] "Story L-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0301 | assets-register | admin | button[button] "Story PH-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0302 | assets-register | admin | button[button] "Story SIM-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0303 | assets-register | admin | button[button] "Form form for Alex Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0304 | assets-register | admin | button[button] "Story HS-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0305 | assets-register | admin | button[button] "Story L-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0306 | assets-register | admin | button[button] "Story MON-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0307 | assets-register | admin | button[button] "Story CH-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0308 | assets-register | admin | button[button] "Form form for Harper Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0309 | assets-register | admin | button[button] "Story KB-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0310 | assets-register | admin | button[button] "Story L-21" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0311 | assets-register | admin | button[button] "Story PH-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0312 | assets-register | admin | button[button] "Story SIM-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0313 | assets-register | admin | button[button] "Form form for Sneha Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0314 | assets-register | admin | button[button] "Story L-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0315 | assets-register | admin | button[button] "Story MON-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0316 | assets-register | admin | button[button] "Story MS-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0317 | assets-register | admin | button[button] "Form form for Indra Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0318 | assets-register | admin | button[button] "Story L-31" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0319 | assets-register | admin | button[button] "Story PH-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0320 | assets-register | admin | button[button] "Story SIM-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0321 | assets-register | admin | button[button] "Return form for Kabir Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0322 | assets-register | admin | button[button] "Story L-32" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0323 | assets-register | admin | button[button] "Story PH-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0324 | assets-register | admin | button[button] "Story MON-14" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0325 | assets-register | admin | button[button] "Form form for Kavya Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0326 | assets-register | admin | button[button] "Story KB-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0327 | assets-register | admin | button[button] "Story L-13" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0328 | assets-register | admin | button[button] "Story MON-12" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0329 | assets-register | admin | button[button] "Form form for Kiran Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0330 | assets-register | admin | button[button] "Story KB-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0331 | assets-register | admin | button[button] "Story L-20" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0332 | assets-register | admin | button[button] "Story MON-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0333 | assets-register | admin | button[button] "Form form for Leela Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0334 | assets-register | admin | button[button] "Story HS-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0335 | assets-register | admin | button[button] "Story L-26" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0336 | assets-register | admin | button[button] "Story MS-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0337 | assets-register | admin | button[button] "Form form for Pranav Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0338 | assets-register | admin | button[button] "Story L-15" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0339 | assets-register | admin | button[button] "Story L-35" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0340 | assets-register | admin | button[button] "Story MON-15" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0341 | assets-register | admin | button[button] "Form form for Rohan Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0342 | assets-register | admin | button[button] "Story HS-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0343 | assets-register | admin | button[button] "Story L-28" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0344 | assets-register | admin | button[button] "Story MS-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0345 | assets-register | admin | button[button] "Form form for Tanvi Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0346 | assets-register | admin | button[button] "Story L-33" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0347 | assets-register | admin | button[button] "Story L-34" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0348 | assets-register | admin | button[button] "Story MON-16" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0349 | assets-register | admin | button[button] "Form form for Zoya Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0350 | assets-register | admin | button[button] "Story DK-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0351 | assets-register | admin | button[button] "Story L-30" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0352 | assets-register | admin | button[button] "Form form for Anika Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0353 | assets-register | admin | button[button] "Story PH-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0354 | assets-register | admin | button[button] "Story SIM-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0355 | assets-register | admin | button[button] "Form form for Arjun Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0356 | assets-register | admin | button[button] "Story L-22" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0357 | assets-register | admin | button[button] "Story MS-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0358 | assets-register | admin | button[button] "Form form for Gauri Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0359 | assets-register | admin | button[button] "Story L-24" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0360 | assets-register | admin | button[button] "Story MS-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0361 | assets-register | admin | button[button] "Form form for Jaya Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0362 | assets-register | admin | button[button] "Story PH-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0363 | assets-register | admin | button[button] "Story SIM-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0364 | assets-register | admin | button[button] "Return form for Lakshmi Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0365 | assets-register | admin | button[button] "Story L-25" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0366 | assets-register | admin | button[button] "Story MS-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0367 | assets-register | admin | button[button] "Form form for Manav Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0368 | assets-register | admin | button[button] "Story L-14" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0369 | assets-register | admin | button[button] "Story MON-13" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0370 | assets-register | admin | button[button] "Form form for Neel Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0371 | assets-register | admin | button[button] "Story KB-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0372 | assets-register | admin | button[button] "Story L-19" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0373 | assets-register | admin | button[button] "Form form for Nikhil Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0374 | assets-register | admin | button[button] "Story MS-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0375 | assets-register | admin | button[button] "Story MS-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0376 | assets-register | admin | button[button] "Form form for Nisha Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0377 | assets-register | admin | button[button] "Story L-16" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0378 | assets-register | admin | button[button] "Story MON-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0379 | assets-register | admin | button[button] "Form form for Pooja Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0380 | assets-register | admin | button[button] "Story HS-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0381 | assets-register | admin | button[button] "Story L-27" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0382 | assets-register | admin | button[button] "Form form for Ritu Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0383 | assets-register | admin | button[button] "Story L-12" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0384 | assets-register | admin | button[button] "Story MON-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0385 | assets-register | admin | button[button] "Form form for Riya Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0386 | assets-register | admin | button[button] "Story DK-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0387 | assets-register | admin | button[button] "Story L-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0388 | assets-register | admin | button[button] "Form form for Sam Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0389 | assets-register | admin | button[button] "Story L-17" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0390 | assets-register | admin | button[button] "Story MON-20" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0391 | assets-register | admin | button[button] "Form form for Tara Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0392 | assets-register | admin | button[button] "Story HS-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0393 | assets-register | admin | button[button] "Story L-29" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0394 | assets-register | admin | button[button] "Form form for Uday Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0395 | assets-register | admin | button[button] "Story KB-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0396 | assets-register | admin | button[button] "Form form for Aditya Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0397 | assets-register | admin | button[button] "Story KB-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0398 | assets-register | admin | button[button] "Form form for Diya Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0399 | assets-register | admin | button[button] "Story KB-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0400 | assets-register | admin | button[button] "Form form for Farhan Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0401 | assets-register | admin | button[button] "Story MON-17" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0402 | assets-register | admin | button[button] "Form form for Ishaan Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0403 | assets-register | admin | button[button] "Story L-18" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0404 | assets-register | admin | button[button] "Form form for Meera Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0405 | assets-requests | admin | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 1413 ms → /analytics/hr/assets#requests | WORKS |
| C0406 | assets-requests | admin | (page) console errors | none | none | WORKS |
| C0407 | assets-requests | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0408 | assets-requests | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0409 | assets-requests | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0410 | assets-requests | admin | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C0411 | assets-requests | admin | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0412 | assets-requests | admin | button[button] "Department filter" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0413 | assets-requests | admin | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0414 | assets-requests | admin | button "Notifications" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0415 | assets-requests | admin | a "People" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/people | WORKS |
| C0416 | assets-requests | admin | a "Attendance" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C0417 | assets-requests | admin | a "Assets" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets | WORKS |
| C0418 | assets-requests | admin | button[button] "All time Feb 2023 – Dec 2026" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0419 | assets-requests | admin | button[button] "Department" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0420 | assets-requests | admin | button[button] "Category" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0421 | assets-requests | admin | button[button] "Asset type" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0422 | assets-requests | admin | input "Search by person, asset tag or model" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets?search=a#requests | WORKS |
| C0423 | assets-requests | admin | button[button] "Company" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0424 | assets-requests | admin | button[button] "Model" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0425 | assets-requests | admin | button[button] "Status" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0426 | assets-requests | admin | button[button] "Owned or rented" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0427 | assets-requests | admin | button[button] "Year added" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0428 | assets-requests | admin | button[button] "Warranty" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0429 | assets-requests | admin | button[button] "Age" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0430 | assets-requests | admin | button[button] "Reset" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Nothing to reset: no filter is set" | DISABLED-WITH-REASON |
| C0431 | assets-requests | admin | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0432 | assets-requests | admin | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#analytics | WORKS |
| C0433 | assets-requests | admin | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0434 | assets-requests | admin | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets requests; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C0435 | assets-requests | admin | button[button] "Asset summary Free, in use, in repair by type" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0436 | assets-requests | admin | button[button] "Add asset New item or type" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0437 | assets-requests | admin | button[button] "Import sheet HR's Excel workbook" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0438 | assets-requests | admin | a "Open employee page" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /my-assets | WORKS |
| C0439 | assets-requests | admin | button[button] "Approve TKT-032" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0440 | assets-requests | admin | button[button] "Reject TKT-032" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0441 | assets-requests | admin | button[button] "Form (Approve the request first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Approve the request first" | DISABLED-WITH-REASON |
| C0442 | assets-requests | admin | button[button] "Approve TKT-036" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0443 | assets-requests | admin | button[button] "Reject TKT-036" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0444 | assets-requests | admin | button[button] "Approve TKT-026" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0445 | assets-requests | admin | button[button] "Reject TKT-026" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0446 | assets-requests | admin | button[button] "Approve TKT-004" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0447 | assets-requests | admin | button[button] "Reject TKT-004" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0448 | assets-requests | admin | button[button] "Approve TKT-016" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0449 | assets-requests | admin | button[button] "Reject TKT-016" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0450 | assets-requests | admin | button[button] "Approve TKT-021" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0451 | assets-requests | admin | button[button] "Reject TKT-021" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0452 | assets-requests | admin | button[button] "Mark ready TKT-022" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0453 | assets-requests | admin | button[button] "Form (No asset form for Give to a colleague: Handed over moves the item)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Give to a colleague: Handed over moves the item" | DISABLED-WITH-REASON |
| C0454 | assets-requests | admin | button[button] "Handed over TKT-012" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0455 | assets-requests | admin | button[button] "Send a form for TKT-012" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0456 | assets-requests | admin | button[button] "Handed over TKT-023" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0457 | assets-requests | admin | button[button] "Mark ready TKT-007" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0458 | assets-requests | admin | a "Form AF-20261202-3955DA for TKT-007" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ce8ff468f40e859be3f87ca94 | WORKS |
| C0459 | assets-requests | admin | button[button] "Mark ready TKT-013" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0460 | assets-requests | admin | button[button] "Send a form for TKT-013" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0461 | assets-requests | admin | button[button] "Mark ready TKT-008" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0462 | assets-requests | admin | a "Form AF-20261130-90A29E for TKT-008" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cdfdc4a1299c58661c788f00a | WORKS |
| C0463 | assets-requests | admin | button[button] "Mark ready TKT-009" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0464 | assets-requests | admin | a "Form AF-20261129-DCCB67 for TKT-009" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3f810758a90608967e40a5fe | WORKS |
| C0465 | assets-requests | admin | button[button] "Mark ready TKT-010" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0466 | assets-requests | admin | a "Form AF-20261127-AC6271 for TKT-010" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3255600d39f1623b9068bd3a | WORKS |
| C0467 | assets-requests | admin | button[button] "Mark ready TKT-018" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0468 | assets-requests | admin | a "Form AF-20261127-AEE2A6 for TKT-018" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3110a6cfffbf7be8aaa1777d | WORKS |
| C0469 | assets-requests | admin | button[button] "Approve TKT-020 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0470 | assets-requests | admin | button[button] "Reject TKT-020 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0471 | assets-requests | admin | button[button] "Form (Waiting for Morgan Demo (manager) first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Morgan Demo (manager) first" | DISABLED-WITH-REASON |
| C0472 | assets-requests | admin | button[button] "Approve TKT-002 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0473 | assets-requests | admin | button[button] "Reject TKT-002 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0474 | assets-requests | admin | button[button] "Approve TKT-015 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0475 | assets-requests | admin | button[button] "Reject TKT-015 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0476 | assets-requests | admin | button[button] "Approve TKT-001 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0477 | assets-requests | admin | button[button] "Reject TKT-001 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0478 | assets-requests | admin | button[button] "Approve TKT-003 on behalf of Vikram Sample" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0479 | assets-requests | admin | button[button] "Reject TKT-003 on behalf of Vikram Sample" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0480 | assets-requests | admin | button[button] "Form (Waiting for Vikram Sample (manager) first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Vikram Sample (manager) first" | DISABLED-WITH-REASON |
| C0481 | assets-requests | admin | a "Form AF-20261203-E2D766 for TKT-027" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c7457a6f09ab3b05659bf89d6 | WORKS |
| C0482 | assets-requests | admin | a "Form AF-20261129-E02BA6 for TKT-028" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c5fe1af660208d890f5008426 | WORKS |
| C0483 | assets-requests | admin | button[button] "Form (Not approved: no form)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Not approved: no form" | DISABLED-WITH-REASON |
| C0484 | assets-requests | admin | button[button] "Form (Cancelled: no form)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Cancelled: no form" | DISABLED-WITH-REASON |
| C0485 | assets-requests | admin | button[button] "Form (No asset form for Lost or stolen)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Lost or stolen" | DISABLED-WITH-REASON |
| C0486 | assets-requests | admin | a "Form AF-20261106-7B61BF for TKT-011" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cefd17b3ff5b264aef4fab4ca | WORKS |
| C0487 | assets-requests | admin | a "Form AF-20261101-BDB604 for TKT-019" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c87595673cb9316cdcdfd3e75 | WORKS |
| C0488 | assets-requests | admin | a "Form AF-20261027-629802 for TKT-029" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ca85d5d9040ed5f85e49995f6 | WORKS |
| C0489 | assets-requests | admin | button[button] "Form (No asset form for Repair or damage)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Repair or damage" | DISABLED-WITH-REASON |
| C0490 | assets-requests | admin | button[button] "+ New asset forms" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0491 | assets-requests | admin | a "AF-20261203-E2D766" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c7457a6f09ab3b05659bf89d6 | WORKS |
| C0492 | assets-requests | admin | a "AF-20261202-3955DA" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ce8ff468f40e859be3f87ca94 | WORKS |
| C0493 | assets-requests | admin | a "AF-20261130-90A29E" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cdfdc4a1299c58661c788f00a | WORKS |
| C0494 | assets-requests | admin | a "AF-20261129-DCCB67" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3f810758a90608967e40a5fe | WORKS |
| C0495 | assets-requests | admin | a "AF-20261129-E02BA6" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c5fe1af660208d890f5008426 | WORKS |
| C0496 | assets-requests | admin | a "AF-20261127-AEE2A6" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3110a6cfffbf7be8aaa1777d | WORKS |
| C0497 | assets-requests | admin | a "AF-20261127-AC6271" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3255600d39f1623b9068bd3a | WORKS |
| C0498 | assets-requests | admin | a "AF-20261125-F325B3" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c6e92431c15211e5d99234811 | WORKS |
| C0499 | my-assets | admin | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 1150 ms → /my-assets | WORKS |
| C0500 | my-assets | admin | (page) console errors | none | none | WORKS |
| C0501 | my-assets | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0502 | my-assets | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0503 | my-assets | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0504 | my-assets | admin | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C0505 | my-assets | admin | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C0506 | my-assets | admin | button[button] "Department filter" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0507 | my-assets | admin | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C0508 | my-assets | admin | button "Notifications" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0509 | my-assets | admin | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0510 | my-assets | admin | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0511 | my-assets | admin | button[button] "My requests" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0512 | my-assets | admin | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0513 | my-assets | admin | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0514 | my-assets | admin | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0515 | my-assets | admin | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0516 | my-assets | admin | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0517 | my-assets | admin | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0518 | my-assets | admin | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C0519 | my-assets-waiting | admin | (page) load | Block 7 item 8 (manager step); < 3 s | 1208 ms → /my-assets?tab=waiting | WORKS |
| C0520 | my-assets-waiting | admin | (page) console errors | none | none | WORKS |
| C0521 | my-assets-waiting | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0522 | my-assets-waiting | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0523 | my-assets-waiting | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0524 | my-assets-waiting | admin | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C0525 | my-assets-waiting | admin | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C0526 | my-assets-waiting | admin | button[button] "Department filter" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0527 | my-assets-waiting | admin | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C0528 | my-assets-waiting | admin | button "Notifications" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0529 | my-assets-waiting | admin | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0530 | my-assets-waiting | admin | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0531 | my-assets-waiting | admin | button[button] "My requests" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0532 | my-assets-waiting | admin | button[button] "Waiting for you 0" | Block 7 item 8 (manager step) | already the selected option; clicking it again keeps the view | WORKS |
| C0533 | asset-forms | admin | (page) load | owner list 8 Dec (#287 regression); < 3 s | 1189 ms → /asset-forms | WORKS |
| C0534 | asset-forms | admin | (page) console errors | none | none | WORKS |
| C0535 | asset-forms | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0536 | asset-forms | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0537 | asset-forms | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0538 | asset-forms | admin | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C0539 | asset-forms | admin | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C0540 | asset-forms | admin | button[button] "Department filter" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C0541 | asset-forms | admin | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C0542 | asset-forms | admin | button "Notifications" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C0543 | asset-forms | admin | a "All asset forms (HR record)" | owner list 8 Dec (#287 regression) | goes to /analytics/hr/assets#requests | WORKS |
| C0544 | dashboard | admin | (page) load | sidebar: owner Phase 2; < 3 s | 2195 ms → /dashboard | WORKS |
| C0545 | dashboard | admin | (page) console errors | none | none | WORKS |
| C0546 | dashboard | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0547 | dashboard | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0548 | dashboard | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0549 | dashboard | admin | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0550 | dashboard | admin | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0551 | dashboard | admin | button[button] "Department filter" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0552 | dashboard | admin | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0553 | dashboard | admin | button "Notifications" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0554 | dashboard | admin | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0555 | dashboard | admin | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0556 | dashboard | admin | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0557 | dashboard | admin | button[button] "0 waiting for your approval" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0558 | dashboard | admin | button[button] "0 active company projects" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0559 | dashboard | admin | button[button] "12 waiting for your decision" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0560 | dashboard | admin | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0561 | dashboard | admin | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0562 | dashboard | admin | button[button] "Create announcement" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0563 | dashboard | admin | button[button] "Edit latest announcement" | sidebar: owner Phase 2 | disabled: "Edit latest announcement" | DISABLED-WITH-REASON |
| C0564 | dashboard | admin | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0565 | dashboard | admin | button[button] "Filter attendance calendar by employee name" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0566 | dashboard | admin | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0567 | dashboard | admin | button[button] "Open leave analysis for Alex Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0568 | dashboard | admin | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0569 | dashboard | admin | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0570 | dashboard | admin | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0571 | dashboard | admin | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0572 | dashboard | admin | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0573 | dashboard | admin | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0574 | dashboard | admin | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0575 | dashboard | admin | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0576 | dashboard | admin | button[button] "2026-12-01: Late · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0577 | dashboard | admin | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0578 | dashboard | admin | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0579 | dashboard | admin | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0580 | dashboard | admin | button[button] "2026-12-05: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0581 | dashboard | admin | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0582 | dashboard | admin | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0583 | dashboard | admin | button[button] "2026-12-08: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0584 | dashboard | admin | button[button] "2026-12-09: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0585 | dashboard | admin | button[button] "2026-12-10: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0586 | dashboard | admin | button[button] "2026-12-11: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0587 | dashboard | admin | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0588 | dashboard | admin | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0589 | dashboard | admin | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0590 | dashboard | admin | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0591 | dashboard | admin | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0592 | dashboard | admin | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0593 | dashboard | admin | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0594 | dashboard | admin | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0595 | dashboard | admin | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0596 | dashboard | admin | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0597 | dashboard | admin | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0598 | dashboard | admin | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0599 | dashboard | admin | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0600 | dashboard | admin | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0601 | dashboard | admin | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0602 | dashboard | admin | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0603 | dashboard | admin | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0604 | dashboard | admin | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0605 | dashboard | admin | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0606 | dashboard | admin | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0607 | dashboard | admin | button[button] "Total late marks: 1. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0608 | dashboard | admin | button[button] "Total present days: 7. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0609 | dashboard | admin | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0610 | dashboard | admin | button[button] "Total absent days: 2. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0611 | dashboard | admin | button[button] "Show KPIs" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0612 | dashboard | admin | button[button] "What colours mean" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0613 | dashboard | admin | button[button] "AE Alex Example ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0614 | dashboard | admin | button[button] "Month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0615 | dashboard | admin | button[button] "TIME Any time ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0616 | dashboard | admin | button[button] "COLOURS All ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0617 | dashboard | admin | button[button] "All days" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0618 | dashboard | admin | button[button] "1–15" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0619 | dashboard | admin | button[button] "16–31" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0620 | dashboard | admin | button[button] "1 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0621 | dashboard | admin | button[button] "2 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0622 | dashboard | admin | button[button] "3 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0623 | dashboard | admin | button[button] "4 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0624 | dashboard | admin | button[button] "5 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0625 | dashboard | admin | button[button] "6 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0626 | dashboard | admin | button[button] "7 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0627 | dashboard | admin | button[button] "8 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0628 | dashboard | admin | button[button] "9 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0629 | dashboard | admin | button[button] "10 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0630 | dashboard | admin | button[button] "11 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0631 | dashboard | admin | button[button] "12 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0632 | dashboard | admin | button[button] "13 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0633 | dashboard | admin | button[button] "14 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0634 | dashboard | admin | button[button] "15 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0635 | dashboard | admin | button[button] "16 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0636 | dashboard | admin | button[button] "17 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0637 | dashboard | admin | button[button] "18 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0638 | dashboard | admin | button[button] "19 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0639 | dashboard | admin | button[button] "20 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0640 | dashboard | admin | button[button] "21 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0641 | dashboard | admin | button[button] "22 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0642 | dashboard | admin | button[button] "23 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0643 | dashboard | admin | button[button] "24 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0644 | dashboard | admin | button[button] "25 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0645 | dashboard | admin | button[button] "26 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0646 | dashboard | admin | button[button] "27 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0647 | dashboard | admin | button[button] "28 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0648 | dashboard | admin | button[button] "29 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0649 | dashboard | admin | button[button] "30 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0650 | dashboard | admin | button[button] "31 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0651 | dashboard | admin | button[button] "Tue 1 Dec 10:51 AM – 8:09 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0652 | dashboard | admin | button[button] "Wed 2 Dec 10:11 AM – 8:02 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0653 | dashboard | admin | button[button] "Thu 3 Dec 9:57 AM – 7:20 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0654 | dashboard | admin | button[button] "Fri 4 Dec 9:54 AM – 7:47 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0655 | dashboard | admin | button[button] "Sat 5 Dec 9:38 AM – 7:36 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0656 | dashboard | admin | button[button] "Sun 6 Dec weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0657 | dashboard | admin | button[button] "Mon 7 Dec 9:41 AM – 6:42 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0658 | dashboard | admin | button[button] "Tue 8 Dec 9:29 AM – 6:59 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0659 | dashboard | admin | button[button] "Wed 9 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0660 | dashboard | admin | button[button] "Thu 10 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0661 | dashboard | admin | button[button] "Fri 11 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0662 | dashboard | admin | button[button] "Sat 12 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0663 | dashboard | admin | button[button] "Sun 13 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0664 | dashboard | admin | button[button] "Mon 14 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0665 | dashboard | admin | button[button] "Tue 15 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0666 | tickets | admin | (page) load | ; < 3 s | 1254 ms → /analytics/work/tickets | WORKS |
| C0667 | tickets | admin | (page) console errors | none | none | WORKS |
| C0668 | tickets | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0669 | tickets | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0670 | tickets | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0671 | tickets | admin | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C0672 | tickets | admin | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C0673 | tickets | admin | button[button] "Department filter" |  | updates the page | WORKS |
| C0674 | tickets | admin | button[button] "Quick access" |  | opens a dialog | WORKS |
| C0675 | tickets | admin | button "Notifications" |  | updates the page | WORKS |
| C0676 | tickets | admin | a "Tickets" |  | updates the page | WORKS |
| C0677 | tickets | admin | button[button] "This financial year Apr – Dec 2026" |  | opens a dialog | WORKS |
| C0678 | tickets | admin | button[button] "Department" |  | updates the page | WORKS |
| C0679 | tickets | admin | button[button] "Work type" |  | updates the page | WORKS |
| C0680 | tickets | admin | input "Search by person or ticket number" |  | loads data (1 calls) | WORKS |
| C0681 | tickets | admin | button[button] "Reset" |  | updates the page | WORKS |
| C0682 | tickets | admin | button[button] "Ticket analytics Work done, flow and reviews" |  | goes to /analytics/work/tickets#analytics | WORKS |
| C0683 | tickets | admin | button[button] "Needs attention today Overdue, late reviews, long timers" |  | goes to /analytics/work/tickets#today | WORKS |
| C0684 | tickets | admin | button[button] "Work by person A to Z, with who needs a look" |  | goes to /analytics/work/tickets#people | WORKS |
| C0685 | tickets | admin | button[button] "Reviews waiting Every ticket waiting for approval" |  | goes to /analytics/work/tickets#reviews | WORKS |
| C0686 | my-team | admin | (page) load | ; < 3 s | 1549 ms → /analytics/hr/people | WORKS |
| C0687 | my-team | admin | (page) console errors | none | none | WORKS |
| C0688 | my-team | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0689 | my-team | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0690 | my-team | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0691 | my-team | admin | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C0692 | my-team | admin | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C0693 | my-team | admin | button[button] "Department filter" |  | updates the page | WORKS |
| C0694 | my-team | admin | button[button] "Quick access" |  | opens a dialog | WORKS |
| C0695 | my-team | admin | button "Notifications" |  | updates the page | WORKS |
| C0696 | my-team | admin | a "People" |  | updates the page | WORKS |
| C0697 | my-team | admin | a "Attendance" |  | goes to /analytics/hr/attendance | WORKS |
| C0698 | my-team | admin | a "Assets" |  | goes to /analytics/hr/assets | WORKS |
| C0699 | my-team | admin | button[button] "This financial year Apr – Dec 2026" |  | opens a dialog | WORKS |
| C0700 | my-team | admin | button[button] "Department" |  | updates the page | WORKS |
| C0701 | my-team | admin | button[button] "Employment type" |  | updates the page | WORKS |
| C0702 | my-team | admin | input "Search employee by name" |  | loads data (1 calls) | WORKS |
| C0703 | my-team | admin | button[button] "Reset" |  | updates the page | WORKS |
| C0704 | my-team | admin | button[button] "Last working days 2" |  | updates the page | WORKS |
| C0705 | my-team | admin | button[button] "Probation ending 0" |  | updates the page | WORKS |
| C0706 | my-team | admin | button[button] "Internships / contracts ending 0" |  | updates the page | WORKS |
| C0707 | my-team | admin | button[button] "Joining 3" |  | updates the page | WORKS |
| C0708 | my-team | admin | button[button] "Birthdays 7" |  | updates the page | WORKS |
| C0709 | my-team | admin | button[button] "Work anniversaries 3" |  | updates the page | WORKS |
| C0710 | my-team | admin | button[button] "Show all 15 events" |  | updates the page | WORKS |
| C0711 | my-team | admin | button[button] "Joined, left or leaving 18" |  | already the selected option; clicking it again keeps the view | WORKS |
| C0712 | my-team | admin | button[button] "Everyone 42" |  | updates the page | WORKS |
| C0713 | my-team | admin | button[button] "Download the list as CSV" |  | loads data (1 calls) | WORKS |
| C0714 | sidebar | admin | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · My assets · ANALYTICS · HR Management · People · Attendance · Assets · Work and Productivity · Tickets · ADMIN · Users & Roles · Departments · Settings · AE Alex Example Admin | WORKS |
| C0715 | redirects | admin | /insights | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C0716 | redirects | admin | /team | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C0717 | redirects | admin | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C0718 | redirects | admin | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /analytics/hr/attendance (Attendance) | WORKS |
| C0719 | redirects | admin | /assets | retired pages redirect when switches on; Leave never retired | → /analytics/hr/assets#register (Assets) | WORKS |
| C0720 | redirects | admin | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C0721 | redirects | admin | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C0722 | redirects | admin | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C0723 | people | employee | (page) load | 00-design-inventory §People; < 3 s | 896 ms → /analytics/hr/people (access message shown) | WORKS |
| C0724 | people | employee | (page) console errors | none | none | WORKS |
| C0725 | people | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0726 | people | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0727 | people | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0728 | people | employee | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C0729 | people | employee | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C0730 | people | employee | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C0731 | people | employee | button "Notifications" | 00-design-inventory §People | updates the page | WORKS |
| C0732 | att-analytics | employee | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 906 ms → /analytics/hr/attendance#analytics (access message shown) | WORKS |
| C0733 | att-analytics | employee | (page) console errors | none | none | WORKS |
| C0734 | att-analytics | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0735 | att-analytics | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0736 | att-analytics | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0737 | att-analytics | employee | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C0738 | att-analytics | employee | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0739 | att-analytics | employee | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0740 | att-analytics | employee | button "Notifications" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0741 | att-daily | employee | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 905 ms → /analytics/hr/attendance#daily (access message shown) | WORKS |
| C0742 | att-daily | employee | (page) console errors | none | none | WORKS |
| C0743 | att-daily | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0744 | att-daily | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0745 | att-daily | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0746 | att-daily | employee | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C0747 | att-daily | employee | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0748 | att-daily | employee | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0749 | att-daily | employee | button "Notifications" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0750 | att-requests | employee | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 877 ms → /analytics/hr/attendance#requests (access message shown) | WORKS |
| C0751 | att-requests | employee | (page) console errors | none | none | WORKS |
| C0752 | att-requests | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0753 | att-requests | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0754 | att-requests | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0755 | att-requests | employee | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C0756 | att-requests | employee | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0757 | att-requests | employee | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0758 | att-requests | employee | button "Notifications" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0759 | att-monthly | employee | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 887 ms → /analytics/hr/attendance#monthly (access message shown) | WORKS |
| C0760 | att-monthly | employee | (page) console errors | none | none | WORKS |
| C0761 | att-monthly | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0762 | att-monthly | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0763 | att-monthly | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0764 | att-monthly | employee | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C0765 | att-monthly | employee | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0766 | att-monthly | employee | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0767 | att-monthly | employee | button "Notifications" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0768 | assets-analytics | employee | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 901 ms → /analytics/hr/assets#analytics (access message shown) | WORKS |
| C0769 | assets-analytics | employee | (page) console errors | none | none | WORKS |
| C0770 | assets-analytics | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0771 | assets-analytics | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0772 | assets-analytics | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0773 | assets-analytics | employee | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C0774 | assets-analytics | employee | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0775 | assets-analytics | employee | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0776 | assets-analytics | employee | button "Notifications" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0777 | assets-register | employee | (page) load | 00-design-inventory §Assets register; < 3 s | 881 ms → /analytics/hr/assets#register (access message shown) | WORKS |
| C0778 | assets-register | employee | (page) console errors | none | none | WORKS |
| C0779 | assets-register | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0780 | assets-register | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0781 | assets-register | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0782 | assets-register | employee | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C0783 | assets-register | employee | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0784 | assets-register | employee | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0785 | assets-register | employee | button "Notifications" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0786 | assets-requests | employee | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 906 ms → /analytics/hr/assets#requests (access message shown) | WORKS |
| C0787 | assets-requests | employee | (page) console errors | none | none | WORKS |
| C0788 | assets-requests | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0789 | assets-requests | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0790 | assets-requests | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0791 | assets-requests | employee | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C0792 | assets-requests | employee | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0793 | assets-requests | employee | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0794 | assets-requests | employee | button "Notifications" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0795 | my-assets | employee | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 913 ms → /my-assets | WORKS |
| C0796 | my-assets | employee | (page) console errors | none | none | WORKS |
| C0797 | my-assets | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0798 | my-assets | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0799 | my-assets | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0800 | my-assets | employee | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C0801 | my-assets | employee | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C0802 | my-assets | employee | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C0803 | my-assets | employee | button "Notifications" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0804 | my-assets | employee | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0805 | my-assets | employee | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0806 | my-assets | employee | button[button] "My requests 1" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0807 | my-assets | employee | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0808 | my-assets | employee | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0809 | my-assets | employee | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0810 | my-assets | employee | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0811 | my-assets | employee | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0812 | my-assets | employee | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0813 | my-assets | employee | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C0814 | my-assets-waiting | employee | (page) load | Block 7 item 8 (manager step); < 3 s | 904 ms → /my-assets?tab=waiting | WORKS |
| C0815 | my-assets-waiting | employee | (page) console errors | none | none | WORKS |
| C0816 | my-assets-waiting | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0817 | my-assets-waiting | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0818 | my-assets-waiting | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0819 | my-assets-waiting | employee | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C0820 | my-assets-waiting | employee | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C0821 | my-assets-waiting | employee | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C0822 | my-assets-waiting | employee | button "Notifications" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0823 | my-assets-waiting | employee | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0824 | my-assets-waiting | employee | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0825 | my-assets-waiting | employee | button[button] "My requests 1" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0826 | my-assets-waiting | employee | button[button] "Waiting for you 0" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0827 | asset-forms | employee | (page) load | owner list 8 Dec (#287 regression); < 3 s | 881 ms → /asset-forms | WORKS |
| C0828 | asset-forms | employee | (page) console errors | none | none | WORKS |
| C0829 | asset-forms | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0830 | asset-forms | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0831 | asset-forms | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0832 | asset-forms | employee | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C0833 | asset-forms | employee | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C0834 | asset-forms | employee | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C0835 | asset-forms | employee | button "Notifications" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C0836 | asset-forms | employee | a "Asset issuance form (single asset) AF-20261127-AC6271 · DK-05 · Sent 27 Nov 2026" | owner list 8 Dec (#287 regression) | goes to /asset-forms/c3255600d39f1623b9068bd3a | WORKS |
| C0837 | dashboard | employee | (page) load | sidebar: owner Phase 2; < 3 s | 1238 ms → /dashboard | WORKS |
| C0838 | dashboard | employee | (page) console errors | none | none | WORKS |
| C0839 | dashboard | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0840 | dashboard | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0841 | dashboard | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0842 | dashboard | employee | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0843 | dashboard | employee | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0844 | dashboard | employee | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0845 | dashboard | employee | button "Notifications" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0846 | dashboard | employee | button[button] "Break" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0847 | dashboard | employee | button[button] "Meeting" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0848 | dashboard | employee | button[button] "Call" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0849 | dashboard | employee | button "End Day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0850 | dashboard | employee | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0851 | dashboard | employee | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0852 | dashboard | employee | button[button] "0 projects you belong to" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0853 | dashboard | employee | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0854 | dashboard | employee | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0855 | dashboard | employee | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0856 | dashboard | employee | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0857 | dashboard | employee | button[button] "Open leave analysis for Emery Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0858 | dashboard | employee | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0859 | dashboard | employee | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0860 | dashboard | employee | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0861 | dashboard | employee | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0862 | dashboard | employee | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0863 | dashboard | employee | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0864 | dashboard | employee | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0865 | dashboard | employee | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0866 | dashboard | employee | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0867 | dashboard | employee | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0868 | dashboard | employee | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0869 | dashboard | employee | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0870 | dashboard | employee | button[button] "2026-12-05: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0871 | dashboard | employee | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0872 | dashboard | employee | button[button] "2026-12-07: Leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0873 | dashboard | employee | button[button] "2026-12-08: Leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0874 | dashboard | employee | button[button] "2026-12-09: Leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0875 | dashboard | employee | button[button] "2026-12-10: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0876 | dashboard | employee | button[button] "2026-12-11: Working · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0877 | dashboard | employee | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0878 | dashboard | employee | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0879 | dashboard | employee | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0880 | dashboard | employee | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0881 | dashboard | employee | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0882 | dashboard | employee | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0883 | dashboard | employee | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0884 | dashboard | employee | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0885 | dashboard | employee | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0886 | dashboard | employee | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0887 | dashboard | employee | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0888 | dashboard | employee | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0889 | dashboard | employee | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0890 | dashboard | employee | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0891 | dashboard | employee | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0892 | dashboard | employee | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0893 | dashboard | employee | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0894 | dashboard | employee | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0895 | dashboard | employee | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0896 | dashboard | employee | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0897 | dashboard | employee | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0898 | dashboard | employee | button[button] "Total present days: 6. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0899 | dashboard | employee | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0900 | dashboard | employee | button[button] "Total absent days: 1. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0901 | tickets | employee | (page) load | ; < 3 s | 882 ms → /analytics/work/tickets (access message shown) | WORKS |
| C0902 | tickets | employee | (page) console errors | none | none | WORKS |
| C0903 | tickets | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0904 | tickets | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0905 | tickets | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0906 | tickets | employee | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C0907 | tickets | employee | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C0908 | tickets | employee | button[button] "Quick access" |  | opens a dialog | WORKS |
| C0909 | tickets | employee | button "Notifications" |  | updates the page | WORKS |
| C0910 | my-team | employee | (page) load | ; < 3 s | 1325 ms → /dashboard | WORKS |
| C0911 | my-team | employee | (page) console errors | none | none | WORKS |
| C0912 | my-team | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0913 | my-team | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0914 | my-team | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0915 | my-team | employee | a "Go to dashboard" |  | enabled (external link or not probed) | WORKS |
| C0916 | my-team | employee | button "Search… Ctrl K" |  | enabled (external link or not probed) | WORKS |
| C0917 | my-team | employee | button[button] "Quick access" |  | enabled (external link or not probed) | WORKS |
| C0918 | my-team | employee | button "Notifications" |  | enabled (external link or not probed) | WORKS |
| C0919 | my-team | employee | button[button] "Break" |  | enabled (external link or not probed) | WORKS |
| C0920 | my-team | employee | button[button] "Meeting" |  | enabled (external link or not probed) | WORKS |
| C0921 | my-team | employee | button[button] "Call" |  | enabled (external link or not probed) | WORKS |
| C0922 | my-team | employee | button "End Day" |  | enabled (external link or not probed) | WORKS |
| C0923 | my-team | employee | button[button] "0 assigned to you" |  | enabled (external link or not probed) | WORKS |
| C0924 | my-team | employee | button[button] "0 your submitted work" |  | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0925 | my-team | employee | button[button] "0 projects you belong to" |  | enabled (external link or not probed) | WORKS |
| C0926 | my-team | employee | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" |  | enabled (external link or not probed) | WORKS |
| C0927 | my-team | employee | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" |  | enabled (external link or not probed) | WORKS |
| C0928 | my-team | employee | button[button] "Browse all updates" |  | enabled (external link or not probed) | WORKS |
| C0929 | my-team | employee | button[button] "Choose attendance month" |  | enabled (external link or not probed) | WORKS |
| C0930 | my-team | employee | button[button] "Open leave analysis for Emery Test" |  | enabled (external link or not probed) | WORKS |
| C0931 | my-team | employee | button[button] "Present" |  | enabled (external link or not probed) | WORKS |
| C0932 | my-team | employee | button[button] "Late / Short hours" |  | enabled (external link or not probed) | WORKS |
| C0933 | my-team | employee | button[button] "Absent / leave" |  | enabled (external link or not probed) | WORKS |
| C0934 | my-team | employee | button[button] "Half day" |  | enabled (external link or not probed) | WORKS |
| C0935 | my-team | employee | button[button] "Regularized" |  | enabled (external link or not probed) | WORKS |
| C0936 | my-team | employee | button[button] "Holiday" |  | enabled (external link or not probed) | WORKS |
| C0937 | my-team | employee | button[button] "Weekly off" |  | enabled (external link or not probed) | WORKS |
| C0938 | my-team | employee | button[button] "Needs review" |  | enabled (external link or not probed) | WORKS |
| C0939 | my-team | employee | button[button] "2026-12-01: Present · needs review" |  | enabled (external link or not probed) | WORKS |
| C0940 | my-team | employee | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" |  | enabled (external link or not probed) | WORKS |
| C0941 | my-team | employee | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" |  | enabled (external link or not probed) | WORKS |
| C0942 | my-team | employee | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" |  | enabled (external link or not probed) | WORKS |
| C0943 | my-team | employee | button[button] "2026-12-05: Present · needs review" |  | enabled (external link or not probed) | WORKS |
| C0944 | my-team | employee | button[button] "2026-12-06: Weekly off" |  | enabled (external link or not probed) | WORKS |
| C0945 | my-team | employee | button[button] "2026-12-07: Leave" |  | enabled (external link or not probed) | WORKS |
| C0946 | my-team | employee | button[button] "2026-12-08: Leave" |  | enabled (external link or not probed) | WORKS |
| C0947 | my-team | employee | button[button] "2026-12-09: Leave" |  | enabled (external link or not probed) | WORKS |
| C0948 | my-team | employee | button[button] "2026-12-10: Absent" |  | enabled (external link or not probed) | WORKS |
| C0949 | my-team | employee | button[button] "2026-12-11: Working · needs review" |  | enabled (external link or not probed) | WORKS |
| C0950 | my-team | employee | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" |  | enabled (external link or not probed) | WORKS |
| C0951 | my-team | employee | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" |  | enabled (external link or not probed) | WORKS |
| C0952 | my-team | employee | button[button] "2026-12-14: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C0953 | my-team | employee | button[button] "2026-12-15: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C0954 | my-team | employee | button[button] "2026-12-16: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C0955 | my-team | employee | button[button] "2026-12-17: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C0956 | my-team | employee | button[button] "2026-12-18: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C0957 | my-team | employee | button[button] "2026-12-19: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C0958 | my-team | employee | button[button] "2026-12-20: Weekly off" |  | enabled (external link or not probed) | WORKS |
| C0959 | my-team | employee | button[button] "2026-12-21: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C0960 | my-team | employee | button[button] "2026-12-22: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C0961 | my-team | employee | button[button] "2026-12-23: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C0962 | my-team | employee | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" |  | enabled (external link or not probed) | WORKS |
| C0963 | my-team | employee | button[button] "2026-12-25: Holiday" |  | enabled (external link or not probed) | WORKS |
| C0964 | my-team | employee | button[button] "2026-12-26: Weekly off" |  | enabled (external link or not probed) | WORKS |
| C0965 | my-team | employee | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" |  | enabled (external link or not probed) | WORKS |
| C0966 | my-team | employee | button[button] "2026-12-28: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C0967 | my-team | employee | button[button] "2026-12-29: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C0968 | my-team | employee | button[button] "2026-12-30: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C0969 | my-team | employee | button[button] "2026-12-31: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C0970 | my-team | employee | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " |  | enabled (external link or not probed) | WORKS |
| C0971 | my-team | employee | button[button] "Total present days: 6. December 2026 · Click to view days. Highlight contributin" |  | enabled (external link or not probed) | WORKS |
| C0972 | my-team | employee | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" |  | enabled (external link or not probed) | WORKS |
| C0973 | my-team | employee | button[button] "Total absent days: 1. No punch-in, no approved leave · December 2026. Highlight " |  | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0974 | sidebar | employee | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · My assets · Settings · ET Emery Test Employee | WORKS |
| C0975 | redirects | employee | /insights | retired pages redirect when switches on; Leave never retired | → /dashboard (Good evening, Emery) | WORKS |
| C0976 | redirects | employee | /team | retired pages redirect when switches on; Leave never retired | → /dashboard (Good evening, Emery) | WORKS |
| C0977 | redirects | employee | /analytics | retired pages redirect when switches on; Leave never retired | → /dashboard (Good evening, Emery) | WORKS |
| C0978 | redirects | employee | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /dashboard (Good evening, Emery) | WORKS |
| C0979 | redirects | employee | /assets | retired pages redirect when switches on; Leave never retired | → /dashboard (Good evening, Emery) | WORKS |
| C0980 | redirects | employee | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C0981 | redirects | employee | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C0982 | redirects | employee | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr (HR Management) | WORKS |
| C0983 | people | hr | (page) load | 00-design-inventory §People; < 3 s | 1143 ms → /analytics/hr/people | WORKS |
| C0984 | people | hr | (page) console errors | none | none | WORKS |
| C0985 | people | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0986 | people | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0987 | people | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0988 | people | hr | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C0989 | people | hr | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C0990 | people | hr | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C0991 | people | hr | button "Notifications" | 00-design-inventory §People | updates the page | WORKS |
| C0992 | people | hr | a "People" | 00-design-inventory §People | updates the page | WORKS |
| C0993 | people | hr | a "Attendance" | 00-design-inventory §People | goes to /analytics/hr/attendance | WORKS |
| C0994 | people | hr | a "Assets" | 00-design-inventory §People | goes to /analytics/hr/assets | WORKS |
| C0995 | people | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §People | opens a dialog | WORKS |
| C0996 | people | hr | button[button] "Department" | 00-design-inventory §People | updates the page | WORKS |
| C0997 | people | hr | button[button] "Employment type" | 00-design-inventory §People | updates the page | WORKS |
| C0998 | people | hr | input "Search employee by name" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C0999 | people | hr | button[button] "Reset" | 00-design-inventory §People | updates the page | WORKS |
| C1000 | people | hr | button[button] "Last working days 2" | 00-design-inventory §People | updates the page | WORKS |
| C1001 | people | hr | button[button] "Probation ending 0" | 00-design-inventory §People | updates the page | WORKS |
| C1002 | people | hr | button[button] "Internships / contracts ending 0" | 00-design-inventory §People | updates the page | WORKS |
| C1003 | people | hr | button[button] "Joining 3" | 00-design-inventory §People | updates the page | WORKS |
| C1004 | people | hr | button[button] "Birthdays 7" | 00-design-inventory §People | updates the page | WORKS |
| C1005 | people | hr | button[button] "Work anniversaries 3" | 00-design-inventory §People | updates the page | WORKS |
| C1006 | people | hr | button[button] "Show all 15 events" | 00-design-inventory §People | updates the page | WORKS |
| C1007 | people | hr | button[button] "Joined, left or leaving 18" | 00-design-inventory §People | already the selected option; clicking it again keeps the view | WORKS |
| C1008 | people | hr | button[button] "Everyone 42" | 00-design-inventory §People | updates the page | WORKS |
| C1009 | people | hr | button[button] "Download the list as CSV" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C1010 | att-analytics | hr | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 1425 ms → /analytics/hr/attendance#analytics | WORKS |
| C1011 | att-analytics | hr | (page) console errors | none | none | WORKS |
| C1012 | att-analytics | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1013 | att-analytics | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1014 | att-analytics | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1015 | att-analytics | hr | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C1016 | att-analytics | hr | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1017 | att-analytics | hr | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1018 | att-analytics | hr | button "Notifications" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1019 | att-analytics | hr | a "People" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/people | WORKS |
| C1020 | att-analytics | hr | a "Attendance" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance | WORKS |
| C1021 | att-analytics | hr | a "Assets" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/assets | WORKS |
| C1022 | att-analytics | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1023 | att-analytics | hr | button[button] "Department" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1024 | att-analytics | hr | button[button] "Employment type" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1025 | att-analytics | hr | input "Search employee by name" | 00-design-inventory §Attendance view 1 | loads data (1 calls) | WORKS |
| C1026 | att-analytics | hr | button[button] "Reset" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1027 | att-analytics | hr | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 1 | already the selected option; clicking it again keeps the view | WORKS |
| C1028 | att-analytics | hr | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#daily | WORKS |
| C1029 | att-analytics | hr | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 1 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1030 | att-analytics | hr | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#monthly | WORKS |
| C1031 | att-analytics | hr | button[button] "Leave balances Days left per person, from HR's sheet" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#balances | WORKS |
| C1032 | att-analytics | hr | button[button] "Import sheet HR's attendance Excel, any layout" | 00-design-inventory §Attendance view 1 | disabled: "Admin or Super Admin only" | DISABLED-WITH-REASON |
| C1033 | att-daily | hr | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 1466 ms → /analytics/hr/attendance#daily | WORKS |
| C1034 | att-daily | hr | (page) console errors | none | none | WORKS |
| C1035 | att-daily | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1036 | att-daily | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1037 | att-daily | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1038 | att-daily | hr | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C1039 | att-daily | hr | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1040 | att-daily | hr | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1041 | att-daily | hr | button "Notifications" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1042 | att-daily | hr | a "People" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/people | WORKS |
| C1043 | att-daily | hr | a "Attendance" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance | WORKS |
| C1044 | att-daily | hr | a "Assets" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/assets | WORKS |
| C1045 | att-daily | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1046 | att-daily | hr | button[button] "Department" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1047 | att-daily | hr | button[button] "Employment type" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1048 | att-daily | hr | input "Search employee by name" | 00-design-inventory §Attendance view 2 | loads data (2 calls) | WORKS |
| C1049 | att-daily | hr | button[button] "Reset" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1050 | att-daily | hr | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#analytics | WORKS |
| C1051 | att-daily | hr | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 2 | already the selected option; clicking it again keeps the view | WORKS |
| C1052 | att-daily | hr | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1053 | att-daily | hr | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#monthly | WORKS |
| C1054 | att-daily | hr | button[button] "Leave balances Days left per person, from HR's sheet" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#balances | WORKS |
| C1055 | att-daily | hr | button[button] "Import sheet HR's attendance Excel, any layout" | 00-design-inventory §Attendance view 2 | disabled: "Admin or Super Admin only" | DISABLED-WITH-REASON |
| C1056 | att-daily | hr | a "Imports" | 00-design-inventory §Attendance view 2 | goes to /attendance/import | WORKS |
| C1057 | att-daily | hr | button[button] "Download Excel" | 00-design-inventory §Attendance view 2 | disabled: "This day has not been processed yet, so there is nothing to download" | DISABLED-WITH-REASON |
| C1058 | att-daily | hr | button[button] "Previous" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1059 | att-daily | hr | button[button] "Next" | 00-design-inventory §Attendance view 2 | disabled: "This is today: there are no later days yet" | DISABLED-WITH-REASON |
| C1060 | att-daily | hr | button[button] "No record yet 39" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1061 | att-daily | hr | button[button] "Corrections waiting 8" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#requests | WORKS |
| C1062 | att-requests | hr | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 1432 ms → /analytics/hr/attendance#requests | WORKS |
| C1063 | att-requests | hr | (page) console errors | none | none | WORKS |
| C1064 | att-requests | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1065 | att-requests | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1066 | att-requests | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1067 | att-requests | hr | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C1068 | att-requests | hr | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1069 | att-requests | hr | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1070 | att-requests | hr | button "Notifications" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1071 | att-requests | hr | a "People" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/people | WORKS |
| C1072 | att-requests | hr | a "Attendance" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance | WORKS |
| C1073 | att-requests | hr | a "Assets" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/assets | WORKS |
| C1074 | att-requests | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1075 | att-requests | hr | button[button] "Department" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1076 | att-requests | hr | button[button] "Employment type" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1077 | att-requests | hr | input "Search employee by name" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C1078 | att-requests | hr | button[button] "Reset" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1079 | att-requests | hr | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#analytics | WORKS |
| C1080 | att-requests | hr | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#daily | WORKS |
| C1081 | att-requests | hr | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1082 | att-requests | hr | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#monthly | WORKS |
| C1083 | att-requests | hr | button[button] "Leave balances Days left per person, from HR's sheet" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#balances | WORKS |
| C1084 | att-requests | hr | button[button] "Import sheet HR's attendance Excel, any layout" | 00-design-inventory §Attendance view 3 | disabled: "Admin or Super Admin only" | DISABLED-WITH-REASON |
| C1085 | att-requests | hr | button[button] "Raised" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1086 | att-requests | hr | input[date] "Request for" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1087 | att-requests | hr | button[button] "Sort" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1088 | att-requests | hr | button[button] "My team" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C1089 | att-requests | hr | button[button] "All" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1090 | att-requests | hr | button[button] "Pending" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C1091 | att-requests | hr | button[button] "Approved" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1092 | att-requests | hr | button[button] "Rejected" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1093 | att-requests | hr | button[button] "All types" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C1094 | att-requests | hr | button[button] "Corrections" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C1095 | att-requests | hr | button[button] "Leave" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C1096 | att-requests | hr | button[button] "Other approvals" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C1097 | att-requests | hr | button[button] "Approve" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1098 | att-requests | hr | button[button] "Reject" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1099 | att-requests | hr | button[button] "Transfer to…" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1100 | att-monthly | hr | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 1587 ms → /analytics/hr/attendance#monthly | WORKS |
| C1101 | att-monthly | hr | (page) console errors | none | none | WORKS |
| C1102 | att-monthly | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1103 | att-monthly | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1104 | att-monthly | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1105 | att-monthly | hr | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C1106 | att-monthly | hr | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1107 | att-monthly | hr | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1108 | att-monthly | hr | button "Notifications" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1109 | att-monthly | hr | a "People" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/people | WORKS |
| C1110 | att-monthly | hr | a "Attendance" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance | WORKS |
| C1111 | att-monthly | hr | a "Assets" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/assets | WORKS |
| C1112 | att-monthly | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1113 | att-monthly | hr | button[button] "Department" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1114 | att-monthly | hr | button[button] "Employment type" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1115 | att-monthly | hr | input "Search employee by name" | 00-design-inventory §Attendance view 4 | loads data (2 calls) | WORKS |
| C1116 | att-monthly | hr | button[button] "Reset" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1117 | att-monthly | hr | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#analytics | WORKS |
| C1118 | att-monthly | hr | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#daily | WORKS |
| C1119 | att-monthly | hr | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 4 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1120 | att-monthly | hr | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C1121 | att-monthly | hr | button[button] "Leave balances Days left per person, from HR's sheet" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#balances | WORKS |
| C1122 | att-monthly | hr | button[button] "Import sheet HR's attendance Excel, any layout" | 00-design-inventory §Attendance view 4 | disabled: "Admin or Super Admin only" | DISABLED-WITH-REASON |
| C1123 | att-monthly | hr | button[button] "Summary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C1124 | att-monthly | hr | button[button] "Day by day" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1125 | att-monthly | hr | button[button] "Download for people shown" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C1126 | att-monthly | hr | button[button] "CSV package (.zip)" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C1127 | att-monthly | hr | button[button] "Previous" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C1128 | att-monthly | hr | button[button] "Next" | 00-design-inventory §Attendance view 4 | disabled: "This is this month: there are no later months yet" | DISABLED-WITH-REASON |
| C1129 | att-monthly | hr | button[button] "Open Aditya Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1130 | att-monthly | hr | button[button] "Open Alex Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1131 | att-monthly | hr | button[button] "Open Anika Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1132 | att-monthly | hr | button[button] "Open Arjun Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1133 | att-monthly | hr | button[button] "Open Bhavna Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1134 | att-monthly | hr | button[button] "Open Chetan Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1135 | att-monthly | hr | button[button] "Open Diya Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1136 | att-monthly | hr | button[button] "Open Ela Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1137 | att-monthly | hr | button[button] "Open Emery Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1138 | att-monthly | hr | button[button] "Open Farhan Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1139 | att-monthly | hr | button[button] "Open Gauri Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1140 | att-monthly | hr | button[button] "Open Hari Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1141 | att-monthly | hr | button[button] "Open Harper Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1142 | att-monthly | hr | button[button] "Open Indra Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1143 | att-monthly | hr | button[button] "Open Ishaan Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1144 | att-monthly | hr | button[button] "Open Jaya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1145 | att-monthly | hr | button[button] "Open Kavya Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1146 | att-monthly | hr | button[button] "Open Kiran Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1147 | att-monthly | hr | button[button] "Open Leela Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1148 | att-monthly | hr | button[button] "Open Manav Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1149 | att-monthly | hr | button[button] "Open Meera Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1150 | att-monthly | hr | button[button] "Open Morgan Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1151 | att-monthly | hr | button[button] "Open Neel Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1152 | att-monthly | hr | button[button] "Open Nikhil Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1153 | att-monthly | hr | button[button] "Open Nisha Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1154 | att-monthly | hr | button[button] "Open Pooja Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1155 | att-monthly | hr | button[button] "Open Pranav Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1156 | att-monthly | hr | button[button] "Open Ritu Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1157 | att-monthly | hr | button[button] "Open Riya Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1158 | att-monthly | hr | button[button] "Open Rohan Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1159 | att-monthly | hr | button[button] "Open Sahil Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1160 | att-monthly | hr | button[button] "Open Sam Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1161 | att-monthly | hr | button[button] "Open Sneha Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1162 | att-monthly | hr | button[button] "Open Tanvi Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1163 | att-monthly | hr | button[button] "Open Tara Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1164 | att-monthly | hr | button[button] "Open Taylor Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1165 | att-monthly | hr | button[button] "Open Uday Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1166 | att-monthly | hr | button[button] "Open Varun Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1167 | att-monthly | hr | button[button] "Open Vikram Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1168 | att-monthly | hr | button[button] "Open Yash Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1169 | att-monthly | hr | button[button] "Open Zoya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1170 | assets-analytics | hr | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 1467 ms → /analytics/hr/assets#analytics | WORKS |
| C1171 | assets-analytics | hr | (page) console errors | none | none | WORKS |
| C1172 | assets-analytics | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1173 | assets-analytics | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1174 | assets-analytics | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1175 | assets-analytics | hr | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C1176 | assets-analytics | hr | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1177 | assets-analytics | hr | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1178 | assets-analytics | hr | button "Notifications" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1179 | assets-analytics | hr | a "People" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/people | WORKS |
| C1180 | assets-analytics | hr | a "Attendance" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C1181 | assets-analytics | hr | a "Assets" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets | WORKS |
| C1182 | assets-analytics | hr | button[button] "All time Feb 2023 – Dec 2026" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1183 | assets-analytics | hr | button[button] "Department" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1184 | assets-analytics | hr | button[button] "Category" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1185 | assets-analytics | hr | button[button] "Asset type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1186 | assets-analytics | hr | input "Search by person, asset tag or model" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets?search=a#analytics | WORKS |
| C1187 | assets-analytics | hr | button[button] "Company" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1188 | assets-analytics | hr | button[button] "Model" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1189 | assets-analytics | hr | button[button] "Status" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1190 | assets-analytics | hr | button[button] "Owned or rented" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1191 | assets-analytics | hr | button[button] "Year added" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1192 | assets-analytics | hr | button[button] "Warranty" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1193 | assets-analytics | hr | button[button] "Age" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1194 | assets-analytics | hr | button[button] "Reset" | 00-design-inventory §Assets; owner list 8 Dec | disabled: "Nothing to reset: no filter is set" | DISABLED-WITH-REASON |
| C1195 | assets-analytics | hr | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1196 | assets-analytics | hr | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C1197 | assets-analytics | hr | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1198 | assets-analytics | hr | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#requests | WORKS |
| C1199 | assets-analytics | hr | button[button] "Asset summary Free, in use, in repair by type" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1200 | assets-analytics | hr | button[button] "Add asset New item or type" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1201 | assets-analytics | hr | button[button] "Import sheet HR's Excel workbook" | 00-design-inventory §Assets; owner list 8 Dec | disabled: "Admin or Super Admin only" | DISABLED-WITH-REASON |
| C1202 | assets-analytics | hr | button[button] "Joiner forms" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1203 | assets-analytics | hr | button[button] "Return form" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1204 | assets-analytics | hr | button[button] "Total" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C1205 | assets-analytics | hr | button[button] "Per person" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1206 | assets-analytics | hr | select "Type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1207 | assets-analytics | hr | button[button] "View in register" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1208 | assets-analytics | hr | button[button] "RAM" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C1209 | assets-analytics | hr | button[button] "Storage" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1210 | assets-analytics | hr | button[button] "Processor" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1211 | assets-analytics | hr | button[button] "Open the register" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1212 | assets-register | hr | (page) load | 00-design-inventory §Assets register; < 3 s | 1387 ms → /analytics/hr/assets#register | WORKS |
| C1213 | assets-register | hr | (page) console errors | none | none | WORKS |
| C1214 | assets-register | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1215 | assets-register | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1216 | assets-register | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1217 | assets-register | hr | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C1218 | assets-register | hr | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1219 | assets-register | hr | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1220 | assets-register | hr | button "Notifications" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1221 | assets-register | hr | a "People" | 00-design-inventory §Assets register | goes to /analytics/hr/people | WORKS |
| C1222 | assets-register | hr | a "Attendance" | 00-design-inventory §Assets register | goes to /analytics/hr/attendance | WORKS |
| C1223 | assets-register | hr | a "Assets" | 00-design-inventory §Assets register | goes to /analytics/hr/assets | WORKS |
| C1224 | assets-register | hr | button[button] "All time Feb 2023 – Dec 2026" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1225 | assets-register | hr | button[button] "Department" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1226 | assets-register | hr | button[button] "Category" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1227 | assets-register | hr | button[button] "Asset type" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1228 | assets-register | hr | input "Search by person, asset tag or model" | 00-design-inventory §Assets register | goes to /analytics/hr/assets?search=a#register | WORKS |
| C1229 | assets-register | hr | button[button] "Company" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1230 | assets-register | hr | button[button] "Model" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1231 | assets-register | hr | button[button] "Status" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1232 | assets-register | hr | button[button] "Owned or rented" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1233 | assets-register | hr | button[button] "Year added" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1234 | assets-register | hr | button[button] "Warranty" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1235 | assets-register | hr | button[button] "Age" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1236 | assets-register | hr | button[button] "Reset" | 00-design-inventory §Assets register | disabled: "Nothing to reset: no filter is set" | DISABLED-WITH-REASON |
| C1237 | assets-register | hr | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets register | goes to /analytics/hr/assets?rent=missing#register | WORKS |
| C1238 | assets-register | hr | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets register | goes to /analytics/hr/assets#analytics | WORKS |
| C1239 | assets-register | hr | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets register | already the selected option; clicking it again keeps the view | WORKS |
| C1240 | assets-register | hr | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets register | goes to /analytics/hr/assets#requests | WORKS |
| C1241 | assets-register | hr | button[button] "Asset summary Free, in use, in repair by type" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1242 | assets-register | hr | button[button] "Add asset New item or type" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1243 | assets-register | hr | button[button] "Import sheet HR's Excel workbook" | 00-design-inventory §Assets register | disabled: "Admin or Super Admin only" | DISABLED-WITH-REASON |
| C1244 | assets-register | hr | button[button] "By person" | 00-design-inventory §Assets register | already the selected option; clicking it again keeps the view | WORKS |
| C1245 | assets-register | hr | button[button] "By asset" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C1246 | assets-register | hr | button[button] "CSV" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C1247 | assets-register | hr | button[button] "Story HS-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1248 | assets-register | hr | button[button] "Story KB-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1249 | assets-register | hr | button[button] "Story L-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1250 | assets-register | hr | button[button] "Story PH-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1251 | assets-register | hr | button[button] "Story MON-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1252 | assets-register | hr | button[button] "Story CH-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1253 | assets-register | hr | button[button] "Story SIM-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1254 | assets-register | hr | button[button] "Form form for Emery Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1255 | assets-register | hr | button[button] "Story DK-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1256 | assets-register | hr | button[button] "Story L-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1257 | assets-register | hr | button[button] "Story PH-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1258 | assets-register | hr | button[button] "Story MON-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1259 | assets-register | hr | button[button] "Story CH-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1260 | assets-register | hr | button[button] "Story SIM-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1261 | assets-register | hr | button[button] "Form form for Morgan Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1262 | assets-register | hr | button[button] "Story KB-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1263 | assets-register | hr | button[button] "Story L-23" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1264 | assets-register | hr | button[button] "Story PH-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1265 | assets-register | hr | button[button] "Story MS-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1266 | assets-register | hr | button[button] "Story SIM-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1267 | assets-register | hr | button[button] "Form form for Hari Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1268 | assets-register | hr | button[button] "Story KB-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1269 | assets-register | hr | button[button] "Story L-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1270 | assets-register | hr | button[button] "Story MON-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1271 | assets-register | hr | button[button] "Story MS-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1272 | assets-register | hr | button[button] "Story CH-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1273 | assets-register | hr | button[button] "Form form for Taylor Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1274 | assets-register | hr | button[button] "Story DK-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1275 | assets-register | hr | button[button] "Story L-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1276 | assets-register | hr | button[button] "Story PH-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1277 | assets-register | hr | button[button] "Story SIM-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1278 | assets-register | hr | button[button] "Form form for Alex Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1279 | assets-register | hr | button[button] "Story HS-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1280 | assets-register | hr | button[button] "Story L-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1281 | assets-register | hr | button[button] "Story MON-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1282 | assets-register | hr | button[button] "Story CH-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1283 | assets-register | hr | button[button] "Form form for Harper Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1284 | assets-register | hr | button[button] "Story KB-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1285 | assets-register | hr | button[button] "Story L-21" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1286 | assets-register | hr | button[button] "Story PH-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1287 | assets-register | hr | button[button] "Story SIM-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1288 | assets-register | hr | button[button] "Form form for Sneha Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1289 | assets-register | hr | button[button] "Story L-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1290 | assets-register | hr | button[button] "Story MON-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1291 | assets-register | hr | button[button] "Story MS-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1292 | assets-register | hr | button[button] "Form form for Indra Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1293 | assets-register | hr | button[button] "Story L-31" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1294 | assets-register | hr | button[button] "Story PH-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1295 | assets-register | hr | button[button] "Story SIM-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1296 | assets-register | hr | button[button] "Return form for Kabir Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1297 | assets-register | hr | button[button] "Story L-32" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1298 | assets-register | hr | button[button] "Story PH-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1299 | assets-register | hr | button[button] "Story MON-14" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1300 | assets-register | hr | button[button] "Form form for Kavya Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1301 | assets-register | hr | button[button] "Story KB-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1302 | assets-register | hr | button[button] "Story L-13" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1303 | assets-register | hr | button[button] "Story MON-12" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1304 | assets-register | hr | button[button] "Form form for Kiran Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1305 | assets-register | hr | button[button] "Story KB-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1306 | assets-register | hr | button[button] "Story L-20" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1307 | assets-register | hr | button[button] "Story MON-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1308 | assets-register | hr | button[button] "Form form for Leela Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1309 | assets-register | hr | button[button] "Story HS-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1310 | assets-register | hr | button[button] "Story L-26" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1311 | assets-register | hr | button[button] "Story MS-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1312 | assets-register | hr | button[button] "Form form for Pranav Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1313 | assets-register | hr | button[button] "Story L-15" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1314 | assets-register | hr | button[button] "Story L-35" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1315 | assets-register | hr | button[button] "Story MON-15" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1316 | assets-register | hr | button[button] "Form form for Rohan Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1317 | assets-register | hr | button[button] "Story HS-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1318 | assets-register | hr | button[button] "Story L-28" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1319 | assets-register | hr | button[button] "Story MS-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1320 | assets-register | hr | button[button] "Form form for Tanvi Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1321 | assets-register | hr | button[button] "Story L-33" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1322 | assets-register | hr | button[button] "Story L-34" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1323 | assets-register | hr | button[button] "Story MON-16" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1324 | assets-register | hr | button[button] "Form form for Zoya Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1325 | assets-register | hr | button[button] "Story DK-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1326 | assets-register | hr | button[button] "Story L-30" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1327 | assets-register | hr | button[button] "Form form for Anika Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1328 | assets-register | hr | button[button] "Story PH-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1329 | assets-register | hr | button[button] "Story SIM-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1330 | assets-register | hr | button[button] "Form form for Arjun Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1331 | assets-register | hr | button[button] "Story L-22" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1332 | assets-register | hr | button[button] "Story MS-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1333 | assets-register | hr | button[button] "Form form for Gauri Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1334 | assets-register | hr | button[button] "Story L-24" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1335 | assets-register | hr | button[button] "Story MS-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1336 | assets-register | hr | button[button] "Form form for Jaya Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1337 | assets-register | hr | button[button] "Story PH-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1338 | assets-register | hr | button[button] "Story SIM-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1339 | assets-register | hr | button[button] "Return form for Lakshmi Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1340 | assets-register | hr | button[button] "Story L-25" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1341 | assets-register | hr | button[button] "Story MS-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1342 | assets-register | hr | button[button] "Form form for Manav Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1343 | assets-register | hr | button[button] "Story L-14" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1344 | assets-register | hr | button[button] "Story MON-13" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1345 | assets-register | hr | button[button] "Form form for Neel Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1346 | assets-register | hr | button[button] "Story KB-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1347 | assets-register | hr | button[button] "Story L-19" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1348 | assets-register | hr | button[button] "Form form for Nikhil Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1349 | assets-register | hr | button[button] "Story MS-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1350 | assets-register | hr | button[button] "Story MS-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1351 | assets-register | hr | button[button] "Form form for Nisha Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1352 | assets-register | hr | button[button] "Story L-16" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1353 | assets-register | hr | button[button] "Story MON-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1354 | assets-register | hr | button[button] "Form form for Pooja Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1355 | assets-register | hr | button[button] "Story HS-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1356 | assets-register | hr | button[button] "Story L-27" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1357 | assets-register | hr | button[button] "Form form for Ritu Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1358 | assets-register | hr | button[button] "Story L-12" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1359 | assets-register | hr | button[button] "Story MON-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1360 | assets-register | hr | button[button] "Form form for Riya Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1361 | assets-register | hr | button[button] "Story DK-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1362 | assets-register | hr | button[button] "Story L-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1363 | assets-register | hr | button[button] "Form form for Sam Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1364 | assets-register | hr | button[button] "Story L-17" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1365 | assets-register | hr | button[button] "Story MON-20" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1366 | assets-register | hr | button[button] "Form form for Tara Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1367 | assets-register | hr | button[button] "Story HS-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1368 | assets-register | hr | button[button] "Story L-29" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1369 | assets-register | hr | button[button] "Form form for Uday Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1370 | assets-register | hr | button[button] "Story KB-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1371 | assets-register | hr | button[button] "Form form for Aditya Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1372 | assets-register | hr | button[button] "Story KB-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1373 | assets-register | hr | button[button] "Form form for Diya Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1374 | assets-register | hr | button[button] "Story KB-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1375 | assets-register | hr | button[button] "Form form for Farhan Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1376 | assets-register | hr | button[button] "Story MON-17" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1377 | assets-register | hr | button[button] "Form form for Ishaan Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1378 | assets-register | hr | button[button] "Story L-18" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1379 | assets-register | hr | button[button] "Form form for Meera Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1380 | assets-requests | hr | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 1528 ms → /analytics/hr/assets#requests | WORKS |
| C1381 | assets-requests | hr | (page) console errors | none | none | WORKS |
| C1382 | assets-requests | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1383 | assets-requests | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1384 | assets-requests | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1385 | assets-requests | hr | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C1386 | assets-requests | hr | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1387 | assets-requests | hr | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1388 | assets-requests | hr | button "Notifications" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1389 | assets-requests | hr | a "People" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/people | WORKS |
| C1390 | assets-requests | hr | a "Attendance" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C1391 | assets-requests | hr | a "Assets" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets | WORKS |
| C1392 | assets-requests | hr | button[button] "All time Feb 2023 – Dec 2026" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1393 | assets-requests | hr | button[button] "Department" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1394 | assets-requests | hr | button[button] "Category" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1395 | assets-requests | hr | button[button] "Asset type" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1396 | assets-requests | hr | input "Search by person, asset tag or model" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets?search=a#requests | WORKS |
| C1397 | assets-requests | hr | button[button] "Company" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1398 | assets-requests | hr | button[button] "Model" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1399 | assets-requests | hr | button[button] "Status" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1400 | assets-requests | hr | button[button] "Owned or rented" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1401 | assets-requests | hr | button[button] "Year added" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1402 | assets-requests | hr | button[button] "Warranty" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1403 | assets-requests | hr | button[button] "Age" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1404 | assets-requests | hr | button[button] "Reset" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Nothing to reset: no filter is set" | DISABLED-WITH-REASON |
| C1405 | assets-requests | hr | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1406 | assets-requests | hr | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#analytics | WORKS |
| C1407 | assets-requests | hr | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1408 | assets-requests | hr | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets requests; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C1409 | assets-requests | hr | button[button] "Asset summary Free, in use, in repair by type" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1410 | assets-requests | hr | button[button] "Add asset New item or type" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1411 | assets-requests | hr | button[button] "Import sheet HR's Excel workbook" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Admin or Super Admin only" | DISABLED-WITH-REASON |
| C1412 | assets-requests | hr | a "Open employee page" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /my-assets | WORKS |
| C1413 | assets-requests | hr | button[button] "Approve TKT-032" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1414 | assets-requests | hr | button[button] "Reject TKT-032" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1415 | assets-requests | hr | button[button] "Form (Approve the request first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Approve the request first" | DISABLED-WITH-REASON |
| C1416 | assets-requests | hr | button[button] "Approve TKT-036" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1417 | assets-requests | hr | button[button] "Reject TKT-036" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1418 | assets-requests | hr | button[button] "Approve TKT-026" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1419 | assets-requests | hr | button[button] "Reject TKT-026" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1420 | assets-requests | hr | button[button] "Approve TKT-004" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1421 | assets-requests | hr | button[button] "Reject TKT-004" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1422 | assets-requests | hr | button[button] "Approve TKT-016" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1423 | assets-requests | hr | button[button] "Reject TKT-016" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1424 | assets-requests | hr | button[button] "Approve TKT-021" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1425 | assets-requests | hr | button[button] "Reject TKT-021" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1426 | assets-requests | hr | button[button] "Mark ready TKT-022" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1427 | assets-requests | hr | button[button] "Form (No asset form for Give to a colleague: Handed over moves the item)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Give to a colleague: Handed over moves the item" | DISABLED-WITH-REASON |
| C1428 | assets-requests | hr | button[button] "Handed over TKT-012" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1429 | assets-requests | hr | button[button] "Send a form for TKT-012" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1430 | assets-requests | hr | button[button] "Handed over TKT-023" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1431 | assets-requests | hr | button[button] "Mark ready TKT-007" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1432 | assets-requests | hr | a "Form AF-20261202-3955DA for TKT-007" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ce8ff468f40e859be3f87ca94 | WORKS |
| C1433 | assets-requests | hr | button[button] "Mark ready TKT-013" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1434 | assets-requests | hr | button[button] "Send a form for TKT-013" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1435 | assets-requests | hr | button[button] "Mark ready TKT-008" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1436 | assets-requests | hr | a "Form AF-20261130-90A29E for TKT-008" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cdfdc4a1299c58661c788f00a | WORKS |
| C1437 | assets-requests | hr | button[button] "Mark ready TKT-009" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1438 | assets-requests | hr | a "Form AF-20261129-DCCB67 for TKT-009" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3f810758a90608967e40a5fe | WORKS |
| C1439 | assets-requests | hr | button[button] "Mark ready TKT-010" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1440 | assets-requests | hr | a "Form AF-20261127-AC6271 for TKT-010" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3255600d39f1623b9068bd3a | WORKS |
| C1441 | assets-requests | hr | button[button] "Mark ready TKT-018" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1442 | assets-requests | hr | a "Form AF-20261127-AEE2A6 for TKT-018" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3110a6cfffbf7be8aaa1777d | WORKS |
| C1443 | assets-requests | hr | button[button] "Approve (Waiting for Morgan Demo)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Morgan Demo" | DISABLED-WITH-REASON |
| C1444 | assets-requests | hr | button[button] "Reject (Waiting for Morgan Demo)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Morgan Demo" | DISABLED-WITH-REASON |
| C1445 | assets-requests | hr | button[button] "Form (Waiting for Morgan Demo (manager) first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Morgan Demo (manager) first" | DISABLED-WITH-REASON |
| C1446 | assets-requests | hr | button[button] "Approve (Waiting for Vikram Sample)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Vikram Sample" | DISABLED-WITH-REASON |
| C1447 | assets-requests | hr | button[button] "Reject (Waiting for Vikram Sample)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Vikram Sample" | DISABLED-WITH-REASON |
| C1448 | assets-requests | hr | button[button] "Form (Waiting for Vikram Sample (manager) first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Vikram Sample (manager) first" | DISABLED-WITH-REASON |
| C1449 | assets-requests | hr | a "Form AF-20261203-E2D766 for TKT-027" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c7457a6f09ab3b05659bf89d6 | WORKS |
| C1450 | assets-requests | hr | a "Form AF-20261129-E02BA6 for TKT-028" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c5fe1af660208d890f5008426 | WORKS |
| C1451 | assets-requests | hr | button[button] "Form (Not approved: no form)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Not approved: no form" | DISABLED-WITH-REASON |
| C1452 | assets-requests | hr | button[button] "Form (Cancelled: no form)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Cancelled: no form" | DISABLED-WITH-REASON |
| C1453 | assets-requests | hr | button[button] "Form (No asset form for Lost or stolen)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Lost or stolen" | DISABLED-WITH-REASON |
| C1454 | assets-requests | hr | a "Form AF-20261106-7B61BF for TKT-011" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cefd17b3ff5b264aef4fab4ca | WORKS |
| C1455 | assets-requests | hr | a "Form AF-20261101-BDB604 for TKT-019" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c87595673cb9316cdcdfd3e75 | WORKS |
| C1456 | assets-requests | hr | a "Form AF-20261027-629802 for TKT-029" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ca85d5d9040ed5f85e49995f6 | WORKS |
| C1457 | assets-requests | hr | button[button] "Form (No asset form for Repair or damage)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Repair or damage" | DISABLED-WITH-REASON |
| C1458 | assets-requests | hr | button[button] "+ New asset forms" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1459 | assets-requests | hr | a "AF-20261203-E2D766" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c7457a6f09ab3b05659bf89d6 | WORKS |
| C1460 | assets-requests | hr | a "AF-20261202-3955DA" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ce8ff468f40e859be3f87ca94 | WORKS |
| C1461 | assets-requests | hr | a "AF-20261130-90A29E" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cdfdc4a1299c58661c788f00a | WORKS |
| C1462 | assets-requests | hr | a "AF-20261129-DCCB67" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3f810758a90608967e40a5fe | WORKS |
| C1463 | assets-requests | hr | a "AF-20261129-E02BA6" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c5fe1af660208d890f5008426 | WORKS |
| C1464 | assets-requests | hr | a "AF-20261127-AEE2A6" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3110a6cfffbf7be8aaa1777d | WORKS |
| C1465 | assets-requests | hr | a "AF-20261127-AC6271" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3255600d39f1623b9068bd3a | WORKS |
| C1466 | assets-requests | hr | a "AF-20261125-F325B3" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c6e92431c15211e5d99234811 | WORKS |
| C1467 | my-assets | hr | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 1121 ms → /my-assets | WORKS |
| C1468 | my-assets | hr | (page) console errors | none | none | WORKS |
| C1469 | my-assets | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1470 | my-assets | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1471 | my-assets | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1472 | my-assets | hr | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C1473 | my-assets | hr | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C1474 | my-assets | hr | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C1475 | my-assets | hr | button "Notifications" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1476 | my-assets | hr | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1477 | my-assets | hr | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1478 | my-assets | hr | button[button] "My requests" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1479 | my-assets | hr | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1480 | my-assets | hr | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1481 | my-assets | hr | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1482 | my-assets | hr | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1483 | my-assets | hr | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1484 | my-assets | hr | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1485 | my-assets | hr | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C1486 | my-assets-waiting | hr | (page) load | Block 7 item 8 (manager step); < 3 s | 1129 ms → /my-assets?tab=waiting | WORKS |
| C1487 | my-assets-waiting | hr | (page) console errors | none | none | WORKS |
| C1488 | my-assets-waiting | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1489 | my-assets-waiting | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1490 | my-assets-waiting | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1491 | my-assets-waiting | hr | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C1492 | my-assets-waiting | hr | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C1493 | my-assets-waiting | hr | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C1494 | my-assets-waiting | hr | button "Notifications" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1495 | my-assets-waiting | hr | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1496 | my-assets-waiting | hr | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1497 | my-assets-waiting | hr | button[button] "My requests" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1498 | my-assets-waiting | hr | button[button] "Waiting for you 0" | Block 7 item 8 (manager step) | already the selected option; clicking it again keeps the view | WORKS |
| C1499 | asset-forms | hr | (page) load | owner list 8 Dec (#287 regression); < 3 s | 1109 ms → /asset-forms | WORKS |
| C1500 | asset-forms | hr | (page) console errors | none | none | WORKS |
| C1501 | asset-forms | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1502 | asset-forms | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1503 | asset-forms | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1504 | asset-forms | hr | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C1505 | asset-forms | hr | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C1506 | asset-forms | hr | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C1507 | asset-forms | hr | button "Notifications" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C1508 | dashboard | hr | (page) load | sidebar: owner Phase 2; < 3 s | 2169 ms → /dashboard | WORKS |
| C1509 | dashboard | hr | (page) console errors | none | none | WORKS |
| C1510 | dashboard | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1511 | dashboard | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1512 | dashboard | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1513 | dashboard | hr | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1514 | dashboard | hr | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1515 | dashboard | hr | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1516 | dashboard | hr | button "Notifications" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1517 | dashboard | hr | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1518 | dashboard | hr | button[button] "11 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1519 | dashboard | hr | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1520 | dashboard | hr | button[button] "0 projects you belong to" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1521 | dashboard | hr | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1522 | dashboard | hr | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1523 | dashboard | hr | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1524 | dashboard | hr | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1525 | dashboard | hr | button[button] "Open leave analysis for Harper Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1526 | dashboard | hr | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1527 | dashboard | hr | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1528 | dashboard | hr | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1529 | dashboard | hr | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1530 | dashboard | hr | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1531 | dashboard | hr | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1532 | dashboard | hr | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1533 | dashboard | hr | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1534 | dashboard | hr | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1535 | dashboard | hr | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1536 | dashboard | hr | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1537 | dashboard | hr | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1538 | dashboard | hr | button[button] "2026-12-05: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1539 | dashboard | hr | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1540 | dashboard | hr | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1541 | dashboard | hr | button[button] "2026-12-08: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1542 | dashboard | hr | button[button] "2026-12-09: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1543 | dashboard | hr | button[button] "2026-12-10: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1544 | dashboard | hr | button[button] "2026-12-11: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1545 | dashboard | hr | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1546 | dashboard | hr | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1547 | dashboard | hr | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1548 | dashboard | hr | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1549 | dashboard | hr | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1550 | dashboard | hr | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1551 | dashboard | hr | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1552 | dashboard | hr | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1553 | dashboard | hr | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1554 | dashboard | hr | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1555 | dashboard | hr | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1556 | dashboard | hr | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1557 | dashboard | hr | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1558 | dashboard | hr | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1559 | dashboard | hr | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1560 | dashboard | hr | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1561 | dashboard | hr | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1562 | dashboard | hr | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1563 | dashboard | hr | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1564 | dashboard | hr | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1565 | dashboard | hr | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1566 | dashboard | hr | button[button] "Total present days: 7. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1567 | dashboard | hr | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1568 | dashboard | hr | button[button] "Total absent days: 2. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1569 | tickets | hr | (page) load | ; < 3 s | 1150 ms → /analytics/work/tickets (access message shown) | WORKS |
| C1570 | tickets | hr | (page) console errors | none | none | WORKS |
| C1571 | tickets | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1572 | tickets | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1573 | tickets | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1574 | tickets | hr | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C1575 | tickets | hr | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C1576 | tickets | hr | button[button] "Quick access" |  | opens a dialog | WORKS |
| C1577 | tickets | hr | button "Notifications" |  | updates the page | WORKS |
| C1578 | my-team | hr | (page) load | ; < 3 s | 1529 ms → /analytics/hr/people | WORKS |
| C1579 | my-team | hr | (page) console errors | none | none | WORKS |
| C1580 | my-team | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1581 | my-team | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1582 | my-team | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1583 | my-team | hr | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C1584 | my-team | hr | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C1585 | my-team | hr | button[button] "Quick access" |  | opens a dialog | WORKS |
| C1586 | my-team | hr | button "Notifications" |  | updates the page | WORKS |
| C1587 | my-team | hr | a "People" |  | updates the page | WORKS |
| C1588 | my-team | hr | a "Attendance" |  | goes to /analytics/hr/attendance | WORKS |
| C1589 | my-team | hr | a "Assets" |  | goes to /analytics/hr/assets | WORKS |
| C1590 | my-team | hr | button[button] "This financial year Apr – Dec 2026" |  | opens a dialog | WORKS |
| C1591 | my-team | hr | button[button] "Department" |  | updates the page | WORKS |
| C1592 | my-team | hr | button[button] "Employment type" |  | updates the page | WORKS |
| C1593 | my-team | hr | input "Search employee by name" |  | loads data (1 calls) | WORKS |
| C1594 | my-team | hr | button[button] "Reset" |  | updates the page | WORKS |
| C1595 | my-team | hr | button[button] "Last working days 2" |  | updates the page | WORKS |
| C1596 | my-team | hr | button[button] "Probation ending 0" |  | updates the page | WORKS |
| C1597 | my-team | hr | button[button] "Internships / contracts ending 0" |  | updates the page | WORKS |
| C1598 | my-team | hr | button[button] "Joining 3" |  | updates the page | WORKS |
| C1599 | my-team | hr | button[button] "Birthdays 7" |  | updates the page | WORKS |
| C1600 | my-team | hr | button[button] "Work anniversaries 3" |  | updates the page | WORKS |
| C1601 | my-team | hr | button[button] "Show all 15 events" |  | updates the page | WORKS |
| C1602 | my-team | hr | button[button] "Joined, left or leaving 18" |  | already the selected option; clicking it again keeps the view | WORKS |
| C1603 | my-team | hr | button[button] "Everyone 42" |  | updates the page | WORKS |
| C1604 | my-team | hr | button[button] "Download the list as CSV" |  | loads data (1 calls) | WORKS |
| C1605 | sidebar | hr | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · My assets · ANALYTICS · HR Management · People · Attendance · Assets · Settings · HS Harper Sample Employee | WORKS |
| C1606 | redirects | hr | /insights | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C1607 | redirects | hr | /team | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C1608 | redirects | hr | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C1609 | redirects | hr | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /analytics/hr/attendance (Attendance) | WORKS |
| C1610 | redirects | hr | /assets | retired pages redirect when switches on; Leave never retired | → /analytics/hr/assets#register (Assets) | WORKS |
| C1611 | redirects | hr | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C1612 | redirects | hr | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C1613 | redirects | hr | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C1614 | people | intern | (page) load | 00-design-inventory §People; < 3 s | 932 ms → /analytics/hr/people (access message shown) | WORKS |
| C1615 | people | intern | (page) console errors | none | none | WORKS |
| C1616 | people | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1617 | people | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1618 | people | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1619 | people | intern | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C1620 | people | intern | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C1621 | people | intern | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C1622 | people | intern | button "Notifications" | 00-design-inventory §People | updates the page | WORKS |
| C1623 | att-analytics | intern | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 911 ms → /analytics/hr/attendance#analytics (access message shown) | WORKS |
| C1624 | att-analytics | intern | (page) console errors | none | none | WORKS |
| C1625 | att-analytics | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1626 | att-analytics | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1627 | att-analytics | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1628 | att-analytics | intern | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C1629 | att-analytics | intern | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1630 | att-analytics | intern | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1631 | att-analytics | intern | button "Notifications" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1632 | att-daily | intern | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 893 ms → /analytics/hr/attendance#daily (access message shown) | WORKS |
| C1633 | att-daily | intern | (page) console errors | none | none | WORKS |
| C1634 | att-daily | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1635 | att-daily | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1636 | att-daily | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1637 | att-daily | intern | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C1638 | att-daily | intern | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1639 | att-daily | intern | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1640 | att-daily | intern | button "Notifications" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1641 | att-requests | intern | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 887 ms → /analytics/hr/attendance#requests (access message shown) | WORKS |
| C1642 | att-requests | intern | (page) console errors | none | none | WORKS |
| C1643 | att-requests | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1644 | att-requests | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1645 | att-requests | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1646 | att-requests | intern | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C1647 | att-requests | intern | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1648 | att-requests | intern | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1649 | att-requests | intern | button "Notifications" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1650 | att-monthly | intern | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 966 ms → /analytics/hr/attendance#monthly (access message shown) | WORKS |
| C1651 | att-monthly | intern | (page) console errors | none | none | WORKS |
| C1652 | att-monthly | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1653 | att-monthly | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1654 | att-monthly | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1655 | att-monthly | intern | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C1656 | att-monthly | intern | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1657 | att-monthly | intern | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1658 | att-monthly | intern | button "Notifications" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1659 | assets-analytics | intern | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 929 ms → /analytics/hr/assets#analytics (access message shown) | WORKS |
| C1660 | assets-analytics | intern | (page) console errors | none | none | WORKS |
| C1661 | assets-analytics | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1662 | assets-analytics | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1663 | assets-analytics | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1664 | assets-analytics | intern | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C1665 | assets-analytics | intern | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1666 | assets-analytics | intern | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1667 | assets-analytics | intern | button "Notifications" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1668 | assets-register | intern | (page) load | 00-design-inventory §Assets register; < 3 s | 892 ms → /analytics/hr/assets#register (access message shown) | WORKS |
| C1669 | assets-register | intern | (page) console errors | none | none | WORKS |
| C1670 | assets-register | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1671 | assets-register | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1672 | assets-register | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1673 | assets-register | intern | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C1674 | assets-register | intern | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1675 | assets-register | intern | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1676 | assets-register | intern | button "Notifications" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1677 | assets-requests | intern | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 906 ms → /analytics/hr/assets#requests (access message shown) | WORKS |
| C1678 | assets-requests | intern | (page) console errors | none | none | WORKS |
| C1679 | assets-requests | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1680 | assets-requests | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1681 | assets-requests | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1682 | assets-requests | intern | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C1683 | assets-requests | intern | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1684 | assets-requests | intern | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1685 | assets-requests | intern | button "Notifications" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1686 | my-assets | intern | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 895 ms → /my-assets | WORKS |
| C1687 | my-assets | intern | (page) console errors | none | none | WORKS |
| C1688 | my-assets | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1689 | my-assets | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1690 | my-assets | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1691 | my-assets | intern | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C1692 | my-assets | intern | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C1693 | my-assets | intern | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C1694 | my-assets | intern | button "Notifications" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1695 | my-assets | intern | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1696 | my-assets | intern | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1697 | my-assets | intern | button[button] "My requests 1" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1698 | my-assets | intern | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1699 | my-assets | intern | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1700 | my-assets | intern | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1701 | my-assets | intern | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1702 | my-assets | intern | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1703 | my-assets | intern | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1704 | my-assets | intern | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C1705 | my-assets-waiting | intern | (page) load | Block 7 item 8 (manager step); < 3 s | 902 ms → /my-assets?tab=waiting | WORKS |
| C1706 | my-assets-waiting | intern | (page) console errors | none | none | WORKS |
| C1707 | my-assets-waiting | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1708 | my-assets-waiting | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1709 | my-assets-waiting | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1710 | my-assets-waiting | intern | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C1711 | my-assets-waiting | intern | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C1712 | my-assets-waiting | intern | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C1713 | my-assets-waiting | intern | button "Notifications" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1714 | my-assets-waiting | intern | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1715 | my-assets-waiting | intern | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1716 | my-assets-waiting | intern | button[button] "My requests 1" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1717 | my-assets-waiting | intern | button[button] "Waiting for you 0" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1718 | asset-forms | intern | (page) load | owner list 8 Dec (#287 regression); < 3 s | 881 ms → /asset-forms | WORKS |
| C1719 | asset-forms | intern | (page) console errors | none | none | WORKS |
| C1720 | asset-forms | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1721 | asset-forms | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1722 | asset-forms | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1723 | asset-forms | intern | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C1724 | asset-forms | intern | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C1725 | asset-forms | intern | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C1726 | asset-forms | intern | button "Notifications" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C1727 | dashboard | intern | (page) load | sidebar: owner Phase 2; < 3 s | 1230 ms → /dashboard | WORKS |
| C1728 | dashboard | intern | (page) console errors | none | none | WORKS |
| C1729 | dashboard | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1730 | dashboard | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1731 | dashboard | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1732 | dashboard | intern | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1733 | dashboard | intern | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1734 | dashboard | intern | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1735 | dashboard | intern | button "Notifications" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1736 | dashboard | intern | button[button] "Break" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1737 | dashboard | intern | button[button] "Meeting" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1738 | dashboard | intern | button[button] "Call" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1739 | dashboard | intern | button "End Day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1740 | dashboard | intern | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1741 | dashboard | intern | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1742 | dashboard | intern | button[button] "0 projects you belong to" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1743 | dashboard | intern | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1744 | dashboard | intern | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1745 | dashboard | intern | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1746 | dashboard | intern | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1747 | dashboard | intern | button[button] "Open leave analysis for Indra Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1748 | dashboard | intern | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1749 | dashboard | intern | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1750 | dashboard | intern | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1751 | dashboard | intern | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1752 | dashboard | intern | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1753 | dashboard | intern | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1754 | dashboard | intern | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1755 | dashboard | intern | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1756 | dashboard | intern | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1757 | dashboard | intern | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1758 | dashboard | intern | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1759 | dashboard | intern | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1760 | dashboard | intern | button[button] "2026-12-05: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1761 | dashboard | intern | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1762 | dashboard | intern | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1763 | dashboard | intern | button[button] "2026-12-08: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1764 | dashboard | intern | button[button] "2026-12-09: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1765 | dashboard | intern | button[button] "2026-12-10: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1766 | dashboard | intern | button[button] "2026-12-11: Working · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1767 | dashboard | intern | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1768 | dashboard | intern | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1769 | dashboard | intern | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1770 | dashboard | intern | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1771 | dashboard | intern | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1772 | dashboard | intern | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1773 | dashboard | intern | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1774 | dashboard | intern | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1775 | dashboard | intern | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1776 | dashboard | intern | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1777 | dashboard | intern | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1778 | dashboard | intern | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1779 | dashboard | intern | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1780 | dashboard | intern | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1781 | dashboard | intern | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1782 | dashboard | intern | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1783 | dashboard | intern | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1784 | dashboard | intern | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1785 | dashboard | intern | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1786 | dashboard | intern | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1787 | dashboard | intern | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1788 | dashboard | intern | button[button] "Total present days: 8. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1789 | dashboard | intern | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1790 | dashboard | intern | button[button] "Total absent days: 2. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1791 | tickets | intern | (page) load | ; < 3 s | 890 ms → /analytics/work/tickets (access message shown) | WORKS |
| C1792 | tickets | intern | (page) console errors | none | none | WORKS |
| C1793 | tickets | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1794 | tickets | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1795 | tickets | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1796 | tickets | intern | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C1797 | tickets | intern | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C1798 | tickets | intern | button[button] "Quick access" |  | opens a dialog | WORKS |
| C1799 | tickets | intern | button "Notifications" |  | updates the page | WORKS |
| C1800 | my-team | intern | (page) load | ; < 3 s | 1350 ms → /dashboard | WORKS |
| C1801 | my-team | intern | (page) console errors | none | none | WORKS |
| C1802 | my-team | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1803 | my-team | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1804 | my-team | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1805 | my-team | intern | a "Go to dashboard" |  | enabled (external link or not probed) | WORKS |
| C1806 | my-team | intern | button "Search… Ctrl K" |  | enabled (external link or not probed) | WORKS |
| C1807 | my-team | intern | button[button] "Quick access" |  | enabled (external link or not probed) | WORKS |
| C1808 | my-team | intern | button "Notifications" |  | enabled (external link or not probed) | WORKS |
| C1809 | my-team | intern | button[button] "Break" |  | enabled (external link or not probed) | WORKS |
| C1810 | my-team | intern | button[button] "Meeting" |  | enabled (external link or not probed) | WORKS |
| C1811 | my-team | intern | button[button] "Call" |  | enabled (external link or not probed) | WORKS |
| C1812 | my-team | intern | button "End Day" |  | enabled (external link or not probed) | WORKS |
| C1813 | my-team | intern | button[button] "0 assigned to you" |  | enabled (external link or not probed) | WORKS |
| C1814 | my-team | intern | button[button] "0 your submitted work" |  | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1815 | my-team | intern | button[button] "0 projects you belong to" |  | enabled (external link or not probed) | WORKS |
| C1816 | my-team | intern | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" |  | enabled (external link or not probed) | WORKS |
| C1817 | my-team | intern | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" |  | enabled (external link or not probed) | WORKS |
| C1818 | my-team | intern | button[button] "Browse all updates" |  | enabled (external link or not probed) | WORKS |
| C1819 | my-team | intern | button[button] "Choose attendance month" |  | enabled (external link or not probed) | WORKS |
| C1820 | my-team | intern | button[button] "Open leave analysis for Indra Test" |  | enabled (external link or not probed) | WORKS |
| C1821 | my-team | intern | button[button] "Present" |  | enabled (external link or not probed) | WORKS |
| C1822 | my-team | intern | button[button] "Late / Short hours" |  | enabled (external link or not probed) | WORKS |
| C1823 | my-team | intern | button[button] "Absent / leave" |  | enabled (external link or not probed) | WORKS |
| C1824 | my-team | intern | button[button] "Half day" |  | enabled (external link or not probed) | WORKS |
| C1825 | my-team | intern | button[button] "Regularized" |  | enabled (external link or not probed) | WORKS |
| C1826 | my-team | intern | button[button] "Holiday" |  | enabled (external link or not probed) | WORKS |
| C1827 | my-team | intern | button[button] "Weekly off" |  | enabled (external link or not probed) | WORKS |
| C1828 | my-team | intern | button[button] "Needs review" |  | enabled (external link or not probed) | WORKS |
| C1829 | my-team | intern | button[button] "2026-12-01: Present · needs review" |  | enabled (external link or not probed) | WORKS |
| C1830 | my-team | intern | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" |  | enabled (external link or not probed) | WORKS |
| C1831 | my-team | intern | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" |  | enabled (external link or not probed) | WORKS |
| C1832 | my-team | intern | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" |  | enabled (external link or not probed) | WORKS |
| C1833 | my-team | intern | button[button] "2026-12-05: Present · needs review" |  | enabled (external link or not probed) | WORKS |
| C1834 | my-team | intern | button[button] "2026-12-06: Weekly off" |  | enabled (external link or not probed) | WORKS |
| C1835 | my-team | intern | button[button] "2026-12-07: Present · needs review" |  | enabled (external link or not probed) | WORKS |
| C1836 | my-team | intern | button[button] "2026-12-08: Present · needs review" |  | enabled (external link or not probed) | WORKS |
| C1837 | my-team | intern | button[button] "2026-12-09: Absent" |  | enabled (external link or not probed) | WORKS |
| C1838 | my-team | intern | button[button] "2026-12-10: Absent" |  | enabled (external link or not probed) | WORKS |
| C1839 | my-team | intern | button[button] "2026-12-11: Working · needs review" |  | enabled (external link or not probed) | WORKS |
| C1840 | my-team | intern | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" |  | enabled (external link or not probed) | WORKS |
| C1841 | my-team | intern | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" |  | enabled (external link or not probed) | WORKS |
| C1842 | my-team | intern | button[button] "2026-12-14: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C1843 | my-team | intern | button[button] "2026-12-15: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C1844 | my-team | intern | button[button] "2026-12-16: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C1845 | my-team | intern | button[button] "2026-12-17: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C1846 | my-team | intern | button[button] "2026-12-18: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C1847 | my-team | intern | button[button] "2026-12-19: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C1848 | my-team | intern | button[button] "2026-12-20: Weekly off" |  | enabled (external link or not probed) | WORKS |
| C1849 | my-team | intern | button[button] "2026-12-21: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C1850 | my-team | intern | button[button] "2026-12-22: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C1851 | my-team | intern | button[button] "2026-12-23: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C1852 | my-team | intern | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" |  | enabled (external link or not probed) | WORKS |
| C1853 | my-team | intern | button[button] "2026-12-25: Holiday" |  | enabled (external link or not probed) | WORKS |
| C1854 | my-team | intern | button[button] "2026-12-26: Weekly off" |  | enabled (external link or not probed) | WORKS |
| C1855 | my-team | intern | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" |  | enabled (external link or not probed) | WORKS |
| C1856 | my-team | intern | button[button] "2026-12-28: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C1857 | my-team | intern | button[button] "2026-12-29: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C1858 | my-team | intern | button[button] "2026-12-30: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C1859 | my-team | intern | button[button] "2026-12-31: future working day, apply leave available" |  | enabled (external link or not probed) | WORKS |
| C1860 | my-team | intern | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " |  | enabled (external link or not probed) | WORKS |
| C1861 | my-team | intern | button[button] "Total present days: 8. December 2026 · Click to view days. Highlight contributin" |  | enabled (external link or not probed) | WORKS |
| C1862 | my-team | intern | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" |  | enabled (external link or not probed) | WORKS |
| C1863 | my-team | intern | button[button] "Total absent days: 2. No punch-in, no approved leave · December 2026. Highlight " |  | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1864 | sidebar | intern | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · My assets · Settings · IT Indra Test Intern | WORKS |
| C1865 | redirects | intern | /insights | retired pages redirect when switches on; Leave never retired | → /dashboard (Good evening, Indra) | WORKS |
| C1866 | redirects | intern | /team | retired pages redirect when switches on; Leave never retired | → /dashboard (Good evening, Indra) | WORKS |
| C1867 | redirects | intern | /analytics | retired pages redirect when switches on; Leave never retired | → /dashboard (Good evening, Indra) | WORKS |
| C1868 | redirects | intern | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /dashboard (Good evening, Indra) | WORKS |
| C1869 | redirects | intern | /assets | retired pages redirect when switches on; Leave never retired | → /dashboard (Good evening, Indra) | WORKS |
| C1870 | redirects | intern | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C1871 | redirects | intern | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C1872 | redirects | intern | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr (HR Management) | WORKS |
| C1873 | people | manager | (page) load | 00-design-inventory §People; < 3 s | 1176 ms → /analytics/hr/people | WORKS |
| C1874 | people | manager | (page) console errors | none | none | WORKS |
| C1875 | people | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1876 | people | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1877 | people | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1878 | people | manager | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C1879 | people | manager | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C1880 | people | manager | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C1881 | people | manager | button "Notifications" | 00-design-inventory §People | updates the page | WORKS |
| C1882 | people | manager | a "People" | 00-design-inventory §People | updates the page | WORKS |
| C1883 | people | manager | a "Attendance" | 00-design-inventory §People | goes to /analytics/hr/attendance | WORKS |
| C1884 | people | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §People | opens a dialog | WORKS |
| C1885 | people | manager | button[button] "Department" | 00-design-inventory §People | updates the page | WORKS |
| C1886 | people | manager | button[button] "Employment type" | 00-design-inventory §People | updates the page | WORKS |
| C1887 | people | manager | input "Search employee by name" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C1888 | people | manager | button[button] "Reset" | 00-design-inventory §People | updates the page | WORKS |
| C1889 | people | manager | button[button] "Last working days 1" | 00-design-inventory §People | updates the page | WORKS |
| C1890 | people | manager | button[button] "Probation ending 0" | 00-design-inventory §People | updates the page | WORKS |
| C1891 | people | manager | button[button] "Internships / contracts ending 0" | 00-design-inventory §People | updates the page | WORKS |
| C1892 | people | manager | button[button] "Joining 0" | 00-design-inventory §People | updates the page | WORKS |
| C1893 | people | manager | button[button] "Birthdays 0" | 00-design-inventory §People | updates the page | WORKS |
| C1894 | people | manager | button[button] "Work anniversaries 1" | 00-design-inventory §People | updates the page | WORKS |
| C1895 | people | manager | button[button] "Joined, left or leaving 5" | 00-design-inventory §People | already the selected option; clicking it again keeps the view | WORKS |
| C1896 | people | manager | button[button] "Everyone 11" | 00-design-inventory §People | updates the page | WORKS |
| C1897 | att-analytics | manager | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 1266 ms → /analytics/hr/attendance#analytics | WORKS |
| C1898 | att-analytics | manager | (page) console errors | none | none | WORKS |
| C1899 | att-analytics | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1900 | att-analytics | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1901 | att-analytics | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1902 | att-analytics | manager | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C1903 | att-analytics | manager | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1904 | att-analytics | manager | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1905 | att-analytics | manager | button "Notifications" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1906 | att-analytics | manager | a "People" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/people | WORKS |
| C1907 | att-analytics | manager | a "Attendance" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance | WORKS |
| C1908 | att-analytics | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1909 | att-analytics | manager | button[button] "Department" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1910 | att-analytics | manager | button[button] "Employment type" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1911 | att-analytics | manager | input "Search employee by name" | 00-design-inventory §Attendance view 1 | loads data (1 calls) | WORKS |
| C1912 | att-analytics | manager | button[button] "Reset" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1913 | att-analytics | manager | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 1 | already the selected option; clicking it again keeps the view | WORKS |
| C1914 | att-analytics | manager | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#daily | WORKS |
| C1915 | att-analytics | manager | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 1 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1916 | att-analytics | manager | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#monthly | WORKS |
| C1917 | att-daily | manager | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 1360 ms → /analytics/hr/attendance#daily | WORKS |
| C1918 | att-daily | manager | (page) console errors | none | none | WORKS |
| C1919 | att-daily | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1920 | att-daily | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1921 | att-daily | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1922 | att-daily | manager | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C1923 | att-daily | manager | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1924 | att-daily | manager | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1925 | att-daily | manager | button "Notifications" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1926 | att-daily | manager | a "People" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/people | WORKS |
| C1927 | att-daily | manager | a "Attendance" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance | WORKS |
| C1928 | att-daily | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1929 | att-daily | manager | button[button] "Department" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1930 | att-daily | manager | button[button] "Employment type" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1931 | att-daily | manager | input "Search employee by name" | 00-design-inventory §Attendance view 2 | loads data (2 calls) | WORKS |
| C1932 | att-daily | manager | button[button] "Reset" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1933 | att-daily | manager | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#analytics | WORKS |
| C1934 | att-daily | manager | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 2 | already the selected option; clicking it again keeps the view | WORKS |
| C1935 | att-daily | manager | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1936 | att-daily | manager | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#monthly | WORKS |
| C1937 | att-daily | manager | button[button] "Previous" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1938 | att-daily | manager | button[button] "Next" | 00-design-inventory §Attendance view 2 | disabled: "This is today: there are no later days yet" | DISABLED-WITH-REASON |
| C1939 | att-daily | manager | button[button] "No record yet 11" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1940 | att-daily | manager | button[button] "Corrections waiting 1" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#requests | WORKS |
| C1941 | att-requests | manager | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 1280 ms → /analytics/hr/attendance#requests | WORKS |
| C1942 | att-requests | manager | (page) console errors | none | none | WORKS |
| C1943 | att-requests | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1944 | att-requests | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1945 | att-requests | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1946 | att-requests | manager | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C1947 | att-requests | manager | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1948 | att-requests | manager | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1949 | att-requests | manager | button "Notifications" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1950 | att-requests | manager | a "People" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/people | WORKS |
| C1951 | att-requests | manager | a "Attendance" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance | WORKS |
| C1952 | att-requests | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1953 | att-requests | manager | button[button] "Department" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1954 | att-requests | manager | button[button] "Employment type" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1955 | att-requests | manager | input "Search employee by name" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C1956 | att-requests | manager | button[button] "Reset" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1957 | att-requests | manager | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#analytics | WORKS |
| C1958 | att-requests | manager | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#daily | WORKS |
| C1959 | att-requests | manager | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1960 | att-requests | manager | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#monthly | WORKS |
| C1961 | att-requests | manager | button[button] "Raised" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1962 | att-requests | manager | input[date] "Request for" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1963 | att-requests | manager | button[button] "Sort" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1964 | att-requests | manager | button[button] "My team" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C1965 | att-requests | manager | button[button] "All" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1966 | att-requests | manager | button[button] "Pending" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C1967 | att-requests | manager | button[button] "Approved" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1968 | att-requests | manager | button[button] "Rejected" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1969 | att-requests | manager | button[button] "All types" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C1970 | att-requests | manager | button[button] "Corrections" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C1971 | att-requests | manager | button[button] "Leave" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C1972 | att-requests | manager | button[button] "Other approvals" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C1973 | att-requests | manager | button[button] "Approve" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1974 | att-requests | manager | button[button] "Reject" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1975 | att-requests | manager | button[button] "Transfer to…" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1976 | att-monthly | manager | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 1353 ms → /analytics/hr/attendance#monthly | WORKS |
| C1977 | att-monthly | manager | (page) console errors | none | none | WORKS |
| C1978 | att-monthly | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1979 | att-monthly | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1980 | att-monthly | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1981 | att-monthly | manager | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C1982 | att-monthly | manager | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1983 | att-monthly | manager | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1984 | att-monthly | manager | button "Notifications" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1985 | att-monthly | manager | a "People" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/people | WORKS |
| C1986 | att-monthly | manager | a "Attendance" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance | WORKS |
| C1987 | att-monthly | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1988 | att-monthly | manager | button[button] "Department" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1989 | att-monthly | manager | button[button] "Employment type" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1990 | att-monthly | manager | input "Search employee by name" | 00-design-inventory §Attendance view 4 | loads data (2 calls) | WORKS |
| C1991 | att-monthly | manager | button[button] "Reset" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1992 | att-monthly | manager | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#analytics | WORKS |
| C1993 | att-monthly | manager | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#daily | WORKS |
| C1994 | att-monthly | manager | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 4 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1995 | att-monthly | manager | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C1996 | att-monthly | manager | button[button] "Summary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C1997 | att-monthly | manager | button[button] "Day by day" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1998 | att-monthly | manager | button[button] "Download for people shown" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C1999 | att-monthly | manager | button[button] "CSV package (.zip)" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C2000 | att-monthly | manager | button[button] "Previous" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C2001 | att-monthly | manager | button[button] "Next" | 00-design-inventory §Attendance view 4 | disabled: "This is this month: there are no later months yet" | DISABLED-WITH-REASON |
| C2002 | att-monthly | manager | button[button] "Open Emery Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2003 | att-monthly | manager | button[button] "Open Indra Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2004 | att-monthly | manager | button[button] "Open Ishaan Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2005 | att-monthly | manager | button[button] "Open Kavya Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2006 | att-monthly | manager | button[button] "Open Kiran Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2007 | att-monthly | manager | button[button] "Open Neel Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2008 | att-monthly | manager | button[button] "Open Pooja Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2009 | att-monthly | manager | button[button] "Open Riya Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2010 | att-monthly | manager | button[button] "Open Rohan Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2011 | att-monthly | manager | button[button] "Open Taylor Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2012 | att-monthly | manager | button[button] "Open Zoya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2013 | assets-analytics | manager | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 1291 ms → /analytics/hr/people | WORKS |
| C2014 | assets-analytics | manager | (page) console errors | none | none | WORKS |
| C2015 | assets-analytics | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2016 | assets-analytics | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2017 | assets-analytics | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2018 | assets-analytics | manager | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C2019 | assets-analytics | manager | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2020 | assets-analytics | manager | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2021 | assets-analytics | manager | button "Notifications" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2022 | assets-analytics | manager | a "People" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2023 | assets-analytics | manager | a "Attendance" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C2024 | assets-analytics | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2025 | assets-analytics | manager | button[button] "Department" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2026 | assets-analytics | manager | button[button] "Employment type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2027 | assets-analytics | manager | input "Search employee by name" | 00-design-inventory §Assets; owner list 8 Dec | loads data (1 calls) | WORKS |
| C2028 | assets-analytics | manager | button[button] "Reset" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2029 | assets-analytics | manager | button[button] "Last working days 1" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2030 | assets-analytics | manager | button[button] "Probation ending 0" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2031 | assets-analytics | manager | button[button] "Internships / contracts ending 0" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2032 | assets-analytics | manager | button[button] "Joining 0" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2033 | assets-analytics | manager | button[button] "Birthdays 0" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2034 | assets-analytics | manager | button[button] "Work anniversaries 1" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2035 | assets-analytics | manager | button[button] "Joined, left or leaving 5" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C2036 | assets-analytics | manager | button[button] "Everyone 11" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2037 | assets-register | manager | (page) load | 00-design-inventory §Assets register; < 3 s | 1288 ms → /analytics/hr/people | WORKS |
| C2038 | assets-register | manager | (page) console errors | none | none | WORKS |
| C2039 | assets-register | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2040 | assets-register | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2041 | assets-register | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2042 | assets-register | manager | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C2043 | assets-register | manager | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2044 | assets-register | manager | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2045 | assets-register | manager | button "Notifications" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2046 | assets-register | manager | a "People" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2047 | assets-register | manager | a "Attendance" | 00-design-inventory §Assets register | goes to /analytics/hr/attendance | WORKS |
| C2048 | assets-register | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2049 | assets-register | manager | button[button] "Department" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2050 | assets-register | manager | button[button] "Employment type" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2051 | assets-register | manager | input "Search employee by name" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C2052 | assets-register | manager | button[button] "Reset" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2053 | assets-register | manager | button[button] "Last working days 1" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2054 | assets-register | manager | button[button] "Probation ending 0" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2055 | assets-register | manager | button[button] "Internships / contracts ending 0" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2056 | assets-register | manager | button[button] "Joining 0" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2057 | assets-register | manager | button[button] "Birthdays 0" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2058 | assets-register | manager | button[button] "Work anniversaries 1" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2059 | assets-register | manager | button[button] "Joined, left or leaving 5" | 00-design-inventory §Assets register | already the selected option; clicking it again keeps the view | WORKS |
| C2060 | assets-register | manager | button[button] "Everyone 11" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2061 | assets-requests | manager | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 1293 ms → /analytics/hr/people | WORKS |
| C2062 | assets-requests | manager | (page) console errors | none | none | WORKS |
| C2063 | assets-requests | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2064 | assets-requests | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2065 | assets-requests | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2066 | assets-requests | manager | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C2067 | assets-requests | manager | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2068 | assets-requests | manager | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2069 | assets-requests | manager | button "Notifications" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2070 | assets-requests | manager | a "People" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2071 | assets-requests | manager | a "Attendance" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C2072 | assets-requests | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2073 | assets-requests | manager | button[button] "Department" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2074 | assets-requests | manager | button[button] "Employment type" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2075 | assets-requests | manager | input "Search employee by name" | 00-design-inventory §Assets requests; owner list 8 Dec | loads data (1 calls) | WORKS |
| C2076 | assets-requests | manager | button[button] "Reset" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2077 | assets-requests | manager | button[button] "Last working days 1" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2078 | assets-requests | manager | button[button] "Probation ending 0" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2079 | assets-requests | manager | button[button] "Internships / contracts ending 0" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2080 | assets-requests | manager | button[button] "Joining 0" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2081 | assets-requests | manager | button[button] "Birthdays 0" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2082 | assets-requests | manager | button[button] "Work anniversaries 1" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2083 | assets-requests | manager | button[button] "Joined, left or leaving 5" | 00-design-inventory §Assets requests; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C2084 | assets-requests | manager | button[button] "Everyone 11" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2085 | my-assets | manager | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 1233 ms → /my-assets | WORKS |
| C2086 | my-assets | manager | (page) console errors | none | none | WORKS |
| C2087 | my-assets | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2088 | my-assets | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2089 | my-assets | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2090 | my-assets | manager | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C2091 | my-assets | manager | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C2092 | my-assets | manager | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C2093 | my-assets | manager | button "Notifications" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2094 | my-assets | manager | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2095 | my-assets | manager | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2096 | my-assets | manager | button[button] "My requests" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2097 | my-assets | manager | button[button] "Waiting for you 4" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2098 | my-assets | manager | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2099 | my-assets | manager | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2100 | my-assets | manager | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2101 | my-assets | manager | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2102 | my-assets | manager | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2103 | my-assets | manager | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2104 | my-assets | manager | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C2105 | my-assets-waiting | manager | (page) load | Block 7 item 8 (manager step); < 3 s | 1152 ms → /my-assets?tab=waiting | WORKS |
| C2106 | my-assets-waiting | manager | (page) console errors | none | none | WORKS |
| C2107 | my-assets-waiting | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2108 | my-assets-waiting | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2109 | my-assets-waiting | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2110 | my-assets-waiting | manager | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C2111 | my-assets-waiting | manager | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C2112 | my-assets-waiting | manager | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C2113 | my-assets-waiting | manager | button "Notifications" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2114 | my-assets-waiting | manager | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2115 | my-assets-waiting | manager | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2116 | my-assets-waiting | manager | button[button] "My requests" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2117 | my-assets-waiting | manager | button[button] "Waiting for you 4" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2118 | my-assets-waiting | manager | textarea "Note for TKT-001" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2119 | my-assets-waiting | manager | button[button] "Approve TKT-001" | Block 7 item 8 (manager step) | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2120 | my-assets-waiting | manager | button[button] "Not approve TKT-001" | Block 7 item 8 (manager step) | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2121 | my-assets-waiting | manager | textarea "Note for TKT-015" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2122 | my-assets-waiting | manager | button[button] "Approve TKT-015" | Block 7 item 8 (manager step) | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2123 | my-assets-waiting | manager | button[button] "Not approve TKT-015" | Block 7 item 8 (manager step) | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2124 | my-assets-waiting | manager | textarea "Note for TKT-002" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2125 | my-assets-waiting | manager | button[button] "Approve TKT-002" | Block 7 item 8 (manager step) | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2126 | my-assets-waiting | manager | button[button] "Not approve TKT-002" | Block 7 item 8 (manager step) | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2127 | my-assets-waiting | manager | textarea "Note for TKT-020" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2128 | my-assets-waiting | manager | button[button] "Approve TKT-020" | Block 7 item 8 (manager step) | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2129 | my-assets-waiting | manager | button[button] "Not approve TKT-020" | Block 7 item 8 (manager step) | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2130 | asset-forms | manager | (page) load | owner list 8 Dec (#287 regression); < 3 s | 1166 ms → /asset-forms | WORKS |
| C2131 | asset-forms | manager | (page) console errors | none | none | WORKS |
| C2132 | asset-forms | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2133 | asset-forms | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2134 | asset-forms | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2135 | asset-forms | manager | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C2136 | asset-forms | manager | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C2137 | asset-forms | manager | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C2138 | asset-forms | manager | button "Notifications" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C2139 | dashboard | manager | (page) load | sidebar: owner Phase 2; < 3 s | 2174 ms → /dashboard | WORKS |
| C2140 | dashboard | manager | (page) console errors | none | none | WORKS |
| C2141 | dashboard | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2142 | dashboard | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2143 | dashboard | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2144 | dashboard | manager | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2145 | dashboard | manager | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2146 | dashboard | manager | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2147 | dashboard | manager | button "Notifications" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2148 | dashboard | manager | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2149 | dashboard | manager | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2150 | dashboard | manager | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2151 | dashboard | manager | button[button] "0 waiting for your approval" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2152 | dashboard | manager | button[button] "0 active company projects" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2153 | dashboard | manager | button[button] "4 waiting for your decision" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2154 | dashboard | manager | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2155 | dashboard | manager | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2156 | dashboard | manager | button[button] "Create announcement" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2157 | dashboard | manager | button[button] "Edit latest announcement" | sidebar: owner Phase 2 | disabled: "Edit latest announcement" | DISABLED-WITH-REASON |
| C2158 | dashboard | manager | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2159 | dashboard | manager | button[button] "Filter attendance calendar by employee name" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2160 | dashboard | manager | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2161 | dashboard | manager | button[button] "Open leave analysis for Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2162 | dashboard | manager | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2163 | dashboard | manager | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2164 | dashboard | manager | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2165 | dashboard | manager | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2166 | dashboard | manager | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2167 | dashboard | manager | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2168 | dashboard | manager | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2169 | dashboard | manager | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2170 | dashboard | manager | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2171 | dashboard | manager | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2172 | dashboard | manager | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2173 | dashboard | manager | button[button] "2026-12-04: Late · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2174 | dashboard | manager | button[button] "2026-12-05: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2175 | dashboard | manager | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2176 | dashboard | manager | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2177 | dashboard | manager | button[button] "2026-12-08: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2178 | dashboard | manager | button[button] "2026-12-09: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2179 | dashboard | manager | button[button] "2026-12-10: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2180 | dashboard | manager | button[button] "2026-12-11: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2181 | dashboard | manager | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2182 | dashboard | manager | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2183 | dashboard | manager | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2184 | dashboard | manager | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2185 | dashboard | manager | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2186 | dashboard | manager | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2187 | dashboard | manager | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2188 | dashboard | manager | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2189 | dashboard | manager | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2190 | dashboard | manager | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2191 | dashboard | manager | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2192 | dashboard | manager | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2193 | dashboard | manager | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2194 | dashboard | manager | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2195 | dashboard | manager | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2196 | dashboard | manager | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2197 | dashboard | manager | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2198 | dashboard | manager | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2199 | dashboard | manager | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2200 | dashboard | manager | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2201 | dashboard | manager | button[button] "Total late marks: 1. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2202 | dashboard | manager | button[button] "Total present days: 6. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2203 | dashboard | manager | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2204 | dashboard | manager | button[button] "Total absent days: 3. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2205 | dashboard | manager | button[button] "Show KPIs" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2206 | dashboard | manager | button[button] "What colours mean" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2207 | dashboard | manager | button[button] "MD Morgan Demo · Engineering ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2208 | dashboard | manager | button[button] "Month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2209 | dashboard | manager | button[button] "TIME Any time ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2210 | dashboard | manager | button[button] "COLOURS All ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2211 | dashboard | manager | button[button] "All days" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2212 | dashboard | manager | button[button] "1–15" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2213 | dashboard | manager | button[button] "16–31" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2214 | dashboard | manager | button[button] "1 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2215 | dashboard | manager | button[button] "2 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2216 | dashboard | manager | button[button] "3 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2217 | dashboard | manager | button[button] "4 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2218 | dashboard | manager | button[button] "5 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2219 | dashboard | manager | button[button] "6 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2220 | dashboard | manager | button[button] "7 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2221 | dashboard | manager | button[button] "8 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2222 | dashboard | manager | button[button] "9 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2223 | dashboard | manager | button[button] "10 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2224 | dashboard | manager | button[button] "11 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2225 | dashboard | manager | button[button] "12 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2226 | dashboard | manager | button[button] "13 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2227 | dashboard | manager | button[button] "14 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2228 | dashboard | manager | button[button] "15 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2229 | dashboard | manager | button[button] "16 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2230 | dashboard | manager | button[button] "17 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2231 | dashboard | manager | button[button] "18 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2232 | dashboard | manager | button[button] "19 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2233 | dashboard | manager | button[button] "20 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2234 | dashboard | manager | button[button] "21 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2235 | dashboard | manager | button[button] "22 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2236 | dashboard | manager | button[button] "23 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2237 | dashboard | manager | button[button] "24 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2238 | dashboard | manager | button[button] "25 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2239 | dashboard | manager | button[button] "26 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2240 | dashboard | manager | button[button] "27 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2241 | dashboard | manager | button[button] "28 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2242 | dashboard | manager | button[button] "29 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2243 | dashboard | manager | button[button] "30 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2244 | dashboard | manager | button[button] "31 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2245 | dashboard | manager | button[button] "Tue 1 Dec 10:02 AM – 7:28 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2246 | dashboard | manager | button[button] "Wed 2 Dec 9:18 AM – 6:48 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2247 | dashboard | manager | button[button] "Thu 3 Dec 9:59 AM – 7:26 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2248 | dashboard | manager | button[button] "Fri 4 Dec 11:05 AM – 8:30 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2249 | dashboard | manager | button[button] "Sat 5 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2250 | dashboard | manager | button[button] "Sun 6 Dec weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2251 | dashboard | manager | button[button] "Mon 7 Dec 10:04 AM – 7:40 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2252 | dashboard | manager | button[button] "Tue 8 Dec 9:27 AM – 6:27 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2253 | dashboard | manager | button[button] "Wed 9 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2254 | dashboard | manager | button[button] "Thu 10 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2255 | dashboard | manager | button[button] "Fri 11 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2256 | dashboard | manager | button[button] "Sat 12 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2257 | dashboard | manager | button[button] "Sun 13 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2258 | dashboard | manager | button[button] "Mon 14 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2259 | dashboard | manager | button[button] "Tue 15 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2260 | tickets | manager | (page) load | ; < 3 s | 1234 ms → /analytics/work/tickets | WORKS |
| C2261 | tickets | manager | (page) console errors | none | none | WORKS |
| C2262 | tickets | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2263 | tickets | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2264 | tickets | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2265 | tickets | manager | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C2266 | tickets | manager | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C2267 | tickets | manager | button[button] "Quick access" |  | opens a dialog | WORKS |
| C2268 | tickets | manager | button "Notifications" |  | updates the page | WORKS |
| C2269 | tickets | manager | a "Tickets" |  | updates the page | WORKS |
| C2270 | tickets | manager | button[button] "This financial year Apr – Dec 2026" |  | opens a dialog | WORKS |
| C2271 | tickets | manager | button[button] "Work type" |  | updates the page | WORKS |
| C2272 | tickets | manager | input "Search by person or ticket number" |  | loads data (1 calls) | WORKS |
| C2273 | tickets | manager | button[button] "Reset" |  | updates the page | WORKS |
| C2274 | tickets | manager | button[button] "Ticket analytics Work done, flow and reviews" |  | goes to /analytics/work/tickets#analytics | WORKS |
| C2275 | tickets | manager | button[button] "Needs attention today Overdue, late reviews, long timers" |  | goes to /analytics/work/tickets#today | WORKS |
| C2276 | tickets | manager | button[button] "Work by person A to Z, with who needs a look" |  | goes to /analytics/work/tickets#people | WORKS |
| C2277 | tickets | manager | button[button] "Reviews waiting Every ticket waiting for approval" |  | goes to /analytics/work/tickets#reviews | WORKS |
| C2278 | my-team | manager | (page) load | ; < 3 s | 1423 ms → /analytics/hr/people | WORKS |
| C2279 | my-team | manager | (page) console errors | none | none | WORKS |
| C2280 | my-team | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2281 | my-team | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2282 | my-team | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2283 | my-team | manager | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C2284 | my-team | manager | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C2285 | my-team | manager | button[button] "Quick access" |  | opens a dialog | WORKS |
| C2286 | my-team | manager | button "Notifications" |  | updates the page | WORKS |
| C2287 | my-team | manager | a "People" |  | updates the page | WORKS |
| C2288 | my-team | manager | a "Attendance" |  | goes to /analytics/hr/attendance | WORKS |
| C2289 | my-team | manager | button[button] "This financial year Apr – Dec 2026" |  | opens a dialog | WORKS |
| C2290 | my-team | manager | button[button] "Department" |  | updates the page | WORKS |
| C2291 | my-team | manager | button[button] "Employment type" |  | updates the page | WORKS |
| C2292 | my-team | manager | input "Search employee by name" |  | loads data (1 calls) | WORKS |
| C2293 | my-team | manager | button[button] "Reset" |  | updates the page | WORKS |
| C2294 | my-team | manager | button[button] "Last working days 1" |  | updates the page | WORKS |
| C2295 | my-team | manager | button[button] "Probation ending 0" |  | updates the page | WORKS |
| C2296 | my-team | manager | button[button] "Internships / contracts ending 0" |  | updates the page | WORKS |
| C2297 | my-team | manager | button[button] "Joining 0" |  | updates the page | WORKS |
| C2298 | my-team | manager | button[button] "Birthdays 0" |  | updates the page | WORKS |
| C2299 | my-team | manager | button[button] "Work anniversaries 1" |  | updates the page | WORKS |
| C2300 | my-team | manager | button[button] "Joined, left or leaving 5" |  | already the selected option; clicking it again keeps the view | WORKS |
| C2301 | my-team | manager | button[button] "Everyone 11" |  | updates the page | WORKS |
| C2302 | sidebar | manager | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · Departments · MY WORK · My Attendance · Leave · ANALYTICS · HR Management · People · Attendance · Work and Productivity · Tickets · Settings · MD Morgan Demo Manager | WORKS |
| C2303 | redirects | manager | /insights | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C2304 | redirects | manager | /team | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C2305 | redirects | manager | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C2306 | redirects | manager | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /analytics/hr/attendance (Attendance) | WORKS |
| C2307 | redirects | manager | /assets | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C2308 | redirects | manager | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C2309 | redirects | manager | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C2310 | redirects | manager | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C2311 | people | super | (page) load | 00-design-inventory §People; < 3 s | 1178 ms → /analytics/hr/people | WORKS |
| C2312 | people | super | (page) console errors | none | none | WORKS |
| C2313 | people | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2314 | people | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2315 | people | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2316 | people | super | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C2317 | people | super | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C2318 | people | super | button[button] "Department filter" | 00-design-inventory §People | updates the page | WORKS |
| C2319 | people | super | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C2320 | people | super | button "Notifications" | 00-design-inventory §People | updates the page | WORKS |
| C2321 | people | super | a "People" | 00-design-inventory §People | updates the page | WORKS |
| C2322 | people | super | a "Attendance" | 00-design-inventory §People | goes to /analytics/hr/attendance | WORKS |
| C2323 | people | super | a "Assets" | 00-design-inventory §People | goes to /analytics/hr/assets | WORKS |
| C2324 | people | super | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §People | opens a dialog | WORKS |
| C2325 | people | super | button[button] "Department" | 00-design-inventory §People | updates the page | WORKS |
| C2326 | people | super | button[button] "Employment type" | 00-design-inventory §People | updates the page | WORKS |
| C2327 | people | super | input "Search employee by name" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C2328 | people | super | button[button] "Reset" | 00-design-inventory §People | updates the page | WORKS |
| C2329 | people | super | button[button] "Last working days 2" | 00-design-inventory §People | updates the page | WORKS |
| C2330 | people | super | button[button] "Probation ending 0" | 00-design-inventory §People | updates the page | WORKS |
| C2331 | people | super | button[button] "Internships / contracts ending 0" | 00-design-inventory §People | updates the page | WORKS |
| C2332 | people | super | button[button] "Joining 3" | 00-design-inventory §People | updates the page | WORKS |
| C2333 | people | super | button[button] "Birthdays 7" | 00-design-inventory §People | updates the page | WORKS |
| C2334 | people | super | button[button] "Work anniversaries 3" | 00-design-inventory §People | updates the page | WORKS |
| C2335 | people | super | button[button] "Show all 15 events" | 00-design-inventory §People | updates the page | WORKS |
| C2336 | people | super | button[button] "Joined, left or leaving 18" | 00-design-inventory §People | already the selected option; clicking it again keeps the view | WORKS |
| C2337 | people | super | button[button] "Everyone 42" | 00-design-inventory §People | updates the page | WORKS |
| C2338 | people | super | button[button] "Download the list as CSV" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C2339 | att-analytics | super | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 1502 ms → /analytics/hr/attendance#analytics | WORKS |
| C2340 | att-analytics | super | (page) console errors | none | none | WORKS |
| C2341 | att-analytics | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2342 | att-analytics | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2343 | att-analytics | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2344 | att-analytics | super | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C2345 | att-analytics | super | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2346 | att-analytics | super | button[button] "Department filter" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2347 | att-analytics | super | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2348 | att-analytics | super | button "Notifications" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2349 | att-analytics | super | a "People" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/people | WORKS |
| C2350 | att-analytics | super | a "Attendance" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance | WORKS |
| C2351 | att-analytics | super | a "Assets" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/assets | WORKS |
| C2352 | att-analytics | super | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2353 | att-analytics | super | button[button] "Department" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2354 | att-analytics | super | button[button] "Employment type" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2355 | att-analytics | super | input "Search employee by name" | 00-design-inventory §Attendance view 1 | loads data (1 calls) | WORKS |
| C2356 | att-analytics | super | button[button] "Reset" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2357 | att-analytics | super | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 1 | already the selected option; clicking it again keeps the view | WORKS |
| C2358 | att-analytics | super | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#daily | WORKS |
| C2359 | att-analytics | super | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 1 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2360 | att-analytics | super | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#monthly | WORKS |
| C2361 | att-analytics | super | button[button] "Leave balances Days left per person, from HR's sheet" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#balances | WORKS |
| C2362 | att-analytics | super | button[button] "Import sheet HR's attendance Excel, any layout" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2363 | att-daily | super | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 1548 ms → /analytics/hr/attendance#daily | WORKS |
| C2364 | att-daily | super | (page) console errors | none | none | WORKS |
| C2365 | att-daily | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2366 | att-daily | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2367 | att-daily | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2368 | att-daily | super | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C2369 | att-daily | super | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2370 | att-daily | super | button[button] "Department filter" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2371 | att-daily | super | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2372 | att-daily | super | button "Notifications" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2373 | att-daily | super | a "People" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/people | WORKS |
| C2374 | att-daily | super | a "Attendance" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance | WORKS |
| C2375 | att-daily | super | a "Assets" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/assets | WORKS |
| C2376 | att-daily | super | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2377 | att-daily | super | button[button] "Department" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2378 | att-daily | super | button[button] "Employment type" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2379 | att-daily | super | input "Search employee by name" | 00-design-inventory §Attendance view 2 | loads data (2 calls) | WORKS |
| C2380 | att-daily | super | button[button] "Reset" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2381 | att-daily | super | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#analytics | WORKS |
| C2382 | att-daily | super | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 2 | already the selected option; clicking it again keeps the view | WORKS |
| C2383 | att-daily | super | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2384 | att-daily | super | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#monthly | WORKS |
| C2385 | att-daily | super | button[button] "Leave balances Days left per person, from HR's sheet" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#balances | WORKS |
| C2386 | att-daily | super | button[button] "Import sheet HR's attendance Excel, any layout" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2387 | att-daily | super | a "Imports" | 00-design-inventory §Attendance view 2 | goes to /attendance/import | WORKS |
| C2388 | att-daily | super | button[button] "Download Excel" | 00-design-inventory §Attendance view 2 | disabled: "This day has not been processed yet, so there is nothing to download" | DISABLED-WITH-REASON |
| C2389 | att-daily | super | button[button] "Previous" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C2390 | att-daily | super | button[button] "Next" | 00-design-inventory §Attendance view 2 | disabled: "This is today: there are no later days yet" | DISABLED-WITH-REASON |
| C2391 | att-daily | super | button[button] "No record yet 39" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2392 | att-daily | super | button[button] "Corrections waiting 8" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#requests | WORKS |
| C2393 | att-requests | super | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 1409 ms → /analytics/hr/attendance#requests | WORKS |
| C2394 | att-requests | super | (page) console errors | none | none | WORKS |
| C2395 | att-requests | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2396 | att-requests | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2397 | att-requests | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2398 | att-requests | super | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C2399 | att-requests | super | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2400 | att-requests | super | button[button] "Department filter" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2401 | att-requests | super | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2402 | att-requests | super | button "Notifications" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2403 | att-requests | super | a "People" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/people | WORKS |
| C2404 | att-requests | super | a "Attendance" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance | WORKS |
| C2405 | att-requests | super | a "Assets" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/assets | WORKS |
| C2406 | att-requests | super | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2407 | att-requests | super | button[button] "Department" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2408 | att-requests | super | button[button] "Employment type" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2409 | att-requests | super | input "Search employee by name" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C2410 | att-requests | super | button[button] "Reset" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2411 | att-requests | super | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#analytics | WORKS |
| C2412 | att-requests | super | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#daily | WORKS |
| C2413 | att-requests | super | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2414 | att-requests | super | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#monthly | WORKS |
| C2415 | att-requests | super | button[button] "Leave balances Days left per person, from HR's sheet" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#balances | WORKS |
| C2416 | att-requests | super | button[button] "Import sheet HR's attendance Excel, any layout" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2417 | att-requests | super | button[button] "Raised" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2418 | att-requests | super | input[date] "Request for" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2419 | att-requests | super | button[button] "Sort" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2420 | att-requests | super | button[button] "My team" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C2421 | att-requests | super | button[button] "All" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2422 | att-requests | super | button[button] "Pending" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C2423 | att-requests | super | button[button] "Approved" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2424 | att-requests | super | button[button] "Rejected" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2425 | att-requests | super | button[button] "All types" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C2426 | att-requests | super | button[button] "Corrections" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C2427 | att-requests | super | button[button] "Leave" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C2428 | att-requests | super | button[button] "Other approvals" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C2429 | att-requests | super | button[button] "Approve" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2430 | att-requests | super | button[button] "Reject" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2431 | att-requests | super | button[button] "Transfer to…" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2432 | att-monthly | super | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 1628 ms → /analytics/hr/attendance#monthly | WORKS |
| C2433 | att-monthly | super | (page) console errors | none | none | WORKS |
| C2434 | att-monthly | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2435 | att-monthly | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2436 | att-monthly | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2437 | att-monthly | super | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C2438 | att-monthly | super | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2439 | att-monthly | super | button[button] "Department filter" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2440 | att-monthly | super | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2441 | att-monthly | super | button "Notifications" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2442 | att-monthly | super | a "People" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/people | WORKS |
| C2443 | att-monthly | super | a "Attendance" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance | WORKS |
| C2444 | att-monthly | super | a "Assets" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/assets | WORKS |
| C2445 | att-monthly | super | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2446 | att-monthly | super | button[button] "Department" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2447 | att-monthly | super | button[button] "Employment type" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2448 | att-monthly | super | input "Search employee by name" | 00-design-inventory §Attendance view 4 | loads data (2 calls) | WORKS |
| C2449 | att-monthly | super | button[button] "Reset" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2450 | att-monthly | super | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#analytics | WORKS |
| C2451 | att-monthly | super | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#daily | WORKS |
| C2452 | att-monthly | super | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 4 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2453 | att-monthly | super | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C2454 | att-monthly | super | button[button] "Leave balances Days left per person, from HR's sheet" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#balances | WORKS |
| C2455 | att-monthly | super | button[button] "Import sheet HR's attendance Excel, any layout" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2456 | att-monthly | super | button[button] "Summary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C2457 | att-monthly | super | button[button] "Day by day" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2458 | att-monthly | super | button[button] "Download for people shown" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C2459 | att-monthly | super | button[button] "CSV package (.zip)" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C2460 | att-monthly | super | button[button] "Previous" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C2461 | att-monthly | super | button[button] "Next" | 00-design-inventory §Attendance view 4 | disabled: "This is this month: there are no later months yet" | DISABLED-WITH-REASON |
| C2462 | att-monthly | super | button[button] "Open Aditya Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2463 | att-monthly | super | button[button] "Open Alex Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2464 | att-monthly | super | button[button] "Open Anika Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2465 | att-monthly | super | button[button] "Open Arjun Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2466 | att-monthly | super | button[button] "Open Bhavna Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2467 | att-monthly | super | button[button] "Open Chetan Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2468 | att-monthly | super | button[button] "Open Diya Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2469 | att-monthly | super | button[button] "Open Ela Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2470 | att-monthly | super | button[button] "Open Emery Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2471 | att-monthly | super | button[button] "Open Farhan Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2472 | att-monthly | super | button[button] "Open Gauri Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2473 | att-monthly | super | button[button] "Open Hari Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2474 | att-monthly | super | button[button] "Open Harper Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2475 | att-monthly | super | button[button] "Open Indra Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2476 | att-monthly | super | button[button] "Open Ishaan Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2477 | att-monthly | super | button[button] "Open Jaya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2478 | att-monthly | super | button[button] "Open Kavya Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2479 | att-monthly | super | button[button] "Open Kiran Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2480 | att-monthly | super | button[button] "Open Leela Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2481 | att-monthly | super | button[button] "Open Manav Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2482 | att-monthly | super | button[button] "Open Meera Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2483 | att-monthly | super | button[button] "Open Morgan Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2484 | att-monthly | super | button[button] "Open Neel Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2485 | att-monthly | super | button[button] "Open Nikhil Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2486 | att-monthly | super | button[button] "Open Nisha Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2487 | att-monthly | super | button[button] "Open Pooja Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2488 | att-monthly | super | button[button] "Open Pranav Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2489 | att-monthly | super | button[button] "Open Ritu Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2490 | att-monthly | super | button[button] "Open Riya Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2491 | att-monthly | super | button[button] "Open Rohan Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2492 | att-monthly | super | button[button] "Open Sahil Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2493 | att-monthly | super | button[button] "Open Sam Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2494 | att-monthly | super | button[button] "Open Sneha Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2495 | att-monthly | super | button[button] "Open Tanvi Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2496 | att-monthly | super | button[button] "Open Tara Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2497 | att-monthly | super | button[button] "Open Taylor Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2498 | att-monthly | super | button[button] "Open Uday Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2499 | att-monthly | super | button[button] "Open Varun Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2500 | att-monthly | super | button[button] "Open Vikram Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2501 | att-monthly | super | button[button] "Open Yash Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2502 | att-monthly | super | button[button] "Open Zoya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2503 | assets-analytics | super | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 1578 ms → /analytics/hr/assets#analytics | WORKS |
| C2504 | assets-analytics | super | (page) console errors | none | none | WORKS |
| C2505 | assets-analytics | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2506 | assets-analytics | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2507 | assets-analytics | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2508 | assets-analytics | super | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C2509 | assets-analytics | super | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2510 | assets-analytics | super | button[button] "Department filter" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2511 | assets-analytics | super | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2512 | assets-analytics | super | button "Notifications" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2513 | assets-analytics | super | a "People" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/people | WORKS |
| C2514 | assets-analytics | super | a "Attendance" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C2515 | assets-analytics | super | a "Assets" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets | WORKS |
| C2516 | assets-analytics | super | button[button] "All time Feb 2023 – Dec 2026" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2517 | assets-analytics | super | button[button] "Department" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2518 | assets-analytics | super | button[button] "Category" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2519 | assets-analytics | super | button[button] "Asset type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2520 | assets-analytics | super | input "Search by person, asset tag or model" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets?search=a#analytics | WORKS |
| C2521 | assets-analytics | super | button[button] "Company" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2522 | assets-analytics | super | button[button] "Model" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2523 | assets-analytics | super | button[button] "Status" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2524 | assets-analytics | super | button[button] "Owned or rented" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2525 | assets-analytics | super | button[button] "Year added" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2526 | assets-analytics | super | button[button] "Warranty" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2527 | assets-analytics | super | button[button] "Age" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2528 | assets-analytics | super | button[button] "Reset" | 00-design-inventory §Assets; owner list 8 Dec | disabled: "Nothing to reset: no filter is set" | DISABLED-WITH-REASON |
| C2529 | assets-analytics | super | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C2530 | assets-analytics | super | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C2531 | assets-analytics | super | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C2532 | assets-analytics | super | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#requests | WORKS |
| C2533 | assets-analytics | super | button[button] "Asset summary Free, in use, in repair by type" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2534 | assets-analytics | super | button[button] "Add asset New item or type" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2535 | assets-analytics | super | button[button] "Import sheet HR's Excel workbook" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2536 | assets-analytics | super | button[button] "Joiner forms" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2537 | assets-analytics | super | button[button] "Return form" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2538 | assets-analytics | super | button[button] "Total" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C2539 | assets-analytics | super | button[button] "Per person" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2540 | assets-analytics | super | select "Type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2541 | assets-analytics | super | button[button] "View in register" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C2542 | assets-analytics | super | button[button] "RAM" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C2543 | assets-analytics | super | button[button] "Storage" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2544 | assets-analytics | super | button[button] "Processor" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2545 | assets-analytics | super | button[button] "Open the register" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C2546 | assets-register | super | (page) load | 00-design-inventory §Assets register; < 3 s | 1423 ms → /analytics/hr/assets#register | WORKS |
| C2547 | assets-register | super | (page) console errors | none | none | WORKS |
| C2548 | assets-register | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2549 | assets-register | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2550 | assets-register | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2551 | assets-register | super | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C2552 | assets-register | super | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2553 | assets-register | super | button[button] "Department filter" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2554 | assets-register | super | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2555 | assets-register | super | button "Notifications" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2556 | assets-register | super | a "People" | 00-design-inventory §Assets register | goes to /analytics/hr/people | WORKS |
| C2557 | assets-register | super | a "Attendance" | 00-design-inventory §Assets register | goes to /analytics/hr/attendance | WORKS |
| C2558 | assets-register | super | a "Assets" | 00-design-inventory §Assets register | goes to /analytics/hr/assets | WORKS |
| C2559 | assets-register | super | button[button] "All time Feb 2023 – Dec 2026" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2560 | assets-register | super | button[button] "Department" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2561 | assets-register | super | button[button] "Category" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2562 | assets-register | super | button[button] "Asset type" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2563 | assets-register | super | input "Search by person, asset tag or model" | 00-design-inventory §Assets register | goes to /analytics/hr/assets?search=a#register | WORKS |
| C2564 | assets-register | super | button[button] "Company" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2565 | assets-register | super | button[button] "Model" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2566 | assets-register | super | button[button] "Status" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2567 | assets-register | super | button[button] "Owned or rented" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2568 | assets-register | super | button[button] "Year added" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2569 | assets-register | super | button[button] "Warranty" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2570 | assets-register | super | button[button] "Age" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2571 | assets-register | super | button[button] "Reset" | 00-design-inventory §Assets register | disabled: "Nothing to reset: no filter is set" | DISABLED-WITH-REASON |
| C2572 | assets-register | super | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets register | goes to /analytics/hr/assets?rent=missing#register | WORKS |
| C2573 | assets-register | super | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets register | goes to /analytics/hr/assets#analytics | WORKS |
| C2574 | assets-register | super | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets register | already the selected option; clicking it again keeps the view | WORKS |
| C2575 | assets-register | super | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets register | goes to /analytics/hr/assets#requests | WORKS |
| C2576 | assets-register | super | button[button] "Asset summary Free, in use, in repair by type" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2577 | assets-register | super | button[button] "Add asset New item or type" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2578 | assets-register | super | button[button] "Import sheet HR's Excel workbook" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2579 | assets-register | super | button[button] "By person" | 00-design-inventory §Assets register | already the selected option; clicking it again keeps the view | WORKS |
| C2580 | assets-register | super | button[button] "By asset" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C2581 | assets-register | super | button[button] "CSV" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C2582 | assets-register | super | button[button] "Story HS-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2583 | assets-register | super | button[button] "Story KB-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2584 | assets-register | super | button[button] "Story L-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2585 | assets-register | super | button[button] "Story PH-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2586 | assets-register | super | button[button] "Story MON-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2587 | assets-register | super | button[button] "Story CH-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2588 | assets-register | super | button[button] "Story SIM-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2589 | assets-register | super | button[button] "Form form for Emery Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2590 | assets-register | super | button[button] "Story DK-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2591 | assets-register | super | button[button] "Story L-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2592 | assets-register | super | button[button] "Story PH-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2593 | assets-register | super | button[button] "Story MON-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2594 | assets-register | super | button[button] "Story CH-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2595 | assets-register | super | button[button] "Story SIM-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2596 | assets-register | super | button[button] "Form form for Morgan Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2597 | assets-register | super | button[button] "Story KB-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2598 | assets-register | super | button[button] "Story L-23" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2599 | assets-register | super | button[button] "Story PH-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2600 | assets-register | super | button[button] "Story MS-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2601 | assets-register | super | button[button] "Story SIM-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2602 | assets-register | super | button[button] "Form form for Hari Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2603 | assets-register | super | button[button] "Story KB-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2604 | assets-register | super | button[button] "Story L-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2605 | assets-register | super | button[button] "Story MON-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2606 | assets-register | super | button[button] "Story MS-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2607 | assets-register | super | button[button] "Story CH-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2608 | assets-register | super | button[button] "Form form for Taylor Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2609 | assets-register | super | button[button] "Story DK-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2610 | assets-register | super | button[button] "Story L-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2611 | assets-register | super | button[button] "Story PH-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2612 | assets-register | super | button[button] "Story SIM-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2613 | assets-register | super | button[button] "Form form for Alex Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2614 | assets-register | super | button[button] "Story HS-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2615 | assets-register | super | button[button] "Story L-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2616 | assets-register | super | button[button] "Story MON-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2617 | assets-register | super | button[button] "Story CH-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2618 | assets-register | super | button[button] "Form form for Harper Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2619 | assets-register | super | button[button] "Story KB-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2620 | assets-register | super | button[button] "Story L-21" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2621 | assets-register | super | button[button] "Story PH-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2622 | assets-register | super | button[button] "Story SIM-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2623 | assets-register | super | button[button] "Form form for Sneha Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2624 | assets-register | super | button[button] "Story L-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2625 | assets-register | super | button[button] "Story MON-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2626 | assets-register | super | button[button] "Story MS-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2627 | assets-register | super | button[button] "Form form for Indra Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2628 | assets-register | super | button[button] "Story L-31" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2629 | assets-register | super | button[button] "Story PH-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2630 | assets-register | super | button[button] "Story SIM-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2631 | assets-register | super | button[button] "Return form for Kabir Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2632 | assets-register | super | button[button] "Story L-32" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2633 | assets-register | super | button[button] "Story PH-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2634 | assets-register | super | button[button] "Story MON-14" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2635 | assets-register | super | button[button] "Form form for Kavya Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2636 | assets-register | super | button[button] "Story KB-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2637 | assets-register | super | button[button] "Story L-13" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2638 | assets-register | super | button[button] "Story MON-12" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2639 | assets-register | super | button[button] "Form form for Kiran Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2640 | assets-register | super | button[button] "Story KB-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2641 | assets-register | super | button[button] "Story L-20" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2642 | assets-register | super | button[button] "Story MON-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2643 | assets-register | super | button[button] "Form form for Leela Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2644 | assets-register | super | button[button] "Story HS-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2645 | assets-register | super | button[button] "Story L-26" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2646 | assets-register | super | button[button] "Story MS-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2647 | assets-register | super | button[button] "Form form for Pranav Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2648 | assets-register | super | button[button] "Story L-15" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2649 | assets-register | super | button[button] "Story L-35" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2650 | assets-register | super | button[button] "Story MON-15" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2651 | assets-register | super | button[button] "Form form for Rohan Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2652 | assets-register | super | button[button] "Story HS-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2653 | assets-register | super | button[button] "Story L-28" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2654 | assets-register | super | button[button] "Story MS-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2655 | assets-register | super | button[button] "Form form for Tanvi Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2656 | assets-register | super | button[button] "Story L-33" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2657 | assets-register | super | button[button] "Story L-34" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2658 | assets-register | super | button[button] "Story MON-16" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2659 | assets-register | super | button[button] "Form form for Zoya Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2660 | assets-register | super | button[button] "Story DK-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2661 | assets-register | super | button[button] "Story L-30" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2662 | assets-register | super | button[button] "Form form for Anika Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2663 | assets-register | super | button[button] "Story PH-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2664 | assets-register | super | button[button] "Story SIM-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2665 | assets-register | super | button[button] "Form form for Arjun Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2666 | assets-register | super | button[button] "Story L-22" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2667 | assets-register | super | button[button] "Story MS-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2668 | assets-register | super | button[button] "Form form for Gauri Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2669 | assets-register | super | button[button] "Story L-24" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2670 | assets-register | super | button[button] "Story MS-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2671 | assets-register | super | button[button] "Form form for Jaya Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2672 | assets-register | super | button[button] "Story PH-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2673 | assets-register | super | button[button] "Story SIM-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2674 | assets-register | super | button[button] "Return form for Lakshmi Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2675 | assets-register | super | button[button] "Story L-25" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2676 | assets-register | super | button[button] "Story MS-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2677 | assets-register | super | button[button] "Form form for Manav Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2678 | assets-register | super | button[button] "Story L-14" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2679 | assets-register | super | button[button] "Story MON-13" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2680 | assets-register | super | button[button] "Form form for Neel Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2681 | assets-register | super | button[button] "Story KB-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2682 | assets-register | super | button[button] "Story L-19" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2683 | assets-register | super | button[button] "Form form for Nikhil Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2684 | assets-register | super | button[button] "Story MS-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2685 | assets-register | super | button[button] "Story MS-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2686 | assets-register | super | button[button] "Form form for Nisha Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2687 | assets-register | super | button[button] "Story L-16" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2688 | assets-register | super | button[button] "Story MON-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2689 | assets-register | super | button[button] "Form form for Pooja Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2690 | assets-register | super | button[button] "Story HS-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2691 | assets-register | super | button[button] "Story L-27" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2692 | assets-register | super | button[button] "Form form for Ritu Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2693 | assets-register | super | button[button] "Story L-12" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2694 | assets-register | super | button[button] "Story MON-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2695 | assets-register | super | button[button] "Form form for Riya Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2696 | assets-register | super | button[button] "Story DK-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2697 | assets-register | super | button[button] "Story L-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2698 | assets-register | super | button[button] "Form form for Sam Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2699 | assets-register | super | button[button] "Story L-17" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2700 | assets-register | super | button[button] "Story MON-20" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2701 | assets-register | super | button[button] "Form form for Tara Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2702 | assets-register | super | button[button] "Story HS-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2703 | assets-register | super | button[button] "Story L-29" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2704 | assets-register | super | button[button] "Form form for Uday Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2705 | assets-register | super | button[button] "Story KB-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2706 | assets-register | super | button[button] "Form form for Aditya Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2707 | assets-register | super | button[button] "Story KB-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2708 | assets-register | super | button[button] "Form form for Diya Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2709 | assets-register | super | button[button] "Story KB-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2710 | assets-register | super | button[button] "Form form for Farhan Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2711 | assets-register | super | button[button] "Story MON-17" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2712 | assets-register | super | button[button] "Form form for Ishaan Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2713 | assets-register | super | button[button] "Story L-18" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2714 | assets-register | super | button[button] "Form form for Meera Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2715 | assets-requests | super | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 1034 ms → /analytics/hr/assets#requests | WORKS |
| C2716 | assets-requests | super | (page) console errors | none | none | WORKS |
| C2717 | assets-requests | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2718 | assets-requests | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2719 | assets-requests | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2720 | assets-requests | super | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C2721 | assets-requests | super | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2722 | assets-requests | super | button[button] "Department filter" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2723 | assets-requests | super | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2724 | assets-requests | super | button "Notifications" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2725 | assets-requests | super | a "People" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/people | WORKS |
| C2726 | assets-requests | super | a "Attendance" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C2727 | assets-requests | super | a "Assets" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets | WORKS |
| C2728 | assets-requests | super | button[button] "All time Feb 2023 – Dec 2026" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2729 | assets-requests | super | button[button] "Department" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2730 | assets-requests | super | button[button] "Category" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2731 | assets-requests | super | button[button] "Asset type" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2732 | assets-requests | super | input "Search by person, asset tag or model" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets?search=a#requests | WORKS |
| C2733 | assets-requests | super | button[button] "Company" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2734 | assets-requests | super | button[button] "Model" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2735 | assets-requests | super | button[button] "Status" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2736 | assets-requests | super | button[button] "Owned or rented" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2737 | assets-requests | super | button[button] "Year added" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2738 | assets-requests | super | button[button] "Warranty" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2739 | assets-requests | super | button[button] "Age" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2740 | assets-requests | super | button[button] "Reset" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Nothing to reset: no filter is set" | DISABLED-WITH-REASON |
| C2741 | assets-requests | super | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C2742 | assets-requests | super | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#analytics | WORKS |
| C2743 | assets-requests | super | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C2744 | assets-requests | super | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets requests; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C2745 | assets-requests | super | button[button] "Asset summary Free, in use, in repair by type" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2746 | assets-requests | super | button[button] "Add asset New item or type" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2747 | assets-requests | super | button[button] "Import sheet HR's Excel workbook" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2748 | assets-requests | super | a "Open employee page" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /my-assets | WORKS |
| C2749 | assets-requests | super | button[button] "Approve TKT-032" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2750 | assets-requests | super | button[button] "Reject TKT-032" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2751 | assets-requests | super | button[button] "Form (Approve the request first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Approve the request first" | DISABLED-WITH-REASON |
| C2752 | assets-requests | super | button[button] "Approve TKT-036" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2753 | assets-requests | super | button[button] "Reject TKT-036" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2754 | assets-requests | super | button[button] "Approve TKT-026" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2755 | assets-requests | super | button[button] "Reject TKT-026" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2756 | assets-requests | super | button[button] "Approve TKT-004" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2757 | assets-requests | super | button[button] "Reject TKT-004" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2758 | assets-requests | super | button[button] "Approve TKT-016" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2759 | assets-requests | super | button[button] "Reject TKT-016" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2760 | assets-requests | super | button[button] "Approve TKT-021" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2761 | assets-requests | super | button[button] "Reject TKT-021" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2762 | assets-requests | super | button[button] "Mark ready TKT-022" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2763 | assets-requests | super | button[button] "Form (No asset form for Give to a colleague: Handed over moves the item)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Give to a colleague: Handed over moves the item" | DISABLED-WITH-REASON |
| C2764 | assets-requests | super | button[button] "Handed over TKT-012" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2765 | assets-requests | super | button[button] "Send a form for TKT-012" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2766 | assets-requests | super | button[button] "Handed over TKT-023" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2767 | assets-requests | super | button[button] "Mark ready TKT-007" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2768 | assets-requests | super | a "Form AF-20261202-3955DA for TKT-007" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ce8ff468f40e859be3f87ca94 | WORKS |
| C2769 | assets-requests | super | button[button] "Mark ready TKT-013" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2770 | assets-requests | super | button[button] "Send a form for TKT-013" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2771 | assets-requests | super | button[button] "Mark ready TKT-008" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2772 | assets-requests | super | a "Form AF-20261130-90A29E for TKT-008" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cdfdc4a1299c58661c788f00a | WORKS |
| C2773 | assets-requests | super | button[button] "Mark ready TKT-009" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2774 | assets-requests | super | a "Form AF-20261129-DCCB67 for TKT-009" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3f810758a90608967e40a5fe | WORKS |
| C2775 | assets-requests | super | button[button] "Mark ready TKT-010" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2776 | assets-requests | super | a "Form AF-20261127-AC6271 for TKT-010" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3255600d39f1623b9068bd3a | WORKS |
| C2777 | assets-requests | super | button[button] "Mark ready TKT-018" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2778 | assets-requests | super | a "Form AF-20261127-AEE2A6 for TKT-018" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3110a6cfffbf7be8aaa1777d | WORKS |
| C2779 | assets-requests | super | button[button] "Approve TKT-020 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2780 | assets-requests | super | button[button] "Reject TKT-020 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2781 | assets-requests | super | button[button] "Form (Waiting for Morgan Demo (manager) first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Morgan Demo (manager) first" | DISABLED-WITH-REASON |
| C2782 | assets-requests | super | button[button] "Approve TKT-002 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2783 | assets-requests | super | button[button] "Reject TKT-002 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2784 | assets-requests | super | button[button] "Approve TKT-015 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2785 | assets-requests | super | button[button] "Reject TKT-015 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2786 | assets-requests | super | button[button] "Approve TKT-001 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2787 | assets-requests | super | button[button] "Reject TKT-001 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2788 | assets-requests | super | button[button] "Approve TKT-003 on behalf of Vikram Sample" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2789 | assets-requests | super | button[button] "Reject TKT-003 on behalf of Vikram Sample" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2790 | assets-requests | super | button[button] "Form (Waiting for Vikram Sample (manager) first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Vikram Sample (manager) first" | DISABLED-WITH-REASON |
| C2791 | assets-requests | super | a "Form AF-20261203-E2D766 for TKT-027" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c7457a6f09ab3b05659bf89d6 | WORKS |
| C2792 | assets-requests | super | a "Form AF-20261129-E02BA6 for TKT-028" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c5fe1af660208d890f5008426 | WORKS |
| C2793 | assets-requests | super | button[button] "Form (Not approved: no form)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Not approved: no form" | DISABLED-WITH-REASON |
| C2794 | assets-requests | super | button[button] "Form (Cancelled: no form)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Cancelled: no form" | DISABLED-WITH-REASON |
| C2795 | assets-requests | super | button[button] "Form (No asset form for Lost or stolen)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Lost or stolen" | DISABLED-WITH-REASON |
| C2796 | assets-requests | super | a "Form AF-20261106-7B61BF for TKT-011" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cefd17b3ff5b264aef4fab4ca | WORKS |
| C2797 | assets-requests | super | a "Form AF-20261101-BDB604 for TKT-019" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c87595673cb9316cdcdfd3e75 | WORKS |
| C2798 | assets-requests | super | a "Form AF-20261027-629802 for TKT-029" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ca85d5d9040ed5f85e49995f6 | WORKS |
| C2799 | assets-requests | super | button[button] "Form (No asset form for Repair or damage)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Repair or damage" | DISABLED-WITH-REASON |
| C2800 | assets-requests | super | button[button] "+ New asset forms" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2801 | assets-requests | super | a "AF-20261203-E2D766" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c7457a6f09ab3b05659bf89d6 | WORKS |
| C2802 | assets-requests | super | a "AF-20261202-3955DA" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ce8ff468f40e859be3f87ca94 | WORKS |
| C2803 | assets-requests | super | a "AF-20261130-90A29E" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cdfdc4a1299c58661c788f00a | WORKS |
| C2804 | assets-requests | super | a "AF-20261129-DCCB67" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3f810758a90608967e40a5fe | WORKS |
| C2805 | assets-requests | super | a "AF-20261129-E02BA6" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c5fe1af660208d890f5008426 | WORKS |
| C2806 | assets-requests | super | a "AF-20261127-AEE2A6" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3110a6cfffbf7be8aaa1777d | WORKS |
| C2807 | assets-requests | super | a "AF-20261127-AC6271" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3255600d39f1623b9068bd3a | WORKS |
| C2808 | assets-requests | super | a "AF-20261125-F325B3" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c6e92431c15211e5d99234811 | WORKS |
| C2809 | my-assets | super | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 1221 ms → /my-assets | WORKS |
| C2810 | my-assets | super | (page) console errors | none | none | WORKS |
| C2811 | my-assets | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2812 | my-assets | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2813 | my-assets | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2814 | my-assets | super | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C2815 | my-assets | super | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C2816 | my-assets | super | button[button] "Department filter" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2817 | my-assets | super | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C2818 | my-assets | super | button "Notifications" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2819 | my-assets | super | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2820 | my-assets | super | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2821 | my-assets | super | button[button] "My requests" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2822 | my-assets | super | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2823 | my-assets | super | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2824 | my-assets | super | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2825 | my-assets | super | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2826 | my-assets | super | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2827 | my-assets | super | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2828 | my-assets | super | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C2829 | my-assets-waiting | super | (page) load | Block 7 item 8 (manager step); < 3 s | 1178 ms → /my-assets?tab=waiting | WORKS |
| C2830 | my-assets-waiting | super | (page) console errors | none | none | WORKS |
| C2831 | my-assets-waiting | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2832 | my-assets-waiting | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2833 | my-assets-waiting | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2834 | my-assets-waiting | super | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C2835 | my-assets-waiting | super | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C2836 | my-assets-waiting | super | button[button] "Department filter" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2837 | my-assets-waiting | super | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C2838 | my-assets-waiting | super | button "Notifications" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2839 | my-assets-waiting | super | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2840 | my-assets-waiting | super | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2841 | my-assets-waiting | super | button[button] "My requests" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2842 | my-assets-waiting | super | button[button] "Waiting for you 0" | Block 7 item 8 (manager step) | already the selected option; clicking it again keeps the view | WORKS |
| C2843 | asset-forms | super | (page) load | owner list 8 Dec (#287 regression); < 3 s | 1193 ms → /asset-forms | WORKS |
| C2844 | asset-forms | super | (page) console errors | none | none | WORKS |
| C2845 | asset-forms | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2846 | asset-forms | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2847 | asset-forms | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2848 | asset-forms | super | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C2849 | asset-forms | super | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C2850 | asset-forms | super | button[button] "Department filter" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C2851 | asset-forms | super | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C2852 | asset-forms | super | button "Notifications" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C2853 | asset-forms | super | a "All asset forms (HR record)" | owner list 8 Dec (#287 regression) | goes to /analytics/hr/assets#requests | WORKS |
| C2854 | dashboard | super | (page) load | sidebar: owner Phase 2; < 3 s | 1544 ms → /dashboard | WORKS |
| C2855 | dashboard | super | (page) console errors | none | none | WORKS |
| C2856 | dashboard | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2857 | dashboard | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2858 | dashboard | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2859 | dashboard | super | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2860 | dashboard | super | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2861 | dashboard | super | button[button] "Department filter" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2862 | dashboard | super | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2863 | dashboard | super | button "Notifications" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2864 | dashboard | super | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2865 | dashboard | super | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2866 | dashboard | super | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2867 | dashboard | super | button[button] "0 waiting for your approval" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2868 | dashboard | super | button[button] "0 active company projects" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2869 | dashboard | super | button[button] "12 waiting for your decision" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2870 | dashboard | super | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2871 | dashboard | super | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2872 | dashboard | super | button[button] "Create announcement" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2873 | dashboard | super | button[button] "Edit latest announcement" | sidebar: owner Phase 2 | disabled: "Edit latest announcement" | DISABLED-WITH-REASON |
| C2874 | dashboard | super | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2875 | dashboard | super | button[button] "Filter attendance calendar by employee name" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2876 | dashboard | super | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2877 | dashboard | super | button[button] "Open leave analysis for Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2878 | dashboard | super | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2879 | dashboard | super | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2880 | dashboard | super | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2881 | dashboard | super | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2882 | dashboard | super | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2883 | dashboard | super | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2884 | dashboard | super | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2885 | dashboard | super | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2886 | dashboard | super | button[button] "2026-12-01: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2887 | dashboard | super | button[button] "2026-12-02: no attendance result · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2888 | dashboard | super | button[button] "2026-12-03: no attendance result · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2889 | dashboard | super | button[button] "2026-12-04: no attendance result · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2890 | dashboard | super | button[button] "2026-12-05: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2891 | dashboard | super | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2892 | dashboard | super | button[button] "2026-12-07: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2893 | dashboard | super | button[button] "2026-12-08: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2894 | dashboard | super | button[button] "2026-12-09: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2895 | dashboard | super | button[button] "2026-12-10: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2896 | dashboard | super | button[button] "2026-12-11: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2897 | dashboard | super | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2898 | dashboard | super | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2899 | dashboard | super | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2900 | dashboard | super | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2901 | dashboard | super | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2902 | dashboard | super | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2903 | dashboard | super | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2904 | dashboard | super | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2905 | dashboard | super | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2906 | dashboard | super | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2907 | dashboard | super | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2908 | dashboard | super | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2909 | dashboard | super | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2910 | dashboard | super | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2911 | dashboard | super | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2912 | dashboard | super | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2913 | dashboard | super | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2914 | dashboard | super | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2915 | dashboard | super | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2916 | dashboard | super | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2917 | dashboard | super | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2918 | dashboard | super | button[button] "Total present days: 0. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2919 | dashboard | super | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2920 | dashboard | super | button[button] "Total absent days: 0. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2921 | dashboard | super | button[button] "Show KPIs" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2922 | dashboard | super | button[button] "What colours mean" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2923 | dashboard | super | button[button] "SE Sam Example ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2924 | dashboard | super | button[button] "Month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2925 | dashboard | super | button[button] "TIME Any time ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2926 | dashboard | super | button[button] "COLOURS All ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2927 | dashboard | super | button[button] "All days" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2928 | dashboard | super | button[button] "1–15" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2929 | dashboard | super | button[button] "16–31" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2930 | dashboard | super | button[button] "1 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2931 | dashboard | super | button[button] "2 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2932 | dashboard | super | button[button] "3 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2933 | dashboard | super | button[button] "4 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2934 | dashboard | super | button[button] "5 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2935 | dashboard | super | button[button] "6 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2936 | dashboard | super | button[button] "7 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2937 | dashboard | super | button[button] "8 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2938 | dashboard | super | button[button] "9 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2939 | dashboard | super | button[button] "10 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2940 | dashboard | super | button[button] "11 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2941 | dashboard | super | button[button] "12 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2942 | dashboard | super | button[button] "13 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2943 | dashboard | super | button[button] "14 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2944 | dashboard | super | button[button] "15 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2945 | dashboard | super | button[button] "16 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2946 | dashboard | super | button[button] "17 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2947 | dashboard | super | button[button] "18 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2948 | dashboard | super | button[button] "19 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2949 | dashboard | super | button[button] "20 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2950 | dashboard | super | button[button] "21 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2951 | dashboard | super | button[button] "22 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2952 | dashboard | super | button[button] "23 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2953 | dashboard | super | button[button] "24 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2954 | dashboard | super | button[button] "25 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2955 | dashboard | super | button[button] "26 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2956 | dashboard | super | button[button] "27 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2957 | dashboard | super | button[button] "28 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2958 | dashboard | super | button[button] "29 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2959 | dashboard | super | button[button] "30 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2960 | dashboard | super | button[button] "31 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2961 | dashboard | super | button[button] "Tue 1 Dec 10:08 AM – 7:23 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2962 | dashboard | super | button[button] "Wed 2 Dec 9:19 AM – 7:15 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2963 | dashboard | super | button[button] "Thu 3 Dec 10:15 AM – 7:51 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2964 | dashboard | super | button[button] "Fri 4 Dec 9:55 AM – 7:00 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2965 | dashboard | super | button[button] "Sat 5 Dec 10:15 AM – 8:00 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2966 | dashboard | super | button[button] "Sun 6 Dec weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2967 | dashboard | super | button[button] "Mon 7 Dec 9:18 AM – 6:42 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2968 | dashboard | super | button[button] "Tue 8 Dec 9:45 AM – 6:50 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2969 | dashboard | super | button[button] "Wed 9 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2970 | dashboard | super | button[button] "Thu 10 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2971 | dashboard | super | button[button] "Fri 11 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2972 | dashboard | super | button[button] "Sat 12 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2973 | dashboard | super | button[button] "Sun 13 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2974 | dashboard | super | button[button] "Mon 14 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2975 | dashboard | super | button[button] "Tue 15 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2976 | tickets | super | (page) load | ; < 3 s | 1255 ms → /analytics/work/tickets | WORKS |
| C2977 | tickets | super | (page) console errors | none | none | WORKS |
| C2978 | tickets | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2979 | tickets | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2980 | tickets | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2981 | tickets | super | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C2982 | tickets | super | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C2983 | tickets | super | button[button] "Department filter" |  | updates the page | WORKS |
| C2984 | tickets | super | button[button] "Quick access" |  | opens a dialog | WORKS |
| C2985 | tickets | super | button "Notifications" |  | updates the page | WORKS |
| C2986 | tickets | super | a "Tickets" |  | updates the page | WORKS |
| C2987 | tickets | super | button[button] "This financial year Apr – Dec 2026" |  | opens a dialog | WORKS |
| C2988 | tickets | super | button[button] "Department" |  | updates the page | WORKS |
| C2989 | tickets | super | button[button] "Work type" |  | updates the page | WORKS |
| C2990 | tickets | super | input "Search by person or ticket number" |  | loads data (1 calls) | WORKS |
| C2991 | tickets | super | button[button] "Reset" |  | updates the page | WORKS |
| C2992 | tickets | super | button[button] "Ticket analytics Work done, flow and reviews" |  | goes to /analytics/work/tickets#analytics | WORKS |
| C2993 | tickets | super | button[button] "Needs attention today Overdue, late reviews, long timers" |  | goes to /analytics/work/tickets#today | WORKS |
| C2994 | tickets | super | button[button] "Work by person A to Z, with who needs a look" |  | goes to /analytics/work/tickets#people | WORKS |
| C2995 | tickets | super | button[button] "Reviews waiting Every ticket waiting for approval" |  | goes to /analytics/work/tickets#reviews | WORKS |
| C2996 | my-team | super | (page) load | ; < 3 s | 1560 ms → /analytics/hr/people | WORKS |
| C2997 | my-team | super | (page) console errors | none | none | WORKS |
| C2998 | my-team | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2999 | my-team | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3000 | my-team | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3001 | my-team | super | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C3002 | my-team | super | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C3003 | my-team | super | button[button] "Department filter" |  | updates the page | WORKS |
| C3004 | my-team | super | button[button] "Quick access" |  | opens a dialog | WORKS |
| C3005 | my-team | super | button "Notifications" |  | updates the page | WORKS |
| C3006 | my-team | super | a "People" |  | updates the page | WORKS |
| C3007 | my-team | super | a "Attendance" |  | goes to /analytics/hr/attendance | WORKS |
| C3008 | my-team | super | a "Assets" |  | goes to /analytics/hr/assets | WORKS |
| C3009 | my-team | super | button[button] "This financial year Apr – Dec 2026" |  | opens a dialog | WORKS |
| C3010 | my-team | super | button[button] "Department" |  | updates the page | WORKS |
| C3011 | my-team | super | button[button] "Employment type" |  | updates the page | WORKS |
| C3012 | my-team | super | input "Search employee by name" |  | loads data (1 calls) | WORKS |
| C3013 | my-team | super | button[button] "Reset" |  | updates the page | WORKS |
| C3014 | my-team | super | button[button] "Last working days 2" |  | updates the page | WORKS |
| C3015 | my-team | super | button[button] "Probation ending 0" |  | updates the page | WORKS |
| C3016 | my-team | super | button[button] "Internships / contracts ending 0" |  | updates the page | WORKS |
| C3017 | my-team | super | button[button] "Joining 3" |  | updates the page | WORKS |
| C3018 | my-team | super | button[button] "Birthdays 7" |  | updates the page | WORKS |
| C3019 | my-team | super | button[button] "Work anniversaries 3" |  | updates the page | WORKS |
| C3020 | my-team | super | button[button] "Show all 15 events" |  | updates the page | WORKS |
| C3021 | my-team | super | button[button] "Joined, left or leaving 18" |  | already the selected option; clicking it again keeps the view | WORKS |
| C3022 | my-team | super | button[button] "Everyone 42" |  | updates the page | WORKS |
| C3023 | my-team | super | button[button] "Download the list as CSV" |  | loads data (1 calls) | WORKS |
| C3024 | sidebar | super | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · My assets · ANALYTICS · HR Management · People · Attendance · Assets · Work and Productivity · Tickets · ADMIN · Users & Roles · Departments · Settings · SE Sam Example Super Admin | WORKS |
| C3025 | redirects | super | /insights | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3026 | redirects | super | /team | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3027 | redirects | super | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3028 | redirects | super | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /analytics/hr/attendance (Attendance) | WORKS |
| C3029 | redirects | super | /assets | retired pages redirect when switches on; Leave never retired | → /analytics/hr/assets#register (Assets) | WORKS |
| C3030 | redirects | super | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C3031 | redirects | super | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C3032 | redirects | super | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3033 | people | teamlead | (page) load | 00-design-inventory §People; < 3 s | 900 ms → /analytics/hr/people | WORKS |
| C3034 | people | teamlead | (page) console errors | none | none | WORKS |
| C3035 | people | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3036 | people | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3037 | people | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3038 | people | teamlead | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C3039 | people | teamlead | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C3040 | people | teamlead | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C3041 | people | teamlead | button "Notifications" | 00-design-inventory §People | updates the page | WORKS |
| C3042 | people | teamlead | a "People" | 00-design-inventory §People | updates the page | WORKS |
| C3043 | people | teamlead | a "Attendance" | 00-design-inventory §People | goes to /analytics/hr/attendance | WORKS |
| C3044 | people | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §People | opens a dialog | WORKS |
| C3045 | people | teamlead | button[button] "Department" | 00-design-inventory §People | updates the page | WORKS |
| C3046 | people | teamlead | button[button] "Employment type" | 00-design-inventory §People | updates the page | WORKS |
| C3047 | people | teamlead | input "Search employee by name" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C3048 | people | teamlead | button[button] "Reset" | 00-design-inventory §People | updates the page | WORKS |
| C3049 | people | teamlead | button[button] "Last working days 1" | 00-design-inventory §People | updates the page | WORKS |
| C3050 | people | teamlead | button[button] "Probation ending 0" | 00-design-inventory §People | updates the page | WORKS |
| C3051 | people | teamlead | button[button] "Internships / contracts ending 0" | 00-design-inventory §People | updates the page | WORKS |
| C3052 | people | teamlead | button[button] "Joining 0" | 00-design-inventory §People | updates the page | WORKS |
| C3053 | people | teamlead | button[button] "Birthdays 0" | 00-design-inventory §People | updates the page | WORKS |
| C3054 | people | teamlead | button[button] "Work anniversaries 1" | 00-design-inventory §People | updates the page | WORKS |
| C3055 | people | teamlead | button[button] "Joined, left or leaving 5" | 00-design-inventory §People | already the selected option; clicking it again keeps the view | WORKS |
| C3056 | people | teamlead | button[button] "Everyone 10" | 00-design-inventory §People | updates the page | WORKS |
| C3057 | att-analytics | teamlead | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 964 ms → /analytics/hr/attendance#analytics | WORKS |
| C3058 | att-analytics | teamlead | (page) console errors | none | none | WORKS |
| C3059 | att-analytics | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3060 | att-analytics | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3061 | att-analytics | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3062 | att-analytics | teamlead | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C3063 | att-analytics | teamlead | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C3064 | att-analytics | teamlead | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C3065 | att-analytics | teamlead | button "Notifications" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C3066 | att-analytics | teamlead | a "People" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/people | WORKS |
| C3067 | att-analytics | teamlead | a "Attendance" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance | WORKS |
| C3068 | att-analytics | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C3069 | att-analytics | teamlead | button[button] "Department" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C3070 | att-analytics | teamlead | button[button] "Employment type" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C3071 | att-analytics | teamlead | input "Search employee by name" | 00-design-inventory §Attendance view 1 | loads data (1 calls) | WORKS |
| C3072 | att-analytics | teamlead | button[button] "Reset" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C3073 | att-analytics | teamlead | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 1 | already the selected option; clicking it again keeps the view | WORKS |
| C3074 | att-analytics | teamlead | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#daily | WORKS |
| C3075 | att-analytics | teamlead | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 1 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C3076 | att-analytics | teamlead | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#monthly | WORKS |
| C3077 | att-daily | teamlead | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 996 ms → /analytics/hr/attendance#daily | WORKS |
| C3078 | att-daily | teamlead | (page) console errors | none | none | WORKS |
| C3079 | att-daily | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3080 | att-daily | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3081 | att-daily | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3082 | att-daily | teamlead | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C3083 | att-daily | teamlead | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C3084 | att-daily | teamlead | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C3085 | att-daily | teamlead | button "Notifications" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C3086 | att-daily | teamlead | a "People" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/people | WORKS |
| C3087 | att-daily | teamlead | a "Attendance" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance | WORKS |
| C3088 | att-daily | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C3089 | att-daily | teamlead | button[button] "Department" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C3090 | att-daily | teamlead | button[button] "Employment type" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C3091 | att-daily | teamlead | input "Search employee by name" | 00-design-inventory §Attendance view 2 | loads data (2 calls) | WORKS |
| C3092 | att-daily | teamlead | button[button] "Reset" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C3093 | att-daily | teamlead | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#analytics | WORKS |
| C3094 | att-daily | teamlead | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 2 | already the selected option; clicking it again keeps the view | WORKS |
| C3095 | att-daily | teamlead | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C3096 | att-daily | teamlead | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#monthly | WORKS |
| C3097 | att-daily | teamlead | button[button] "Previous" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C3098 | att-daily | teamlead | button[button] "Next" | 00-design-inventory §Attendance view 2 | disabled: "This is today: there are no later days yet" | DISABLED-WITH-REASON |
| C3099 | att-daily | teamlead | button[button] "No record yet 10" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C3100 | att-daily | teamlead | button[button] "Corrections waiting 1" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#requests | WORKS |
| C3101 | att-requests | teamlead | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 952 ms → /analytics/hr/attendance#requests | WORKS |
| C3102 | att-requests | teamlead | (page) console errors | none | none | WORKS |
| C3103 | att-requests | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3104 | att-requests | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3105 | att-requests | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3106 | att-requests | teamlead | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C3107 | att-requests | teamlead | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C3108 | att-requests | teamlead | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C3109 | att-requests | teamlead | button "Notifications" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C3110 | att-requests | teamlead | a "People" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/people | WORKS |
| C3111 | att-requests | teamlead | a "Attendance" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance | WORKS |
| C3112 | att-requests | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C3113 | att-requests | teamlead | button[button] "Department" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C3114 | att-requests | teamlead | button[button] "Employment type" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C3115 | att-requests | teamlead | input "Search employee by name" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C3116 | att-requests | teamlead | button[button] "Reset" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C3117 | att-requests | teamlead | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#analytics | WORKS |
| C3118 | att-requests | teamlead | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#daily | WORKS |
| C3119 | att-requests | teamlead | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C3120 | att-requests | teamlead | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#monthly | WORKS |
| C3121 | att-requests | teamlead | button[button] "Raised" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C3122 | att-requests | teamlead | input[date] "Request for" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C3123 | att-requests | teamlead | button[button] "Sort" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C3124 | att-requests | teamlead | button[button] "My team" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C3125 | att-requests | teamlead | button[button] "All" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C3126 | att-requests | teamlead | button[button] "Pending" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C3127 | att-requests | teamlead | button[button] "Approved" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C3128 | att-requests | teamlead | button[button] "Rejected" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C3129 | att-requests | teamlead | button[button] "All types" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C3130 | att-requests | teamlead | button[button] "Corrections" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C3131 | att-requests | teamlead | button[button] "Leave" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C3132 | att-requests | teamlead | button[button] "Other approvals" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C3133 | att-requests | teamlead | button[button] "Approve" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C3134 | att-requests | teamlead | button[button] "Reject" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C3135 | att-requests | teamlead | button[button] "Transfer to…" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C3136 | att-monthly | teamlead | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 1084 ms → /analytics/hr/attendance#monthly | WORKS |
| C3137 | att-monthly | teamlead | (page) console errors | none | none | WORKS |
| C3138 | att-monthly | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3139 | att-monthly | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3140 | att-monthly | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3141 | att-monthly | teamlead | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C3142 | att-monthly | teamlead | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C3143 | att-monthly | teamlead | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C3144 | att-monthly | teamlead | button "Notifications" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C3145 | att-monthly | teamlead | a "People" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/people | WORKS |
| C3146 | att-monthly | teamlead | a "Attendance" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance | WORKS |
| C3147 | att-monthly | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C3148 | att-monthly | teamlead | button[button] "Department" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C3149 | att-monthly | teamlead | button[button] "Employment type" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C3150 | att-monthly | teamlead | input "Search employee by name" | 00-design-inventory §Attendance view 4 | loads data (2 calls) | WORKS |
| C3151 | att-monthly | teamlead | button[button] "Reset" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C3152 | att-monthly | teamlead | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#analytics | WORKS |
| C3153 | att-monthly | teamlead | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#daily | WORKS |
| C3154 | att-monthly | teamlead | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 4 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C3155 | att-monthly | teamlead | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C3156 | att-monthly | teamlead | button[button] "Summary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C3157 | att-monthly | teamlead | button[button] "Day by day" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C3158 | att-monthly | teamlead | button[button] "Download for people shown" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C3159 | att-monthly | teamlead | button[button] "CSV package (.zip)" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C3160 | att-monthly | teamlead | button[button] "Previous" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C3161 | att-monthly | teamlead | button[button] "Next" | 00-design-inventory §Attendance view 4 | disabled: "This is this month: there are no later months yet" | DISABLED-WITH-REASON |
| C3162 | att-monthly | teamlead | button[button] "Open Emery Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C3163 | att-monthly | teamlead | button[button] "Open Indra Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C3164 | att-monthly | teamlead | button[button] "Open Ishaan Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C3165 | att-monthly | teamlead | button[button] "Open Kavya Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C3166 | att-monthly | teamlead | button[button] "Open Kiran Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C3167 | att-monthly | teamlead | button[button] "Open Neel Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C3168 | att-monthly | teamlead | button[button] "Open Pooja Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C3169 | att-monthly | teamlead | button[button] "Open Riya Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C3170 | att-monthly | teamlead | button[button] "Open Rohan Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C3171 | att-monthly | teamlead | button[button] "Open Zoya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C3172 | assets-analytics | teamlead | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 963 ms → /analytics/hr/people | WORKS |
| C3173 | assets-analytics | teamlead | (page) console errors | none | none | WORKS |
| C3174 | assets-analytics | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3175 | assets-analytics | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3176 | assets-analytics | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3177 | assets-analytics | teamlead | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C3178 | assets-analytics | teamlead | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C3179 | assets-analytics | teamlead | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C3180 | assets-analytics | teamlead | button "Notifications" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C3181 | assets-analytics | teamlead | a "People" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C3182 | assets-analytics | teamlead | a "Attendance" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C3183 | assets-analytics | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C3184 | assets-analytics | teamlead | button[button] "Department" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C3185 | assets-analytics | teamlead | button[button] "Employment type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C3186 | assets-analytics | teamlead | input "Search employee by name" | 00-design-inventory §Assets; owner list 8 Dec | loads data (1 calls) | WORKS |
| C3187 | assets-analytics | teamlead | button[button] "Reset" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C3188 | assets-analytics | teamlead | button[button] "Last working days 1" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C3189 | assets-analytics | teamlead | button[button] "Probation ending 0" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C3190 | assets-analytics | teamlead | button[button] "Internships / contracts ending 0" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C3191 | assets-analytics | teamlead | button[button] "Joining 0" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C3192 | assets-analytics | teamlead | button[button] "Birthdays 0" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C3193 | assets-analytics | teamlead | button[button] "Work anniversaries 1" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C3194 | assets-analytics | teamlead | button[button] "Joined, left or leaving 5" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C3195 | assets-analytics | teamlead | button[button] "Everyone 10" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C3196 | assets-register | teamlead | (page) load | 00-design-inventory §Assets register; < 3 s | 1007 ms → /analytics/hr/people | WORKS |
| C3197 | assets-register | teamlead | (page) console errors | none | none | WORKS |
| C3198 | assets-register | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3199 | assets-register | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3200 | assets-register | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3201 | assets-register | teamlead | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C3202 | assets-register | teamlead | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C3203 | assets-register | teamlead | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C3204 | assets-register | teamlead | button "Notifications" | 00-design-inventory §Assets register | updates the page | WORKS |
| C3205 | assets-register | teamlead | a "People" | 00-design-inventory §Assets register | updates the page | WORKS |
| C3206 | assets-register | teamlead | a "Attendance" | 00-design-inventory §Assets register | goes to /analytics/hr/attendance | WORKS |
| C3207 | assets-register | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C3208 | assets-register | teamlead | button[button] "Department" | 00-design-inventory §Assets register | updates the page | WORKS |
| C3209 | assets-register | teamlead | button[button] "Employment type" | 00-design-inventory §Assets register | updates the page | WORKS |
| C3210 | assets-register | teamlead | input "Search employee by name" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C3211 | assets-register | teamlead | button[button] "Reset" | 00-design-inventory §Assets register | updates the page | WORKS |
| C3212 | assets-register | teamlead | button[button] "Last working days 1" | 00-design-inventory §Assets register | updates the page | WORKS |
| C3213 | assets-register | teamlead | button[button] "Probation ending 0" | 00-design-inventory §Assets register | updates the page | WORKS |
| C3214 | assets-register | teamlead | button[button] "Internships / contracts ending 0" | 00-design-inventory §Assets register | updates the page | WORKS |
| C3215 | assets-register | teamlead | button[button] "Joining 0" | 00-design-inventory §Assets register | updates the page | WORKS |
| C3216 | assets-register | teamlead | button[button] "Birthdays 0" | 00-design-inventory §Assets register | updates the page | WORKS |
| C3217 | assets-register | teamlead | button[button] "Work anniversaries 1" | 00-design-inventory §Assets register | updates the page | WORKS |
| C3218 | assets-register | teamlead | button[button] "Joined, left or leaving 5" | 00-design-inventory §Assets register | already the selected option; clicking it again keeps the view | WORKS |
| C3219 | assets-register | teamlead | button[button] "Everyone 10" | 00-design-inventory §Assets register | updates the page | WORKS |
| C3220 | assets-requests | teamlead | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 962 ms → /analytics/hr/people | WORKS |
| C3221 | assets-requests | teamlead | (page) console errors | none | none | WORKS |
| C3222 | assets-requests | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3223 | assets-requests | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3224 | assets-requests | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3225 | assets-requests | teamlead | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C3226 | assets-requests | teamlead | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C3227 | assets-requests | teamlead | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C3228 | assets-requests | teamlead | button "Notifications" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C3229 | assets-requests | teamlead | a "People" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C3230 | assets-requests | teamlead | a "Attendance" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C3231 | assets-requests | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C3232 | assets-requests | teamlead | button[button] "Department" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C3233 | assets-requests | teamlead | button[button] "Employment type" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C3234 | assets-requests | teamlead | input "Search employee by name" | 00-design-inventory §Assets requests; owner list 8 Dec | loads data (1 calls) | WORKS |
| C3235 | assets-requests | teamlead | button[button] "Reset" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C3236 | assets-requests | teamlead | button[button] "Last working days 1" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C3237 | assets-requests | teamlead | button[button] "Probation ending 0" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C3238 | assets-requests | teamlead | button[button] "Internships / contracts ending 0" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C3239 | assets-requests | teamlead | button[button] "Joining 0" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C3240 | assets-requests | teamlead | button[button] "Birthdays 0" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C3241 | assets-requests | teamlead | button[button] "Work anniversaries 1" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C3242 | assets-requests | teamlead | button[button] "Joined, left or leaving 5" | 00-design-inventory §Assets requests; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C3243 | assets-requests | teamlead | button[button] "Everyone 10" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C3244 | my-assets | teamlead | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 1179 ms → /my-assets | WORKS |
| C3245 | my-assets | teamlead | (page) console errors | none | none | WORKS |
| C3246 | my-assets | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3247 | my-assets | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3248 | my-assets | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3249 | my-assets | teamlead | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C3250 | my-assets | teamlead | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C3251 | my-assets | teamlead | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C3252 | my-assets | teamlead | button "Notifications" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3253 | my-assets | teamlead | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3254 | my-assets | teamlead | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3255 | my-assets | teamlead | button[button] "My requests 1" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3256 | my-assets | teamlead | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3257 | my-assets | teamlead | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3258 | my-assets | teamlead | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3259 | my-assets | teamlead | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3260 | my-assets | teamlead | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3261 | my-assets | teamlead | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3262 | my-assets | teamlead | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C3263 | my-assets-waiting | teamlead | (page) load | Block 7 item 8 (manager step); < 3 s | 1142 ms → /my-assets?tab=waiting | WORKS |
| C3264 | my-assets-waiting | teamlead | (page) console errors | none | none | WORKS |
| C3265 | my-assets-waiting | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3266 | my-assets-waiting | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3267 | my-assets-waiting | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3268 | my-assets-waiting | teamlead | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C3269 | my-assets-waiting | teamlead | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C3270 | my-assets-waiting | teamlead | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C3271 | my-assets-waiting | teamlead | button "Notifications" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C3272 | my-assets-waiting | teamlead | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C3273 | my-assets-waiting | teamlead | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C3274 | my-assets-waiting | teamlead | button[button] "My requests 1" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C3275 | my-assets-waiting | teamlead | button[button] "Waiting for you 0" | Block 7 item 8 (manager step) | already the selected option; clicking it again keeps the view | WORKS |
| C3276 | asset-forms | teamlead | (page) load | owner list 8 Dec (#287 regression); < 3 s | 1141 ms → /asset-forms | WORKS |
| C3277 | asset-forms | teamlead | (page) console errors | none | none | WORKS |
| C3278 | asset-forms | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3279 | asset-forms | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3280 | asset-forms | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3281 | asset-forms | teamlead | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C3282 | asset-forms | teamlead | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C3283 | asset-forms | teamlead | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C3284 | asset-forms | teamlead | button "Notifications" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C3285 | dashboard | teamlead | (page) load | sidebar: owner Phase 2; < 3 s | 2397 ms → /dashboard | WORKS |
| C3286 | dashboard | teamlead | (page) console errors | none | none | WORKS |
| C3287 | dashboard | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3288 | dashboard | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3289 | dashboard | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3290 | dashboard | teamlead | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3291 | dashboard | teamlead | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3292 | dashboard | teamlead | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3293 | dashboard | teamlead | button "Notifications" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3294 | dashboard | teamlead | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3295 | dashboard | teamlead | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3296 | dashboard | teamlead | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C3297 | dashboard | teamlead | button[button] "0 waiting for your approval" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3298 | dashboard | teamlead | button[button] "0 projects you belong to" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3299 | dashboard | teamlead | button[button] "3 waiting for your decision" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3300 | dashboard | teamlead | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3301 | dashboard | teamlead | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3302 | dashboard | teamlead | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3303 | dashboard | teamlead | button[button] "Filter attendance calendar by employee name" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3304 | dashboard | teamlead | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3305 | dashboard | teamlead | button[button] "Open leave analysis for Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3306 | dashboard | teamlead | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3307 | dashboard | teamlead | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3308 | dashboard | teamlead | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3309 | dashboard | teamlead | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3310 | dashboard | teamlead | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3311 | dashboard | teamlead | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3312 | dashboard | teamlead | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3313 | dashboard | teamlead | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3314 | dashboard | teamlead | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3315 | dashboard | teamlead | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3316 | dashboard | teamlead | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3317 | dashboard | teamlead | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3318 | dashboard | teamlead | button[button] "2026-12-05: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3319 | dashboard | teamlead | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3320 | dashboard | teamlead | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3321 | dashboard | teamlead | button[button] "2026-12-08: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3322 | dashboard | teamlead | button[button] "2026-12-09: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3323 | dashboard | teamlead | button[button] "2026-12-10: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3324 | dashboard | teamlead | button[button] "2026-12-11: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3325 | dashboard | teamlead | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3326 | dashboard | teamlead | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3327 | dashboard | teamlead | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3328 | dashboard | teamlead | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3329 | dashboard | teamlead | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3330 | dashboard | teamlead | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3331 | dashboard | teamlead | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3332 | dashboard | teamlead | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3333 | dashboard | teamlead | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3334 | dashboard | teamlead | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3335 | dashboard | teamlead | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3336 | dashboard | teamlead | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3337 | dashboard | teamlead | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3338 | dashboard | teamlead | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3339 | dashboard | teamlead | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3340 | dashboard | teamlead | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3341 | dashboard | teamlead | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3342 | dashboard | teamlead | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3343 | dashboard | teamlead | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3344 | dashboard | teamlead | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3345 | dashboard | teamlead | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3346 | dashboard | teamlead | button[button] "Total present days: 6. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3347 | dashboard | teamlead | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3348 | dashboard | teamlead | button[button] "Total absent days: 3. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C3349 | dashboard | teamlead | button[button] "Show KPIs" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3350 | dashboard | teamlead | button[button] "What colours mean" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3351 | dashboard | teamlead | button[button] "TD Taylor Demo · Engineering ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3352 | dashboard | teamlead | button[button] "Month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3353 | dashboard | teamlead | button[button] "TIME Any time ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3354 | dashboard | teamlead | button[button] "COLOURS All ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3355 | dashboard | teamlead | button[button] "All days" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3356 | dashboard | teamlead | button[button] "1–15" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3357 | dashboard | teamlead | button[button] "16–31" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3358 | dashboard | teamlead | button[button] "1 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3359 | dashboard | teamlead | button[button] "2 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3360 | dashboard | teamlead | button[button] "3 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3361 | dashboard | teamlead | button[button] "4 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3362 | dashboard | teamlead | button[button] "5 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3363 | dashboard | teamlead | button[button] "6 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3364 | dashboard | teamlead | button[button] "7 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3365 | dashboard | teamlead | button[button] "8 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3366 | dashboard | teamlead | button[button] "9 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3367 | dashboard | teamlead | button[button] "10 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3368 | dashboard | teamlead | button[button] "11 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3369 | dashboard | teamlead | button[button] "12 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3370 | dashboard | teamlead | button[button] "13 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3371 | dashboard | teamlead | button[button] "14 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3372 | dashboard | teamlead | button[button] "15 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3373 | dashboard | teamlead | button[button] "16 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3374 | dashboard | teamlead | button[button] "17 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3375 | dashboard | teamlead | button[button] "18 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3376 | dashboard | teamlead | button[button] "19 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3377 | dashboard | teamlead | button[button] "20 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3378 | dashboard | teamlead | button[button] "21 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3379 | dashboard | teamlead | button[button] "22 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3380 | dashboard | teamlead | button[button] "23 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3381 | dashboard | teamlead | button[button] "24 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3382 | dashboard | teamlead | button[button] "25 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3383 | dashboard | teamlead | button[button] "26 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3384 | dashboard | teamlead | button[button] "27 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3385 | dashboard | teamlead | button[button] "28 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3386 | dashboard | teamlead | button[button] "29 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3387 | dashboard | teamlead | button[button] "30 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3388 | dashboard | teamlead | button[button] "31 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3389 | dashboard | teamlead | button[button] "Tue 1 Dec 9:19 AM – 6:22 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3390 | dashboard | teamlead | button[button] "Wed 2 Dec 9:31 AM – 6:57 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3391 | dashboard | teamlead | button[button] "Thu 3 Dec 9:11 AM – 6:57 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3392 | dashboard | teamlead | button[button] "Fri 4 Dec 9:21 AM – 7:21 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3393 | dashboard | teamlead | button[button] "Sat 5 Dec absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3394 | dashboard | teamlead | button[button] "Sun 6 Dec weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3395 | dashboard | teamlead | button[button] "Mon 7 Dec 9:29 AM – 7:10 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3396 | dashboard | teamlead | button[button] "Tue 8 Dec 10:06 AM – 8:06 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3397 | dashboard | teamlead | button[button] "Wed 9 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3398 | dashboard | teamlead | button[button] "Thu 10 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3399 | dashboard | teamlead | button[button] "Fri 11 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3400 | dashboard | teamlead | button[button] "Sat 12 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3401 | dashboard | teamlead | button[button] "Sun 13 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3402 | dashboard | teamlead | button[button] "Mon 14 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3403 | dashboard | teamlead | button[button] "Tue 15 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3404 | tickets | teamlead | (page) load | ; < 3 s | 1237 ms → /analytics/work/tickets | WORKS |
| C3405 | tickets | teamlead | (page) console errors | none | none | WORKS |
| C3406 | tickets | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3407 | tickets | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3408 | tickets | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3409 | tickets | teamlead | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C3410 | tickets | teamlead | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C3411 | tickets | teamlead | button[button] "Quick access" |  | opens a dialog | WORKS |
| C3412 | tickets | teamlead | button "Notifications" |  | updates the page | WORKS |
| C3413 | tickets | teamlead | a "Tickets" |  | updates the page | WORKS |
| C3414 | tickets | teamlead | button[button] "This financial year Apr – Dec 2026" |  | opens a dialog | WORKS |
| C3415 | tickets | teamlead | button[button] "Work type" |  | updates the page | WORKS |
| C3416 | tickets | teamlead | input "Search by person or ticket number" |  | loads data (1 calls) | WORKS |
| C3417 | tickets | teamlead | button[button] "Reset" |  | updates the page | WORKS |
| C3418 | tickets | teamlead | button[button] "Ticket analytics Work done, flow and reviews" |  | goes to /analytics/work/tickets#analytics | WORKS |
| C3419 | tickets | teamlead | button[button] "Needs attention today Overdue, late reviews, long timers" |  | goes to /analytics/work/tickets#today | WORKS |
| C3420 | tickets | teamlead | button[button] "Work by person A to Z, with who needs a look" |  | goes to /analytics/work/tickets#people | WORKS |
| C3421 | tickets | teamlead | button[button] "Reviews waiting Every ticket waiting for approval" |  | goes to /analytics/work/tickets#reviews | WORKS |
| C3422 | my-team | teamlead | (page) load | ; < 3 s | 1410 ms → /analytics/hr/people | WORKS |
| C3423 | my-team | teamlead | (page) console errors | none | none | WORKS |
| C3424 | my-team | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3425 | my-team | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3426 | my-team | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3427 | my-team | teamlead | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C3428 | my-team | teamlead | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C3429 | my-team | teamlead | button[button] "Quick access" |  | opens a dialog | WORKS |
| C3430 | my-team | teamlead | button "Notifications" |  | updates the page | WORKS |
| C3431 | my-team | teamlead | a "People" |  | updates the page | WORKS |
| C3432 | my-team | teamlead | a "Attendance" |  | goes to /analytics/hr/attendance | WORKS |
| C3433 | my-team | teamlead | button[button] "This financial year Apr – Dec 2026" |  | opens a dialog | WORKS |
| C3434 | my-team | teamlead | button[button] "Department" |  | updates the page | WORKS |
| C3435 | my-team | teamlead | button[button] "Employment type" |  | updates the page | WORKS |
| C3436 | my-team | teamlead | input "Search employee by name" |  | loads data (1 calls) | WORKS |
| C3437 | my-team | teamlead | button[button] "Reset" |  | updates the page | WORKS |
| C3438 | my-team | teamlead | button[button] "Last working days 1" |  | updates the page | WORKS |
| C3439 | my-team | teamlead | button[button] "Probation ending 0" |  | updates the page | WORKS |
| C3440 | my-team | teamlead | button[button] "Internships / contracts ending 0" |  | updates the page | WORKS |
| C3441 | my-team | teamlead | button[button] "Joining 0" |  | updates the page | WORKS |
| C3442 | my-team | teamlead | button[button] "Birthdays 0" |  | updates the page | WORKS |
| C3443 | my-team | teamlead | button[button] "Work anniversaries 1" |  | updates the page | WORKS |
| C3444 | my-team | teamlead | button[button] "Joined, left or leaving 5" |  | already the selected option; clicking it again keeps the view | WORKS |
| C3445 | my-team | teamlead | button[button] "Everyone 10" |  | updates the page | WORKS |
| C3446 | sidebar | teamlead | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · My assets · ANALYTICS · HR Management · People · Attendance · Work and Productivity · Tickets · Settings · TD Taylor Demo Team Lead | WORKS |
| C3447 | redirects | teamlead | /insights | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3448 | redirects | teamlead | /team | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3449 | redirects | teamlead | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3450 | redirects | teamlead | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /analytics/hr/attendance (Attendance) | WORKS |
| C3451 | redirects | teamlead | /assets | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3452 | redirects | teamlead | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C3453 | redirects | teamlead | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C3454 | redirects | teamlead | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |

## All rows, run 3, switches off
| id | page | role | control | expected (spec) | actual | status |
|---|---|---|---|---|---|---|
| C0001 | people | admin | (page) load | 00-design-inventory §People; < 3 s | 1236 ms → /analytics/hr/people (access message shown) | WORKS |
| C0002 | people | admin | (page) console errors | none | none | WORKS |
| C0003 | people | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0004 | people | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0005 | people | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0006 | people | admin | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C0007 | people | admin | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C0008 | people | admin | button[button] "Department filter" | 00-design-inventory §People | updates the page | WORKS |
| C0009 | people | admin | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C0010 | people | admin | button "Notifications" | 00-design-inventory §People | updates the page | WORKS |
| C0011 | att-analytics | admin | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 1187 ms → /analytics/hr/attendance#analytics (access message shown) | WORKS |
| C0012 | att-analytics | admin | (page) console errors | none | none | WORKS |
| C0013 | att-analytics | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0014 | att-analytics | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0015 | att-analytics | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0016 | att-analytics | admin | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C0017 | att-analytics | admin | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0018 | att-analytics | admin | button[button] "Department filter" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0019 | att-analytics | admin | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0020 | att-analytics | admin | button "Notifications" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0021 | att-daily | admin | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 1190 ms → /analytics/hr/attendance#daily (access message shown) | WORKS |
| C0022 | att-daily | admin | (page) console errors | none | none | WORKS |
| C0023 | att-daily | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0024 | att-daily | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0025 | att-daily | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0026 | att-daily | admin | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C0027 | att-daily | admin | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0028 | att-daily | admin | button[button] "Department filter" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0029 | att-daily | admin | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0030 | att-daily | admin | button "Notifications" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0031 | att-requests | admin | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 1185 ms → /analytics/hr/attendance#requests (access message shown) | WORKS |
| C0032 | att-requests | admin | (page) console errors | none | none | WORKS |
| C0033 | att-requests | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0034 | att-requests | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0035 | att-requests | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0036 | att-requests | admin | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C0037 | att-requests | admin | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0038 | att-requests | admin | button[button] "Department filter" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0039 | att-requests | admin | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0040 | att-requests | admin | button "Notifications" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0041 | att-monthly | admin | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 1151 ms → /analytics/hr/attendance#monthly (access message shown) | WORKS |
| C0042 | att-monthly | admin | (page) console errors | none | none | WORKS |
| C0043 | att-monthly | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0044 | att-monthly | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0045 | att-monthly | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0046 | att-monthly | admin | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C0047 | att-monthly | admin | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0048 | att-monthly | admin | button[button] "Department filter" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0049 | att-monthly | admin | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0050 | att-monthly | admin | button "Notifications" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0051 | assets-analytics | admin | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 1178 ms → /analytics/hr/assets#analytics (access message shown) | WORKS |
| C0052 | assets-analytics | admin | (page) console errors | none | none | WORKS |
| C0053 | assets-analytics | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0054 | assets-analytics | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0055 | assets-analytics | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0056 | assets-analytics | admin | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C0057 | assets-analytics | admin | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0058 | assets-analytics | admin | button[button] "Department filter" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0059 | assets-analytics | admin | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0060 | assets-analytics | admin | button "Notifications" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0061 | assets-register | admin | (page) load | 00-design-inventory §Assets register; < 3 s | 1204 ms → /analytics/hr/assets#register (access message shown) | WORKS |
| C0062 | assets-register | admin | (page) console errors | none | none | WORKS |
| C0063 | assets-register | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0064 | assets-register | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0065 | assets-register | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0066 | assets-register | admin | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C0067 | assets-register | admin | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0068 | assets-register | admin | button[button] "Department filter" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0069 | assets-register | admin | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0070 | assets-register | admin | button "Notifications" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0071 | assets-requests | admin | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 1176 ms → /analytics/hr/assets#requests (access message shown) | WORKS |
| C0072 | assets-requests | admin | (page) console errors | none | none | WORKS |
| C0073 | assets-requests | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0074 | assets-requests | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0075 | assets-requests | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0076 | assets-requests | admin | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C0077 | assets-requests | admin | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0078 | assets-requests | admin | button[button] "Department filter" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0079 | assets-requests | admin | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0080 | assets-requests | admin | button "Notifications" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0081 | my-assets | admin | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 1169 ms → /my-assets (access message shown) | WORKS |
| C0082 | my-assets | admin | (page) console errors | none | none | WORKS |
| C0083 | my-assets | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0084 | my-assets | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0085 | my-assets | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0086 | my-assets | admin | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C0087 | my-assets | admin | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C0088 | my-assets | admin | button[button] "Department filter" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0089 | my-assets | admin | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C0090 | my-assets | admin | button "Notifications" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0091 | my-assets-waiting | admin | (page) load | Block 7 item 8 (manager step); < 3 s | 1181 ms → /my-assets?tab=waiting (access message shown) | WORKS |
| C0092 | my-assets-waiting | admin | (page) console errors | none | none | WORKS |
| C0093 | my-assets-waiting | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0094 | my-assets-waiting | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0095 | my-assets-waiting | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0096 | my-assets-waiting | admin | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C0097 | my-assets-waiting | admin | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C0098 | my-assets-waiting | admin | button[button] "Department filter" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0099 | my-assets-waiting | admin | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C0100 | my-assets-waiting | admin | button "Notifications" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0101 | asset-forms | admin | (page) load | owner list 8 Dec (#287 regression); < 3 s | 1193 ms → /asset-forms | WORKS |
| C0102 | asset-forms | admin | (page) console errors | none | none | WORKS |
| C0103 | asset-forms | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0104 | asset-forms | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0105 | asset-forms | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0106 | asset-forms | admin | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C0107 | asset-forms | admin | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C0108 | asset-forms | admin | button[button] "Department filter" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C0109 | asset-forms | admin | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C0110 | asset-forms | admin | button "Notifications" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C0111 | asset-forms | admin | a "All asset forms (HR record)" | owner list 8 Dec (#287 regression) | goes to /assets?tab=forms | WORKS |
| C0112 | dashboard | admin | (page) load | sidebar: owner Phase 2; < 3 s | 2181 ms → /dashboard | WORKS |
| C0113 | dashboard | admin | (page) console errors | none | none | WORKS |
| C0114 | dashboard | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0115 | dashboard | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0116 | dashboard | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0117 | dashboard | admin | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0118 | dashboard | admin | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0119 | dashboard | admin | button[button] "Department filter" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0120 | dashboard | admin | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0121 | dashboard | admin | button "Notifications" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0122 | dashboard | admin | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0123 | dashboard | admin | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0124 | dashboard | admin | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0125 | dashboard | admin | button[button] "0 waiting for your approval" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0126 | dashboard | admin | button[button] "0 active company projects" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0127 | dashboard | admin | button[button] "12 waiting for your decision" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0128 | dashboard | admin | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0129 | dashboard | admin | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0130 | dashboard | admin | button[button] "Create announcement" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0131 | dashboard | admin | button[button] "Edit latest announcement" | sidebar: owner Phase 2 | disabled: "Edit latest announcement" | DISABLED-WITH-REASON |
| C0132 | dashboard | admin | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0133 | dashboard | admin | button[button] "Filter attendance calendar by employee name" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0134 | dashboard | admin | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0135 | dashboard | admin | button[button] "Open leave analysis for Alex Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0136 | dashboard | admin | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0137 | dashboard | admin | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0138 | dashboard | admin | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0139 | dashboard | admin | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0140 | dashboard | admin | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0141 | dashboard | admin | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0142 | dashboard | admin | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0143 | dashboard | admin | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0144 | dashboard | admin | button[button] "2026-12-01: Late · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0145 | dashboard | admin | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0146 | dashboard | admin | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0147 | dashboard | admin | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0148 | dashboard | admin | button[button] "2026-12-05: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0149 | dashboard | admin | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0150 | dashboard | admin | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0151 | dashboard | admin | button[button] "2026-12-08: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0152 | dashboard | admin | button[button] "2026-12-09: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0153 | dashboard | admin | button[button] "2026-12-10: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0154 | dashboard | admin | button[button] "2026-12-11: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0155 | dashboard | admin | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0156 | dashboard | admin | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0157 | dashboard | admin | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0158 | dashboard | admin | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0159 | dashboard | admin | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0160 | dashboard | admin | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0161 | dashboard | admin | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0162 | dashboard | admin | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0163 | dashboard | admin | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0164 | dashboard | admin | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0165 | dashboard | admin | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0166 | dashboard | admin | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0167 | dashboard | admin | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0168 | dashboard | admin | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0169 | dashboard | admin | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0170 | dashboard | admin | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0171 | dashboard | admin | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0172 | dashboard | admin | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0173 | dashboard | admin | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0174 | dashboard | admin | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0175 | dashboard | admin | button[button] "Total late marks: 1. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0176 | dashboard | admin | button[button] "Total present days: 7. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0177 | dashboard | admin | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0178 | dashboard | admin | button[button] "Total absent days: 2. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0179 | dashboard | admin | button[button] "Show KPIs" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0180 | dashboard | admin | button[button] "What colours mean" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0181 | dashboard | admin | button[button] "AE Alex Example ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0182 | dashboard | admin | button[button] "Month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0183 | dashboard | admin | button[button] "TIME Any time ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0184 | dashboard | admin | button[button] "COLOURS All ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0185 | dashboard | admin | button[button] "All days" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0186 | dashboard | admin | button[button] "1–15" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0187 | dashboard | admin | button[button] "16–31" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0188 | dashboard | admin | button[button] "1 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0189 | dashboard | admin | button[button] "2 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0190 | dashboard | admin | button[button] "3 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0191 | dashboard | admin | button[button] "4 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0192 | dashboard | admin | button[button] "5 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0193 | dashboard | admin | button[button] "6 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0194 | dashboard | admin | button[button] "7 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0195 | dashboard | admin | button[button] "8 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0196 | dashboard | admin | button[button] "9 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0197 | dashboard | admin | button[button] "10 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0198 | dashboard | admin | button[button] "11 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0199 | dashboard | admin | button[button] "12 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0200 | dashboard | admin | button[button] "13 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0201 | dashboard | admin | button[button] "14 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0202 | dashboard | admin | button[button] "15 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0203 | dashboard | admin | button[button] "16 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0204 | dashboard | admin | button[button] "17 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0205 | dashboard | admin | button[button] "18 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0206 | dashboard | admin | button[button] "19 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0207 | dashboard | admin | button[button] "20 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0208 | dashboard | admin | button[button] "21 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0209 | dashboard | admin | button[button] "22 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0210 | dashboard | admin | button[button] "23 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0211 | dashboard | admin | button[button] "24 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0212 | dashboard | admin | button[button] "25 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0213 | dashboard | admin | button[button] "26 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0214 | dashboard | admin | button[button] "27 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0215 | dashboard | admin | button[button] "28 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0216 | dashboard | admin | button[button] "29 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0217 | dashboard | admin | button[button] "30 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0218 | dashboard | admin | button[button] "31 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0219 | dashboard | admin | button[button] "Tue 1 Dec 10:51 AM – 8:09 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0220 | dashboard | admin | button[button] "Wed 2 Dec 10:11 AM – 8:02 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0221 | dashboard | admin | button[button] "Thu 3 Dec 9:57 AM – 7:20 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0222 | dashboard | admin | button[button] "Fri 4 Dec 9:54 AM – 7:47 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0223 | dashboard | admin | button[button] "Sat 5 Dec 9:38 AM – 7:36 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0224 | dashboard | admin | button[button] "Sun 6 Dec weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0225 | dashboard | admin | button[button] "Mon 7 Dec 9:41 AM – 6:42 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0226 | dashboard | admin | button[button] "Tue 8 Dec 9:29 AM – 6:59 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0227 | dashboard | admin | button[button] "Wed 9 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0228 | dashboard | admin | button[button] "Thu 10 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0229 | dashboard | admin | button[button] "Fri 11 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0230 | dashboard | admin | button[button] "Sat 12 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0231 | dashboard | admin | button[button] "Sun 13 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0232 | dashboard | admin | button[button] "Mon 14 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0233 | dashboard | admin | button[button] "Tue 15 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0234 | tickets | admin | (page) load | ; < 3 s | 1227 ms → /analytics/work/tickets | WORKS |
| C0235 | tickets | admin | (page) console errors | none | none | WORKS |
| C0236 | tickets | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0237 | tickets | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0238 | tickets | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0239 | tickets | admin | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C0240 | tickets | admin | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C0241 | tickets | admin | button[button] "Department filter" |  | updates the page | WORKS |
| C0242 | tickets | admin | button[button] "Quick access" |  | opens a dialog | WORKS |
| C0243 | tickets | admin | button "Notifications" |  | updates the page | WORKS |
| C0244 | tickets | admin | a "Tickets" |  | updates the page | WORKS |
| C0245 | tickets | admin | button[button] "This financial year Apr – Dec 2026" |  | opens a dialog | WORKS |
| C0246 | tickets | admin | button[button] "Department" |  | updates the page | WORKS |
| C0247 | tickets | admin | button[button] "Work type" |  | updates the page | WORKS |
| C0248 | tickets | admin | input "Search by person or ticket number" |  | loads data (1 calls) | WORKS |
| C0249 | tickets | admin | button[button] "Reset" |  | updates the page | WORKS |
| C0250 | tickets | admin | button[button] "Ticket analytics Work done, flow and reviews" |  | goes to /analytics/work/tickets#analytics | WORKS |
| C0251 | tickets | admin | button[button] "Needs attention today Overdue, late reviews, long timers" |  | goes to /analytics/work/tickets#today | WORKS |
| C0252 | tickets | admin | button[button] "Work by person A to Z, with who needs a look" |  | goes to /analytics/work/tickets#people | WORKS |
| C0253 | tickets | admin | button[button] "Reviews waiting Every ticket waiting for approval" |  | goes to /analytics/work/tickets#reviews | WORKS |
| C0254 | my-team | admin | (page) load | ; < 3 s | 1190 ms → /team | WORKS |
| C0255 | my-team | admin | (page) console errors | none | none | WORKS |
| C0256 | my-team | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0257 | my-team | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0258 | my-team | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0259 | my-team | admin | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C0260 | my-team | admin | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C0261 | my-team | admin | button[button] "Department filter" |  | updates the page | WORKS |
| C0262 | my-team | admin | button[button] "Quick access" |  | opens a dialog | WORKS |
| C0263 | my-team | admin | button "Notifications" |  | updates the page | WORKS |
| C0264 | my-team | admin | button "Team" |  | updates the page | WORKS |
| C0265 | my-team | admin | button "Live Status" |  | loads data (1 calls) | WORKS |
| C0266 | my-team | admin | input "Search by name, email, or department…" |  | updates the page | WORKS |
| C0267 | my-team | admin | select "Department" |  | updates the page | WORKS |
| C0268 | my-team | admin | button "Add" |  | loads data (1 calls) | WORKS |
| C0269 | sidebar | admin | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · My Team · MY WORK · My Attendance · Leave · ANALYTICS · Work and Productivity · Tickets · Insights · Analytics · Attendance Console · ADMIN · Users & Roles · Departments · Inventory Management · Settings · AE Alex Example Admin | WORKS |
| C0270 | redirects | admin | /insights | retired pages redirect when switches on; Leave never retired | → /insights/attendance (Insights) | WORKS |
| C0271 | redirects | admin | /team | retired pages redirect when switches on; Leave never retired | → /team (MY TEAM) | WORKS |
| C0272 | redirects | admin | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics (ANALYTICS) | WORKS |
| C0273 | redirects | admin | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /attendance/admin (ATTENDANCE CONSOLE) | WORKS |
| C0274 | redirects | admin | /assets | retired pages redirect when switches on; Leave never retired | → /assets (Inventory Management) | WORKS |
| C0275 | redirects | admin | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C0276 | redirects | admin | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C0277 | redirects | admin | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr (HR Management) | WORKS |
| C0278 | people | employee | (page) load | 00-design-inventory §People; < 3 s | 901 ms → /analytics/hr/people (access message shown) | WORKS |
| C0279 | people | employee | (page) console errors | none | none | WORKS |
| C0280 | people | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0281 | people | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0282 | people | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0283 | people | employee | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C0284 | people | employee | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C0285 | people | employee | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C0286 | people | employee | button "Notifications" | 00-design-inventory §People | updates the page | WORKS |
| C0287 | att-analytics | employee | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 896 ms → /analytics/hr/attendance#analytics (access message shown) | WORKS |
| C0288 | att-analytics | employee | (page) console errors | none | none | WORKS |
| C0289 | att-analytics | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0290 | att-analytics | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0291 | att-analytics | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0292 | att-analytics | employee | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C0293 | att-analytics | employee | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0294 | att-analytics | employee | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0295 | att-analytics | employee | button "Notifications" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0296 | att-daily | employee | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 886 ms → /analytics/hr/attendance#daily (access message shown) | WORKS |
| C0297 | att-daily | employee | (page) console errors | none | none | WORKS |
| C0298 | att-daily | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0299 | att-daily | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0300 | att-daily | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0301 | att-daily | employee | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C0302 | att-daily | employee | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0303 | att-daily | employee | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0304 | att-daily | employee | button "Notifications" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0305 | att-requests | employee | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 879 ms → /analytics/hr/attendance#requests (access message shown) | WORKS |
| C0306 | att-requests | employee | (page) console errors | none | none | WORKS |
| C0307 | att-requests | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0308 | att-requests | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0309 | att-requests | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0310 | att-requests | employee | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C0311 | att-requests | employee | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0312 | att-requests | employee | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0313 | att-requests | employee | button "Notifications" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0314 | att-monthly | employee | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 896 ms → /analytics/hr/attendance#monthly (access message shown) | WORKS |
| C0315 | att-monthly | employee | (page) console errors | none | none | WORKS |
| C0316 | att-monthly | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0317 | att-monthly | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0318 | att-monthly | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0319 | att-monthly | employee | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C0320 | att-monthly | employee | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0321 | att-monthly | employee | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0322 | att-monthly | employee | button "Notifications" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0323 | assets-analytics | employee | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 896 ms → /analytics/hr/assets#analytics (access message shown) | WORKS |
| C0324 | assets-analytics | employee | (page) console errors | none | none | WORKS |
| C0325 | assets-analytics | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0326 | assets-analytics | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0327 | assets-analytics | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0328 | assets-analytics | employee | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C0329 | assets-analytics | employee | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0330 | assets-analytics | employee | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0331 | assets-analytics | employee | button "Notifications" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0332 | assets-register | employee | (page) load | 00-design-inventory §Assets register; < 3 s | 883 ms → /analytics/hr/assets#register (access message shown) | WORKS |
| C0333 | assets-register | employee | (page) console errors | none | none | WORKS |
| C0334 | assets-register | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0335 | assets-register | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0336 | assets-register | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0337 | assets-register | employee | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C0338 | assets-register | employee | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0339 | assets-register | employee | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0340 | assets-register | employee | button "Notifications" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0341 | assets-requests | employee | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 906 ms → /analytics/hr/assets#requests (access message shown) | WORKS |
| C0342 | assets-requests | employee | (page) console errors | none | none | WORKS |
| C0343 | assets-requests | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0344 | assets-requests | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0345 | assets-requests | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0346 | assets-requests | employee | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C0347 | assets-requests | employee | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0348 | assets-requests | employee | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0349 | assets-requests | employee | button "Notifications" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0350 | my-assets | employee | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 890 ms → /my-assets (access message shown) | WORKS |
| C0351 | my-assets | employee | (page) console errors | none | none | WORKS |
| C0352 | my-assets | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0353 | my-assets | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0354 | my-assets | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0355 | my-assets | employee | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C0356 | my-assets | employee | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C0357 | my-assets | employee | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C0358 | my-assets | employee | button "Notifications" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0359 | my-assets-waiting | employee | (page) load | Block 7 item 8 (manager step); < 3 s | 881 ms → /my-assets?tab=waiting (access message shown) | WORKS |
| C0360 | my-assets-waiting | employee | (page) console errors | none | none | WORKS |
| C0361 | my-assets-waiting | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0362 | my-assets-waiting | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0363 | my-assets-waiting | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0364 | my-assets-waiting | employee | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C0365 | my-assets-waiting | employee | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C0366 | my-assets-waiting | employee | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C0367 | my-assets-waiting | employee | button "Notifications" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0368 | asset-forms | employee | (page) load | owner list 8 Dec (#287 regression); < 3 s | 894 ms → /asset-forms | WORKS |
| C0369 | asset-forms | employee | (page) console errors | none | none | WORKS |
| C0370 | asset-forms | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0371 | asset-forms | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0372 | asset-forms | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0373 | asset-forms | employee | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C0374 | asset-forms | employee | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C0375 | asset-forms | employee | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C0376 | asset-forms | employee | button "Notifications" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C0377 | asset-forms | employee | a "Asset issuance form (single asset) AF-20261127-AC6271 · DK-05 · Sent 27 Nov 2026" | owner list 8 Dec (#287 regression) | goes to /asset-forms/c3255600d39f1623b9068bd3a | WORKS |
| C0378 | dashboard | employee | (page) load | sidebar: owner Phase 2; < 3 s | 2091 ms → /dashboard | WORKS |
| C0379 | dashboard | employee | (page) console errors | none | none | WORKS |
| C0380 | dashboard | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0381 | dashboard | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0382 | dashboard | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0383 | dashboard | employee | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0384 | dashboard | employee | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0385 | dashboard | employee | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0386 | dashboard | employee | button "Notifications" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0387 | dashboard | employee | button[button] "Break" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0388 | dashboard | employee | button[button] "Meeting" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0389 | dashboard | employee | button[button] "Call" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0390 | dashboard | employee | button "End Day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0391 | dashboard | employee | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0392 | dashboard | employee | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0393 | dashboard | employee | button[button] "0 projects you belong to" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0394 | dashboard | employee | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0395 | dashboard | employee | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0396 | dashboard | employee | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0397 | dashboard | employee | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0398 | dashboard | employee | button[button] "Open leave analysis for Emery Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0399 | dashboard | employee | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0400 | dashboard | employee | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0401 | dashboard | employee | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0402 | dashboard | employee | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0403 | dashboard | employee | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0404 | dashboard | employee | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0405 | dashboard | employee | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0406 | dashboard | employee | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0407 | dashboard | employee | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0408 | dashboard | employee | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0409 | dashboard | employee | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0410 | dashboard | employee | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0411 | dashboard | employee | button[button] "2026-12-05: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0412 | dashboard | employee | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0413 | dashboard | employee | button[button] "2026-12-07: Leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0414 | dashboard | employee | button[button] "2026-12-08: Leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0415 | dashboard | employee | button[button] "2026-12-09: Leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0416 | dashboard | employee | button[button] "2026-12-10: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0417 | dashboard | employee | button[button] "2026-12-11: Working · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0418 | dashboard | employee | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0419 | dashboard | employee | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0420 | dashboard | employee | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0421 | dashboard | employee | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0422 | dashboard | employee | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0423 | dashboard | employee | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0424 | dashboard | employee | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0425 | dashboard | employee | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0426 | dashboard | employee | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0427 | dashboard | employee | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0428 | dashboard | employee | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0429 | dashboard | employee | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0430 | dashboard | employee | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0431 | dashboard | employee | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0432 | dashboard | employee | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0433 | dashboard | employee | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0434 | dashboard | employee | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0435 | dashboard | employee | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0436 | dashboard | employee | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0437 | dashboard | employee | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0438 | dashboard | employee | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0439 | dashboard | employee | button[button] "Total present days: 6. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0440 | dashboard | employee | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0441 | dashboard | employee | button[button] "Total absent days: 1. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0442 | tickets | employee | (page) load | ; < 3 s | 902 ms → /analytics/work/tickets (access message shown) | WORKS |
| C0443 | tickets | employee | (page) console errors | none | none | WORKS |
| C0444 | tickets | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0445 | tickets | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0446 | tickets | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0447 | tickets | employee | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C0448 | tickets | employee | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C0449 | tickets | employee | button[button] "Quick access" |  | opens a dialog | WORKS |
| C0450 | tickets | employee | button "Notifications" |  | updates the page | WORKS |
| C0451 | my-team | employee | (page) load | ; < 3 s | 902 ms → /team | WORKS |
| C0452 | my-team | employee | (page) console errors | none | none | WORKS |
| C0453 | my-team | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0454 | my-team | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0455 | my-team | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0456 | my-team | employee | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C0457 | my-team | employee | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C0458 | my-team | employee | button[button] "Quick access" |  | opens a dialog | WORKS |
| C0459 | my-team | employee | button "Notifications" |  | updates the page | WORKS |
| C0460 | my-team | employee | input "Search by name, email, or department…" |  | updates the page | WORKS |
| C0461 | sidebar | employee | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · ANALYTICS · Insights · Settings · ET Emery Test Employee | WORKS |
| C0462 | redirects | employee | /insights | retired pages redirect when switches on; Leave never retired | → /insights/attendance (Insights) | WORKS |
| C0463 | redirects | employee | /team | retired pages redirect when switches on; Leave never retired | → /team (MY TEAM) | WORKS |
| C0464 | redirects | employee | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics (Analytics is not available for your role) | WORKS |
| C0465 | redirects | employee | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /attendance/admin (ATTENDANCE CONSOLE) | WORKS |
| C0466 | redirects | employee | /assets | retired pages redirect when switches on; Leave never retired | → /assets (Admin or HR access required) | WORKS |
| C0467 | redirects | employee | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C0468 | redirects | employee | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C0469 | redirects | employee | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr (HR Management) | WORKS |
| C0470 | people | hr | (page) load | 00-design-inventory §People; < 3 s | 903 ms → /analytics/hr/people (access message shown) | WORKS |
| C0471 | people | hr | (page) console errors | none | none | WORKS |
| C0472 | people | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0473 | people | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0474 | people | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0475 | people | hr | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C0476 | people | hr | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C0477 | people | hr | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C0478 | people | hr | button "Notifications" | 00-design-inventory §People | updates the page | WORKS |
| C0479 | att-analytics | hr | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 899 ms → /analytics/hr/attendance#analytics (access message shown) | WORKS |
| C0480 | att-analytics | hr | (page) console errors | none | none | WORKS |
| C0481 | att-analytics | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0482 | att-analytics | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0483 | att-analytics | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0484 | att-analytics | hr | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C0485 | att-analytics | hr | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0486 | att-analytics | hr | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0487 | att-analytics | hr | button "Notifications" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0488 | att-daily | hr | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 901 ms → /analytics/hr/attendance#daily (access message shown) | WORKS |
| C0489 | att-daily | hr | (page) console errors | none | none | WORKS |
| C0490 | att-daily | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0491 | att-daily | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0492 | att-daily | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0493 | att-daily | hr | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C0494 | att-daily | hr | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0495 | att-daily | hr | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0496 | att-daily | hr | button "Notifications" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0497 | att-requests | hr | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 886 ms → /analytics/hr/attendance#requests (access message shown) | WORKS |
| C0498 | att-requests | hr | (page) console errors | none | none | WORKS |
| C0499 | att-requests | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0500 | att-requests | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0501 | att-requests | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0502 | att-requests | hr | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C0503 | att-requests | hr | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0504 | att-requests | hr | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0505 | att-requests | hr | button "Notifications" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0506 | att-monthly | hr | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 890 ms → /analytics/hr/attendance#monthly (access message shown) | WORKS |
| C0507 | att-monthly | hr | (page) console errors | none | none | WORKS |
| C0508 | att-monthly | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0509 | att-monthly | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0510 | att-monthly | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0511 | att-monthly | hr | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C0512 | att-monthly | hr | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0513 | att-monthly | hr | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0514 | att-monthly | hr | button "Notifications" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0515 | assets-analytics | hr | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 895 ms → /analytics/hr/assets#analytics (access message shown) | WORKS |
| C0516 | assets-analytics | hr | (page) console errors | none | none | WORKS |
| C0517 | assets-analytics | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0518 | assets-analytics | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0519 | assets-analytics | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0520 | assets-analytics | hr | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C0521 | assets-analytics | hr | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0522 | assets-analytics | hr | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0523 | assets-analytics | hr | button "Notifications" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0524 | assets-register | hr | (page) load | 00-design-inventory §Assets register; < 3 s | 880 ms → /analytics/hr/assets#register (access message shown) | WORKS |
| C0525 | assets-register | hr | (page) console errors | none | none | WORKS |
| C0526 | assets-register | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0527 | assets-register | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0528 | assets-register | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0529 | assets-register | hr | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C0530 | assets-register | hr | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0531 | assets-register | hr | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0532 | assets-register | hr | button "Notifications" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0533 | assets-requests | hr | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 886 ms → /analytics/hr/assets#requests (access message shown) | WORKS |
| C0534 | assets-requests | hr | (page) console errors | none | none | WORKS |
| C0535 | assets-requests | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0536 | assets-requests | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0537 | assets-requests | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0538 | assets-requests | hr | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C0539 | assets-requests | hr | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0540 | assets-requests | hr | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0541 | assets-requests | hr | button "Notifications" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0542 | my-assets | hr | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 877 ms → /my-assets (access message shown) | WORKS |
| C0543 | my-assets | hr | (page) console errors | none | none | WORKS |
| C0544 | my-assets | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0545 | my-assets | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0546 | my-assets | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0547 | my-assets | hr | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C0548 | my-assets | hr | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C0549 | my-assets | hr | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C0550 | my-assets | hr | button "Notifications" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0551 | my-assets-waiting | hr | (page) load | Block 7 item 8 (manager step); < 3 s | 878 ms → /my-assets?tab=waiting (access message shown) | WORKS |
| C0552 | my-assets-waiting | hr | (page) console errors | none | none | WORKS |
| C0553 | my-assets-waiting | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0554 | my-assets-waiting | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0555 | my-assets-waiting | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0556 | my-assets-waiting | hr | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C0557 | my-assets-waiting | hr | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C0558 | my-assets-waiting | hr | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C0559 | my-assets-waiting | hr | button "Notifications" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0560 | asset-forms | hr | (page) load | owner list 8 Dec (#287 regression); < 3 s | 981 ms → /asset-forms | WORKS |
| C0561 | asset-forms | hr | (page) console errors | none | none | WORKS |
| C0562 | asset-forms | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0563 | asset-forms | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0564 | asset-forms | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0565 | asset-forms | hr | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C0566 | asset-forms | hr | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C0567 | asset-forms | hr | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C0568 | asset-forms | hr | button "Notifications" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C0569 | dashboard | hr | (page) load | sidebar: owner Phase 2; < 3 s | 1265 ms → /dashboard | WORKS |
| C0570 | dashboard | hr | (page) console errors | none | none | WORKS |
| C0571 | dashboard | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0572 | dashboard | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0573 | dashboard | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0574 | dashboard | hr | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0575 | dashboard | hr | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0576 | dashboard | hr | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0577 | dashboard | hr | button "Notifications" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0578 | dashboard | hr | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0579 | dashboard | hr | button[button] "11 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0580 | dashboard | hr | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0581 | dashboard | hr | button[button] "0 projects you belong to" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0582 | dashboard | hr | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0583 | dashboard | hr | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0584 | dashboard | hr | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0585 | dashboard | hr | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0586 | dashboard | hr | button[button] "Open leave analysis for Harper Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0587 | dashboard | hr | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0588 | dashboard | hr | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0589 | dashboard | hr | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0590 | dashboard | hr | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0591 | dashboard | hr | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0592 | dashboard | hr | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0593 | dashboard | hr | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0594 | dashboard | hr | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0595 | dashboard | hr | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0596 | dashboard | hr | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0597 | dashboard | hr | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0598 | dashboard | hr | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0599 | dashboard | hr | button[button] "2026-12-05: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0600 | dashboard | hr | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0601 | dashboard | hr | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0602 | dashboard | hr | button[button] "2026-12-08: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0603 | dashboard | hr | button[button] "2026-12-09: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0604 | dashboard | hr | button[button] "2026-12-10: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0605 | dashboard | hr | button[button] "2026-12-11: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0606 | dashboard | hr | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0607 | dashboard | hr | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0608 | dashboard | hr | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0609 | dashboard | hr | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0610 | dashboard | hr | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0611 | dashboard | hr | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0612 | dashboard | hr | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0613 | dashboard | hr | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0614 | dashboard | hr | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0615 | dashboard | hr | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0616 | dashboard | hr | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0617 | dashboard | hr | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0618 | dashboard | hr | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0619 | dashboard | hr | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0620 | dashboard | hr | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0621 | dashboard | hr | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0622 | dashboard | hr | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0623 | dashboard | hr | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0624 | dashboard | hr | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0625 | dashboard | hr | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0626 | dashboard | hr | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0627 | dashboard | hr | button[button] "Total present days: 7. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0628 | dashboard | hr | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0629 | dashboard | hr | button[button] "Total absent days: 2. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0630 | tickets | hr | (page) load | ; < 3 s | 916 ms → /analytics/work/tickets (access message shown) | WORKS |
| C0631 | tickets | hr | (page) console errors | none | none | WORKS |
| C0632 | tickets | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0633 | tickets | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0634 | tickets | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0635 | tickets | hr | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C0636 | tickets | hr | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C0637 | tickets | hr | button[button] "Quick access" |  | opens a dialog | WORKS |
| C0638 | tickets | hr | button "Notifications" |  | updates the page | WORKS |
| C0639 | my-team | hr | (page) load | ; < 3 s | 898 ms → /team | WORKS |
| C0640 | my-team | hr | (page) console errors | none | none | WORKS |
| C0641 | my-team | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0642 | my-team | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0643 | my-team | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0644 | my-team | hr | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C0645 | my-team | hr | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C0646 | my-team | hr | button[button] "Quick access" |  | opens a dialog | WORKS |
| C0647 | my-team | hr | button "Notifications" |  | updates the page | WORKS |
| C0648 | my-team | hr | input "Search by name, email, or department…" |  | updates the page | WORKS |
| C0649 | my-team | hr | select "Department" |  | updates the page | WORKS |
| C0650 | my-team | hr | button "Add" |  | loads data (1 calls) | WORKS |
| C0651 | sidebar | hr | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · ANALYTICS · Insights · Settings · HS Harper Sample Employee | WORKS |
| C0652 | redirects | hr | /insights | retired pages redirect when switches on; Leave never retired | → /insights/attendance (Insights) | WORKS |
| C0653 | redirects | hr | /team | retired pages redirect when switches on; Leave never retired | → /team (MY TEAM) | WORKS |
| C0654 | redirects | hr | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics (Analytics is not available for your role) | WORKS |
| C0655 | redirects | hr | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /attendance/admin (ATTENDANCE CONSOLE) | WORKS |
| C0656 | redirects | hr | /assets | retired pages redirect when switches on; Leave never retired | → /assets (Admin or HR access required) | WORKS |
| C0657 | redirects | hr | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C0658 | redirects | hr | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C0659 | redirects | hr | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr (HR Management) | WORKS |
| C0660 | people | intern | (page) load | 00-design-inventory §People; < 3 s | 905 ms → /analytics/hr/people (access message shown) | WORKS |
| C0661 | people | intern | (page) console errors | none | none | WORKS |
| C0662 | people | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0663 | people | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0664 | people | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0665 | people | intern | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C0666 | people | intern | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C0667 | people | intern | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C0668 | people | intern | button "Notifications" | 00-design-inventory §People | updates the page | WORKS |
| C0669 | att-analytics | intern | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 892 ms → /analytics/hr/attendance#analytics (access message shown) | WORKS |
| C0670 | att-analytics | intern | (page) console errors | none | none | WORKS |
| C0671 | att-analytics | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0672 | att-analytics | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0673 | att-analytics | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0674 | att-analytics | intern | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C0675 | att-analytics | intern | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0676 | att-analytics | intern | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0677 | att-analytics | intern | button "Notifications" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0678 | att-daily | intern | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 895 ms → /analytics/hr/attendance#daily (access message shown) | WORKS |
| C0679 | att-daily | intern | (page) console errors | none | none | WORKS |
| C0680 | att-daily | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0681 | att-daily | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0682 | att-daily | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0683 | att-daily | intern | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C0684 | att-daily | intern | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0685 | att-daily | intern | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0686 | att-daily | intern | button "Notifications" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0687 | att-requests | intern | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 929 ms → /analytics/hr/attendance#requests (access message shown) | WORKS |
| C0688 | att-requests | intern | (page) console errors | none | none | WORKS |
| C0689 | att-requests | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0690 | att-requests | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0691 | att-requests | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0692 | att-requests | intern | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C0693 | att-requests | intern | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0694 | att-requests | intern | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0695 | att-requests | intern | button "Notifications" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0696 | att-monthly | intern | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 872 ms → /analytics/hr/attendance#monthly (access message shown) | WORKS |
| C0697 | att-monthly | intern | (page) console errors | none | none | WORKS |
| C0698 | att-monthly | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0699 | att-monthly | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0700 | att-monthly | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0701 | att-monthly | intern | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C0702 | att-monthly | intern | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0703 | att-monthly | intern | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0704 | att-monthly | intern | button "Notifications" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0705 | assets-analytics | intern | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 885 ms → /analytics/hr/assets#analytics (access message shown) | WORKS |
| C0706 | assets-analytics | intern | (page) console errors | none | none | WORKS |
| C0707 | assets-analytics | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0708 | assets-analytics | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0709 | assets-analytics | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0710 | assets-analytics | intern | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C0711 | assets-analytics | intern | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0712 | assets-analytics | intern | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0713 | assets-analytics | intern | button "Notifications" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0714 | assets-register | intern | (page) load | 00-design-inventory §Assets register; < 3 s | 909 ms → /analytics/hr/assets#register (access message shown) | WORKS |
| C0715 | assets-register | intern | (page) console errors | none | none | WORKS |
| C0716 | assets-register | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0717 | assets-register | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0718 | assets-register | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0719 | assets-register | intern | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C0720 | assets-register | intern | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0721 | assets-register | intern | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0722 | assets-register | intern | button "Notifications" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0723 | assets-requests | intern | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 879 ms → /analytics/hr/assets#requests (access message shown) | WORKS |
| C0724 | assets-requests | intern | (page) console errors | none | none | WORKS |
| C0725 | assets-requests | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0726 | assets-requests | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0727 | assets-requests | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0728 | assets-requests | intern | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C0729 | assets-requests | intern | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0730 | assets-requests | intern | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0731 | assets-requests | intern | button "Notifications" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0732 | my-assets | intern | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 860 ms → /my-assets (access message shown) | WORKS |
| C0733 | my-assets | intern | (page) console errors | none | none | WORKS |
| C0734 | my-assets | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0735 | my-assets | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0736 | my-assets | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0737 | my-assets | intern | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C0738 | my-assets | intern | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C0739 | my-assets | intern | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C0740 | my-assets | intern | button "Notifications" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0741 | my-assets-waiting | intern | (page) load | Block 7 item 8 (manager step); < 3 s | 883 ms → /my-assets?tab=waiting (access message shown) | WORKS |
| C0742 | my-assets-waiting | intern | (page) console errors | none | none | WORKS |
| C0743 | my-assets-waiting | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0744 | my-assets-waiting | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0745 | my-assets-waiting | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0746 | my-assets-waiting | intern | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C0747 | my-assets-waiting | intern | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C0748 | my-assets-waiting | intern | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C0749 | my-assets-waiting | intern | button "Notifications" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0750 | asset-forms | intern | (page) load | owner list 8 Dec (#287 regression); < 3 s | 893 ms → /asset-forms | WORKS |
| C0751 | asset-forms | intern | (page) console errors | none | none | WORKS |
| C0752 | asset-forms | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0753 | asset-forms | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0754 | asset-forms | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0755 | asset-forms | intern | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C0756 | asset-forms | intern | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C0757 | asset-forms | intern | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C0758 | asset-forms | intern | button "Notifications" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C0759 | dashboard | intern | (page) load | sidebar: owner Phase 2; < 3 s | 1222 ms → /dashboard | WORKS |
| C0760 | dashboard | intern | (page) console errors | none | none | WORKS |
| C0761 | dashboard | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0762 | dashboard | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0763 | dashboard | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0764 | dashboard | intern | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0765 | dashboard | intern | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0766 | dashboard | intern | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0767 | dashboard | intern | button "Notifications" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0768 | dashboard | intern | button[button] "Break" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0769 | dashboard | intern | button[button] "Meeting" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0770 | dashboard | intern | button[button] "Call" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0771 | dashboard | intern | button "End Day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0772 | dashboard | intern | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0773 | dashboard | intern | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0774 | dashboard | intern | button[button] "0 projects you belong to" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0775 | dashboard | intern | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0776 | dashboard | intern | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0777 | dashboard | intern | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0778 | dashboard | intern | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0779 | dashboard | intern | button[button] "Open leave analysis for Indra Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0780 | dashboard | intern | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0781 | dashboard | intern | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0782 | dashboard | intern | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0783 | dashboard | intern | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0784 | dashboard | intern | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0785 | dashboard | intern | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0786 | dashboard | intern | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0787 | dashboard | intern | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0788 | dashboard | intern | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0789 | dashboard | intern | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0790 | dashboard | intern | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0791 | dashboard | intern | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0792 | dashboard | intern | button[button] "2026-12-05: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0793 | dashboard | intern | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0794 | dashboard | intern | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0795 | dashboard | intern | button[button] "2026-12-08: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0796 | dashboard | intern | button[button] "2026-12-09: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0797 | dashboard | intern | button[button] "2026-12-10: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0798 | dashboard | intern | button[button] "2026-12-11: Working · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0799 | dashboard | intern | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0800 | dashboard | intern | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0801 | dashboard | intern | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0802 | dashboard | intern | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0803 | dashboard | intern | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0804 | dashboard | intern | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0805 | dashboard | intern | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0806 | dashboard | intern | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0807 | dashboard | intern | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0808 | dashboard | intern | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0809 | dashboard | intern | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0810 | dashboard | intern | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0811 | dashboard | intern | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0812 | dashboard | intern | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0813 | dashboard | intern | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0814 | dashboard | intern | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0815 | dashboard | intern | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0816 | dashboard | intern | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0817 | dashboard | intern | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0818 | dashboard | intern | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0819 | dashboard | intern | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0820 | dashboard | intern | button[button] "Total present days: 8. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0821 | dashboard | intern | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0822 | dashboard | intern | button[button] "Total absent days: 2. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0823 | tickets | intern | (page) load | ; < 3 s | 925 ms → /analytics/work/tickets (access message shown) | WORKS |
| C0824 | tickets | intern | (page) console errors | none | none | WORKS |
| C0825 | tickets | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0826 | tickets | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0827 | tickets | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0828 | tickets | intern | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C0829 | tickets | intern | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C0830 | tickets | intern | button[button] "Quick access" |  | opens a dialog | WORKS |
| C0831 | tickets | intern | button "Notifications" |  | updates the page | WORKS |
| C0832 | my-team | intern | (page) load | ; < 3 s | 900 ms → /team | WORKS |
| C0833 | my-team | intern | (page) console errors | none | none | WORKS |
| C0834 | my-team | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0835 | my-team | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0836 | my-team | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0837 | my-team | intern | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C0838 | my-team | intern | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C0839 | my-team | intern | button[button] "Quick access" |  | opens a dialog | WORKS |
| C0840 | my-team | intern | button "Notifications" |  | updates the page | WORKS |
| C0841 | my-team | intern | input "Search by name, email, or department…" |  | updates the page | WORKS |
| C0842 | sidebar | intern | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · ANALYTICS · Insights · Settings · IT Indra Test Intern | WORKS |
| C0843 | redirects | intern | /insights | retired pages redirect when switches on; Leave never retired | → /insights/attendance (Insights) | WORKS |
| C0844 | redirects | intern | /team | retired pages redirect when switches on; Leave never retired | → /team (MY TEAM) | WORKS |
| C0845 | redirects | intern | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics (Analytics is not available for your role) | WORKS |
| C0846 | redirects | intern | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /attendance/admin (ATTENDANCE CONSOLE) | WORKS |
| C0847 | redirects | intern | /assets | retired pages redirect when switches on; Leave never retired | → /assets (Admin or HR access required) | WORKS |
| C0848 | redirects | intern | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C0849 | redirects | intern | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C0850 | redirects | intern | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr (HR Management) | WORKS |
| C0851 | people | manager | (page) load | 00-design-inventory §People; < 3 s | 951 ms → /analytics/hr/people (access message shown) | WORKS |
| C0852 | people | manager | (page) console errors | none | none | WORKS |
| C0853 | people | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0854 | people | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0855 | people | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0856 | people | manager | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C0857 | people | manager | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C0858 | people | manager | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C0859 | people | manager | button "Notifications" | 00-design-inventory §People | updates the page | WORKS |
| C0860 | att-analytics | manager | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 893 ms → /analytics/hr/attendance#analytics (access message shown) | WORKS |
| C0861 | att-analytics | manager | (page) console errors | none | none | WORKS |
| C0862 | att-analytics | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0863 | att-analytics | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0864 | att-analytics | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0865 | att-analytics | manager | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C0866 | att-analytics | manager | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0867 | att-analytics | manager | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0868 | att-analytics | manager | button "Notifications" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0869 | att-daily | manager | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 897 ms → /analytics/hr/attendance#daily (access message shown) | WORKS |
| C0870 | att-daily | manager | (page) console errors | none | none | WORKS |
| C0871 | att-daily | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0872 | att-daily | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0873 | att-daily | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0874 | att-daily | manager | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C0875 | att-daily | manager | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0876 | att-daily | manager | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0877 | att-daily | manager | button "Notifications" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0878 | att-requests | manager | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 896 ms → /analytics/hr/attendance#requests (access message shown) | WORKS |
| C0879 | att-requests | manager | (page) console errors | none | none | WORKS |
| C0880 | att-requests | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0881 | att-requests | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0882 | att-requests | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0883 | att-requests | manager | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C0884 | att-requests | manager | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0885 | att-requests | manager | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0886 | att-requests | manager | button "Notifications" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0887 | att-monthly | manager | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 984 ms → /analytics/hr/attendance#monthly (access message shown) | WORKS |
| C0888 | att-monthly | manager | (page) console errors | none | none | WORKS |
| C0889 | att-monthly | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0890 | att-monthly | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0891 | att-monthly | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0892 | att-monthly | manager | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C0893 | att-monthly | manager | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0894 | att-monthly | manager | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0895 | att-monthly | manager | button "Notifications" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0896 | assets-analytics | manager | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 955 ms → /analytics/hr/assets#analytics (access message shown) | WORKS |
| C0897 | assets-analytics | manager | (page) console errors | none | none | WORKS |
| C0898 | assets-analytics | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0899 | assets-analytics | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0900 | assets-analytics | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0901 | assets-analytics | manager | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C0902 | assets-analytics | manager | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0903 | assets-analytics | manager | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0904 | assets-analytics | manager | button "Notifications" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0905 | assets-register | manager | (page) load | 00-design-inventory §Assets register; < 3 s | 881 ms → /analytics/hr/assets#register (access message shown) | WORKS |
| C0906 | assets-register | manager | (page) console errors | none | none | WORKS |
| C0907 | assets-register | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0908 | assets-register | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0909 | assets-register | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0910 | assets-register | manager | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C0911 | assets-register | manager | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0912 | assets-register | manager | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0913 | assets-register | manager | button "Notifications" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0914 | assets-requests | manager | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 970 ms → /analytics/hr/assets#requests (access message shown) | WORKS |
| C0915 | assets-requests | manager | (page) console errors | none | none | WORKS |
| C0916 | assets-requests | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0917 | assets-requests | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0918 | assets-requests | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0919 | assets-requests | manager | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C0920 | assets-requests | manager | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0921 | assets-requests | manager | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0922 | assets-requests | manager | button "Notifications" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0923 | my-assets | manager | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 901 ms → /my-assets (access message shown) | WORKS |
| C0924 | my-assets | manager | (page) console errors | none | none | WORKS |
| C0925 | my-assets | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0926 | my-assets | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0927 | my-assets | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0928 | my-assets | manager | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C0929 | my-assets | manager | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C0930 | my-assets | manager | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C0931 | my-assets | manager | button "Notifications" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0932 | my-assets-waiting | manager | (page) load | Block 7 item 8 (manager step); < 3 s | 893 ms → /my-assets?tab=waiting (access message shown) | WORKS |
| C0933 | my-assets-waiting | manager | (page) console errors | none | none | WORKS |
| C0934 | my-assets-waiting | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0935 | my-assets-waiting | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0936 | my-assets-waiting | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0937 | my-assets-waiting | manager | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C0938 | my-assets-waiting | manager | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C0939 | my-assets-waiting | manager | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C0940 | my-assets-waiting | manager | button "Notifications" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0941 | asset-forms | manager | (page) load | owner list 8 Dec (#287 regression); < 3 s | 882 ms → /asset-forms | WORKS |
| C0942 | asset-forms | manager | (page) console errors | none | none | WORKS |
| C0943 | asset-forms | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0944 | asset-forms | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0945 | asset-forms | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0946 | asset-forms | manager | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C0947 | asset-forms | manager | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C0948 | asset-forms | manager | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C0949 | asset-forms | manager | button "Notifications" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C0950 | dashboard | manager | (page) load | sidebar: owner Phase 2; < 3 s | 1393 ms → /dashboard | WORKS |
| C0951 | dashboard | manager | (page) console errors | none | none | WORKS |
| C0952 | dashboard | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0953 | dashboard | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0954 | dashboard | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0955 | dashboard | manager | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0956 | dashboard | manager | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0957 | dashboard | manager | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0958 | dashboard | manager | button "Notifications" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0959 | dashboard | manager | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0960 | dashboard | manager | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0961 | dashboard | manager | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0962 | dashboard | manager | button[button] "0 waiting for your approval" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0963 | dashboard | manager | button[button] "0 active company projects" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0964 | dashboard | manager | button[button] "4 waiting for your decision" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0965 | dashboard | manager | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0966 | dashboard | manager | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0967 | dashboard | manager | button[button] "Create announcement" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0968 | dashboard | manager | button[button] "Edit latest announcement" | sidebar: owner Phase 2 | disabled: "Edit latest announcement" | DISABLED-WITH-REASON |
| C0969 | dashboard | manager | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0970 | dashboard | manager | button[button] "Filter attendance calendar by employee name" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0971 | dashboard | manager | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0972 | dashboard | manager | button[button] "Open leave analysis for Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0973 | dashboard | manager | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0974 | dashboard | manager | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0975 | dashboard | manager | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0976 | dashboard | manager | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0977 | dashboard | manager | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0978 | dashboard | manager | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0979 | dashboard | manager | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0980 | dashboard | manager | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0981 | dashboard | manager | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0982 | dashboard | manager | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0983 | dashboard | manager | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0984 | dashboard | manager | button[button] "2026-12-04: Late · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0985 | dashboard | manager | button[button] "2026-12-05: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0986 | dashboard | manager | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0987 | dashboard | manager | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0988 | dashboard | manager | button[button] "2026-12-08: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0989 | dashboard | manager | button[button] "2026-12-09: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0990 | dashboard | manager | button[button] "2026-12-10: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0991 | dashboard | manager | button[button] "2026-12-11: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0992 | dashboard | manager | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0993 | dashboard | manager | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0994 | dashboard | manager | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0995 | dashboard | manager | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0996 | dashboard | manager | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0997 | dashboard | manager | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0998 | dashboard | manager | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0999 | dashboard | manager | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1000 | dashboard | manager | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1001 | dashboard | manager | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1002 | dashboard | manager | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1003 | dashboard | manager | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1004 | dashboard | manager | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1005 | dashboard | manager | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1006 | dashboard | manager | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1007 | dashboard | manager | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1008 | dashboard | manager | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1009 | dashboard | manager | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1010 | dashboard | manager | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1011 | dashboard | manager | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1012 | dashboard | manager | button[button] "Total late marks: 1. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1013 | dashboard | manager | button[button] "Total present days: 6. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1014 | dashboard | manager | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1015 | dashboard | manager | button[button] "Total absent days: 3. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1016 | dashboard | manager | button[button] "Show KPIs" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1017 | dashboard | manager | button[button] "What colours mean" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1018 | dashboard | manager | button[button] "MD Morgan Demo · Engineering ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1019 | dashboard | manager | button[button] "Month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1020 | dashboard | manager | button[button] "TIME Any time ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1021 | dashboard | manager | button[button] "COLOURS All ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1022 | dashboard | manager | button[button] "All days" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1023 | dashboard | manager | button[button] "1–15" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1024 | dashboard | manager | button[button] "16–31" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1025 | dashboard | manager | button[button] "1 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1026 | dashboard | manager | button[button] "2 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1027 | dashboard | manager | button[button] "3 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1028 | dashboard | manager | button[button] "4 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1029 | dashboard | manager | button[button] "5 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1030 | dashboard | manager | button[button] "6 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1031 | dashboard | manager | button[button] "7 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1032 | dashboard | manager | button[button] "8 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1033 | dashboard | manager | button[button] "9 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1034 | dashboard | manager | button[button] "10 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1035 | dashboard | manager | button[button] "11 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1036 | dashboard | manager | button[button] "12 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1037 | dashboard | manager | button[button] "13 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1038 | dashboard | manager | button[button] "14 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1039 | dashboard | manager | button[button] "15 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1040 | dashboard | manager | button[button] "16 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1041 | dashboard | manager | button[button] "17 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1042 | dashboard | manager | button[button] "18 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1043 | dashboard | manager | button[button] "19 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1044 | dashboard | manager | button[button] "20 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1045 | dashboard | manager | button[button] "21 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1046 | dashboard | manager | button[button] "22 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1047 | dashboard | manager | button[button] "23 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1048 | dashboard | manager | button[button] "24 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1049 | dashboard | manager | button[button] "25 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1050 | dashboard | manager | button[button] "26 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1051 | dashboard | manager | button[button] "27 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1052 | dashboard | manager | button[button] "28 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1053 | dashboard | manager | button[button] "29 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1054 | dashboard | manager | button[button] "30 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1055 | dashboard | manager | button[button] "31 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1056 | dashboard | manager | button[button] "Tue 1 Dec 10:02 AM – 7:28 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1057 | dashboard | manager | button[button] "Wed 2 Dec 9:18 AM – 6:48 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1058 | dashboard | manager | button[button] "Thu 3 Dec 9:59 AM – 7:26 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1059 | dashboard | manager | button[button] "Fri 4 Dec 11:05 AM – 8:30 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1060 | dashboard | manager | button[button] "Sat 5 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1061 | dashboard | manager | button[button] "Sun 6 Dec weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1062 | dashboard | manager | button[button] "Mon 7 Dec 10:04 AM – 7:40 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1063 | dashboard | manager | button[button] "Tue 8 Dec 9:27 AM – 6:27 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1064 | dashboard | manager | button[button] "Wed 9 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1065 | dashboard | manager | button[button] "Thu 10 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1066 | dashboard | manager | button[button] "Fri 11 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1067 | dashboard | manager | button[button] "Sat 12 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1068 | dashboard | manager | button[button] "Sun 13 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1069 | dashboard | manager | button[button] "Mon 14 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1070 | dashboard | manager | button[button] "Tue 15 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1071 | tickets | manager | (page) load | ; < 3 s | 945 ms → /analytics/work/tickets | WORKS |
| C1072 | tickets | manager | (page) console errors | none | none | WORKS |
| C1073 | tickets | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1074 | tickets | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1075 | tickets | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1076 | tickets | manager | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C1077 | tickets | manager | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C1078 | tickets | manager | button[button] "Quick access" |  | opens a dialog | WORKS |
| C1079 | tickets | manager | button "Notifications" |  | updates the page | WORKS |
| C1080 | tickets | manager | a "Tickets" |  | updates the page | WORKS |
| C1081 | tickets | manager | button[button] "This financial year Apr – Dec 2026" |  | opens a dialog | WORKS |
| C1082 | tickets | manager | button[button] "Work type" |  | updates the page | WORKS |
| C1083 | tickets | manager | input "Search by person or ticket number" |  | loads data (1 calls) | WORKS |
| C1084 | tickets | manager | button[button] "Reset" |  | updates the page | WORKS |
| C1085 | tickets | manager | button[button] "Ticket analytics Work done, flow and reviews" |  | goes to /analytics/work/tickets#analytics | WORKS |
| C1086 | tickets | manager | button[button] "Needs attention today Overdue, late reviews, long timers" |  | goes to /analytics/work/tickets#today | WORKS |
| C1087 | tickets | manager | button[button] "Work by person A to Z, with who needs a look" |  | goes to /analytics/work/tickets#people | WORKS |
| C1088 | tickets | manager | button[button] "Reviews waiting Every ticket waiting for approval" |  | goes to /analytics/work/tickets#reviews | WORKS |
| C1089 | my-team | manager | (page) load | ; < 3 s | 932 ms → /team | WORKS |
| C1090 | my-team | manager | (page) console errors | none | none | WORKS |
| C1091 | my-team | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1092 | my-team | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1093 | my-team | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1094 | my-team | manager | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C1095 | my-team | manager | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C1096 | my-team | manager | button[button] "Quick access" |  | opens a dialog | WORKS |
| C1097 | my-team | manager | button "Notifications" |  | updates the page | WORKS |
| C1098 | my-team | manager | button "My Team" |  | updates the page | WORKS |
| C1099 | my-team | manager | button "Live Status" |  | loads data (1 calls) | WORKS |
| C1100 | my-team | manager | input "Search by name, email, or department…" |  | updates the page | WORKS |
| C1101 | my-team | manager | button "Engineering 12 members" |  | updates the page | WORKS |
| C1102 | sidebar | manager | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · Departments · My Team · MY WORK · My Attendance · Leave · ANALYTICS · Work and Productivity · Tickets · Insights · Analytics · Attendance Console · Settings · MD Morgan Demo Manager | WORKS |
| C1103 | redirects | manager | /insights | retired pages redirect when switches on; Leave never retired | → /insights/attendance (Insights) | WORKS |
| C1104 | redirects | manager | /team | retired pages redirect when switches on; Leave never retired | → /team (MY TEAM) | WORKS |
| C1105 | redirects | manager | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics (ANALYTICS) | WORKS |
| C1106 | redirects | manager | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /attendance/admin (ATTENDANCE CONSOLE) | WORKS |
| C1107 | redirects | manager | /assets | retired pages redirect when switches on; Leave never retired | → /assets (Admin or HR access required) | WORKS |
| C1108 | redirects | manager | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C1109 | redirects | manager | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C1110 | redirects | manager | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr (HR Management) | WORKS |
| C1111 | people | super | (page) load | 00-design-inventory §People; < 3 s | 901 ms → /analytics/hr/people (access message shown) | WORKS |
| C1112 | people | super | (page) console errors | none | none | WORKS |
| C1113 | people | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1114 | people | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1115 | people | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1116 | people | super | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C1117 | people | super | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C1118 | people | super | button[button] "Department filter" | 00-design-inventory §People | updates the page | WORKS |
| C1119 | people | super | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C1120 | people | super | button "Notifications" | 00-design-inventory §People | updates the page | WORKS |
| C1121 | att-analytics | super | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 915 ms → /analytics/hr/attendance#analytics (access message shown) | WORKS |
| C1122 | att-analytics | super | (page) console errors | none | none | WORKS |
| C1123 | att-analytics | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1124 | att-analytics | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1125 | att-analytics | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1126 | att-analytics | super | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C1127 | att-analytics | super | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1128 | att-analytics | super | button[button] "Department filter" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1129 | att-analytics | super | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1130 | att-analytics | super | button "Notifications" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1131 | att-daily | super | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 950 ms → /analytics/hr/attendance#daily (access message shown) | WORKS |
| C1132 | att-daily | super | (page) console errors | none | none | WORKS |
| C1133 | att-daily | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1134 | att-daily | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1135 | att-daily | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1136 | att-daily | super | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C1137 | att-daily | super | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1138 | att-daily | super | button[button] "Department filter" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1139 | att-daily | super | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1140 | att-daily | super | button "Notifications" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1141 | att-requests | super | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 905 ms → /analytics/hr/attendance#requests (access message shown) | WORKS |
| C1142 | att-requests | super | (page) console errors | none | none | WORKS |
| C1143 | att-requests | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1144 | att-requests | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1145 | att-requests | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1146 | att-requests | super | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C1147 | att-requests | super | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1148 | att-requests | super | button[button] "Department filter" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1149 | att-requests | super | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1150 | att-requests | super | button "Notifications" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1151 | att-monthly | super | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 938 ms → /analytics/hr/attendance#monthly (access message shown) | WORKS |
| C1152 | att-monthly | super | (page) console errors | none | none | WORKS |
| C1153 | att-monthly | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1154 | att-monthly | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1155 | att-monthly | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1156 | att-monthly | super | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C1157 | att-monthly | super | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1158 | att-monthly | super | button[button] "Department filter" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1159 | att-monthly | super | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1160 | att-monthly | super | button "Notifications" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1161 | assets-analytics | super | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 933 ms → /analytics/hr/assets#analytics (access message shown) | WORKS |
| C1162 | assets-analytics | super | (page) console errors | none | none | WORKS |
| C1163 | assets-analytics | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1164 | assets-analytics | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1165 | assets-analytics | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1166 | assets-analytics | super | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C1167 | assets-analytics | super | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1168 | assets-analytics | super | button[button] "Department filter" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1169 | assets-analytics | super | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1170 | assets-analytics | super | button "Notifications" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1171 | assets-register | super | (page) load | 00-design-inventory §Assets register; < 3 s | 1309 ms → /analytics/hr/assets#register (access message shown) | WORKS |
| C1172 | assets-register | super | (page) console errors | none | none | WORKS |
| C1173 | assets-register | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1174 | assets-register | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1175 | assets-register | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1176 | assets-register | super | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C1177 | assets-register | super | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1178 | assets-register | super | button[button] "Department filter" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1179 | assets-register | super | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1180 | assets-register | super | button "Notifications" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1181 | assets-requests | super | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 1161 ms → /analytics/hr/assets#requests (access message shown) | WORKS |
| C1182 | assets-requests | super | (page) console errors | none | none | WORKS |
| C1183 | assets-requests | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1184 | assets-requests | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1185 | assets-requests | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1186 | assets-requests | super | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C1187 | assets-requests | super | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1188 | assets-requests | super | button[button] "Department filter" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1189 | assets-requests | super | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1190 | assets-requests | super | button "Notifications" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1191 | my-assets | super | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 1175 ms → /my-assets (access message shown) | WORKS |
| C1192 | my-assets | super | (page) console errors | none | none | WORKS |
| C1193 | my-assets | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1194 | my-assets | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1195 | my-assets | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1196 | my-assets | super | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C1197 | my-assets | super | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C1198 | my-assets | super | button[button] "Department filter" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1199 | my-assets | super | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C1200 | my-assets | super | button "Notifications" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1201 | my-assets-waiting | super | (page) load | Block 7 item 8 (manager step); < 3 s | 1158 ms → /my-assets?tab=waiting (access message shown) | WORKS |
| C1202 | my-assets-waiting | super | (page) console errors | none | none | WORKS |
| C1203 | my-assets-waiting | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1204 | my-assets-waiting | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1205 | my-assets-waiting | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1206 | my-assets-waiting | super | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C1207 | my-assets-waiting | super | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C1208 | my-assets-waiting | super | button[button] "Department filter" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1209 | my-assets-waiting | super | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C1210 | my-assets-waiting | super | button "Notifications" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1211 | asset-forms | super | (page) load | owner list 8 Dec (#287 regression); < 3 s | 1154 ms → /asset-forms | WORKS |
| C1212 | asset-forms | super | (page) console errors | none | none | WORKS |
| C1213 | asset-forms | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1214 | asset-forms | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1215 | asset-forms | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1216 | asset-forms | super | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C1217 | asset-forms | super | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C1218 | asset-forms | super | button[button] "Department filter" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C1219 | asset-forms | super | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C1220 | asset-forms | super | button "Notifications" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C1221 | asset-forms | super | a "All asset forms (HR record)" | owner list 8 Dec (#287 regression) | goes to /assets?tab=forms | WORKS |
| C1222 | dashboard | super | (page) load | sidebar: owner Phase 2; < 3 s | 1566 ms → /dashboard | WORKS |
| C1223 | dashboard | super | (page) console errors | none | none | WORKS |
| C1224 | dashboard | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1225 | dashboard | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1226 | dashboard | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1227 | dashboard | super | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1228 | dashboard | super | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1229 | dashboard | super | button[button] "Department filter" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1230 | dashboard | super | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1231 | dashboard | super | button "Notifications" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1232 | dashboard | super | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1233 | dashboard | super | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1234 | dashboard | super | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1235 | dashboard | super | button[button] "0 waiting for your approval" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1236 | dashboard | super | button[button] "0 active company projects" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1237 | dashboard | super | button[button] "12 waiting for your decision" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1238 | dashboard | super | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1239 | dashboard | super | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1240 | dashboard | super | button[button] "Create announcement" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1241 | dashboard | super | button[button] "Edit latest announcement" | sidebar: owner Phase 2 | disabled: "Edit latest announcement" | DISABLED-WITH-REASON |
| C1242 | dashboard | super | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1243 | dashboard | super | button[button] "Filter attendance calendar by employee name" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1244 | dashboard | super | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1245 | dashboard | super | button[button] "Open leave analysis for Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1246 | dashboard | super | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1247 | dashboard | super | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1248 | dashboard | super | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1249 | dashboard | super | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1250 | dashboard | super | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1251 | dashboard | super | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1252 | dashboard | super | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1253 | dashboard | super | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1254 | dashboard | super | button[button] "2026-12-01: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1255 | dashboard | super | button[button] "2026-12-02: no attendance result · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1256 | dashboard | super | button[button] "2026-12-03: no attendance result · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1257 | dashboard | super | button[button] "2026-12-04: no attendance result · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1258 | dashboard | super | button[button] "2026-12-05: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1259 | dashboard | super | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1260 | dashboard | super | button[button] "2026-12-07: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1261 | dashboard | super | button[button] "2026-12-08: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1262 | dashboard | super | button[button] "2026-12-09: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1263 | dashboard | super | button[button] "2026-12-10: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1264 | dashboard | super | button[button] "2026-12-11: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1265 | dashboard | super | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1266 | dashboard | super | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1267 | dashboard | super | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1268 | dashboard | super | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1269 | dashboard | super | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1270 | dashboard | super | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1271 | dashboard | super | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1272 | dashboard | super | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1273 | dashboard | super | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1274 | dashboard | super | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1275 | dashboard | super | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1276 | dashboard | super | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1277 | dashboard | super | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1278 | dashboard | super | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1279 | dashboard | super | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1280 | dashboard | super | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1281 | dashboard | super | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1282 | dashboard | super | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1283 | dashboard | super | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1284 | dashboard | super | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1285 | dashboard | super | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1286 | dashboard | super | button[button] "Total present days: 0. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1287 | dashboard | super | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1288 | dashboard | super | button[button] "Total absent days: 0. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1289 | dashboard | super | button[button] "Show KPIs" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1290 | dashboard | super | button[button] "What colours mean" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1291 | dashboard | super | button[button] "SE Sam Example ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1292 | dashboard | super | button[button] "Month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1293 | dashboard | super | button[button] "TIME Any time ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1294 | dashboard | super | button[button] "COLOURS All ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1295 | dashboard | super | button[button] "All days" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1296 | dashboard | super | button[button] "1–15" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1297 | dashboard | super | button[button] "16–31" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1298 | dashboard | super | button[button] "1 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1299 | dashboard | super | button[button] "2 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1300 | dashboard | super | button[button] "3 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1301 | dashboard | super | button[button] "4 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1302 | dashboard | super | button[button] "5 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1303 | dashboard | super | button[button] "6 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1304 | dashboard | super | button[button] "7 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1305 | dashboard | super | button[button] "8 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1306 | dashboard | super | button[button] "9 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1307 | dashboard | super | button[button] "10 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1308 | dashboard | super | button[button] "11 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1309 | dashboard | super | button[button] "12 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1310 | dashboard | super | button[button] "13 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1311 | dashboard | super | button[button] "14 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1312 | dashboard | super | button[button] "15 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1313 | dashboard | super | button[button] "16 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1314 | dashboard | super | button[button] "17 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1315 | dashboard | super | button[button] "18 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1316 | dashboard | super | button[button] "19 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1317 | dashboard | super | button[button] "20 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1318 | dashboard | super | button[button] "21 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1319 | dashboard | super | button[button] "22 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1320 | dashboard | super | button[button] "23 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1321 | dashboard | super | button[button] "24 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1322 | dashboard | super | button[button] "25 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1323 | dashboard | super | button[button] "26 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1324 | dashboard | super | button[button] "27 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1325 | dashboard | super | button[button] "28 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1326 | dashboard | super | button[button] "29 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1327 | dashboard | super | button[button] "30 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1328 | dashboard | super | button[button] "31 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1329 | dashboard | super | button[button] "Tue 1 Dec 10:08 AM – 7:23 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1330 | dashboard | super | button[button] "Wed 2 Dec 9:19 AM – 7:15 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1331 | dashboard | super | button[button] "Thu 3 Dec 10:15 AM – 7:51 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1332 | dashboard | super | button[button] "Fri 4 Dec 9:55 AM – 7:00 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1333 | dashboard | super | button[button] "Sat 5 Dec 10:15 AM – 8:00 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1334 | dashboard | super | button[button] "Sun 6 Dec weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1335 | dashboard | super | button[button] "Mon 7 Dec 9:18 AM – 6:42 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1336 | dashboard | super | button[button] "Tue 8 Dec 9:45 AM – 6:50 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1337 | dashboard | super | button[button] "Wed 9 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1338 | dashboard | super | button[button] "Thu 10 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1339 | dashboard | super | button[button] "Fri 11 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1340 | dashboard | super | button[button] "Sat 12 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1341 | dashboard | super | button[button] "Sun 13 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1342 | dashboard | super | button[button] "Mon 14 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1343 | dashboard | super | button[button] "Tue 15 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1344 | tickets | super | (page) load | ; < 3 s | 1246 ms → /analytics/work/tickets | WORKS |
| C1345 | tickets | super | (page) console errors | none | none | WORKS |
| C1346 | tickets | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1347 | tickets | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1348 | tickets | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1349 | tickets | super | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C1350 | tickets | super | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C1351 | tickets | super | button[button] "Department filter" |  | updates the page | WORKS |
| C1352 | tickets | super | button[button] "Quick access" |  | opens a dialog | WORKS |
| C1353 | tickets | super | button "Notifications" |  | updates the page | WORKS |
| C1354 | tickets | super | a "Tickets" |  | updates the page | WORKS |
| C1355 | tickets | super | button[button] "This financial year Apr – Dec 2026" |  | opens a dialog | WORKS |
| C1356 | tickets | super | button[button] "Department" |  | updates the page | WORKS |
| C1357 | tickets | super | button[button] "Work type" |  | updates the page | WORKS |
| C1358 | tickets | super | input "Search by person or ticket number" |  | loads data (1 calls) | WORKS |
| C1359 | tickets | super | button[button] "Reset" |  | updates the page | WORKS |
| C1360 | tickets | super | button[button] "Ticket analytics Work done, flow and reviews" |  | goes to /analytics/work/tickets#analytics | WORKS |
| C1361 | tickets | super | button[button] "Needs attention today Overdue, late reviews, long timers" |  | goes to /analytics/work/tickets#today | WORKS |
| C1362 | tickets | super | button[button] "Work by person A to Z, with who needs a look" |  | goes to /analytics/work/tickets#people | WORKS |
| C1363 | tickets | super | button[button] "Reviews waiting Every ticket waiting for approval" |  | goes to /analytics/work/tickets#reviews | WORKS |
| C1364 | my-team | super | (page) load | ; < 3 s | 1186 ms → /team | WORKS |
| C1365 | my-team | super | (page) console errors | none | none | WORKS |
| C1366 | my-team | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1367 | my-team | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1368 | my-team | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1369 | my-team | super | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C1370 | my-team | super | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C1371 | my-team | super | button[button] "Department filter" |  | updates the page | WORKS |
| C1372 | my-team | super | button[button] "Quick access" |  | opens a dialog | WORKS |
| C1373 | my-team | super | button "Notifications" |  | updates the page | WORKS |
| C1374 | my-team | super | button "Company Directory" |  | updates the page | WORKS |
| C1375 | my-team | super | button "Live Status" |  | loads data (1 calls) | WORKS |
| C1376 | my-team | super | input "Search by name, email, or department…" |  | updates the page | WORKS |
| C1377 | my-team | super | select "Department" |  | updates the page | WORKS |
| C1378 | my-team | super | button "Design 4 members" |  | updates the page | WORKS |
| C1379 | my-team | super | button "Engineering 12 members" |  | updates the page | WORKS |
| C1380 | my-team | super | button "Finance 3 members" |  | updates the page | WORKS |
| C1381 | my-team | super | button "Human Resources 3 members" |  | updates the page | WORKS |
| C1382 | my-team | super | button "No Department 4 members" |  | updates the page | WORKS |
| C1383 | my-team | super | button "Operations 5 members" |  | updates the page | WORKS |
| C1384 | my-team | super | button "Sales 8 members" |  | updates the page | WORKS |
| C1385 | sidebar | super | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · My Team · MY WORK · My Attendance · Leave · ANALYTICS · Work and Productivity · Tickets · Insights · Analytics · Attendance Console · ADMIN · Users & Roles · Departments · Inventory Management · Settings · SE Sam Example Super Admin | WORKS |
| C1386 | redirects | super | /insights | retired pages redirect when switches on; Leave never retired | → /insights/attendance (Insights) | WORKS |
| C1387 | redirects | super | /team | retired pages redirect when switches on; Leave never retired | → /team (MY TEAM) | WORKS |
| C1388 | redirects | super | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics (ANALYTICS) | WORKS |
| C1389 | redirects | super | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /attendance/admin (ATTENDANCE CONSOLE) | WORKS |
| C1390 | redirects | super | /assets | retired pages redirect when switches on; Leave never retired | → /assets (Inventory Management) | WORKS |
| C1391 | redirects | super | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C1392 | redirects | super | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C1393 | redirects | super | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr (HR Management) | WORKS |
| C1394 | people | teamlead | (page) load | 00-design-inventory §People; < 3 s | 912 ms → /analytics/hr/people (access message shown) | WORKS |
| C1395 | people | teamlead | (page) console errors | none | none | WORKS |
| C1396 | people | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1397 | people | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1398 | people | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1399 | people | teamlead | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C1400 | people | teamlead | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C1401 | people | teamlead | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C1402 | people | teamlead | button "Notifications" | 00-design-inventory §People | updates the page | WORKS |
| C1403 | att-analytics | teamlead | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 893 ms → /analytics/hr/attendance#analytics (access message shown) | WORKS |
| C1404 | att-analytics | teamlead | (page) console errors | none | none | WORKS |
| C1405 | att-analytics | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1406 | att-analytics | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1407 | att-analytics | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1408 | att-analytics | teamlead | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C1409 | att-analytics | teamlead | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1410 | att-analytics | teamlead | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1411 | att-analytics | teamlead | button "Notifications" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1412 | att-daily | teamlead | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 895 ms → /analytics/hr/attendance#daily (access message shown) | WORKS |
| C1413 | att-daily | teamlead | (page) console errors | none | none | WORKS |
| C1414 | att-daily | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1415 | att-daily | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1416 | att-daily | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1417 | att-daily | teamlead | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C1418 | att-daily | teamlead | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1419 | att-daily | teamlead | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1420 | att-daily | teamlead | button "Notifications" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1421 | att-requests | teamlead | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 884 ms → /analytics/hr/attendance#requests (access message shown) | WORKS |
| C1422 | att-requests | teamlead | (page) console errors | none | none | WORKS |
| C1423 | att-requests | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1424 | att-requests | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1425 | att-requests | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1426 | att-requests | teamlead | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C1427 | att-requests | teamlead | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1428 | att-requests | teamlead | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1429 | att-requests | teamlead | button "Notifications" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1430 | att-monthly | teamlead | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 881 ms → /analytics/hr/attendance#monthly (access message shown) | WORKS |
| C1431 | att-monthly | teamlead | (page) console errors | none | none | WORKS |
| C1432 | att-monthly | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1433 | att-monthly | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1434 | att-monthly | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1435 | att-monthly | teamlead | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C1436 | att-monthly | teamlead | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1437 | att-monthly | teamlead | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1438 | att-monthly | teamlead | button "Notifications" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1439 | assets-analytics | teamlead | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 889 ms → /analytics/hr/assets#analytics (access message shown) | WORKS |
| C1440 | assets-analytics | teamlead | (page) console errors | none | none | WORKS |
| C1441 | assets-analytics | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1442 | assets-analytics | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1443 | assets-analytics | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1444 | assets-analytics | teamlead | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C1445 | assets-analytics | teamlead | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1446 | assets-analytics | teamlead | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1447 | assets-analytics | teamlead | button "Notifications" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1448 | assets-register | teamlead | (page) load | 00-design-inventory §Assets register; < 3 s | 897 ms → /analytics/hr/assets#register (access message shown) | WORKS |
| C1449 | assets-register | teamlead | (page) console errors | none | none | WORKS |
| C1450 | assets-register | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1451 | assets-register | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1452 | assets-register | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1453 | assets-register | teamlead | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C1454 | assets-register | teamlead | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1455 | assets-register | teamlead | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1456 | assets-register | teamlead | button "Notifications" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1457 | assets-requests | teamlead | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 874 ms → /analytics/hr/assets#requests (access message shown) | WORKS |
| C1458 | assets-requests | teamlead | (page) console errors | none | none | WORKS |
| C1459 | assets-requests | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1460 | assets-requests | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1461 | assets-requests | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1462 | assets-requests | teamlead | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C1463 | assets-requests | teamlead | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1464 | assets-requests | teamlead | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1465 | assets-requests | teamlead | button "Notifications" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1466 | my-assets | teamlead | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 894 ms → /my-assets (access message shown) | WORKS |
| C1467 | my-assets | teamlead | (page) console errors | none | none | WORKS |
| C1468 | my-assets | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1469 | my-assets | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1470 | my-assets | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1471 | my-assets | teamlead | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C1472 | my-assets | teamlead | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C1473 | my-assets | teamlead | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C1474 | my-assets | teamlead | button "Notifications" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1475 | my-assets-waiting | teamlead | (page) load | Block 7 item 8 (manager step); < 3 s | 879 ms → /my-assets?tab=waiting (access message shown) | WORKS |
| C1476 | my-assets-waiting | teamlead | (page) console errors | none | none | WORKS |
| C1477 | my-assets-waiting | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1478 | my-assets-waiting | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1479 | my-assets-waiting | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1480 | my-assets-waiting | teamlead | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C1481 | my-assets-waiting | teamlead | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C1482 | my-assets-waiting | teamlead | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C1483 | my-assets-waiting | teamlead | button "Notifications" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1484 | asset-forms | teamlead | (page) load | owner list 8 Dec (#287 regression); < 3 s | 869 ms → /asset-forms | WORKS |
| C1485 | asset-forms | teamlead | (page) console errors | none | none | WORKS |
| C1486 | asset-forms | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1487 | asset-forms | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1488 | asset-forms | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1489 | asset-forms | teamlead | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C1490 | asset-forms | teamlead | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C1491 | asset-forms | teamlead | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C1492 | asset-forms | teamlead | button "Notifications" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C1493 | dashboard | teamlead | (page) load | sidebar: owner Phase 2; < 3 s | 1280 ms → /dashboard | WORKS |
| C1494 | dashboard | teamlead | (page) console errors | none | none | WORKS |
| C1495 | dashboard | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1496 | dashboard | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1497 | dashboard | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1498 | dashboard | teamlead | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1499 | dashboard | teamlead | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1500 | dashboard | teamlead | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1501 | dashboard | teamlead | button "Notifications" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1502 | dashboard | teamlead | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1503 | dashboard | teamlead | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1504 | dashboard | teamlead | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1505 | dashboard | teamlead | button[button] "0 waiting for your approval" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1506 | dashboard | teamlead | button[button] "0 projects you belong to" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1507 | dashboard | teamlead | button[button] "3 waiting for your decision" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1508 | dashboard | teamlead | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1509 | dashboard | teamlead | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1510 | dashboard | teamlead | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1511 | dashboard | teamlead | button[button] "Filter attendance calendar by employee name" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1512 | dashboard | teamlead | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1513 | dashboard | teamlead | button[button] "Open leave analysis for Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1514 | dashboard | teamlead | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1515 | dashboard | teamlead | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1516 | dashboard | teamlead | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1517 | dashboard | teamlead | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1518 | dashboard | teamlead | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1519 | dashboard | teamlead | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1520 | dashboard | teamlead | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1521 | dashboard | teamlead | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1522 | dashboard | teamlead | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1523 | dashboard | teamlead | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1524 | dashboard | teamlead | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1525 | dashboard | teamlead | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1526 | dashboard | teamlead | button[button] "2026-12-05: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1527 | dashboard | teamlead | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1528 | dashboard | teamlead | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1529 | dashboard | teamlead | button[button] "2026-12-08: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1530 | dashboard | teamlead | button[button] "2026-12-09: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1531 | dashboard | teamlead | button[button] "2026-12-10: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1532 | dashboard | teamlead | button[button] "2026-12-11: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1533 | dashboard | teamlead | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1534 | dashboard | teamlead | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1535 | dashboard | teamlead | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1536 | dashboard | teamlead | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1537 | dashboard | teamlead | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1538 | dashboard | teamlead | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1539 | dashboard | teamlead | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1540 | dashboard | teamlead | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1541 | dashboard | teamlead | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1542 | dashboard | teamlead | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1543 | dashboard | teamlead | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1544 | dashboard | teamlead | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1545 | dashboard | teamlead | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1546 | dashboard | teamlead | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1547 | dashboard | teamlead | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1548 | dashboard | teamlead | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1549 | dashboard | teamlead | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1550 | dashboard | teamlead | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1551 | dashboard | teamlead | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1552 | dashboard | teamlead | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1553 | dashboard | teamlead | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1554 | dashboard | teamlead | button[button] "Total present days: 6. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1555 | dashboard | teamlead | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1556 | dashboard | teamlead | button[button] "Total absent days: 3. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1557 | dashboard | teamlead | button[button] "Show KPIs" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1558 | dashboard | teamlead | button[button] "What colours mean" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1559 | dashboard | teamlead | button[button] "TD Taylor Demo · Engineering ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1560 | dashboard | teamlead | button[button] "Month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1561 | dashboard | teamlead | button[button] "TIME Any time ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1562 | dashboard | teamlead | button[button] "COLOURS All ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1563 | dashboard | teamlead | button[button] "All days" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1564 | dashboard | teamlead | button[button] "1–15" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1565 | dashboard | teamlead | button[button] "16–31" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1566 | dashboard | teamlead | button[button] "1 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1567 | dashboard | teamlead | button[button] "2 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1568 | dashboard | teamlead | button[button] "3 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1569 | dashboard | teamlead | button[button] "4 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1570 | dashboard | teamlead | button[button] "5 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1571 | dashboard | teamlead | button[button] "6 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1572 | dashboard | teamlead | button[button] "7 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1573 | dashboard | teamlead | button[button] "8 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1574 | dashboard | teamlead | button[button] "9 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1575 | dashboard | teamlead | button[button] "10 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1576 | dashboard | teamlead | button[button] "11 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1577 | dashboard | teamlead | button[button] "12 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1578 | dashboard | teamlead | button[button] "13 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1579 | dashboard | teamlead | button[button] "14 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1580 | dashboard | teamlead | button[button] "15 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1581 | dashboard | teamlead | button[button] "16 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1582 | dashboard | teamlead | button[button] "17 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1583 | dashboard | teamlead | button[button] "18 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1584 | dashboard | teamlead | button[button] "19 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1585 | dashboard | teamlead | button[button] "20 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1586 | dashboard | teamlead | button[button] "21 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1587 | dashboard | teamlead | button[button] "22 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1588 | dashboard | teamlead | button[button] "23 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1589 | dashboard | teamlead | button[button] "24 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1590 | dashboard | teamlead | button[button] "25 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1591 | dashboard | teamlead | button[button] "26 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1592 | dashboard | teamlead | button[button] "27 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1593 | dashboard | teamlead | button[button] "28 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1594 | dashboard | teamlead | button[button] "29 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1595 | dashboard | teamlead | button[button] "30 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1596 | dashboard | teamlead | button[button] "31 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1597 | dashboard | teamlead | button[button] "Tue 1 Dec 9:19 AM – 6:22 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1598 | dashboard | teamlead | button[button] "Wed 2 Dec 9:31 AM – 6:57 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1599 | dashboard | teamlead | button[button] "Thu 3 Dec 9:11 AM – 6:57 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1600 | dashboard | teamlead | button[button] "Fri 4 Dec 9:21 AM – 7:21 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1601 | dashboard | teamlead | button[button] "Sat 5 Dec absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1602 | dashboard | teamlead | button[button] "Sun 6 Dec weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1603 | dashboard | teamlead | button[button] "Mon 7 Dec 9:29 AM – 7:10 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1604 | dashboard | teamlead | button[button] "Tue 8 Dec 10:06 AM – 8:06 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1605 | dashboard | teamlead | button[button] "Wed 9 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1606 | dashboard | teamlead | button[button] "Thu 10 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1607 | dashboard | teamlead | button[button] "Fri 11 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1608 | dashboard | teamlead | button[button] "Sat 12 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1609 | dashboard | teamlead | button[button] "Sun 13 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1610 | dashboard | teamlead | button[button] "Mon 14 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1611 | dashboard | teamlead | button[button] "Tue 15 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1612 | tickets | teamlead | (page) load | ; < 3 s | 904 ms → /analytics/work/tickets | WORKS |
| C1613 | tickets | teamlead | (page) console errors | none | none | WORKS |
| C1614 | tickets | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1615 | tickets | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1616 | tickets | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1617 | tickets | teamlead | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C1618 | tickets | teamlead | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C1619 | tickets | teamlead | button[button] "Quick access" |  | opens a dialog | WORKS |
| C1620 | tickets | teamlead | button "Notifications" |  | updates the page | WORKS |
| C1621 | tickets | teamlead | a "Tickets" |  | updates the page | WORKS |
| C1622 | tickets | teamlead | button[button] "This financial year Apr – Dec 2026" |  | opens a dialog | WORKS |
| C1623 | tickets | teamlead | button[button] "Work type" |  | updates the page | WORKS |
| C1624 | tickets | teamlead | input "Search by person or ticket number" |  | loads data (1 calls) | WORKS |
| C1625 | tickets | teamlead | button[button] "Reset" |  | updates the page | WORKS |
| C1626 | tickets | teamlead | button[button] "Ticket analytics Work done, flow and reviews" |  | goes to /analytics/work/tickets#analytics | WORKS |
| C1627 | tickets | teamlead | button[button] "Needs attention today Overdue, late reviews, long timers" |  | goes to /analytics/work/tickets#today | WORKS |
| C1628 | tickets | teamlead | button[button] "Work by person A to Z, with who needs a look" |  | goes to /analytics/work/tickets#people | WORKS |
| C1629 | tickets | teamlead | button[button] "Reviews waiting Every ticket waiting for approval" |  | goes to /analytics/work/tickets#reviews | WORKS |
| C1630 | my-team | teamlead | (page) load | ; < 3 s | 912 ms → /team | WORKS |
| C1631 | my-team | teamlead | (page) console errors | none | none | WORKS |
| C1632 | my-team | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1633 | my-team | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1634 | my-team | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1635 | my-team | teamlead | a "Go to dashboard" |  | goes to /dashboard | WORKS |
| C1636 | my-team | teamlead | button "Search… Ctrl K" |  | opens a dialog | WORKS |
| C1637 | my-team | teamlead | button[button] "Quick access" |  | opens a dialog | WORKS |
| C1638 | my-team | teamlead | button "Notifications" |  | updates the page | WORKS |
| C1639 | my-team | teamlead | button "Team" |  | updates the page | WORKS |
| C1640 | my-team | teamlead | button "Live Status" |  | loads data (1 calls) | WORKS |
| C1641 | my-team | teamlead | input "Search by name, email, or department…" |  | updates the page | WORKS |
| C1642 | sidebar | teamlead | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · My Team · MY WORK · My Attendance · Leave · ANALYTICS · Work and Productivity · Tickets · Insights · Analytics · Attendance Console · Settings · TD Taylor Demo Team Lead | WORKS |
| C1643 | redirects | teamlead | /insights | retired pages redirect when switches on; Leave never retired | → /insights/attendance (Insights) | WORKS |
| C1644 | redirects | teamlead | /team | retired pages redirect when switches on; Leave never retired | → /team (MY TEAM) | WORKS |
| C1645 | redirects | teamlead | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics (ANALYTICS) | WORKS |
| C1646 | redirects | teamlead | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /attendance/admin (ATTENDANCE CONSOLE) | WORKS |
| C1647 | redirects | teamlead | /assets | retired pages redirect when switches on; Leave never retired | → /assets (Admin or HR access required) | WORKS |
| C1648 | redirects | teamlead | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C1649 | redirects | teamlead | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C1650 | redirects | teamlead | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr (HR Management) | WORKS |
