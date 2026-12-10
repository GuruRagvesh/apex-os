# HR Management control matrix

Every control on HR Management (People, Attendance: 4 views, Assets: analytics, register, requests), My assets (both tabs, every raise step), the employee asset forms list, the sidebar and the retired-page redirects, for every role: super admin, admin, HR (employee with the HR flag), manager, team lead, employee and intern.

**Owner rule (8 Dec 2026):** every control either works or is disabled with a visible reason the owner has approved.

## How it was made
- **Data:** a local full stack (backend, frontend and a throwaway Postgres with every migration applied), filled by the synthetic seed `backend/scripts/local/seed-hr-world.ts`. The seed has 46 users, 140 assets across 9 types, rent, repairs, every asset status, leavers, warranties, joiners, returns due, forms and requests at every stage, and 3+ months of attendance. All names and addresses are made up (`@integration.invalid`). All HR switches are on.
- **Audit:** `e2e/audit/hr-audit.mjs` (Playwright) logs in as each role and opens every page. For each page it checks console errors, failed API calls, load time (< 3 s), sideways scroll at 1680/1280/1024/820/390 and keyboard reach. It then clicks every enabled control that does not change data, and records each disabled control with the reason it shows. Controls that change data (approve, reject, submit, delete, handed over…) are listed but not clicked; unit and integration tests cover them.
- **Rows:** `e2e/audit/build-matrix.mjs` turns the raw run into the rows below.
- **Numbers:** `e2e/audit/hr-parity.mjs` compares the Assets and People KPIs with SQL on the same seed: 12/12 match.
- **Expected column:** cites `00-design-inventory.md`, the owner's HTML designs and the owner's 8 Dec list.

## Totals

| Status | Before (staging at 57d12c6a) | After (staging at d275b726) | Final (staging at bab54128) |
|---|---:|---:|---:|
| WORKS | 3233 | 3142 | 2969 |
| BROKEN | 165 | 3 | **0** |
| DISABLED-WITH-REASON | 17 | 70 | 82 |
| DATA-GAP | 0 | 0 | 0 |
| MISSING | 0 | 0 | 0 |
| DECISION | 0 | 0 | 0 |
| CHECK | 16 | 0 | 0 |
| Rows | 3431 | 3215 | 3051 |

- **Before** was taken before #306–#313 merged. That run also clicked through the home dashboard. Later runs check the dashboard only for the sidebar and page health, so their WORKS count is lower.
- **Final** has no console errors on any page. Every page loads in under 1.4 s locally. The only failed calls are `net::ERR_ABORTED`: a request cancelled when the audit moves on, which the matrix ignores.
- The 12 extra DISABLED-WITH-REASON rows in the final run come from #322: Assets **Reset** with nothing to reset (9) and Attendance **Download Excel** on a day not yet processed (3). Both used to be off or inert with no reason.

## Disabled with a reason, grouped (82)

| Group | Reason shown | Rows |
|---|---|---:|
| The data isn't stored (a schema change and an owner decision) | "No probation end date is stored. Probation length 6 months (to confirm)." · "No contract or internship end date is stored." | 22 |
| Waiting for the manager (on-behalf rule) | Form "Waiting for ‹manager› (manager) first"; HR Approve/Reject "Waiting for ‹manager›" | 10 |
| Nothing to reset | "Nothing to reset: no filter is set" | 9 |
| Nothing later to go to | "This is today: there are no later days yet" · "This is this month: there are no later months yet" | 10 |
| No form for this request type (by design) | "No asset form for Repair or damage / Lost or stolen / Give to a colleague…" | 9 |
| Request not at a stage with a form | "Approve the request first" · "Cancelled: no form" · "Not approved: no form" | 9 |
| The form isn't filled in yet | "Pick what you need first" | 7 |
| Day not processed yet | "This day has not been processed yet, so there is nothing to download" | 3 |
| No real reason (later list, outside this scope) | Dashboard "Edit latest announcement" repeats its own label | 3 |

## BROKEN after the fixes (0)

None.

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

## Notes
- The seed writes two synthetic placeholder files (a 1×1 PNG and an empty PDF) to the backend's local private store, so signature images and signed copies open locally.
- The audit types into text boxes and note fields and checks that the text stays: a note box works even when nothing else on the page moves. It also retries a sign-in once.
- On the home dashboard (outside this scope), "Edit latest announcement" is disabled with its own label as the tooltip rather than a reason.

## All rows (final)
| id | page | role | control | expected (spec) | actual | status |
|---|---|---|---|---|---|---|
| C0001 | people | super | (page) load | 00-design-inventory §People; < 3 s | 968 ms → /analytics/hr/people | WORKS |
| C0002 | people | super | (page) console errors | none | none | WORKS |
| C0003 | people | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0004 | people | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0005 | people | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0006 | people | super | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C0007 | people | super | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C0008 | people | super | button[button] "Department filter" | 00-design-inventory §People | updates the page | WORKS |
| C0009 | people | super | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C0010 | people | super | button "Notifications and achievements" | 00-design-inventory §People | updates the page | WORKS |
| C0011 | people | super | a "People" | 00-design-inventory §People | updates the page | WORKS |
| C0012 | people | super | a "Attendance" | 00-design-inventory §People | goes to /analytics/hr/attendance | WORKS |
| C0013 | people | super | a "Assets" | 00-design-inventory §People | goes to /analytics/hr/assets | WORKS |
| C0014 | people | super | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §People | opens a dialog | WORKS |
| C0015 | people | super | button[button] "Department" | 00-design-inventory §People | updates the page | WORKS |
| C0016 | people | super | button[button] "Employment type" | 00-design-inventory §People | updates the page | WORKS |
| C0017 | people | super | input "Search employee by name" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C0018 | people | super | button[button] "Reset" | 00-design-inventory §People | updates the page | WORKS |
| C0019 | people | super | button[button] "Last working days 2" | 00-design-inventory §People | updates the page | WORKS |
| C0020 | people | super | button[button] "Probation ending —" | 00-design-inventory §People | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C0021 | people | super | button[button] "Internships / contracts ending —" | 00-design-inventory §People | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C0022 | people | super | button[button] "Joining 3" | 00-design-inventory §People | updates the page | WORKS |
| C0023 | people | super | button[button] "Birthdays 6" | 00-design-inventory §People | updates the page | WORKS |
| C0024 | people | super | button[button] "Work anniversaries 3" | 00-design-inventory §People | updates the page | WORKS |
| C0025 | people | super | button[button] "Show all 14 events" | 00-design-inventory §People | updates the page | WORKS |
| C0026 | people | super | button[button] "Joined, left or leaving 18" | 00-design-inventory §People | already the selected option; clicking it again keeps the view | WORKS |
| C0027 | people | super | button[button] "Everyone 42" | 00-design-inventory §People | updates the page | WORKS |
| C0028 | people | super | button[button] "Download the list as CSV" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C0029 | att-analytics | super | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 1048 ms → /analytics/hr/attendance#analytics | WORKS |
| C0030 | att-analytics | super | (page) console errors | none | none | WORKS |
| C0031 | att-analytics | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0032 | att-analytics | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0033 | att-analytics | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0034 | att-analytics | super | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C0035 | att-analytics | super | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0036 | att-analytics | super | button[button] "Department filter" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0037 | att-analytics | super | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0038 | att-analytics | super | button "Notifications and achievements" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0039 | att-analytics | super | a "People" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/people | WORKS |
| C0040 | att-analytics | super | a "Attendance" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance | WORKS |
| C0041 | att-analytics | super | a "Assets" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/assets | WORKS |
| C0042 | att-analytics | super | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0043 | att-analytics | super | button[button] "Department" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0044 | att-analytics | super | button[button] "Employment type" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0045 | att-analytics | super | input "Search employee by name" | 00-design-inventory §Attendance view 1 | loads data (1 calls) | WORKS |
| C0046 | att-analytics | super | button[button] "Reset" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0047 | att-analytics | super | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 1 | already the selected option; clicking it again keeps the view | WORKS |
| C0048 | att-analytics | super | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#daily | WORKS |
| C0049 | att-analytics | super | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 1 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0050 | att-analytics | super | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#monthly | WORKS |
| C0051 | att-daily | super | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 1088 ms → /analytics/hr/attendance#daily | WORKS |
| C0052 | att-daily | super | (page) console errors | none | none | WORKS |
| C0053 | att-daily | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0054 | att-daily | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0055 | att-daily | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0056 | att-daily | super | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C0057 | att-daily | super | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0058 | att-daily | super | button[button] "Department filter" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0059 | att-daily | super | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0060 | att-daily | super | button "Notifications and achievements" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0061 | att-daily | super | a "People" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/people | WORKS |
| C0062 | att-daily | super | a "Attendance" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance | WORKS |
| C0063 | att-daily | super | a "Assets" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/assets | WORKS |
| C0064 | att-daily | super | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0065 | att-daily | super | button[button] "Department" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0066 | att-daily | super | button[button] "Employment type" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0067 | att-daily | super | input "Search employee by name" | 00-design-inventory §Attendance view 2 | loads data (2 calls) | WORKS |
| C0068 | att-daily | super | button[button] "Reset" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0069 | att-daily | super | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#analytics | WORKS |
| C0070 | att-daily | super | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 2 | already the selected option; clicking it again keeps the view | WORKS |
| C0071 | att-daily | super | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0072 | att-daily | super | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#monthly | WORKS |
| C0073 | att-daily | super | a "Imports" | 00-design-inventory §Attendance view 2 | goes to /attendance/import | WORKS |
| C0074 | att-daily | super | button[button] "Download Excel" | 00-design-inventory §Attendance view 2 | disabled: "This day has not been processed yet, so there is nothing to download" | DISABLED-WITH-REASON |
| C0075 | att-daily | super | button[button] "Previous" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0076 | att-daily | super | button[button] "Next" | 00-design-inventory §Attendance view 2 | disabled: "This is today: there are no later days yet" | DISABLED-WITH-REASON |
| C0077 | att-daily | super | button[button] "No record yet 39" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0078 | att-daily | super | button[button] "Corrections waiting 8" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#requests | WORKS |
| C0079 | att-requests | super | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 1048 ms → /analytics/hr/attendance#requests | WORKS |
| C0080 | att-requests | super | (page) console errors | none | none | WORKS |
| C0081 | att-requests | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0082 | att-requests | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0083 | att-requests | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0084 | att-requests | super | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C0085 | att-requests | super | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0086 | att-requests | super | button[button] "Department filter" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0087 | att-requests | super | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0088 | att-requests | super | button "Notifications and achievements" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0089 | att-requests | super | a "People" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/people | WORKS |
| C0090 | att-requests | super | a "Attendance" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance | WORKS |
| C0091 | att-requests | super | a "Assets" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/assets | WORKS |
| C0092 | att-requests | super | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0093 | att-requests | super | button[button] "Department" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0094 | att-requests | super | button[button] "Employment type" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0095 | att-requests | super | input "Search employee by name" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C0096 | att-requests | super | button[button] "Reset" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0097 | att-requests | super | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#analytics | WORKS |
| C0098 | att-requests | super | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#daily | WORKS |
| C0099 | att-requests | super | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0100 | att-requests | super | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#monthly | WORKS |
| C0101 | att-requests | super | button[button] "Raised" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0102 | att-requests | super | input[date] "Request for" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0103 | att-requests | super | button[button] "Sort" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0104 | att-requests | super | button[button] "My team" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C0105 | att-requests | super | button[button] "All" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0106 | att-requests | super | button[button] "Pending" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C0107 | att-requests | super | button[button] "Approved" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0108 | att-requests | super | button[button] "Rejected" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0109 | att-requests | super | button[button] "All types" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C0110 | att-requests | super | button[button] "Corrections" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C0111 | att-requests | super | button[button] "Leave" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C0112 | att-requests | super | button[button] "Other approvals" | 00-design-inventory §Attendance view 3 | loads data (3 calls) | WORKS |
| C0113 | att-requests | super | button[button] "Approve" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0114 | att-requests | super | button[button] "Reject" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0115 | att-requests | super | button[button] "Transfer to…" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0116 | att-monthly | super | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 1130 ms → /analytics/hr/attendance#monthly | WORKS |
| C0117 | att-monthly | super | (page) console errors | none | none | WORKS |
| C0118 | att-monthly | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0119 | att-monthly | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0120 | att-monthly | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0121 | att-monthly | super | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C0122 | att-monthly | super | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0123 | att-monthly | super | button[button] "Department filter" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0124 | att-monthly | super | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0125 | att-monthly | super | button "Notifications and achievements" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0126 | att-monthly | super | a "People" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/people | WORKS |
| C0127 | att-monthly | super | a "Attendance" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance | WORKS |
| C0128 | att-monthly | super | a "Assets" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/assets | WORKS |
| C0129 | att-monthly | super | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0130 | att-monthly | super | button[button] "Department" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0131 | att-monthly | super | button[button] "Employment type" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0132 | att-monthly | super | input "Search employee by name" | 00-design-inventory §Attendance view 4 | loads data (2 calls) | WORKS |
| C0133 | att-monthly | super | button[button] "Reset" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0134 | att-monthly | super | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#analytics | WORKS |
| C0135 | att-monthly | super | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#daily | WORKS |
| C0136 | att-monthly | super | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 4 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0137 | att-monthly | super | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C0138 | att-monthly | super | button[button] "Summary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C0139 | att-monthly | super | button[button] "Day by day" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0140 | att-monthly | super | button[button] "Download for people shown" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C0141 | att-monthly | super | button[button] "CSV package (.zip)" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C0142 | att-monthly | super | button[button] "Previous" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C0143 | att-monthly | super | button[button] "Next" | 00-design-inventory §Attendance view 4 | disabled: "This is this month: there are no later months yet" | DISABLED-WITH-REASON |
| C0144 | att-monthly | super | button[button] "Open Aditya Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0145 | att-monthly | super | button[button] "Open Alex Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0146 | att-monthly | super | button[button] "Open Anika Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0147 | att-monthly | super | button[button] "Open Arjun Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0148 | att-monthly | super | button[button] "Open Bhavna Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0149 | att-monthly | super | button[button] "Open Chetan Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0150 | att-monthly | super | button[button] "Open Diya Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0151 | att-monthly | super | button[button] "Open Ela Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0152 | att-monthly | super | button[button] "Open Emery Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0153 | att-monthly | super | button[button] "Open Farhan Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0154 | att-monthly | super | button[button] "Open Gauri Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0155 | att-monthly | super | button[button] "Open Hari Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0156 | att-monthly | super | button[button] "Open Harper Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0157 | att-monthly | super | button[button] "Open Indra Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0158 | att-monthly | super | button[button] "Open Ishaan Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0159 | att-monthly | super | button[button] "Open Jaya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0160 | att-monthly | super | button[button] "Open Kavya Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0161 | att-monthly | super | button[button] "Open Kiran Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0162 | att-monthly | super | button[button] "Open Leela Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0163 | att-monthly | super | button[button] "Open Manav Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0164 | att-monthly | super | button[button] "Open Meera Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0165 | att-monthly | super | button[button] "Open Morgan Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0166 | att-monthly | super | button[button] "Open Neel Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0167 | att-monthly | super | button[button] "Open Nikhil Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0168 | att-monthly | super | button[button] "Open Nisha Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0169 | att-monthly | super | button[button] "Open Pooja Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0170 | att-monthly | super | button[button] "Open Pranav Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0171 | att-monthly | super | button[button] "Open Ritu Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0172 | att-monthly | super | button[button] "Open Riya Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0173 | att-monthly | super | button[button] "Open Rohan Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0174 | att-monthly | super | button[button] "Open Sahil Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0175 | att-monthly | super | button[button] "Open Sam Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0176 | att-monthly | super | button[button] "Open Sneha Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0177 | att-monthly | super | button[button] "Open Tanvi Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0178 | att-monthly | super | button[button] "Open Tara Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0179 | att-monthly | super | button[button] "Open Taylor Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0180 | att-monthly | super | button[button] "Open Uday Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0181 | att-monthly | super | button[button] "Open Varun Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0182 | att-monthly | super | button[button] "Open Vikram Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0183 | att-monthly | super | button[button] "Open Yash Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0184 | att-monthly | super | button[button] "Open Zoya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0185 | assets-analytics | super | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 1111 ms → /analytics/hr/assets#analytics | WORKS |
| C0186 | assets-analytics | super | (page) console errors | none | none | WORKS |
| C0187 | assets-analytics | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0188 | assets-analytics | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0189 | assets-analytics | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0190 | assets-analytics | super | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C0191 | assets-analytics | super | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0192 | assets-analytics | super | button[button] "Department filter" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0193 | assets-analytics | super | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0194 | assets-analytics | super | button "Notifications and achievements" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0195 | assets-analytics | super | a "People" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/people | WORKS |
| C0196 | assets-analytics | super | a "Attendance" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C0197 | assets-analytics | super | a "Assets" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets | WORKS |
| C0198 | assets-analytics | super | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0199 | assets-analytics | super | button[button] "Department" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0200 | assets-analytics | super | button[button] "Category" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0201 | assets-analytics | super | button[button] "Asset type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0202 | assets-analytics | super | input "Search by person, asset tag or model" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets?search=a#analytics | WORKS |
| C0203 | assets-analytics | super | button[button] "Company" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0204 | assets-analytics | super | button[button] "Model" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0205 | assets-analytics | super | button[button] "Status" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0206 | assets-analytics | super | button[button] "Owned or rented" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0207 | assets-analytics | super | button[button] "Year added" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0208 | assets-analytics | super | button[button] "Warranty" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0209 | assets-analytics | super | button[button] "Age" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0210 | assets-analytics | super | button[button] "Reset" | 00-design-inventory §Assets; owner list 8 Dec | disabled: "Nothing to reset: no filter is set" | DISABLED-WITH-REASON |
| C0211 | assets-analytics | super | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0212 | assets-analytics | super | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C0213 | assets-analytics | super | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0214 | assets-analytics | super | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#requests | WORKS |
| C0215 | assets-analytics | super | button[button] "Add asset New item or type" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0216 | assets-analytics | super | button[button] "Joiner forms" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0217 | assets-analytics | super | button[button] "Return form" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0218 | assets-analytics | super | button[button] "Total" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C0219 | assets-analytics | super | button[button] "Per person" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0220 | assets-analytics | super | select "Type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0221 | assets-analytics | super | button[button] "View in register" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0222 | assets-analytics | super | button[button] "RAM" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C0223 | assets-analytics | super | button[button] "Storage" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0224 | assets-analytics | super | button[button] "Processor" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0225 | assets-analytics | super | button[button] "Open the register" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0226 | assets-register | super | (page) load | 00-design-inventory §Assets register; < 3 s | 1039 ms → /analytics/hr/assets#register | WORKS |
| C0227 | assets-register | super | (page) console errors | none | none | WORKS |
| C0228 | assets-register | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0229 | assets-register | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0230 | assets-register | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0231 | assets-register | super | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C0232 | assets-register | super | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0233 | assets-register | super | button[button] "Department filter" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0234 | assets-register | super | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0235 | assets-register | super | button "Notifications and achievements" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0236 | assets-register | super | a "People" | 00-design-inventory §Assets register | goes to /analytics/hr/people | WORKS |
| C0237 | assets-register | super | a "Attendance" | 00-design-inventory §Assets register | goes to /analytics/hr/attendance | WORKS |
| C0238 | assets-register | super | a "Assets" | 00-design-inventory §Assets register | goes to /analytics/hr/assets | WORKS |
| C0239 | assets-register | super | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0240 | assets-register | super | button[button] "Department" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0241 | assets-register | super | button[button] "Category" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0242 | assets-register | super | button[button] "Asset type" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0243 | assets-register | super | input "Search by person, asset tag or model" | 00-design-inventory §Assets register | goes to /analytics/hr/assets?search=a#register | WORKS |
| C0244 | assets-register | super | button[button] "Company" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0245 | assets-register | super | button[button] "Model" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0246 | assets-register | super | button[button] "Status" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0247 | assets-register | super | button[button] "Owned or rented" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0248 | assets-register | super | button[button] "Year added" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0249 | assets-register | super | button[button] "Warranty" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0250 | assets-register | super | button[button] "Age" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0251 | assets-register | super | button[button] "Reset" | 00-design-inventory §Assets register | disabled: "Nothing to reset: no filter is set" | DISABLED-WITH-REASON |
| C0252 | assets-register | super | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets register | goes to /analytics/hr/assets?rent=missing#register | WORKS |
| C0253 | assets-register | super | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets register | goes to /analytics/hr/assets#analytics | WORKS |
| C0254 | assets-register | super | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets register | already the selected option; clicking it again keeps the view | WORKS |
| C0255 | assets-register | super | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets register | goes to /analytics/hr/assets#requests | WORKS |
| C0256 | assets-register | super | button[button] "Add asset New item or type" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0257 | assets-register | super | button[button] "By person" | 00-design-inventory §Assets register | already the selected option; clicking it again keeps the view | WORKS |
| C0258 | assets-register | super | button[button] "By asset" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C0259 | assets-register | super | button[button] "CSV" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C0260 | assets-register | super | button[button] "Story HS-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0261 | assets-register | super | button[button] "Story KB-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0262 | assets-register | super | button[button] "Story L-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0263 | assets-register | super | button[button] "Story PH-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0264 | assets-register | super | button[button] "Story MON-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0265 | assets-register | super | button[button] "Story CH-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0266 | assets-register | super | button[button] "Story SIM-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0267 | assets-register | super | button[button] "Form form for Emery Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0268 | assets-register | super | button[button] "Story DK-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0269 | assets-register | super | button[button] "Story L-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0270 | assets-register | super | button[button] "Story PH-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0271 | assets-register | super | button[button] "Story MON-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0272 | assets-register | super | button[button] "Story CH-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0273 | assets-register | super | button[button] "Story SIM-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0274 | assets-register | super | button[button] "Form form for Morgan Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0275 | assets-register | super | button[button] "Story KB-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0276 | assets-register | super | button[button] "Story L-23" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0277 | assets-register | super | button[button] "Story PH-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0278 | assets-register | super | button[button] "Story MS-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0279 | assets-register | super | button[button] "Story SIM-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0280 | assets-register | super | button[button] "Form form for Hari Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0281 | assets-register | super | button[button] "Story KB-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0282 | assets-register | super | button[button] "Story L-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0283 | assets-register | super | button[button] "Story MON-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0284 | assets-register | super | button[button] "Story MS-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0285 | assets-register | super | button[button] "Story CH-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0286 | assets-register | super | button[button] "Form form for Taylor Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0287 | assets-register | super | button[button] "Story DK-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0288 | assets-register | super | button[button] "Story L-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0289 | assets-register | super | button[button] "Story PH-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0290 | assets-register | super | button[button] "Story SIM-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0291 | assets-register | super | button[button] "Form form for Alex Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0292 | assets-register | super | button[button] "Story HS-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0293 | assets-register | super | button[button] "Story L-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0294 | assets-register | super | button[button] "Story MON-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0295 | assets-register | super | button[button] "Story CH-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0296 | assets-register | super | button[button] "Form form for Harper Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0297 | assets-register | super | button[button] "Story KB-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0298 | assets-register | super | button[button] "Story L-21" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0299 | assets-register | super | button[button] "Story PH-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0300 | assets-register | super | button[button] "Story SIM-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0301 | assets-register | super | button[button] "Form form for Sneha Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0302 | assets-register | super | button[button] "Story L-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0303 | assets-register | super | button[button] "Story MON-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0304 | assets-register | super | button[button] "Story MS-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0305 | assets-register | super | button[button] "Form form for Indra Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0306 | assets-register | super | button[button] "Story L-31" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0307 | assets-register | super | button[button] "Story PH-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0308 | assets-register | super | button[button] "Story SIM-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0309 | assets-register | super | button[button] "Return form for Kabir Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0310 | assets-register | super | button[button] "Story L-32" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0311 | assets-register | super | button[button] "Story PH-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0312 | assets-register | super | button[button] "Story MON-14" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0313 | assets-register | super | button[button] "Form form for Kavya Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0314 | assets-register | super | button[button] "Story KB-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0315 | assets-register | super | button[button] "Story L-13" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0316 | assets-register | super | button[button] "Story MON-12" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0317 | assets-register | super | button[button] "Form form for Kiran Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0318 | assets-register | super | button[button] "Story KB-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0319 | assets-register | super | button[button] "Story L-20" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0320 | assets-register | super | button[button] "Story MON-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0321 | assets-register | super | button[button] "Form form for Leela Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0322 | assets-register | super | button[button] "Story HS-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0323 | assets-register | super | button[button] "Story L-26" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0324 | assets-register | super | button[button] "Story MS-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0325 | assets-register | super | button[button] "Form form for Pranav Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0326 | assets-register | super | button[button] "Story L-15" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0327 | assets-register | super | button[button] "Story L-35" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0328 | assets-register | super | button[button] "Story MON-15" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0329 | assets-register | super | button[button] "Form form for Rohan Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0330 | assets-register | super | button[button] "Story HS-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0331 | assets-register | super | button[button] "Story L-28" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0332 | assets-register | super | button[button] "Story MS-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0333 | assets-register | super | button[button] "Form form for Tanvi Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0334 | assets-register | super | button[button] "Story L-33" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0335 | assets-register | super | button[button] "Story L-34" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0336 | assets-register | super | button[button] "Story MON-16" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0337 | assets-register | super | button[button] "Form form for Zoya Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0338 | assets-register | super | button[button] "Story DK-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0339 | assets-register | super | button[button] "Story L-30" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0340 | assets-register | super | button[button] "Form form for Anika Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0341 | assets-register | super | button[button] "Story PH-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0342 | assets-register | super | button[button] "Story SIM-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0343 | assets-register | super | button[button] "Form form for Arjun Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0344 | assets-register | super | button[button] "Story L-22" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0345 | assets-register | super | button[button] "Story MS-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0346 | assets-register | super | button[button] "Form form for Gauri Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0347 | assets-register | super | button[button] "Story L-24" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0348 | assets-register | super | button[button] "Story MS-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0349 | assets-register | super | button[button] "Form form for Jaya Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0350 | assets-register | super | button[button] "Story PH-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0351 | assets-register | super | button[button] "Story SIM-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0352 | assets-register | super | button[button] "Return form for Lakshmi Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0353 | assets-register | super | button[button] "Story L-25" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0354 | assets-register | super | button[button] "Story MS-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0355 | assets-register | super | button[button] "Form form for Manav Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0356 | assets-register | super | button[button] "Story L-14" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0357 | assets-register | super | button[button] "Story MON-13" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0358 | assets-register | super | button[button] "Form form for Neel Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0359 | assets-register | super | button[button] "Story KB-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0360 | assets-register | super | button[button] "Story L-19" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0361 | assets-register | super | button[button] "Form form for Nikhil Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0362 | assets-register | super | button[button] "Story MS-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0363 | assets-register | super | button[button] "Story MS-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0364 | assets-register | super | button[button] "Form form for Nisha Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0365 | assets-register | super | button[button] "Story L-16" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0366 | assets-register | super | button[button] "Story MON-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0367 | assets-register | super | button[button] "Form form for Pooja Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0368 | assets-register | super | button[button] "Story HS-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0369 | assets-register | super | button[button] "Story L-27" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0370 | assets-register | super | button[button] "Form form for Ritu Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0371 | assets-register | super | button[button] "Story L-12" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0372 | assets-register | super | button[button] "Story MON-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0373 | assets-register | super | button[button] "Form form for Riya Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0374 | assets-register | super | button[button] "Story DK-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0375 | assets-register | super | button[button] "Story L-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0376 | assets-register | super | button[button] "Form form for Sam Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0377 | assets-register | super | button[button] "Story L-17" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0378 | assets-register | super | button[button] "Story MON-20" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0379 | assets-register | super | button[button] "Form form for Tara Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0380 | assets-register | super | button[button] "Story HS-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0381 | assets-register | super | button[button] "Story L-29" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0382 | assets-register | super | button[button] "Form form for Uday Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0383 | assets-register | super | button[button] "Story KB-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0384 | assets-register | super | button[button] "Form form for Aditya Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0385 | assets-register | super | button[button] "Story KB-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0386 | assets-register | super | button[button] "Form form for Diya Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0387 | assets-register | super | button[button] "Story KB-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0388 | assets-register | super | button[button] "Form form for Farhan Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0389 | assets-register | super | button[button] "Story MON-17" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0390 | assets-register | super | button[button] "Form form for Ishaan Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0391 | assets-register | super | button[button] "Story L-18" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0392 | assets-register | super | button[button] "Form form for Meera Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0393 | assets-requests | super | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 1018 ms → /analytics/hr/assets#requests | WORKS |
| C0394 | assets-requests | super | (page) console errors | none | none | WORKS |
| C0395 | assets-requests | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0396 | assets-requests | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0397 | assets-requests | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0398 | assets-requests | super | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C0399 | assets-requests | super | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0400 | assets-requests | super | button[button] "Department filter" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0401 | assets-requests | super | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0402 | assets-requests | super | button "Notifications and achievements" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0403 | assets-requests | super | a "People" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/people | WORKS |
| C0404 | assets-requests | super | a "Attendance" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C0405 | assets-requests | super | a "Assets" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets | WORKS |
| C0406 | assets-requests | super | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0407 | assets-requests | super | button[button] "Department" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0408 | assets-requests | super | button[button] "Category" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0409 | assets-requests | super | button[button] "Asset type" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0410 | assets-requests | super | input "Search by person, asset tag or model" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets?search=a#requests | WORKS |
| C0411 | assets-requests | super | button[button] "Company" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0412 | assets-requests | super | button[button] "Model" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0413 | assets-requests | super | button[button] "Status" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0414 | assets-requests | super | button[button] "Owned or rented" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0415 | assets-requests | super | button[button] "Year added" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0416 | assets-requests | super | button[button] "Warranty" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0417 | assets-requests | super | button[button] "Age" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0418 | assets-requests | super | button[button] "Reset" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Nothing to reset: no filter is set" | DISABLED-WITH-REASON |
| C0419 | assets-requests | super | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0420 | assets-requests | super | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#analytics | WORKS |
| C0421 | assets-requests | super | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0422 | assets-requests | super | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets requests; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C0423 | assets-requests | super | button[button] "Add asset New item or type" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0424 | assets-requests | super | a "Open employee page" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /my-assets | WORKS |
| C0425 | assets-requests | super | button[button] "Approve TKT-032" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0426 | assets-requests | super | button[button] "Reject TKT-032" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0427 | assets-requests | super | button[button] "Form (Approve the request first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Approve the request first" | DISABLED-WITH-REASON |
| C0428 | assets-requests | super | button[button] "Approve TKT-036" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0429 | assets-requests | super | button[button] "Reject TKT-036" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0430 | assets-requests | super | button[button] "Approve TKT-026" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0431 | assets-requests | super | button[button] "Reject TKT-026" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0432 | assets-requests | super | button[button] "Approve TKT-004" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0433 | assets-requests | super | button[button] "Reject TKT-004" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0434 | assets-requests | super | button[button] "Approve TKT-016" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0435 | assets-requests | super | button[button] "Reject TKT-016" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0436 | assets-requests | super | button[button] "Approve TKT-021" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0437 | assets-requests | super | button[button] "Reject TKT-021" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0438 | assets-requests | super | button[button] "Mark ready TKT-022" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0439 | assets-requests | super | button[button] "Form (No asset form for Give to a colleague: Handed over moves the item)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Give to a colleague: Handed over moves the item" | DISABLED-WITH-REASON |
| C0440 | assets-requests | super | button[button] "Handed over TKT-012" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0441 | assets-requests | super | button[button] "Send a form for TKT-012" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0442 | assets-requests | super | button[button] "Handed over TKT-023" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0443 | assets-requests | super | button[button] "Mark ready TKT-007" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0444 | assets-requests | super | a "Form AF-20261202-3955DA for TKT-007" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ce8ff468f40e859be3f87ca94 | WORKS |
| C0445 | assets-requests | super | button[button] "Mark ready TKT-013" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0446 | assets-requests | super | button[button] "Send a form for TKT-013" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0447 | assets-requests | super | button[button] "Mark ready TKT-008" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0448 | assets-requests | super | a "Form AF-20261130-90A29E for TKT-008" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cdfdc4a1299c58661c788f00a | WORKS |
| C0449 | assets-requests | super | button[button] "Mark ready TKT-009" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0450 | assets-requests | super | a "Form AF-20261129-DCCB67 for TKT-009" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3f810758a90608967e40a5fe | WORKS |
| C0451 | assets-requests | super | button[button] "Mark ready TKT-010" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0452 | assets-requests | super | a "Form AF-20261127-AC6271 for TKT-010" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3255600d39f1623b9068bd3a | WORKS |
| C0453 | assets-requests | super | button[button] "Mark ready TKT-018" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0454 | assets-requests | super | a "Form AF-20261127-AEE2A6 for TKT-018" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3110a6cfffbf7be8aaa1777d | WORKS |
| C0455 | assets-requests | super | button[button] "Approve TKT-020 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0456 | assets-requests | super | button[button] "Reject TKT-020 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0457 | assets-requests | super | button[button] "Form (Waiting for Morgan Demo (manager) first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Morgan Demo (manager) first" | DISABLED-WITH-REASON |
| C0458 | assets-requests | super | button[button] "Approve TKT-002 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0459 | assets-requests | super | button[button] "Reject TKT-002 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0460 | assets-requests | super | button[button] "Approve TKT-015 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0461 | assets-requests | super | button[button] "Reject TKT-015 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0462 | assets-requests | super | button[button] "Approve TKT-001 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0463 | assets-requests | super | button[button] "Reject TKT-001 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0464 | assets-requests | super | button[button] "Approve TKT-003 on behalf of Vikram Sample" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0465 | assets-requests | super | button[button] "Reject TKT-003 on behalf of Vikram Sample" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0466 | assets-requests | super | button[button] "Form (Waiting for Vikram Sample (manager) first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Vikram Sample (manager) first" | DISABLED-WITH-REASON |
| C0467 | assets-requests | super | a "Form AF-20261203-E2D766 for TKT-027" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c7457a6f09ab3b05659bf89d6 | WORKS |
| C0468 | assets-requests | super | a "Form AF-20261129-E02BA6 for TKT-028" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c5fe1af660208d890f5008426 | WORKS |
| C0469 | assets-requests | super | button[button] "Form (Not approved: no form)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Not approved: no form" | DISABLED-WITH-REASON |
| C0470 | assets-requests | super | button[button] "Form (Cancelled: no form)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Cancelled: no form" | DISABLED-WITH-REASON |
| C0471 | assets-requests | super | button[button] "Form (No asset form for Lost or stolen)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Lost or stolen" | DISABLED-WITH-REASON |
| C0472 | assets-requests | super | a "Form AF-20261106-7B61BF for TKT-011" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cefd17b3ff5b264aef4fab4ca | WORKS |
| C0473 | assets-requests | super | a "Form AF-20261101-BDB604 for TKT-019" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c87595673cb9316cdcdfd3e75 | WORKS |
| C0474 | assets-requests | super | a "Form AF-20261027-629802 for TKT-029" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ca85d5d9040ed5f85e49995f6 | WORKS |
| C0475 | assets-requests | super | button[button] "Form (No asset form for Repair or damage)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Repair or damage" | DISABLED-WITH-REASON |
| C0476 | assets-requests | super | button[button] "+ New asset forms" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0477 | assets-requests | super | a "AF-20261203-E2D766" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c7457a6f09ab3b05659bf89d6 | WORKS |
| C0478 | assets-requests | super | a "AF-20261202-3955DA" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ce8ff468f40e859be3f87ca94 | WORKS |
| C0479 | assets-requests | super | a "AF-20261130-90A29E" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cdfdc4a1299c58661c788f00a | WORKS |
| C0480 | assets-requests | super | a "AF-20261129-DCCB67" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3f810758a90608967e40a5fe | WORKS |
| C0481 | assets-requests | super | a "AF-20261129-E02BA6" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c5fe1af660208d890f5008426 | WORKS |
| C0482 | assets-requests | super | a "AF-20261127-AEE2A6" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3110a6cfffbf7be8aaa1777d | WORKS |
| C0483 | assets-requests | super | a "AF-20261127-AC6271" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3255600d39f1623b9068bd3a | WORKS |
| C0484 | assets-requests | super | a "AF-20261125-F325B3" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c6e92431c15211e5d99234811 | WORKS |
| C0485 | my-assets | super | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 934 ms → /my-assets | WORKS |
| C0486 | my-assets | super | (page) console errors | none | none | WORKS |
| C0487 | my-assets | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0488 | my-assets | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0489 | my-assets | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0490 | my-assets | super | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C0491 | my-assets | super | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C0492 | my-assets | super | button[button] "Department filter" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0493 | my-assets | super | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C0494 | my-assets | super | button "Notifications and achievements" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0495 | my-assets | super | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0496 | my-assets | super | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0497 | my-assets | super | button[button] "My requests" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0498 | my-assets | super | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0499 | my-assets | super | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0500 | my-assets | super | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0501 | my-assets | super | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0502 | my-assets | super | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0503 | my-assets | super | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0504 | my-assets | super | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C0505 | my-assets-waiting | super | (page) load | Block 7 item 8 (manager step); < 3 s | 931 ms → /my-assets?tab=waiting | WORKS |
| C0506 | my-assets-waiting | super | (page) console errors | none | none | WORKS |
| C0507 | my-assets-waiting | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0508 | my-assets-waiting | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0509 | my-assets-waiting | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0510 | my-assets-waiting | super | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C0511 | my-assets-waiting | super | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C0512 | my-assets-waiting | super | button[button] "Department filter" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0513 | my-assets-waiting | super | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C0514 | my-assets-waiting | super | button "Notifications and achievements" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0515 | my-assets-waiting | super | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0516 | my-assets-waiting | super | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0517 | my-assets-waiting | super | button[button] "My requests" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0518 | my-assets-waiting | super | button[button] "Waiting for you 0" | Block 7 item 8 (manager step) | already the selected option; clicking it again keeps the view | WORKS |
| C0519 | asset-forms | super | (page) load | owner list 8 Dec (#287 regression); < 3 s | 889 ms → /asset-forms | WORKS |
| C0520 | asset-forms | super | (page) console errors | none | none | WORKS |
| C0521 | asset-forms | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0522 | asset-forms | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0523 | asset-forms | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0524 | asset-forms | super | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C0525 | asset-forms | super | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C0526 | asset-forms | super | button[button] "Department filter" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C0527 | asset-forms | super | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C0528 | asset-forms | super | button "Notifications and achievements" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C0529 | asset-forms | super | a "All asset forms (HR record)" | owner list 8 Dec (#287 regression) | goes to /analytics/hr/assets#requests | WORKS |
| C0530 | dashboard | super | (page) load | sidebar: owner Phase 2; < 3 s | 1141 ms → /dashboard | WORKS |
| C0531 | dashboard | super | (page) console errors | none | none | WORKS |
| C0532 | dashboard | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0533 | dashboard | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0534 | dashboard | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0535 | dashboard | super | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0536 | dashboard | super | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0537 | dashboard | super | button[button] "Department filter" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0538 | dashboard | super | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0539 | dashboard | super | button "Notifications and achievements" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0540 | dashboard | super | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0541 | dashboard | super | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0542 | dashboard | super | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0543 | dashboard | super | button[button] "0 waiting for your approval" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0544 | dashboard | super | button[button] "0 active company projects" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0545 | dashboard | super | button[button] "12 waiting for your decision" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0546 | dashboard | super | button[button] "Weekly achievement Rohan Stub has the highest recorded hours this week 18h 10m r" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0547 | dashboard | super | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0548 | dashboard | super | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0549 | dashboard | super | button[button] "Create announcement" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0550 | dashboard | super | button[button] "Edit latest announcement" | sidebar: owner Phase 2 | disabled: "Edit latest announcement" | DISABLED-WITH-REASON |
| C0551 | dashboard | super | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0552 | dashboard | super | button[button] "Filter attendance calendar by employee name" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0553 | dashboard | super | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0554 | dashboard | super | button[button] "Open leave analysis for Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0555 | dashboard | super | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0556 | dashboard | super | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0557 | dashboard | super | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0558 | dashboard | super | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0559 | dashboard | super | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0560 | dashboard | super | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0561 | dashboard | super | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0562 | dashboard | super | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0563 | dashboard | super | button[button] "2026-12-01: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0564 | dashboard | super | button[button] "2026-12-02: no attendance result · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0565 | dashboard | super | button[button] "2026-12-03: no attendance result · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0566 | dashboard | super | button[button] "2026-12-04: no attendance result · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0567 | dashboard | super | button[button] "2026-12-05: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0568 | dashboard | super | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0569 | dashboard | super | button[button] "2026-12-07: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0570 | dashboard | super | button[button] "2026-12-08: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0571 | dashboard | super | button[button] "2026-12-09: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0572 | dashboard | super | button[button] "2026-12-10: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0573 | dashboard | super | button[button] "2026-12-11: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0574 | dashboard | super | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0575 | dashboard | super | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0576 | dashboard | super | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0577 | dashboard | super | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0578 | dashboard | super | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0579 | dashboard | super | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0580 | dashboard | super | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0581 | dashboard | super | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0582 | dashboard | super | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0583 | dashboard | super | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0584 | dashboard | super | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0585 | dashboard | super | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0586 | dashboard | super | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0587 | dashboard | super | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0588 | dashboard | super | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0589 | dashboard | super | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0590 | dashboard | super | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0591 | dashboard | super | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0592 | dashboard | super | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0593 | dashboard | super | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0594 | dashboard | super | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0595 | dashboard | super | button[button] "Total present days: 0. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0596 | dashboard | super | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0597 | dashboard | super | button[button] "Total absent days: 0. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0598 | dashboard | super | button[button] "Show KPIs" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0599 | dashboard | super | button[button] "What colours mean" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0600 | dashboard | super | button[button] "SE Sam Example ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0601 | dashboard | super | button[button] "Month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0602 | dashboard | super | button[button] "TIME Any time ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0603 | dashboard | super | button[button] "COLOURS All ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0604 | dashboard | super | button[button] "All days" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0605 | dashboard | super | button[button] "1–15" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0606 | dashboard | super | button[button] "16–31" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0607 | dashboard | super | button[button] "1 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0608 | dashboard | super | button[button] "2 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0609 | dashboard | super | button[button] "3 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0610 | dashboard | super | button[button] "4 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0611 | dashboard | super | button[button] "5 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0612 | dashboard | super | button[button] "6 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0613 | dashboard | super | button[button] "7 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0614 | dashboard | super | button[button] "8 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0615 | dashboard | super | button[button] "9 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0616 | dashboard | super | button[button] "10 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0617 | dashboard | super | button[button] "11 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0618 | dashboard | super | button[button] "12 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0619 | dashboard | super | button[button] "13 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0620 | dashboard | super | button[button] "14 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0621 | dashboard | super | button[button] "15 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0622 | dashboard | super | button[button] "16 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0623 | dashboard | super | button[button] "17 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0624 | dashboard | super | button[button] "18 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0625 | dashboard | super | button[button] "19 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0626 | dashboard | super | button[button] "20 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0627 | dashboard | super | button[button] "21 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0628 | dashboard | super | button[button] "22 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0629 | dashboard | super | button[button] "23 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0630 | dashboard | super | button[button] "24 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0631 | dashboard | super | button[button] "25 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0632 | dashboard | super | button[button] "26 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0633 | dashboard | super | button[button] "27 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0634 | dashboard | super | button[button] "28 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0635 | dashboard | super | button[button] "29 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0636 | dashboard | super | button[button] "30 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0637 | dashboard | super | button[button] "31 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0638 | dashboard | super | button[button] "Tue 1 Dec 10:08 AM – 7:23 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0639 | dashboard | super | button[button] "Wed 2 Dec 9:19 AM – 7:15 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0640 | dashboard | super | button[button] "Thu 3 Dec 10:15 AM – 7:51 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0641 | dashboard | super | button[button] "Fri 4 Dec 9:55 AM – 7:00 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0642 | dashboard | super | button[button] "Sat 5 Dec 10:15 AM – 8:00 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0643 | dashboard | super | button[button] "Sun 6 Dec weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0644 | dashboard | super | button[button] "Mon 7 Dec 9:18 AM – 6:42 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0645 | dashboard | super | button[button] "Tue 8 Dec 9:45 AM – 6:50 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0646 | dashboard | super | button[button] "Wed 9 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0647 | dashboard | super | button[button] "Thu 10 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0648 | dashboard | super | button[button] "Fri 11 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0649 | dashboard | super | button[button] "Sat 12 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0650 | dashboard | super | button[button] "Sun 13 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0651 | dashboard | super | button[button] "Mon 14 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0652 | dashboard | super | button[button] "Tue 15 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0653 | people | admin | (page) load | 00-design-inventory §People; < 3 s | 941 ms → /analytics/hr/people | WORKS |
| C0654 | people | admin | (page) console errors | none | none | WORKS |
| C0655 | people | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0656 | people | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0657 | people | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0658 | people | admin | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C0659 | people | admin | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C0660 | people | admin | button[button] "Department filter" | 00-design-inventory §People | updates the page | WORKS |
| C0661 | people | admin | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C0662 | people | admin | button "Notifications and achievements" | 00-design-inventory §People | updates the page | WORKS |
| C0663 | people | admin | a "People" | 00-design-inventory §People | updates the page | WORKS |
| C0664 | people | admin | a "Attendance" | 00-design-inventory §People | goes to /analytics/hr/attendance | WORKS |
| C0665 | people | admin | a "Assets" | 00-design-inventory §People | goes to /analytics/hr/assets | WORKS |
| C0666 | people | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §People | opens a dialog | WORKS |
| C0667 | people | admin | button[button] "Department" | 00-design-inventory §People | updates the page | WORKS |
| C0668 | people | admin | button[button] "Employment type" | 00-design-inventory §People | updates the page | WORKS |
| C0669 | people | admin | input "Search employee by name" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C0670 | people | admin | button[button] "Reset" | 00-design-inventory §People | updates the page | WORKS |
| C0671 | people | admin | button[button] "Last working days 2" | 00-design-inventory §People | updates the page | WORKS |
| C0672 | people | admin | button[button] "Probation ending —" | 00-design-inventory §People | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C0673 | people | admin | button[button] "Internships / contracts ending —" | 00-design-inventory §People | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C0674 | people | admin | button[button] "Joining 3" | 00-design-inventory §People | updates the page | WORKS |
| C0675 | people | admin | button[button] "Birthdays 6" | 00-design-inventory §People | updates the page | WORKS |
| C0676 | people | admin | button[button] "Work anniversaries 3" | 00-design-inventory §People | updates the page | WORKS |
| C0677 | people | admin | button[button] "Show all 14 events" | 00-design-inventory §People | updates the page | WORKS |
| C0678 | people | admin | button[button] "Joined, left or leaving 18" | 00-design-inventory §People | already the selected option; clicking it again keeps the view | WORKS |
| C0679 | people | admin | button[button] "Everyone 42" | 00-design-inventory §People | updates the page | WORKS |
| C0680 | people | admin | button[button] "Download the list as CSV" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C0681 | att-analytics | admin | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 1112 ms → /analytics/hr/attendance#analytics | WORKS |
| C0682 | att-analytics | admin | (page) console errors | none | none | WORKS |
| C0683 | att-analytics | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0684 | att-analytics | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0685 | att-analytics | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0686 | att-analytics | admin | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C0687 | att-analytics | admin | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0688 | att-analytics | admin | button[button] "Department filter" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0689 | att-analytics | admin | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0690 | att-analytics | admin | button "Notifications and achievements" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0691 | att-analytics | admin | a "People" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/people | WORKS |
| C0692 | att-analytics | admin | a "Attendance" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance | WORKS |
| C0693 | att-analytics | admin | a "Assets" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/assets | WORKS |
| C0694 | att-analytics | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0695 | att-analytics | admin | button[button] "Department" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0696 | att-analytics | admin | button[button] "Employment type" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0697 | att-analytics | admin | input "Search employee by name" | 00-design-inventory §Attendance view 1 | loads data (1 calls) | WORKS |
| C0698 | att-analytics | admin | button[button] "Reset" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0699 | att-analytics | admin | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 1 | already the selected option; clicking it again keeps the view | WORKS |
| C0700 | att-analytics | admin | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#daily | WORKS |
| C0701 | att-analytics | admin | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 1 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0702 | att-analytics | admin | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#monthly | WORKS |
| C0703 | att-daily | admin | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 1067 ms → /analytics/hr/attendance#daily | WORKS |
| C0704 | att-daily | admin | (page) console errors | none | none | WORKS |
| C0705 | att-daily | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0706 | att-daily | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0707 | att-daily | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0708 | att-daily | admin | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C0709 | att-daily | admin | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0710 | att-daily | admin | button[button] "Department filter" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0711 | att-daily | admin | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0712 | att-daily | admin | button "Notifications and achievements" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0713 | att-daily | admin | a "People" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/people | WORKS |
| C0714 | att-daily | admin | a "Attendance" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance | WORKS |
| C0715 | att-daily | admin | a "Assets" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/assets | WORKS |
| C0716 | att-daily | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0717 | att-daily | admin | button[button] "Department" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0718 | att-daily | admin | button[button] "Employment type" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0719 | att-daily | admin | input "Search employee by name" | 00-design-inventory §Attendance view 2 | loads data (2 calls) | WORKS |
| C0720 | att-daily | admin | button[button] "Reset" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0721 | att-daily | admin | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#analytics | WORKS |
| C0722 | att-daily | admin | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 2 | already the selected option; clicking it again keeps the view | WORKS |
| C0723 | att-daily | admin | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0724 | att-daily | admin | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#monthly | WORKS |
| C0725 | att-daily | admin | a "Imports" | 00-design-inventory §Attendance view 2 | goes to /attendance/import | WORKS |
| C0726 | att-daily | admin | button[button] "Download Excel" | 00-design-inventory §Attendance view 2 | disabled: "This day has not been processed yet, so there is nothing to download" | DISABLED-WITH-REASON |
| C0727 | att-daily | admin | button[button] "Previous" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0728 | att-daily | admin | button[button] "Next" | 00-design-inventory §Attendance view 2 | disabled: "This is today: there are no later days yet" | DISABLED-WITH-REASON |
| C0729 | att-daily | admin | button[button] "No record yet 39" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0730 | att-daily | admin | button[button] "Corrections waiting 8" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#requests | WORKS |
| C0731 | att-requests | admin | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 1039 ms → /analytics/hr/attendance#requests | WORKS |
| C0732 | att-requests | admin | (page) console errors | none | none | WORKS |
| C0733 | att-requests | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0734 | att-requests | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0735 | att-requests | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0736 | att-requests | admin | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C0737 | att-requests | admin | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0738 | att-requests | admin | button[button] "Department filter" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0739 | att-requests | admin | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0740 | att-requests | admin | button "Notifications and achievements" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0741 | att-requests | admin | a "People" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/people | WORKS |
| C0742 | att-requests | admin | a "Attendance" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance | WORKS |
| C0743 | att-requests | admin | a "Assets" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/assets | WORKS |
| C0744 | att-requests | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0745 | att-requests | admin | button[button] "Department" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0746 | att-requests | admin | button[button] "Employment type" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0747 | att-requests | admin | input "Search employee by name" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C0748 | att-requests | admin | button[button] "Reset" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0749 | att-requests | admin | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#analytics | WORKS |
| C0750 | att-requests | admin | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#daily | WORKS |
| C0751 | att-requests | admin | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0752 | att-requests | admin | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#monthly | WORKS |
| C0753 | att-requests | admin | button[button] "Raised" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0754 | att-requests | admin | input[date] "Request for" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0755 | att-requests | admin | button[button] "Sort" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0756 | att-requests | admin | button[button] "My team" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C0757 | att-requests | admin | button[button] "All" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0758 | att-requests | admin | button[button] "Pending" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C0759 | att-requests | admin | button[button] "Approved" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0760 | att-requests | admin | button[button] "Rejected" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0761 | att-requests | admin | button[button] "All types" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C0762 | att-requests | admin | button[button] "Corrections" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C0763 | att-requests | admin | button[button] "Leave" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C0764 | att-requests | admin | button[button] "Other approvals" | 00-design-inventory §Attendance view 3 | loads data (3 calls) | WORKS |
| C0765 | att-requests | admin | button[button] "Approve" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0766 | att-requests | admin | button[button] "Reject" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0767 | att-requests | admin | button[button] "Transfer to…" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0768 | att-monthly | admin | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 1082 ms → /analytics/hr/attendance#monthly | WORKS |
| C0769 | att-monthly | admin | (page) console errors | none | none | WORKS |
| C0770 | att-monthly | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0771 | att-monthly | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0772 | att-monthly | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0773 | att-monthly | admin | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C0774 | att-monthly | admin | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0775 | att-monthly | admin | button[button] "Department filter" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0776 | att-monthly | admin | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0777 | att-monthly | admin | button "Notifications and achievements" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0778 | att-monthly | admin | a "People" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/people | WORKS |
| C0779 | att-monthly | admin | a "Attendance" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance | WORKS |
| C0780 | att-monthly | admin | a "Assets" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/assets | WORKS |
| C0781 | att-monthly | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0782 | att-monthly | admin | button[button] "Department" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0783 | att-monthly | admin | button[button] "Employment type" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0784 | att-monthly | admin | input "Search employee by name" | 00-design-inventory §Attendance view 4 | loads data (2 calls) | WORKS |
| C0785 | att-monthly | admin | button[button] "Reset" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0786 | att-monthly | admin | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#analytics | WORKS |
| C0787 | att-monthly | admin | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#daily | WORKS |
| C0788 | att-monthly | admin | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 4 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0789 | att-monthly | admin | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C0790 | att-monthly | admin | button[button] "Summary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C0791 | att-monthly | admin | button[button] "Day by day" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0792 | att-monthly | admin | button[button] "Download for people shown" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C0793 | att-monthly | admin | button[button] "CSV package (.zip)" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C0794 | att-monthly | admin | button[button] "Previous" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C0795 | att-monthly | admin | button[button] "Next" | 00-design-inventory §Attendance view 4 | disabled: "This is this month: there are no later months yet" | DISABLED-WITH-REASON |
| C0796 | att-monthly | admin | button[button] "Open Aditya Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0797 | att-monthly | admin | button[button] "Open Alex Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0798 | att-monthly | admin | button[button] "Open Anika Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0799 | att-monthly | admin | button[button] "Open Arjun Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0800 | att-monthly | admin | button[button] "Open Bhavna Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0801 | att-monthly | admin | button[button] "Open Chetan Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0802 | att-monthly | admin | button[button] "Open Diya Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0803 | att-monthly | admin | button[button] "Open Ela Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0804 | att-monthly | admin | button[button] "Open Emery Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0805 | att-monthly | admin | button[button] "Open Farhan Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0806 | att-monthly | admin | button[button] "Open Gauri Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0807 | att-monthly | admin | button[button] "Open Hari Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0808 | att-monthly | admin | button[button] "Open Harper Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0809 | att-monthly | admin | button[button] "Open Indra Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0810 | att-monthly | admin | button[button] "Open Ishaan Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0811 | att-monthly | admin | button[button] "Open Jaya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0812 | att-monthly | admin | button[button] "Open Kavya Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0813 | att-monthly | admin | button[button] "Open Kiran Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0814 | att-monthly | admin | button[button] "Open Leela Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0815 | att-monthly | admin | button[button] "Open Manav Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0816 | att-monthly | admin | button[button] "Open Meera Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0817 | att-monthly | admin | button[button] "Open Morgan Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0818 | att-monthly | admin | button[button] "Open Neel Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0819 | att-monthly | admin | button[button] "Open Nikhil Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0820 | att-monthly | admin | button[button] "Open Nisha Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0821 | att-monthly | admin | button[button] "Open Pooja Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0822 | att-monthly | admin | button[button] "Open Pranav Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0823 | att-monthly | admin | button[button] "Open Ritu Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0824 | att-monthly | admin | button[button] "Open Riya Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0825 | att-monthly | admin | button[button] "Open Rohan Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0826 | att-monthly | admin | button[button] "Open Sahil Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0827 | att-monthly | admin | button[button] "Open Sam Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0828 | att-monthly | admin | button[button] "Open Sneha Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0829 | att-monthly | admin | button[button] "Open Tanvi Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0830 | att-monthly | admin | button[button] "Open Tara Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0831 | att-monthly | admin | button[button] "Open Taylor Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0832 | att-monthly | admin | button[button] "Open Uday Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0833 | att-monthly | admin | button[button] "Open Varun Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0834 | att-monthly | admin | button[button] "Open Vikram Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0835 | att-monthly | admin | button[button] "Open Yash Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0836 | att-monthly | admin | button[button] "Open Zoya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0837 | assets-analytics | admin | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 1098 ms → /analytics/hr/assets#analytics | WORKS |
| C0838 | assets-analytics | admin | (page) console errors | none | none | WORKS |
| C0839 | assets-analytics | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0840 | assets-analytics | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0841 | assets-analytics | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0842 | assets-analytics | admin | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C0843 | assets-analytics | admin | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0844 | assets-analytics | admin | button[button] "Department filter" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0845 | assets-analytics | admin | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0846 | assets-analytics | admin | button "Notifications and achievements" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0847 | assets-analytics | admin | a "People" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/people | WORKS |
| C0848 | assets-analytics | admin | a "Attendance" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C0849 | assets-analytics | admin | a "Assets" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets | WORKS |
| C0850 | assets-analytics | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0851 | assets-analytics | admin | button[button] "Department" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0852 | assets-analytics | admin | button[button] "Category" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0853 | assets-analytics | admin | button[button] "Asset type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0854 | assets-analytics | admin | input "Search by person, asset tag or model" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets?search=a#analytics | WORKS |
| C0855 | assets-analytics | admin | button[button] "Company" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0856 | assets-analytics | admin | button[button] "Model" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0857 | assets-analytics | admin | button[button] "Status" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0858 | assets-analytics | admin | button[button] "Owned or rented" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0859 | assets-analytics | admin | button[button] "Year added" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0860 | assets-analytics | admin | button[button] "Warranty" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0861 | assets-analytics | admin | button[button] "Age" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0862 | assets-analytics | admin | button[button] "Reset" | 00-design-inventory §Assets; owner list 8 Dec | disabled: "Nothing to reset: no filter is set" | DISABLED-WITH-REASON |
| C0863 | assets-analytics | admin | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0864 | assets-analytics | admin | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C0865 | assets-analytics | admin | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0866 | assets-analytics | admin | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#requests | WORKS |
| C0867 | assets-analytics | admin | button[button] "Add asset New item or type" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0868 | assets-analytics | admin | button[button] "Joiner forms" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0869 | assets-analytics | admin | button[button] "Return form" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0870 | assets-analytics | admin | button[button] "Total" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C0871 | assets-analytics | admin | button[button] "Per person" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0872 | assets-analytics | admin | select "Type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0873 | assets-analytics | admin | button[button] "View in register" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0874 | assets-analytics | admin | button[button] "RAM" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C0875 | assets-analytics | admin | button[button] "Storage" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0876 | assets-analytics | admin | button[button] "Processor" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0877 | assets-analytics | admin | button[button] "Open the register" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0878 | assets-register | admin | (page) load | 00-design-inventory §Assets register; < 3 s | 1061 ms → /analytics/hr/assets#register | WORKS |
| C0879 | assets-register | admin | (page) console errors | none | none | WORKS |
| C0880 | assets-register | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0881 | assets-register | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0882 | assets-register | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0883 | assets-register | admin | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C0884 | assets-register | admin | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0885 | assets-register | admin | button[button] "Department filter" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0886 | assets-register | admin | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0887 | assets-register | admin | button "Notifications and achievements" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0888 | assets-register | admin | a "People" | 00-design-inventory §Assets register | goes to /analytics/hr/people | WORKS |
| C0889 | assets-register | admin | a "Attendance" | 00-design-inventory §Assets register | goes to /analytics/hr/attendance | WORKS |
| C0890 | assets-register | admin | a "Assets" | 00-design-inventory §Assets register | goes to /analytics/hr/assets | WORKS |
| C0891 | assets-register | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0892 | assets-register | admin | button[button] "Department" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0893 | assets-register | admin | button[button] "Category" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0894 | assets-register | admin | button[button] "Asset type" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0895 | assets-register | admin | input "Search by person, asset tag or model" | 00-design-inventory §Assets register | goes to /analytics/hr/assets?search=a#register | WORKS |
| C0896 | assets-register | admin | button[button] "Company" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0897 | assets-register | admin | button[button] "Model" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0898 | assets-register | admin | button[button] "Status" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0899 | assets-register | admin | button[button] "Owned or rented" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0900 | assets-register | admin | button[button] "Year added" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0901 | assets-register | admin | button[button] "Warranty" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0902 | assets-register | admin | button[button] "Age" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0903 | assets-register | admin | button[button] "Reset" | 00-design-inventory §Assets register | disabled: "Nothing to reset: no filter is set" | DISABLED-WITH-REASON |
| C0904 | assets-register | admin | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets register | goes to /analytics/hr/assets?rent=missing#register | WORKS |
| C0905 | assets-register | admin | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets register | goes to /analytics/hr/assets#analytics | WORKS |
| C0906 | assets-register | admin | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets register | already the selected option; clicking it again keeps the view | WORKS |
| C0907 | assets-register | admin | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets register | goes to /analytics/hr/assets#requests | WORKS |
| C0908 | assets-register | admin | button[button] "Add asset New item or type" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0909 | assets-register | admin | button[button] "By person" | 00-design-inventory §Assets register | already the selected option; clicking it again keeps the view | WORKS |
| C0910 | assets-register | admin | button[button] "By asset" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C0911 | assets-register | admin | button[button] "CSV" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C0912 | assets-register | admin | button[button] "Story HS-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0913 | assets-register | admin | button[button] "Story KB-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0914 | assets-register | admin | button[button] "Story L-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0915 | assets-register | admin | button[button] "Story PH-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0916 | assets-register | admin | button[button] "Story MON-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0917 | assets-register | admin | button[button] "Story CH-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0918 | assets-register | admin | button[button] "Story SIM-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0919 | assets-register | admin | button[button] "Form form for Emery Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0920 | assets-register | admin | button[button] "Story DK-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0921 | assets-register | admin | button[button] "Story L-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0922 | assets-register | admin | button[button] "Story PH-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0923 | assets-register | admin | button[button] "Story MON-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0924 | assets-register | admin | button[button] "Story CH-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0925 | assets-register | admin | button[button] "Story SIM-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0926 | assets-register | admin | button[button] "Form form for Morgan Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0927 | assets-register | admin | button[button] "Story KB-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0928 | assets-register | admin | button[button] "Story L-23" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0929 | assets-register | admin | button[button] "Story PH-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0930 | assets-register | admin | button[button] "Story MS-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0931 | assets-register | admin | button[button] "Story SIM-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0932 | assets-register | admin | button[button] "Form form for Hari Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0933 | assets-register | admin | button[button] "Story KB-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0934 | assets-register | admin | button[button] "Story L-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0935 | assets-register | admin | button[button] "Story MON-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0936 | assets-register | admin | button[button] "Story MS-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0937 | assets-register | admin | button[button] "Story CH-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0938 | assets-register | admin | button[button] "Form form for Taylor Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0939 | assets-register | admin | button[button] "Story DK-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0940 | assets-register | admin | button[button] "Story L-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0941 | assets-register | admin | button[button] "Story PH-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0942 | assets-register | admin | button[button] "Story SIM-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0943 | assets-register | admin | button[button] "Form form for Alex Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0944 | assets-register | admin | button[button] "Story HS-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0945 | assets-register | admin | button[button] "Story L-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0946 | assets-register | admin | button[button] "Story MON-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0947 | assets-register | admin | button[button] "Story CH-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0948 | assets-register | admin | button[button] "Form form for Harper Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0949 | assets-register | admin | button[button] "Story KB-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0950 | assets-register | admin | button[button] "Story L-21" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0951 | assets-register | admin | button[button] "Story PH-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0952 | assets-register | admin | button[button] "Story SIM-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0953 | assets-register | admin | button[button] "Form form for Sneha Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0954 | assets-register | admin | button[button] "Story L-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0955 | assets-register | admin | button[button] "Story MON-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0956 | assets-register | admin | button[button] "Story MS-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0957 | assets-register | admin | button[button] "Form form for Indra Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0958 | assets-register | admin | button[button] "Story L-31" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0959 | assets-register | admin | button[button] "Story PH-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0960 | assets-register | admin | button[button] "Story SIM-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0961 | assets-register | admin | button[button] "Return form for Kabir Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0962 | assets-register | admin | button[button] "Story L-32" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0963 | assets-register | admin | button[button] "Story PH-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0964 | assets-register | admin | button[button] "Story MON-14" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0965 | assets-register | admin | button[button] "Form form for Kavya Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0966 | assets-register | admin | button[button] "Story KB-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0967 | assets-register | admin | button[button] "Story L-13" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0968 | assets-register | admin | button[button] "Story MON-12" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0969 | assets-register | admin | button[button] "Form form for Kiran Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0970 | assets-register | admin | button[button] "Story KB-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0971 | assets-register | admin | button[button] "Story L-20" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0972 | assets-register | admin | button[button] "Story MON-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0973 | assets-register | admin | button[button] "Form form for Leela Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0974 | assets-register | admin | button[button] "Story HS-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0975 | assets-register | admin | button[button] "Story L-26" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0976 | assets-register | admin | button[button] "Story MS-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0977 | assets-register | admin | button[button] "Form form for Pranav Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0978 | assets-register | admin | button[button] "Story L-15" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0979 | assets-register | admin | button[button] "Story L-35" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0980 | assets-register | admin | button[button] "Story MON-15" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0981 | assets-register | admin | button[button] "Form form for Rohan Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0982 | assets-register | admin | button[button] "Story HS-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0983 | assets-register | admin | button[button] "Story L-28" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0984 | assets-register | admin | button[button] "Story MS-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0985 | assets-register | admin | button[button] "Form form for Tanvi Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0986 | assets-register | admin | button[button] "Story L-33" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0987 | assets-register | admin | button[button] "Story L-34" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0988 | assets-register | admin | button[button] "Story MON-16" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0989 | assets-register | admin | button[button] "Form form for Zoya Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0990 | assets-register | admin | button[button] "Story DK-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0991 | assets-register | admin | button[button] "Story L-30" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0992 | assets-register | admin | button[button] "Form form for Anika Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0993 | assets-register | admin | button[button] "Story PH-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0994 | assets-register | admin | button[button] "Story SIM-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0995 | assets-register | admin | button[button] "Form form for Arjun Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0996 | assets-register | admin | button[button] "Story L-22" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0997 | assets-register | admin | button[button] "Story MS-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0998 | assets-register | admin | button[button] "Form form for Gauri Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0999 | assets-register | admin | button[button] "Story L-24" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1000 | assets-register | admin | button[button] "Story MS-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1001 | assets-register | admin | button[button] "Form form for Jaya Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1002 | assets-register | admin | button[button] "Story PH-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1003 | assets-register | admin | button[button] "Story SIM-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1004 | assets-register | admin | button[button] "Return form for Lakshmi Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1005 | assets-register | admin | button[button] "Story L-25" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1006 | assets-register | admin | button[button] "Story MS-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1007 | assets-register | admin | button[button] "Form form for Manav Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1008 | assets-register | admin | button[button] "Story L-14" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1009 | assets-register | admin | button[button] "Story MON-13" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1010 | assets-register | admin | button[button] "Form form for Neel Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1011 | assets-register | admin | button[button] "Story KB-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1012 | assets-register | admin | button[button] "Story L-19" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1013 | assets-register | admin | button[button] "Form form for Nikhil Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1014 | assets-register | admin | button[button] "Story MS-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1015 | assets-register | admin | button[button] "Story MS-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1016 | assets-register | admin | button[button] "Form form for Nisha Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1017 | assets-register | admin | button[button] "Story L-16" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1018 | assets-register | admin | button[button] "Story MON-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1019 | assets-register | admin | button[button] "Form form for Pooja Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1020 | assets-register | admin | button[button] "Story HS-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1021 | assets-register | admin | button[button] "Story L-27" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1022 | assets-register | admin | button[button] "Form form for Ritu Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1023 | assets-register | admin | button[button] "Story L-12" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1024 | assets-register | admin | button[button] "Story MON-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1025 | assets-register | admin | button[button] "Form form for Riya Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1026 | assets-register | admin | button[button] "Story DK-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1027 | assets-register | admin | button[button] "Story L-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1028 | assets-register | admin | button[button] "Form form for Sam Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1029 | assets-register | admin | button[button] "Story L-17" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1030 | assets-register | admin | button[button] "Story MON-20" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1031 | assets-register | admin | button[button] "Form form for Tara Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1032 | assets-register | admin | button[button] "Story HS-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1033 | assets-register | admin | button[button] "Story L-29" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1034 | assets-register | admin | button[button] "Form form for Uday Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1035 | assets-register | admin | button[button] "Story KB-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1036 | assets-register | admin | button[button] "Form form for Aditya Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1037 | assets-register | admin | button[button] "Story KB-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1038 | assets-register | admin | button[button] "Form form for Diya Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1039 | assets-register | admin | button[button] "Story KB-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1040 | assets-register | admin | button[button] "Form form for Farhan Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1041 | assets-register | admin | button[button] "Story MON-17" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1042 | assets-register | admin | button[button] "Form form for Ishaan Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1043 | assets-register | admin | button[button] "Story L-18" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1044 | assets-register | admin | button[button] "Form form for Meera Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1045 | assets-requests | admin | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 1105 ms → /analytics/hr/assets#requests | WORKS |
| C1046 | assets-requests | admin | (page) console errors | none | none | WORKS |
| C1047 | assets-requests | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1048 | assets-requests | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1049 | assets-requests | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1050 | assets-requests | admin | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C1051 | assets-requests | admin | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1052 | assets-requests | admin | button[button] "Department filter" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1053 | assets-requests | admin | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1054 | assets-requests | admin | button "Notifications and achievements" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1055 | assets-requests | admin | a "People" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/people | WORKS |
| C1056 | assets-requests | admin | a "Attendance" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C1057 | assets-requests | admin | a "Assets" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets | WORKS |
| C1058 | assets-requests | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1059 | assets-requests | admin | button[button] "Department" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1060 | assets-requests | admin | button[button] "Category" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1061 | assets-requests | admin | button[button] "Asset type" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1062 | assets-requests | admin | input "Search by person, asset tag or model" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets?search=a#requests | WORKS |
| C1063 | assets-requests | admin | button[button] "Company" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1064 | assets-requests | admin | button[button] "Model" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1065 | assets-requests | admin | button[button] "Status" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1066 | assets-requests | admin | button[button] "Owned or rented" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1067 | assets-requests | admin | button[button] "Year added" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1068 | assets-requests | admin | button[button] "Warranty" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1069 | assets-requests | admin | button[button] "Age" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1070 | assets-requests | admin | button[button] "Reset" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Nothing to reset: no filter is set" | DISABLED-WITH-REASON |
| C1071 | assets-requests | admin | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1072 | assets-requests | admin | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#analytics | WORKS |
| C1073 | assets-requests | admin | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1074 | assets-requests | admin | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets requests; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C1075 | assets-requests | admin | button[button] "Add asset New item or type" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1076 | assets-requests | admin | a "Open employee page" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /my-assets | WORKS |
| C1077 | assets-requests | admin | button[button] "Approve TKT-032" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1078 | assets-requests | admin | button[button] "Reject TKT-032" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1079 | assets-requests | admin | button[button] "Form (Approve the request first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Approve the request first" | DISABLED-WITH-REASON |
| C1080 | assets-requests | admin | button[button] "Approve TKT-036" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1081 | assets-requests | admin | button[button] "Reject TKT-036" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1082 | assets-requests | admin | button[button] "Approve TKT-026" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1083 | assets-requests | admin | button[button] "Reject TKT-026" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1084 | assets-requests | admin | button[button] "Approve TKT-004" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1085 | assets-requests | admin | button[button] "Reject TKT-004" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1086 | assets-requests | admin | button[button] "Approve TKT-016" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1087 | assets-requests | admin | button[button] "Reject TKT-016" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1088 | assets-requests | admin | button[button] "Approve TKT-021" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1089 | assets-requests | admin | button[button] "Reject TKT-021" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1090 | assets-requests | admin | button[button] "Mark ready TKT-022" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1091 | assets-requests | admin | button[button] "Form (No asset form for Give to a colleague: Handed over moves the item)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Give to a colleague: Handed over moves the item" | DISABLED-WITH-REASON |
| C1092 | assets-requests | admin | button[button] "Handed over TKT-012" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1093 | assets-requests | admin | button[button] "Send a form for TKT-012" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1094 | assets-requests | admin | button[button] "Handed over TKT-023" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1095 | assets-requests | admin | button[button] "Mark ready TKT-007" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1096 | assets-requests | admin | a "Form AF-20261202-3955DA for TKT-007" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ce8ff468f40e859be3f87ca94 | WORKS |
| C1097 | assets-requests | admin | button[button] "Mark ready TKT-013" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1098 | assets-requests | admin | button[button] "Send a form for TKT-013" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1099 | assets-requests | admin | button[button] "Mark ready TKT-008" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1100 | assets-requests | admin | a "Form AF-20261130-90A29E for TKT-008" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cdfdc4a1299c58661c788f00a | WORKS |
| C1101 | assets-requests | admin | button[button] "Mark ready TKT-009" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1102 | assets-requests | admin | a "Form AF-20261129-DCCB67 for TKT-009" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3f810758a90608967e40a5fe | WORKS |
| C1103 | assets-requests | admin | button[button] "Mark ready TKT-010" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1104 | assets-requests | admin | a "Form AF-20261127-AC6271 for TKT-010" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3255600d39f1623b9068bd3a | WORKS |
| C1105 | assets-requests | admin | button[button] "Mark ready TKT-018" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1106 | assets-requests | admin | a "Form AF-20261127-AEE2A6 for TKT-018" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3110a6cfffbf7be8aaa1777d | WORKS |
| C1107 | assets-requests | admin | button[button] "Approve TKT-020 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1108 | assets-requests | admin | button[button] "Reject TKT-020 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1109 | assets-requests | admin | button[button] "Form (Waiting for Morgan Demo (manager) first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Morgan Demo (manager) first" | DISABLED-WITH-REASON |
| C1110 | assets-requests | admin | button[button] "Approve TKT-002 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1111 | assets-requests | admin | button[button] "Reject TKT-002 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1112 | assets-requests | admin | button[button] "Approve TKT-015 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1113 | assets-requests | admin | button[button] "Reject TKT-015 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1114 | assets-requests | admin | button[button] "Approve TKT-001 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1115 | assets-requests | admin | button[button] "Reject TKT-001 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1116 | assets-requests | admin | button[button] "Approve TKT-003 on behalf of Vikram Sample" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1117 | assets-requests | admin | button[button] "Reject TKT-003 on behalf of Vikram Sample" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1118 | assets-requests | admin | button[button] "Form (Waiting for Vikram Sample (manager) first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Vikram Sample (manager) first" | DISABLED-WITH-REASON |
| C1119 | assets-requests | admin | a "Form AF-20261203-E2D766 for TKT-027" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c7457a6f09ab3b05659bf89d6 | WORKS |
| C1120 | assets-requests | admin | a "Form AF-20261129-E02BA6 for TKT-028" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c5fe1af660208d890f5008426 | WORKS |
| C1121 | assets-requests | admin | button[button] "Form (Not approved: no form)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Not approved: no form" | DISABLED-WITH-REASON |
| C1122 | assets-requests | admin | button[button] "Form (Cancelled: no form)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Cancelled: no form" | DISABLED-WITH-REASON |
| C1123 | assets-requests | admin | button[button] "Form (No asset form for Lost or stolen)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Lost or stolen" | DISABLED-WITH-REASON |
| C1124 | assets-requests | admin | a "Form AF-20261106-7B61BF for TKT-011" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cefd17b3ff5b264aef4fab4ca | WORKS |
| C1125 | assets-requests | admin | a "Form AF-20261101-BDB604 for TKT-019" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c87595673cb9316cdcdfd3e75 | WORKS |
| C1126 | assets-requests | admin | a "Form AF-20261027-629802 for TKT-029" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ca85d5d9040ed5f85e49995f6 | WORKS |
| C1127 | assets-requests | admin | button[button] "Form (No asset form for Repair or damage)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Repair or damage" | DISABLED-WITH-REASON |
| C1128 | assets-requests | admin | button[button] "+ New asset forms" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1129 | assets-requests | admin | a "AF-20261203-E2D766" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c7457a6f09ab3b05659bf89d6 | WORKS |
| C1130 | assets-requests | admin | a "AF-20261202-3955DA" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ce8ff468f40e859be3f87ca94 | WORKS |
| C1131 | assets-requests | admin | a "AF-20261130-90A29E" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cdfdc4a1299c58661c788f00a | WORKS |
| C1132 | assets-requests | admin | a "AF-20261129-DCCB67" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3f810758a90608967e40a5fe | WORKS |
| C1133 | assets-requests | admin | a "AF-20261129-E02BA6" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c5fe1af660208d890f5008426 | WORKS |
| C1134 | assets-requests | admin | a "AF-20261127-AEE2A6" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3110a6cfffbf7be8aaa1777d | WORKS |
| C1135 | assets-requests | admin | a "AF-20261127-AC6271" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3255600d39f1623b9068bd3a | WORKS |
| C1136 | assets-requests | admin | a "AF-20261125-F325B3" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c6e92431c15211e5d99234811 | WORKS |
| C1137 | my-assets | admin | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 914 ms → /my-assets | WORKS |
| C1138 | my-assets | admin | (page) console errors | none | none | WORKS |
| C1139 | my-assets | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1140 | my-assets | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1141 | my-assets | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1142 | my-assets | admin | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C1143 | my-assets | admin | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C1144 | my-assets | admin | button[button] "Department filter" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1145 | my-assets | admin | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C1146 | my-assets | admin | button "Notifications and achievements" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1147 | my-assets | admin | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1148 | my-assets | admin | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1149 | my-assets | admin | button[button] "My requests" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1150 | my-assets | admin | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1151 | my-assets | admin | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1152 | my-assets | admin | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1153 | my-assets | admin | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1154 | my-assets | admin | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1155 | my-assets | admin | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1156 | my-assets | admin | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C1157 | my-assets-waiting | admin | (page) load | Block 7 item 8 (manager step); < 3 s | 904 ms → /my-assets?tab=waiting | WORKS |
| C1158 | my-assets-waiting | admin | (page) console errors | none | none | WORKS |
| C1159 | my-assets-waiting | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1160 | my-assets-waiting | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1161 | my-assets-waiting | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1162 | my-assets-waiting | admin | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C1163 | my-assets-waiting | admin | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C1164 | my-assets-waiting | admin | button[button] "Department filter" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1165 | my-assets-waiting | admin | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C1166 | my-assets-waiting | admin | button "Notifications and achievements" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1167 | my-assets-waiting | admin | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1168 | my-assets-waiting | admin | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1169 | my-assets-waiting | admin | button[button] "My requests" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1170 | my-assets-waiting | admin | button[button] "Waiting for you 0" | Block 7 item 8 (manager step) | already the selected option; clicking it again keeps the view | WORKS |
| C1171 | asset-forms | admin | (page) load | owner list 8 Dec (#287 regression); < 3 s | 891 ms → /asset-forms | WORKS |
| C1172 | asset-forms | admin | (page) console errors | none | none | WORKS |
| C1173 | asset-forms | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1174 | asset-forms | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1175 | asset-forms | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1176 | asset-forms | admin | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C1177 | asset-forms | admin | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C1178 | asset-forms | admin | button[button] "Department filter" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C1179 | asset-forms | admin | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C1180 | asset-forms | admin | button "Notifications and achievements" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C1181 | asset-forms | admin | a "All asset forms (HR record)" | owner list 8 Dec (#287 regression) | goes to /analytics/hr/assets#requests | WORKS |
| C1182 | dashboard | admin | (page) load | sidebar: owner Phase 2; < 3 s | 1304 ms → /dashboard | WORKS |
| C1183 | dashboard | admin | (page) console errors | none | none | WORKS |
| C1184 | dashboard | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1185 | dashboard | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1186 | dashboard | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1187 | dashboard | admin | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1188 | dashboard | admin | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1189 | dashboard | admin | button[button] "Department filter" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1190 | dashboard | admin | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1191 | dashboard | admin | button "Notifications and achievements" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1192 | dashboard | admin | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1193 | dashboard | admin | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1194 | dashboard | admin | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1195 | dashboard | admin | button[button] "0 waiting for your approval" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1196 | dashboard | admin | button[button] "0 active company projects" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1197 | dashboard | admin | button[button] "12 waiting for your decision" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1198 | dashboard | admin | button[button] "Weekly achievement Rohan Stub has the highest recorded hours this week 18h 10m r" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1199 | dashboard | admin | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1200 | dashboard | admin | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1201 | dashboard | admin | button[button] "Create announcement" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1202 | dashboard | admin | button[button] "Edit latest announcement" | sidebar: owner Phase 2 | disabled: "Edit latest announcement" | DISABLED-WITH-REASON |
| C1203 | dashboard | admin | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1204 | dashboard | admin | button[button] "Filter attendance calendar by employee name" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1205 | dashboard | admin | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1206 | dashboard | admin | button[button] "Open leave analysis for Alex Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1207 | dashboard | admin | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1208 | dashboard | admin | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1209 | dashboard | admin | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1210 | dashboard | admin | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1211 | dashboard | admin | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1212 | dashboard | admin | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1213 | dashboard | admin | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1214 | dashboard | admin | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1215 | dashboard | admin | button[button] "2026-12-01: Late · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1216 | dashboard | admin | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1217 | dashboard | admin | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1218 | dashboard | admin | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1219 | dashboard | admin | button[button] "2026-12-05: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1220 | dashboard | admin | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1221 | dashboard | admin | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1222 | dashboard | admin | button[button] "2026-12-08: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1223 | dashboard | admin | button[button] "2026-12-09: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1224 | dashboard | admin | button[button] "2026-12-10: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1225 | dashboard | admin | button[button] "2026-12-11: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1226 | dashboard | admin | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1227 | dashboard | admin | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1228 | dashboard | admin | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1229 | dashboard | admin | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1230 | dashboard | admin | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1231 | dashboard | admin | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1232 | dashboard | admin | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1233 | dashboard | admin | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1234 | dashboard | admin | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1235 | dashboard | admin | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1236 | dashboard | admin | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1237 | dashboard | admin | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1238 | dashboard | admin | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1239 | dashboard | admin | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1240 | dashboard | admin | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1241 | dashboard | admin | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1242 | dashboard | admin | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1243 | dashboard | admin | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1244 | dashboard | admin | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1245 | dashboard | admin | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1246 | dashboard | admin | button[button] "Total late marks: 1. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1247 | dashboard | admin | button[button] "Total present days: 7. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1248 | dashboard | admin | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1249 | dashboard | admin | button[button] "Total absent days: 0. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1250 | dashboard | admin | button[button] "Show KPIs" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1251 | dashboard | admin | button[button] "What colours mean" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1252 | dashboard | admin | button[button] "AE Alex Example ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1253 | dashboard | admin | button[button] "Month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1254 | dashboard | admin | button[button] "TIME Any time ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1255 | dashboard | admin | button[button] "COLOURS All ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1256 | dashboard | admin | button[button] "All days" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1257 | dashboard | admin | button[button] "1–15" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1258 | dashboard | admin | button[button] "16–31" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1259 | dashboard | admin | button[button] "1 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1260 | dashboard | admin | button[button] "2 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1261 | dashboard | admin | button[button] "3 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1262 | dashboard | admin | button[button] "4 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1263 | dashboard | admin | button[button] "5 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1264 | dashboard | admin | button[button] "6 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1265 | dashboard | admin | button[button] "7 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1266 | dashboard | admin | button[button] "8 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1267 | dashboard | admin | button[button] "9 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1268 | dashboard | admin | button[button] "10 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1269 | dashboard | admin | button[button] "11 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1270 | dashboard | admin | button[button] "12 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1271 | dashboard | admin | button[button] "13 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1272 | dashboard | admin | button[button] "14 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1273 | dashboard | admin | button[button] "15 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1274 | dashboard | admin | button[button] "16 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1275 | dashboard | admin | button[button] "17 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1276 | dashboard | admin | button[button] "18 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1277 | dashboard | admin | button[button] "19 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1278 | dashboard | admin | button[button] "20 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1279 | dashboard | admin | button[button] "21 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1280 | dashboard | admin | button[button] "22 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1281 | dashboard | admin | button[button] "23 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1282 | dashboard | admin | button[button] "24 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1283 | dashboard | admin | button[button] "25 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1284 | dashboard | admin | button[button] "26 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1285 | dashboard | admin | button[button] "27 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1286 | dashboard | admin | button[button] "28 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1287 | dashboard | admin | button[button] "29 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1288 | dashboard | admin | button[button] "30 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1289 | dashboard | admin | button[button] "31 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1290 | dashboard | admin | button[button] "Tue 1 Dec 10:51 AM – 8:09 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1291 | dashboard | admin | button[button] "Wed 2 Dec 10:11 AM – 8:02 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1292 | dashboard | admin | button[button] "Thu 3 Dec 9:57 AM – 7:20 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1293 | dashboard | admin | button[button] "Fri 4 Dec 9:54 AM – 7:47 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1294 | dashboard | admin | button[button] "Sat 5 Dec 9:38 AM – 7:36 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1295 | dashboard | admin | button[button] "Sun 6 Dec weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1296 | dashboard | admin | button[button] "Mon 7 Dec 9:41 AM – 6:42 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1297 | dashboard | admin | button[button] "Tue 8 Dec 9:29 AM – 6:59 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1298 | dashboard | admin | button[button] "Wed 9 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1299 | dashboard | admin | button[button] "Thu 10 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1300 | dashboard | admin | button[button] "Fri 11 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1301 | dashboard | admin | button[button] "Sat 12 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1302 | dashboard | admin | button[button] "Sun 13 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1303 | dashboard | admin | button[button] "Mon 14 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1304 | dashboard | admin | button[button] "Tue 15 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1305 | people | hr | (page) load | 00-design-inventory §People; < 3 s | 882 ms → /analytics/hr/people | WORKS |
| C1306 | people | hr | (page) console errors | none | none | WORKS |
| C1307 | people | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1308 | people | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1309 | people | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1310 | people | hr | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C1311 | people | hr | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C1312 | people | hr | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C1313 | people | hr | button "Notifications and achievements" | 00-design-inventory §People | updates the page | WORKS |
| C1314 | people | hr | a "People" | 00-design-inventory §People | updates the page | WORKS |
| C1315 | people | hr | a "Attendance" | 00-design-inventory §People | goes to /analytics/hr/attendance | WORKS |
| C1316 | people | hr | a "Assets" | 00-design-inventory §People | goes to /analytics/hr/assets | WORKS |
| C1317 | people | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §People | opens a dialog | WORKS |
| C1318 | people | hr | button[button] "Department" | 00-design-inventory §People | updates the page | WORKS |
| C1319 | people | hr | button[button] "Employment type" | 00-design-inventory §People | updates the page | WORKS |
| C1320 | people | hr | input "Search employee by name" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C1321 | people | hr | button[button] "Reset" | 00-design-inventory §People | updates the page | WORKS |
| C1322 | people | hr | button[button] "Last working days 2" | 00-design-inventory §People | updates the page | WORKS |
| C1323 | people | hr | button[button] "Probation ending —" | 00-design-inventory §People | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C1324 | people | hr | button[button] "Internships / contracts ending —" | 00-design-inventory §People | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C1325 | people | hr | button[button] "Joining 3" | 00-design-inventory §People | updates the page | WORKS |
| C1326 | people | hr | button[button] "Birthdays 6" | 00-design-inventory §People | updates the page | WORKS |
| C1327 | people | hr | button[button] "Work anniversaries 3" | 00-design-inventory §People | updates the page | WORKS |
| C1328 | people | hr | button[button] "Show all 14 events" | 00-design-inventory §People | updates the page | WORKS |
| C1329 | people | hr | button[button] "Joined, left or leaving 18" | 00-design-inventory §People | already the selected option; clicking it again keeps the view | WORKS |
| C1330 | people | hr | button[button] "Everyone 42" | 00-design-inventory §People | updates the page | WORKS |
| C1331 | people | hr | button[button] "Download the list as CSV" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C1332 | att-analytics | hr | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 1101 ms → /analytics/hr/attendance#analytics | WORKS |
| C1333 | att-analytics | hr | (page) console errors | none | none | WORKS |
| C1334 | att-analytics | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1335 | att-analytics | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1336 | att-analytics | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1337 | att-analytics | hr | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C1338 | att-analytics | hr | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1339 | att-analytics | hr | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1340 | att-analytics | hr | button "Notifications and achievements" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1341 | att-analytics | hr | a "People" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/people | WORKS |
| C1342 | att-analytics | hr | a "Attendance" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance | WORKS |
| C1343 | att-analytics | hr | a "Assets" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/assets | WORKS |
| C1344 | att-analytics | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1345 | att-analytics | hr | button[button] "Department" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1346 | att-analytics | hr | button[button] "Employment type" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1347 | att-analytics | hr | input "Search employee by name" | 00-design-inventory §Attendance view 1 | loads data (1 calls) | WORKS |
| C1348 | att-analytics | hr | button[button] "Reset" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1349 | att-analytics | hr | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 1 | already the selected option; clicking it again keeps the view | WORKS |
| C1350 | att-analytics | hr | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#daily | WORKS |
| C1351 | att-analytics | hr | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 1 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1352 | att-analytics | hr | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#monthly | WORKS |
| C1353 | att-daily | hr | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 1074 ms → /analytics/hr/attendance#daily | WORKS |
| C1354 | att-daily | hr | (page) console errors | none | none | WORKS |
| C1355 | att-daily | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1356 | att-daily | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1357 | att-daily | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1358 | att-daily | hr | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C1359 | att-daily | hr | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1360 | att-daily | hr | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1361 | att-daily | hr | button "Notifications and achievements" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1362 | att-daily | hr | a "People" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/people | WORKS |
| C1363 | att-daily | hr | a "Attendance" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance | WORKS |
| C1364 | att-daily | hr | a "Assets" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/assets | WORKS |
| C1365 | att-daily | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1366 | att-daily | hr | button[button] "Department" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1367 | att-daily | hr | button[button] "Employment type" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1368 | att-daily | hr | input "Search employee by name" | 00-design-inventory §Attendance view 2 | loads data (2 calls) | WORKS |
| C1369 | att-daily | hr | button[button] "Reset" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1370 | att-daily | hr | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#analytics | WORKS |
| C1371 | att-daily | hr | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 2 | already the selected option; clicking it again keeps the view | WORKS |
| C1372 | att-daily | hr | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1373 | att-daily | hr | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#monthly | WORKS |
| C1374 | att-daily | hr | a "Imports" | 00-design-inventory §Attendance view 2 | goes to /attendance/import | WORKS |
| C1375 | att-daily | hr | button[button] "Download Excel" | 00-design-inventory §Attendance view 2 | disabled: "This day has not been processed yet, so there is nothing to download" | DISABLED-WITH-REASON |
| C1376 | att-daily | hr | button[button] "Previous" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1377 | att-daily | hr | button[button] "Next" | 00-design-inventory §Attendance view 2 | disabled: "This is today: there are no later days yet" | DISABLED-WITH-REASON |
| C1378 | att-daily | hr | button[button] "No record yet 39" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1379 | att-daily | hr | button[button] "Corrections waiting 8" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#requests | WORKS |
| C1380 | att-requests | hr | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 1048 ms → /analytics/hr/attendance#requests | WORKS |
| C1381 | att-requests | hr | (page) console errors | none | none | WORKS |
| C1382 | att-requests | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1383 | att-requests | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1384 | att-requests | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1385 | att-requests | hr | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C1386 | att-requests | hr | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1387 | att-requests | hr | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1388 | att-requests | hr | button "Notifications and achievements" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1389 | att-requests | hr | a "People" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/people | WORKS |
| C1390 | att-requests | hr | a "Attendance" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance | WORKS |
| C1391 | att-requests | hr | a "Assets" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/assets | WORKS |
| C1392 | att-requests | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1393 | att-requests | hr | button[button] "Department" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1394 | att-requests | hr | button[button] "Employment type" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1395 | att-requests | hr | input "Search employee by name" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C1396 | att-requests | hr | button[button] "Reset" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1397 | att-requests | hr | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#analytics | WORKS |
| C1398 | att-requests | hr | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#daily | WORKS |
| C1399 | att-requests | hr | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1400 | att-requests | hr | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#monthly | WORKS |
| C1401 | att-requests | hr | button[button] "Raised" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1402 | att-requests | hr | input[date] "Request for" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1403 | att-requests | hr | button[button] "Sort" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1404 | att-requests | hr | button[button] "My team" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C1405 | att-requests | hr | button[button] "All" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1406 | att-requests | hr | button[button] "Pending" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C1407 | att-requests | hr | button[button] "Approved" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1408 | att-requests | hr | button[button] "Rejected" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1409 | att-requests | hr | button[button] "All types" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C1410 | att-requests | hr | button[button] "Corrections" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C1411 | att-requests | hr | button[button] "Leave" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C1412 | att-requests | hr | button[button] "Other approvals" | 00-design-inventory §Attendance view 3 | loads data (3 calls) | WORKS |
| C1413 | att-requests | hr | button[button] "Approve" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1414 | att-requests | hr | button[button] "Reject" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1415 | att-requests | hr | button[button] "Transfer to…" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1416 | att-monthly | hr | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 1067 ms → /analytics/hr/attendance#monthly | WORKS |
| C1417 | att-monthly | hr | (page) console errors | none | none | WORKS |
| C1418 | att-monthly | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1419 | att-monthly | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1420 | att-monthly | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1421 | att-monthly | hr | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C1422 | att-monthly | hr | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1423 | att-monthly | hr | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1424 | att-monthly | hr | button "Notifications and achievements" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1425 | att-monthly | hr | a "People" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/people | WORKS |
| C1426 | att-monthly | hr | a "Attendance" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance | WORKS |
| C1427 | att-monthly | hr | a "Assets" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/assets | WORKS |
| C1428 | att-monthly | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1429 | att-monthly | hr | button[button] "Department" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1430 | att-monthly | hr | button[button] "Employment type" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1431 | att-monthly | hr | input "Search employee by name" | 00-design-inventory §Attendance view 4 | loads data (2 calls) | WORKS |
| C1432 | att-monthly | hr | button[button] "Reset" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1433 | att-monthly | hr | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#analytics | WORKS |
| C1434 | att-monthly | hr | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#daily | WORKS |
| C1435 | att-monthly | hr | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 4 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1436 | att-monthly | hr | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C1437 | att-monthly | hr | button[button] "Summary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C1438 | att-monthly | hr | button[button] "Day by day" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1439 | att-monthly | hr | button[button] "Download for people shown" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C1440 | att-monthly | hr | button[button] "CSV package (.zip)" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C1441 | att-monthly | hr | button[button] "Previous" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C1442 | att-monthly | hr | button[button] "Next" | 00-design-inventory §Attendance view 4 | disabled: "This is this month: there are no later months yet" | DISABLED-WITH-REASON |
| C1443 | att-monthly | hr | button[button] "Open Aditya Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1444 | att-monthly | hr | button[button] "Open Alex Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1445 | att-monthly | hr | button[button] "Open Anika Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1446 | att-monthly | hr | button[button] "Open Arjun Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1447 | att-monthly | hr | button[button] "Open Bhavna Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1448 | att-monthly | hr | button[button] "Open Chetan Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1449 | att-monthly | hr | button[button] "Open Diya Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1450 | att-monthly | hr | button[button] "Open Ela Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1451 | att-monthly | hr | button[button] "Open Emery Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1452 | att-monthly | hr | button[button] "Open Farhan Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1453 | att-monthly | hr | button[button] "Open Gauri Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1454 | att-monthly | hr | button[button] "Open Hari Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1455 | att-monthly | hr | button[button] "Open Harper Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1456 | att-monthly | hr | button[button] "Open Indra Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1457 | att-monthly | hr | button[button] "Open Ishaan Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1458 | att-monthly | hr | button[button] "Open Jaya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1459 | att-monthly | hr | button[button] "Open Kavya Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1460 | att-monthly | hr | button[button] "Open Kiran Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1461 | att-monthly | hr | button[button] "Open Leela Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1462 | att-monthly | hr | button[button] "Open Manav Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1463 | att-monthly | hr | button[button] "Open Meera Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1464 | att-monthly | hr | button[button] "Open Morgan Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1465 | att-monthly | hr | button[button] "Open Neel Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1466 | att-monthly | hr | button[button] "Open Nikhil Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1467 | att-monthly | hr | button[button] "Open Nisha Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1468 | att-monthly | hr | button[button] "Open Pooja Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1469 | att-monthly | hr | button[button] "Open Pranav Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1470 | att-monthly | hr | button[button] "Open Ritu Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1471 | att-monthly | hr | button[button] "Open Riya Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1472 | att-monthly | hr | button[button] "Open Rohan Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1473 | att-monthly | hr | button[button] "Open Sahil Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1474 | att-monthly | hr | button[button] "Open Sam Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1475 | att-monthly | hr | button[button] "Open Sneha Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1476 | att-monthly | hr | button[button] "Open Tanvi Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1477 | att-monthly | hr | button[button] "Open Tara Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1478 | att-monthly | hr | button[button] "Open Taylor Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1479 | att-monthly | hr | button[button] "Open Uday Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1480 | att-monthly | hr | button[button] "Open Varun Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1481 | att-monthly | hr | button[button] "Open Vikram Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1482 | att-monthly | hr | button[button] "Open Yash Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1483 | att-monthly | hr | button[button] "Open Zoya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1484 | assets-analytics | hr | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 1052 ms → /analytics/hr/assets#analytics | WORKS |
| C1485 | assets-analytics | hr | (page) console errors | none | none | WORKS |
| C1486 | assets-analytics | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1487 | assets-analytics | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1488 | assets-analytics | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1489 | assets-analytics | hr | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C1490 | assets-analytics | hr | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1491 | assets-analytics | hr | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1492 | assets-analytics | hr | button "Notifications and achievements" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1493 | assets-analytics | hr | a "People" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/people | WORKS |
| C1494 | assets-analytics | hr | a "Attendance" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C1495 | assets-analytics | hr | a "Assets" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets | WORKS |
| C1496 | assets-analytics | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1497 | assets-analytics | hr | button[button] "Department" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1498 | assets-analytics | hr | button[button] "Category" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1499 | assets-analytics | hr | button[button] "Asset type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1500 | assets-analytics | hr | input "Search by person, asset tag or model" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets?search=a#analytics | WORKS |
| C1501 | assets-analytics | hr | button[button] "Company" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1502 | assets-analytics | hr | button[button] "Model" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1503 | assets-analytics | hr | button[button] "Status" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1504 | assets-analytics | hr | button[button] "Owned or rented" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1505 | assets-analytics | hr | button[button] "Year added" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1506 | assets-analytics | hr | button[button] "Warranty" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1507 | assets-analytics | hr | button[button] "Age" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1508 | assets-analytics | hr | button[button] "Reset" | 00-design-inventory §Assets; owner list 8 Dec | disabled: "Nothing to reset: no filter is set" | DISABLED-WITH-REASON |
| C1509 | assets-analytics | hr | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1510 | assets-analytics | hr | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C1511 | assets-analytics | hr | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1512 | assets-analytics | hr | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#requests | WORKS |
| C1513 | assets-analytics | hr | button[button] "Add asset New item or type" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1514 | assets-analytics | hr | button[button] "Joiner forms" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1515 | assets-analytics | hr | button[button] "Return form" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1516 | assets-analytics | hr | button[button] "Total" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C1517 | assets-analytics | hr | button[button] "Per person" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1518 | assets-analytics | hr | select "Type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1519 | assets-analytics | hr | button[button] "View in register" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1520 | assets-analytics | hr | button[button] "RAM" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C1521 | assets-analytics | hr | button[button] "Storage" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1522 | assets-analytics | hr | button[button] "Processor" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1523 | assets-analytics | hr | button[button] "Open the register" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1524 | assets-register | hr | (page) load | 00-design-inventory §Assets register; < 3 s | 1004 ms → /analytics/hr/assets#register | WORKS |
| C1525 | assets-register | hr | (page) console errors | none | none | WORKS |
| C1526 | assets-register | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1527 | assets-register | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1528 | assets-register | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1529 | assets-register | hr | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C1530 | assets-register | hr | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1531 | assets-register | hr | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1532 | assets-register | hr | button "Notifications and achievements" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1533 | assets-register | hr | a "People" | 00-design-inventory §Assets register | goes to /analytics/hr/people | WORKS |
| C1534 | assets-register | hr | a "Attendance" | 00-design-inventory §Assets register | goes to /analytics/hr/attendance | WORKS |
| C1535 | assets-register | hr | a "Assets" | 00-design-inventory §Assets register | goes to /analytics/hr/assets | WORKS |
| C1536 | assets-register | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1537 | assets-register | hr | button[button] "Department" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1538 | assets-register | hr | button[button] "Category" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1539 | assets-register | hr | button[button] "Asset type" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1540 | assets-register | hr | input "Search by person, asset tag or model" | 00-design-inventory §Assets register | goes to /analytics/hr/assets?search=a#register | WORKS |
| C1541 | assets-register | hr | button[button] "Company" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1542 | assets-register | hr | button[button] "Model" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1543 | assets-register | hr | button[button] "Status" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1544 | assets-register | hr | button[button] "Owned or rented" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1545 | assets-register | hr | button[button] "Year added" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1546 | assets-register | hr | button[button] "Warranty" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1547 | assets-register | hr | button[button] "Age" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1548 | assets-register | hr | button[button] "Reset" | 00-design-inventory §Assets register | disabled: "Nothing to reset: no filter is set" | DISABLED-WITH-REASON |
| C1549 | assets-register | hr | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets register | goes to /analytics/hr/assets?rent=missing#register | WORKS |
| C1550 | assets-register | hr | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets register | goes to /analytics/hr/assets#analytics | WORKS |
| C1551 | assets-register | hr | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets register | already the selected option; clicking it again keeps the view | WORKS |
| C1552 | assets-register | hr | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets register | goes to /analytics/hr/assets#requests | WORKS |
| C1553 | assets-register | hr | button[button] "Add asset New item or type" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1554 | assets-register | hr | button[button] "By person" | 00-design-inventory §Assets register | already the selected option; clicking it again keeps the view | WORKS |
| C1555 | assets-register | hr | button[button] "By asset" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C1556 | assets-register | hr | button[button] "CSV" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C1557 | assets-register | hr | button[button] "Story HS-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1558 | assets-register | hr | button[button] "Story KB-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1559 | assets-register | hr | button[button] "Story L-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1560 | assets-register | hr | button[button] "Story PH-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1561 | assets-register | hr | button[button] "Story MON-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1562 | assets-register | hr | button[button] "Story CH-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1563 | assets-register | hr | button[button] "Story SIM-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1564 | assets-register | hr | button[button] "Form form for Emery Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1565 | assets-register | hr | button[button] "Story DK-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1566 | assets-register | hr | button[button] "Story L-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1567 | assets-register | hr | button[button] "Story PH-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1568 | assets-register | hr | button[button] "Story MON-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1569 | assets-register | hr | button[button] "Story CH-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1570 | assets-register | hr | button[button] "Story SIM-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1571 | assets-register | hr | button[button] "Form form for Morgan Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1572 | assets-register | hr | button[button] "Story KB-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1573 | assets-register | hr | button[button] "Story L-23" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1574 | assets-register | hr | button[button] "Story PH-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1575 | assets-register | hr | button[button] "Story MS-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1576 | assets-register | hr | button[button] "Story SIM-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1577 | assets-register | hr | button[button] "Form form for Hari Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1578 | assets-register | hr | button[button] "Story KB-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1579 | assets-register | hr | button[button] "Story L-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1580 | assets-register | hr | button[button] "Story MON-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1581 | assets-register | hr | button[button] "Story MS-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1582 | assets-register | hr | button[button] "Story CH-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1583 | assets-register | hr | button[button] "Form form for Taylor Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1584 | assets-register | hr | button[button] "Story DK-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1585 | assets-register | hr | button[button] "Story L-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1586 | assets-register | hr | button[button] "Story PH-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1587 | assets-register | hr | button[button] "Story SIM-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1588 | assets-register | hr | button[button] "Form form for Alex Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1589 | assets-register | hr | button[button] "Story HS-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1590 | assets-register | hr | button[button] "Story L-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1591 | assets-register | hr | button[button] "Story MON-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1592 | assets-register | hr | button[button] "Story CH-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1593 | assets-register | hr | button[button] "Form form for Harper Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1594 | assets-register | hr | button[button] "Story KB-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1595 | assets-register | hr | button[button] "Story L-21" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1596 | assets-register | hr | button[button] "Story PH-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1597 | assets-register | hr | button[button] "Story SIM-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1598 | assets-register | hr | button[button] "Form form for Sneha Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1599 | assets-register | hr | button[button] "Story L-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1600 | assets-register | hr | button[button] "Story MON-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1601 | assets-register | hr | button[button] "Story MS-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1602 | assets-register | hr | button[button] "Form form for Indra Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1603 | assets-register | hr | button[button] "Story L-31" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1604 | assets-register | hr | button[button] "Story PH-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1605 | assets-register | hr | button[button] "Story SIM-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1606 | assets-register | hr | button[button] "Return form for Kabir Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1607 | assets-register | hr | button[button] "Story L-32" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1608 | assets-register | hr | button[button] "Story PH-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1609 | assets-register | hr | button[button] "Story MON-14" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1610 | assets-register | hr | button[button] "Form form for Kavya Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1611 | assets-register | hr | button[button] "Story KB-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1612 | assets-register | hr | button[button] "Story L-13" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1613 | assets-register | hr | button[button] "Story MON-12" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1614 | assets-register | hr | button[button] "Form form for Kiran Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1615 | assets-register | hr | button[button] "Story KB-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1616 | assets-register | hr | button[button] "Story L-20" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1617 | assets-register | hr | button[button] "Story MON-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1618 | assets-register | hr | button[button] "Form form for Leela Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1619 | assets-register | hr | button[button] "Story HS-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1620 | assets-register | hr | button[button] "Story L-26" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1621 | assets-register | hr | button[button] "Story MS-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1622 | assets-register | hr | button[button] "Form form for Pranav Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1623 | assets-register | hr | button[button] "Story L-15" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1624 | assets-register | hr | button[button] "Story L-35" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1625 | assets-register | hr | button[button] "Story MON-15" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1626 | assets-register | hr | button[button] "Form form for Rohan Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1627 | assets-register | hr | button[button] "Story HS-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1628 | assets-register | hr | button[button] "Story L-28" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1629 | assets-register | hr | button[button] "Story MS-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1630 | assets-register | hr | button[button] "Form form for Tanvi Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1631 | assets-register | hr | button[button] "Story L-33" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1632 | assets-register | hr | button[button] "Story L-34" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1633 | assets-register | hr | button[button] "Story MON-16" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1634 | assets-register | hr | button[button] "Form form for Zoya Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1635 | assets-register | hr | button[button] "Story DK-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1636 | assets-register | hr | button[button] "Story L-30" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1637 | assets-register | hr | button[button] "Form form for Anika Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1638 | assets-register | hr | button[button] "Story PH-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1639 | assets-register | hr | button[button] "Story SIM-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1640 | assets-register | hr | button[button] "Form form for Arjun Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1641 | assets-register | hr | button[button] "Story L-22" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1642 | assets-register | hr | button[button] "Story MS-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1643 | assets-register | hr | button[button] "Form form for Gauri Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1644 | assets-register | hr | button[button] "Story L-24" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1645 | assets-register | hr | button[button] "Story MS-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1646 | assets-register | hr | button[button] "Form form for Jaya Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1647 | assets-register | hr | button[button] "Story PH-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1648 | assets-register | hr | button[button] "Story SIM-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1649 | assets-register | hr | button[button] "Return form for Lakshmi Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1650 | assets-register | hr | button[button] "Story L-25" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1651 | assets-register | hr | button[button] "Story MS-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1652 | assets-register | hr | button[button] "Form form for Manav Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1653 | assets-register | hr | button[button] "Story L-14" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1654 | assets-register | hr | button[button] "Story MON-13" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1655 | assets-register | hr | button[button] "Form form for Neel Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1656 | assets-register | hr | button[button] "Story KB-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1657 | assets-register | hr | button[button] "Story L-19" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1658 | assets-register | hr | button[button] "Form form for Nikhil Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1659 | assets-register | hr | button[button] "Story MS-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1660 | assets-register | hr | button[button] "Story MS-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1661 | assets-register | hr | button[button] "Form form for Nisha Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1662 | assets-register | hr | button[button] "Story L-16" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1663 | assets-register | hr | button[button] "Story MON-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1664 | assets-register | hr | button[button] "Form form for Pooja Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1665 | assets-register | hr | button[button] "Story HS-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1666 | assets-register | hr | button[button] "Story L-27" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1667 | assets-register | hr | button[button] "Form form for Ritu Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1668 | assets-register | hr | button[button] "Story L-12" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1669 | assets-register | hr | button[button] "Story MON-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1670 | assets-register | hr | button[button] "Form form for Riya Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1671 | assets-register | hr | button[button] "Story DK-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1672 | assets-register | hr | button[button] "Story L-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1673 | assets-register | hr | button[button] "Form form for Sam Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1674 | assets-register | hr | button[button] "Story L-17" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1675 | assets-register | hr | button[button] "Story MON-20" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1676 | assets-register | hr | button[button] "Form form for Tara Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1677 | assets-register | hr | button[button] "Story HS-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1678 | assets-register | hr | button[button] "Story L-29" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1679 | assets-register | hr | button[button] "Form form for Uday Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1680 | assets-register | hr | button[button] "Story KB-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1681 | assets-register | hr | button[button] "Form form for Aditya Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1682 | assets-register | hr | button[button] "Story KB-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1683 | assets-register | hr | button[button] "Form form for Diya Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1684 | assets-register | hr | button[button] "Story KB-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1685 | assets-register | hr | button[button] "Form form for Farhan Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1686 | assets-register | hr | button[button] "Story MON-17" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1687 | assets-register | hr | button[button] "Form form for Ishaan Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1688 | assets-register | hr | button[button] "Story L-18" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1689 | assets-register | hr | button[button] "Form form for Meera Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1690 | assets-requests | hr | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 1070 ms → /analytics/hr/assets#requests | WORKS |
| C1691 | assets-requests | hr | (page) console errors | none | none | WORKS |
| C1692 | assets-requests | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1693 | assets-requests | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1694 | assets-requests | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1695 | assets-requests | hr | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C1696 | assets-requests | hr | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1697 | assets-requests | hr | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1698 | assets-requests | hr | button "Notifications and achievements" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1699 | assets-requests | hr | a "People" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/people | WORKS |
| C1700 | assets-requests | hr | a "Attendance" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C1701 | assets-requests | hr | a "Assets" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets | WORKS |
| C1702 | assets-requests | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1703 | assets-requests | hr | button[button] "Department" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1704 | assets-requests | hr | button[button] "Category" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1705 | assets-requests | hr | button[button] "Asset type" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1706 | assets-requests | hr | input "Search by person, asset tag or model" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets?search=a#requests | WORKS |
| C1707 | assets-requests | hr | button[button] "Company" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1708 | assets-requests | hr | button[button] "Model" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1709 | assets-requests | hr | button[button] "Status" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1710 | assets-requests | hr | button[button] "Owned or rented" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1711 | assets-requests | hr | button[button] "Year added" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1712 | assets-requests | hr | button[button] "Warranty" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1713 | assets-requests | hr | button[button] "Age" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1714 | assets-requests | hr | button[button] "Reset" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Nothing to reset: no filter is set" | DISABLED-WITH-REASON |
| C1715 | assets-requests | hr | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1716 | assets-requests | hr | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#analytics | WORKS |
| C1717 | assets-requests | hr | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1718 | assets-requests | hr | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets requests; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C1719 | assets-requests | hr | button[button] "Add asset New item or type" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1720 | assets-requests | hr | a "Open employee page" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /my-assets | WORKS |
| C1721 | assets-requests | hr | button[button] "Approve TKT-032" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1722 | assets-requests | hr | button[button] "Reject TKT-032" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1723 | assets-requests | hr | button[button] "Form (Approve the request first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Approve the request first" | DISABLED-WITH-REASON |
| C1724 | assets-requests | hr | button[button] "Approve TKT-036" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1725 | assets-requests | hr | button[button] "Reject TKT-036" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1726 | assets-requests | hr | button[button] "Approve TKT-026" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1727 | assets-requests | hr | button[button] "Reject TKT-026" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1728 | assets-requests | hr | button[button] "Approve TKT-004" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1729 | assets-requests | hr | button[button] "Reject TKT-004" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1730 | assets-requests | hr | button[button] "Approve TKT-016" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1731 | assets-requests | hr | button[button] "Reject TKT-016" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1732 | assets-requests | hr | button[button] "Approve TKT-021" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1733 | assets-requests | hr | button[button] "Reject TKT-021" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1734 | assets-requests | hr | button[button] "Mark ready TKT-022" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1735 | assets-requests | hr | button[button] "Form (No asset form for Give to a colleague: Handed over moves the item)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Give to a colleague: Handed over moves the item" | DISABLED-WITH-REASON |
| C1736 | assets-requests | hr | button[button] "Handed over TKT-012" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1737 | assets-requests | hr | button[button] "Send a form for TKT-012" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1738 | assets-requests | hr | button[button] "Handed over TKT-023" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1739 | assets-requests | hr | button[button] "Mark ready TKT-007" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1740 | assets-requests | hr | a "Form AF-20261202-3955DA for TKT-007" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ce8ff468f40e859be3f87ca94 | WORKS |
| C1741 | assets-requests | hr | button[button] "Mark ready TKT-013" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1742 | assets-requests | hr | button[button] "Send a form for TKT-013" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1743 | assets-requests | hr | button[button] "Mark ready TKT-008" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1744 | assets-requests | hr | a "Form AF-20261130-90A29E for TKT-008" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cdfdc4a1299c58661c788f00a | WORKS |
| C1745 | assets-requests | hr | button[button] "Mark ready TKT-009" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1746 | assets-requests | hr | a "Form AF-20261129-DCCB67 for TKT-009" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3f810758a90608967e40a5fe | WORKS |
| C1747 | assets-requests | hr | button[button] "Mark ready TKT-010" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1748 | assets-requests | hr | a "Form AF-20261127-AC6271 for TKT-010" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3255600d39f1623b9068bd3a | WORKS |
| C1749 | assets-requests | hr | button[button] "Mark ready TKT-018" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1750 | assets-requests | hr | a "Form AF-20261127-AEE2A6 for TKT-018" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3110a6cfffbf7be8aaa1777d | WORKS |
| C1751 | assets-requests | hr | button[button] "Approve (Waiting for Morgan Demo)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Morgan Demo" | DISABLED-WITH-REASON |
| C1752 | assets-requests | hr | button[button] "Reject (Waiting for Morgan Demo)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Morgan Demo" | DISABLED-WITH-REASON |
| C1753 | assets-requests | hr | button[button] "Form (Waiting for Morgan Demo (manager) first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Morgan Demo (manager) first" | DISABLED-WITH-REASON |
| C1754 | assets-requests | hr | button[button] "Approve (Waiting for Vikram Sample)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Vikram Sample" | DISABLED-WITH-REASON |
| C1755 | assets-requests | hr | button[button] "Reject (Waiting for Vikram Sample)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Vikram Sample" | DISABLED-WITH-REASON |
| C1756 | assets-requests | hr | button[button] "Form (Waiting for Vikram Sample (manager) first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Vikram Sample (manager) first" | DISABLED-WITH-REASON |
| C1757 | assets-requests | hr | a "Form AF-20261203-E2D766 for TKT-027" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c7457a6f09ab3b05659bf89d6 | WORKS |
| C1758 | assets-requests | hr | a "Form AF-20261129-E02BA6 for TKT-028" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c5fe1af660208d890f5008426 | WORKS |
| C1759 | assets-requests | hr | button[button] "Form (Not approved: no form)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Not approved: no form" | DISABLED-WITH-REASON |
| C1760 | assets-requests | hr | button[button] "Form (Cancelled: no form)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Cancelled: no form" | DISABLED-WITH-REASON |
| C1761 | assets-requests | hr | button[button] "Form (No asset form for Lost or stolen)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Lost or stolen" | DISABLED-WITH-REASON |
| C1762 | assets-requests | hr | a "Form AF-20261106-7B61BF for TKT-011" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cefd17b3ff5b264aef4fab4ca | WORKS |
| C1763 | assets-requests | hr | a "Form AF-20261101-BDB604 for TKT-019" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c87595673cb9316cdcdfd3e75 | WORKS |
| C1764 | assets-requests | hr | a "Form AF-20261027-629802 for TKT-029" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ca85d5d9040ed5f85e49995f6 | WORKS |
| C1765 | assets-requests | hr | button[button] "Form (No asset form for Repair or damage)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Repair or damage" | DISABLED-WITH-REASON |
| C1766 | assets-requests | hr | button[button] "+ New asset forms" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1767 | assets-requests | hr | a "AF-20261203-E2D766" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c7457a6f09ab3b05659bf89d6 | WORKS |
| C1768 | assets-requests | hr | a "AF-20261202-3955DA" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ce8ff468f40e859be3f87ca94 | WORKS |
| C1769 | assets-requests | hr | a "AF-20261130-90A29E" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cdfdc4a1299c58661c788f00a | WORKS |
| C1770 | assets-requests | hr | a "AF-20261129-DCCB67" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3f810758a90608967e40a5fe | WORKS |
| C1771 | assets-requests | hr | a "AF-20261129-E02BA6" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c5fe1af660208d890f5008426 | WORKS |
| C1772 | assets-requests | hr | a "AF-20261127-AEE2A6" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3110a6cfffbf7be8aaa1777d | WORKS |
| C1773 | assets-requests | hr | a "AF-20261127-AC6271" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c3255600d39f1623b9068bd3a | WORKS |
| C1774 | assets-requests | hr | a "AF-20261125-F325B3" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c6e92431c15211e5d99234811 | WORKS |
| C1775 | my-assets | hr | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 882 ms → /my-assets | WORKS |
| C1776 | my-assets | hr | (page) console errors | none | none | WORKS |
| C1777 | my-assets | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1778 | my-assets | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1779 | my-assets | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1780 | my-assets | hr | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C1781 | my-assets | hr | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C1782 | my-assets | hr | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C1783 | my-assets | hr | button "Notifications and achievements" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1784 | my-assets | hr | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1785 | my-assets | hr | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1786 | my-assets | hr | button[button] "My requests" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1787 | my-assets | hr | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1788 | my-assets | hr | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1789 | my-assets | hr | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1790 | my-assets | hr | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1791 | my-assets | hr | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1792 | my-assets | hr | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1793 | my-assets | hr | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C1794 | my-assets-waiting | hr | (page) load | Block 7 item 8 (manager step); < 3 s | 885 ms → /my-assets?tab=waiting | WORKS |
| C1795 | my-assets-waiting | hr | (page) console errors | none | none | WORKS |
| C1796 | my-assets-waiting | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1797 | my-assets-waiting | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1798 | my-assets-waiting | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1799 | my-assets-waiting | hr | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C1800 | my-assets-waiting | hr | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C1801 | my-assets-waiting | hr | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C1802 | my-assets-waiting | hr | button "Notifications and achievements" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1803 | my-assets-waiting | hr | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1804 | my-assets-waiting | hr | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1805 | my-assets-waiting | hr | button[button] "My requests" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1806 | my-assets-waiting | hr | button[button] "Waiting for you 0" | Block 7 item 8 (manager step) | already the selected option; clicking it again keeps the view | WORKS |
| C1807 | asset-forms | hr | (page) load | owner list 8 Dec (#287 regression); < 3 s | 868 ms → /asset-forms | WORKS |
| C1808 | asset-forms | hr | (page) console errors | none | none | WORKS |
| C1809 | asset-forms | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1810 | asset-forms | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1811 | asset-forms | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1812 | asset-forms | hr | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C1813 | asset-forms | hr | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C1814 | asset-forms | hr | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C1815 | asset-forms | hr | button "Notifications and achievements" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C1816 | dashboard | hr | (page) load | sidebar: owner Phase 2; < 3 s | 1217 ms → /dashboard | WORKS |
| C1817 | dashboard | hr | (page) console errors | none | none | WORKS |
| C1818 | dashboard | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1819 | dashboard | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1820 | dashboard | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1821 | dashboard | hr | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1822 | dashboard | hr | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1823 | dashboard | hr | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1824 | dashboard | hr | button "Notifications and achievements" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1825 | dashboard | hr | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1826 | dashboard | hr | button[button] "11 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1827 | dashboard | hr | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1828 | dashboard | hr | button[button] "0 projects you belong to" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1829 | dashboard | hr | button[button] "Weekly achievement Rohan Stub has the highest recorded hours this week 18h 10m r" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1830 | dashboard | hr | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1831 | dashboard | hr | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1832 | dashboard | hr | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1833 | dashboard | hr | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1834 | dashboard | hr | button[button] "Open leave analysis for Harper Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1835 | dashboard | hr | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1836 | dashboard | hr | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1837 | dashboard | hr | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1838 | dashboard | hr | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1839 | dashboard | hr | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1840 | dashboard | hr | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1841 | dashboard | hr | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1842 | dashboard | hr | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1843 | dashboard | hr | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1844 | dashboard | hr | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1845 | dashboard | hr | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1846 | dashboard | hr | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1847 | dashboard | hr | button[button] "2026-12-05: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1848 | dashboard | hr | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1849 | dashboard | hr | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1850 | dashboard | hr | button[button] "2026-12-08: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1851 | dashboard | hr | button[button] "2026-12-09: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1852 | dashboard | hr | button[button] "2026-12-10: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1853 | dashboard | hr | button[button] "2026-12-11: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1854 | dashboard | hr | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1855 | dashboard | hr | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1856 | dashboard | hr | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1857 | dashboard | hr | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1858 | dashboard | hr | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1859 | dashboard | hr | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1860 | dashboard | hr | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1861 | dashboard | hr | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1862 | dashboard | hr | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1863 | dashboard | hr | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1864 | dashboard | hr | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1865 | dashboard | hr | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1866 | dashboard | hr | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1867 | dashboard | hr | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1868 | dashboard | hr | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1869 | dashboard | hr | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1870 | dashboard | hr | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1871 | dashboard | hr | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1872 | dashboard | hr | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1873 | dashboard | hr | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1874 | dashboard | hr | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1875 | dashboard | hr | button[button] "Total present days: 7. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1876 | dashboard | hr | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1877 | dashboard | hr | button[button] "Total absent days: 0. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1878 | people | manager | (page) load | 00-design-inventory §People; < 3 s | 908 ms → /analytics/hr/people | WORKS |
| C1879 | people | manager | (page) console errors | none | none | WORKS |
| C1880 | people | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1881 | people | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1882 | people | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1883 | people | manager | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C1884 | people | manager | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C1885 | people | manager | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C1886 | people | manager | button "Notifications and achievements" | 00-design-inventory §People | updates the page | WORKS |
| C1887 | people | manager | a "People" | 00-design-inventory §People | updates the page | WORKS |
| C1888 | people | manager | a "Attendance" | 00-design-inventory §People | goes to /analytics/hr/attendance | WORKS |
| C1889 | people | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §People | opens a dialog | WORKS |
| C1890 | people | manager | button[button] "Department" | 00-design-inventory §People | updates the page | WORKS |
| C1891 | people | manager | button[button] "Employment type" | 00-design-inventory §People | updates the page | WORKS |
| C1892 | people | manager | input "Search employee by name" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C1893 | people | manager | button[button] "Reset" | 00-design-inventory §People | updates the page | WORKS |
| C1894 | people | manager | button[button] "Last working days 1" | 00-design-inventory §People | updates the page | WORKS |
| C1895 | people | manager | button[button] "Probation ending —" | 00-design-inventory §People | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C1896 | people | manager | button[button] "Internships / contracts ending —" | 00-design-inventory §People | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C1897 | people | manager | button[button] "Joining 0" | 00-design-inventory §People | updates the page | WORKS |
| C1898 | people | manager | button[button] "Birthdays 0" | 00-design-inventory §People | updates the page | WORKS |
| C1899 | people | manager | button[button] "Work anniversaries 1" | 00-design-inventory §People | updates the page | WORKS |
| C1900 | people | manager | button[button] "Joined, left or leaving 5" | 00-design-inventory §People | already the selected option; clicking it again keeps the view | WORKS |
| C1901 | people | manager | button[button] "Everyone 11" | 00-design-inventory §People | updates the page | WORKS |
| C1902 | att-analytics | manager | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 1005 ms → /analytics/hr/attendance#analytics | WORKS |
| C1903 | att-analytics | manager | (page) console errors | none | none | WORKS |
| C1904 | att-analytics | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1905 | att-analytics | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1906 | att-analytics | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1907 | att-analytics | manager | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C1908 | att-analytics | manager | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1909 | att-analytics | manager | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1910 | att-analytics | manager | button "Notifications and achievements" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1911 | att-analytics | manager | a "People" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/people | WORKS |
| C1912 | att-analytics | manager | a "Attendance" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance | WORKS |
| C1913 | att-analytics | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1914 | att-analytics | manager | button[button] "Department" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1915 | att-analytics | manager | button[button] "Employment type" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1916 | att-analytics | manager | input "Search employee by name" | 00-design-inventory §Attendance view 1 | loads data (1 calls) | WORKS |
| C1917 | att-analytics | manager | button[button] "Reset" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1918 | att-analytics | manager | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 1 | already the selected option; clicking it again keeps the view | WORKS |
| C1919 | att-analytics | manager | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#daily | WORKS |
| C1920 | att-analytics | manager | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 1 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1921 | att-analytics | manager | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#monthly | WORKS |
| C1922 | att-daily | manager | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 1017 ms → /analytics/hr/attendance#daily | WORKS |
| C1923 | att-daily | manager | (page) console errors | none | none | WORKS |
| C1924 | att-daily | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1925 | att-daily | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1926 | att-daily | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1927 | att-daily | manager | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C1928 | att-daily | manager | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1929 | att-daily | manager | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1930 | att-daily | manager | button "Notifications and achievements" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1931 | att-daily | manager | a "People" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/people | WORKS |
| C1932 | att-daily | manager | a "Attendance" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance | WORKS |
| C1933 | att-daily | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1934 | att-daily | manager | button[button] "Department" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1935 | att-daily | manager | button[button] "Employment type" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1936 | att-daily | manager | input "Search employee by name" | 00-design-inventory §Attendance view 2 | loads data (2 calls) | WORKS |
| C1937 | att-daily | manager | button[button] "Reset" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1938 | att-daily | manager | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#analytics | WORKS |
| C1939 | att-daily | manager | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 2 | already the selected option; clicking it again keeps the view | WORKS |
| C1940 | att-daily | manager | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1941 | att-daily | manager | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#monthly | WORKS |
| C1942 | att-daily | manager | button[button] "Previous" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1943 | att-daily | manager | button[button] "Next" | 00-design-inventory §Attendance view 2 | disabled: "This is today: there are no later days yet" | DISABLED-WITH-REASON |
| C1944 | att-daily | manager | button[button] "No record yet 11" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1945 | att-daily | manager | button[button] "Corrections waiting 1" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#requests | WORKS |
| C1946 | att-requests | manager | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 953 ms → /analytics/hr/attendance#requests | WORKS |
| C1947 | att-requests | manager | (page) console errors | none | none | WORKS |
| C1948 | att-requests | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1949 | att-requests | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1950 | att-requests | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1951 | att-requests | manager | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C1952 | att-requests | manager | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1953 | att-requests | manager | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1954 | att-requests | manager | button "Notifications and achievements" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1955 | att-requests | manager | a "People" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/people | WORKS |
| C1956 | att-requests | manager | a "Attendance" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance | WORKS |
| C1957 | att-requests | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1958 | att-requests | manager | button[button] "Department" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1959 | att-requests | manager | button[button] "Employment type" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1960 | att-requests | manager | input "Search employee by name" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C1961 | att-requests | manager | button[button] "Reset" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1962 | att-requests | manager | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#analytics | WORKS |
| C1963 | att-requests | manager | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#daily | WORKS |
| C1964 | att-requests | manager | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1965 | att-requests | manager | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#monthly | WORKS |
| C1966 | att-requests | manager | button[button] "Raised" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1967 | att-requests | manager | input[date] "Request for" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1968 | att-requests | manager | button[button] "Sort" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1969 | att-requests | manager | button[button] "My team" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C1970 | att-requests | manager | button[button] "All" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1971 | att-requests | manager | button[button] "Pending" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C1972 | att-requests | manager | button[button] "Approved" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1973 | att-requests | manager | button[button] "Rejected" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1974 | att-requests | manager | button[button] "All types" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C1975 | att-requests | manager | button[button] "Corrections" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C1976 | att-requests | manager | button[button] "Leave" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C1977 | att-requests | manager | button[button] "Other approvals" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C1978 | att-requests | manager | button[button] "Approve" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1979 | att-requests | manager | button[button] "Reject" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1980 | att-requests | manager | button[button] "Transfer to…" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1981 | att-monthly | manager | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 998 ms → /analytics/hr/attendance#monthly | WORKS |
| C1982 | att-monthly | manager | (page) console errors | none | none | WORKS |
| C1983 | att-monthly | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1984 | att-monthly | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1985 | att-monthly | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1986 | att-monthly | manager | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C1987 | att-monthly | manager | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1988 | att-monthly | manager | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1989 | att-monthly | manager | button "Notifications and achievements" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1990 | att-monthly | manager | a "People" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/people | WORKS |
| C1991 | att-monthly | manager | a "Attendance" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance | WORKS |
| C1992 | att-monthly | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1993 | att-monthly | manager | button[button] "Department" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1994 | att-monthly | manager | button[button] "Employment type" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1995 | att-monthly | manager | input "Search employee by name" | 00-design-inventory §Attendance view 4 | loads data (2 calls) | WORKS |
| C1996 | att-monthly | manager | button[button] "Reset" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1997 | att-monthly | manager | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#analytics | WORKS |
| C1998 | att-monthly | manager | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#daily | WORKS |
| C1999 | att-monthly | manager | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 4 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2000 | att-monthly | manager | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C2001 | att-monthly | manager | button[button] "Summary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C2002 | att-monthly | manager | button[button] "Day by day" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2003 | att-monthly | manager | button[button] "Download for people shown" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C2004 | att-monthly | manager | button[button] "CSV package (.zip)" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C2005 | att-monthly | manager | button[button] "Previous" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C2006 | att-monthly | manager | button[button] "Next" | 00-design-inventory §Attendance view 4 | disabled: "This is this month: there are no later months yet" | DISABLED-WITH-REASON |
| C2007 | att-monthly | manager | button[button] "Open Emery Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2008 | att-monthly | manager | button[button] "Open Indra Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2009 | att-monthly | manager | button[button] "Open Ishaan Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2010 | att-monthly | manager | button[button] "Open Kavya Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2011 | att-monthly | manager | button[button] "Open Kiran Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2012 | att-monthly | manager | button[button] "Open Neel Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2013 | att-monthly | manager | button[button] "Open Pooja Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2014 | att-monthly | manager | button[button] "Open Riya Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2015 | att-monthly | manager | button[button] "Open Rohan Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2016 | att-monthly | manager | button[button] "Open Taylor Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2017 | att-monthly | manager | button[button] "Open Zoya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2018 | assets-analytics | manager | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 958 ms → /analytics/hr/people | WORKS |
| C2019 | assets-analytics | manager | (page) console errors | none | none | WORKS |
| C2020 | assets-analytics | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2021 | assets-analytics | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2022 | assets-analytics | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2023 | assets-analytics | manager | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C2024 | assets-analytics | manager | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2025 | assets-analytics | manager | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2026 | assets-analytics | manager | button "Notifications and achievements" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2027 | assets-analytics | manager | a "People" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2028 | assets-analytics | manager | a "Attendance" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C2029 | assets-analytics | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2030 | assets-analytics | manager | button[button] "Department" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2031 | assets-analytics | manager | button[button] "Employment type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2032 | assets-analytics | manager | input "Search employee by name" | 00-design-inventory §Assets; owner list 8 Dec | loads data (1 calls) | WORKS |
| C2033 | assets-analytics | manager | button[button] "Reset" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2034 | assets-analytics | manager | button[button] "Last working days 1" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2035 | assets-analytics | manager | button[button] "Probation ending —" | 00-design-inventory §Assets; owner list 8 Dec | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C2036 | assets-analytics | manager | button[button] "Internships / contracts ending —" | 00-design-inventory §Assets; owner list 8 Dec | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C2037 | assets-analytics | manager | button[button] "Joining 0" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2038 | assets-analytics | manager | button[button] "Birthdays 0" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2039 | assets-analytics | manager | button[button] "Work anniversaries 1" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2040 | assets-analytics | manager | button[button] "Joined, left or leaving 5" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C2041 | assets-analytics | manager | button[button] "Everyone 11" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2042 | assets-register | manager | (page) load | 00-design-inventory §Assets register; < 3 s | 958 ms → /analytics/hr/people | WORKS |
| C2043 | assets-register | manager | (page) console errors | none | none | WORKS |
| C2044 | assets-register | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2045 | assets-register | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2046 | assets-register | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2047 | assets-register | manager | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C2048 | assets-register | manager | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2049 | assets-register | manager | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2050 | assets-register | manager | button "Notifications and achievements" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2051 | assets-register | manager | a "People" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2052 | assets-register | manager | a "Attendance" | 00-design-inventory §Assets register | goes to /analytics/hr/attendance | WORKS |
| C2053 | assets-register | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2054 | assets-register | manager | button[button] "Department" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2055 | assets-register | manager | button[button] "Employment type" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2056 | assets-register | manager | input "Search employee by name" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C2057 | assets-register | manager | button[button] "Reset" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2058 | assets-register | manager | button[button] "Last working days 1" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2059 | assets-register | manager | button[button] "Probation ending —" | 00-design-inventory §Assets register | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C2060 | assets-register | manager | button[button] "Internships / contracts ending —" | 00-design-inventory §Assets register | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C2061 | assets-register | manager | button[button] "Joining 0" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2062 | assets-register | manager | button[button] "Birthdays 0" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2063 | assets-register | manager | button[button] "Work anniversaries 1" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2064 | assets-register | manager | button[button] "Joined, left or leaving 5" | 00-design-inventory §Assets register | already the selected option; clicking it again keeps the view | WORKS |
| C2065 | assets-register | manager | button[button] "Everyone 11" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2066 | assets-requests | manager | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 947 ms → /analytics/hr/people | WORKS |
| C2067 | assets-requests | manager | (page) console errors | none | none | WORKS |
| C2068 | assets-requests | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2069 | assets-requests | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2070 | assets-requests | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2071 | assets-requests | manager | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C2072 | assets-requests | manager | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2073 | assets-requests | manager | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2074 | assets-requests | manager | button "Notifications and achievements" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2075 | assets-requests | manager | a "People" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2076 | assets-requests | manager | a "Attendance" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C2077 | assets-requests | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2078 | assets-requests | manager | button[button] "Department" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2079 | assets-requests | manager | button[button] "Employment type" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2080 | assets-requests | manager | input "Search employee by name" | 00-design-inventory §Assets requests; owner list 8 Dec | loads data (1 calls) | WORKS |
| C2081 | assets-requests | manager | button[button] "Reset" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2082 | assets-requests | manager | button[button] "Last working days 1" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2083 | assets-requests | manager | button[button] "Probation ending —" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C2084 | assets-requests | manager | button[button] "Internships / contracts ending —" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C2085 | assets-requests | manager | button[button] "Joining 0" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2086 | assets-requests | manager | button[button] "Birthdays 0" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2087 | assets-requests | manager | button[button] "Work anniversaries 1" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2088 | assets-requests | manager | button[button] "Joined, left or leaving 5" | 00-design-inventory §Assets requests; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C2089 | assets-requests | manager | button[button] "Everyone 11" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2090 | my-assets | manager | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 910 ms → /my-assets | WORKS |
| C2091 | my-assets | manager | (page) console errors | none | none | WORKS |
| C2092 | my-assets | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2093 | my-assets | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2094 | my-assets | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2095 | my-assets | manager | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C2096 | my-assets | manager | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C2097 | my-assets | manager | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C2098 | my-assets | manager | button "Notifications and achievements" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2099 | my-assets | manager | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2100 | my-assets | manager | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2101 | my-assets | manager | button[button] "My requests" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2102 | my-assets | manager | button[button] "Waiting for you 4" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2103 | my-assets | manager | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2104 | my-assets | manager | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2105 | my-assets | manager | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2106 | my-assets | manager | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2107 | my-assets | manager | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2108 | my-assets | manager | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2109 | my-assets | manager | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C2110 | my-assets-waiting | manager | (page) load | Block 7 item 8 (manager step); < 3 s | 877 ms → /my-assets?tab=waiting | WORKS |
| C2111 | my-assets-waiting | manager | (page) console errors | none | none | WORKS |
| C2112 | my-assets-waiting | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2113 | my-assets-waiting | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2114 | my-assets-waiting | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2115 | my-assets-waiting | manager | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C2116 | my-assets-waiting | manager | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C2117 | my-assets-waiting | manager | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C2118 | my-assets-waiting | manager | button "Notifications and achievements" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2119 | my-assets-waiting | manager | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2120 | my-assets-waiting | manager | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2121 | my-assets-waiting | manager | button[button] "My requests" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2122 | my-assets-waiting | manager | button[button] "Waiting for you 4" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2123 | my-assets-waiting | manager | textarea "Note for TKT-001" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2124 | my-assets-waiting | manager | button[button] "Approve TKT-001" | Block 7 item 8 (manager step) | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2125 | my-assets-waiting | manager | button[button] "Not approve TKT-001" | Block 7 item 8 (manager step) | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2126 | my-assets-waiting | manager | textarea "Note for TKT-015" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2127 | my-assets-waiting | manager | button[button] "Approve TKT-015" | Block 7 item 8 (manager step) | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2128 | my-assets-waiting | manager | button[button] "Not approve TKT-015" | Block 7 item 8 (manager step) | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2129 | my-assets-waiting | manager | textarea "Note for TKT-002" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2130 | my-assets-waiting | manager | button[button] "Approve TKT-002" | Block 7 item 8 (manager step) | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2131 | my-assets-waiting | manager | button[button] "Not approve TKT-002" | Block 7 item 8 (manager step) | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2132 | my-assets-waiting | manager | textarea "Note for TKT-020" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2133 | my-assets-waiting | manager | button[button] "Approve TKT-020" | Block 7 item 8 (manager step) | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2134 | my-assets-waiting | manager | button[button] "Not approve TKT-020" | Block 7 item 8 (manager step) | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2135 | asset-forms | manager | (page) load | owner list 8 Dec (#287 regression); < 3 s | 892 ms → /asset-forms | WORKS |
| C2136 | asset-forms | manager | (page) console errors | none | none | WORKS |
| C2137 | asset-forms | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2138 | asset-forms | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2139 | asset-forms | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2140 | asset-forms | manager | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C2141 | asset-forms | manager | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C2142 | asset-forms | manager | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C2143 | asset-forms | manager | button "Notifications and achievements" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C2144 | dashboard | manager | (page) load | sidebar: owner Phase 2; < 3 s | 1280 ms → /dashboard | WORKS |
| C2145 | dashboard | manager | (page) console errors | none | none | WORKS |
| C2146 | dashboard | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2147 | dashboard | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2148 | dashboard | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2149 | dashboard | manager | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2150 | dashboard | manager | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2151 | dashboard | manager | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2152 | dashboard | manager | button "Notifications and achievements" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2153 | dashboard | manager | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2154 | dashboard | manager | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2155 | dashboard | manager | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2156 | dashboard | manager | button[button] "0 waiting for your approval" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2157 | dashboard | manager | button[button] "0 active company projects" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2158 | dashboard | manager | button[button] "4 waiting for your decision" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2159 | dashboard | manager | button[button] "Weekly achievement Rohan Stub has the highest recorded hours this week 18h 10m r" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2160 | dashboard | manager | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2161 | dashboard | manager | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2162 | dashboard | manager | button[button] "Create announcement" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2163 | dashboard | manager | button[button] "Edit latest announcement" | sidebar: owner Phase 2 | disabled: "Edit latest announcement" | DISABLED-WITH-REASON |
| C2164 | dashboard | manager | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2165 | dashboard | manager | button[button] "Filter attendance calendar by employee name" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2166 | dashboard | manager | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2167 | dashboard | manager | button[button] "Open leave analysis for Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2168 | dashboard | manager | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2169 | dashboard | manager | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2170 | dashboard | manager | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2171 | dashboard | manager | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2172 | dashboard | manager | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2173 | dashboard | manager | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2174 | dashboard | manager | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2175 | dashboard | manager | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2176 | dashboard | manager | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2177 | dashboard | manager | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2178 | dashboard | manager | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2179 | dashboard | manager | button[button] "2026-12-04: Late · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2180 | dashboard | manager | button[button] "2026-12-05: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2181 | dashboard | manager | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2182 | dashboard | manager | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2183 | dashboard | manager | button[button] "2026-12-08: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2184 | dashboard | manager | button[button] "2026-12-09: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2185 | dashboard | manager | button[button] "2026-12-10: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2186 | dashboard | manager | button[button] "2026-12-11: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2187 | dashboard | manager | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2188 | dashboard | manager | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2189 | dashboard | manager | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2190 | dashboard | manager | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2191 | dashboard | manager | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2192 | dashboard | manager | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2193 | dashboard | manager | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2194 | dashboard | manager | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2195 | dashboard | manager | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2196 | dashboard | manager | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2197 | dashboard | manager | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2198 | dashboard | manager | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2199 | dashboard | manager | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2200 | dashboard | manager | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2201 | dashboard | manager | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2202 | dashboard | manager | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2203 | dashboard | manager | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2204 | dashboard | manager | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2205 | dashboard | manager | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2206 | dashboard | manager | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2207 | dashboard | manager | button[button] "Total late marks: 1. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2208 | dashboard | manager | button[button] "Total present days: 6. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2209 | dashboard | manager | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2210 | dashboard | manager | button[button] "Total absent days: 1. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2211 | dashboard | manager | button[button] "Show KPIs" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2212 | dashboard | manager | button[button] "What colours mean" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2213 | dashboard | manager | button[button] "MD Morgan Demo · Engineering ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2214 | dashboard | manager | button[button] "Month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2215 | dashboard | manager | button[button] "TIME Any time ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2216 | dashboard | manager | button[button] "COLOURS All ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2217 | dashboard | manager | button[button] "All days" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2218 | dashboard | manager | button[button] "1–15" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2219 | dashboard | manager | button[button] "16–31" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2220 | dashboard | manager | button[button] "1 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2221 | dashboard | manager | button[button] "2 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2222 | dashboard | manager | button[button] "3 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2223 | dashboard | manager | button[button] "4 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2224 | dashboard | manager | button[button] "5 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2225 | dashboard | manager | button[button] "6 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2226 | dashboard | manager | button[button] "7 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2227 | dashboard | manager | button[button] "8 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2228 | dashboard | manager | button[button] "9 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2229 | dashboard | manager | button[button] "10 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2230 | dashboard | manager | button[button] "11 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2231 | dashboard | manager | button[button] "12 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2232 | dashboard | manager | button[button] "13 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2233 | dashboard | manager | button[button] "14 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2234 | dashboard | manager | button[button] "15 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2235 | dashboard | manager | button[button] "16 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2236 | dashboard | manager | button[button] "17 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2237 | dashboard | manager | button[button] "18 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2238 | dashboard | manager | button[button] "19 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2239 | dashboard | manager | button[button] "20 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2240 | dashboard | manager | button[button] "21 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2241 | dashboard | manager | button[button] "22 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2242 | dashboard | manager | button[button] "23 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2243 | dashboard | manager | button[button] "24 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2244 | dashboard | manager | button[button] "25 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2245 | dashboard | manager | button[button] "26 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2246 | dashboard | manager | button[button] "27 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2247 | dashboard | manager | button[button] "28 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2248 | dashboard | manager | button[button] "29 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2249 | dashboard | manager | button[button] "30 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2250 | dashboard | manager | button[button] "31 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2251 | dashboard | manager | button[button] "Tue 1 Dec 10:02 AM – 7:28 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2252 | dashboard | manager | button[button] "Wed 2 Dec 9:18 AM – 6:48 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2253 | dashboard | manager | button[button] "Thu 3 Dec 9:59 AM – 7:26 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2254 | dashboard | manager | button[button] "Fri 4 Dec 11:05 AM – 8:30 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2255 | dashboard | manager | button[button] "Sat 5 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2256 | dashboard | manager | button[button] "Sun 6 Dec weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2257 | dashboard | manager | button[button] "Mon 7 Dec 10:04 AM – 7:40 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2258 | dashboard | manager | button[button] "Tue 8 Dec 9:27 AM – 6:27 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2259 | dashboard | manager | button[button] "Wed 9 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2260 | dashboard | manager | button[button] "Thu 10 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2261 | dashboard | manager | button[button] "Fri 11 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2262 | dashboard | manager | button[button] "Sat 12 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2263 | dashboard | manager | button[button] "Sun 13 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2264 | dashboard | manager | button[button] "Mon 14 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2265 | dashboard | manager | button[button] "Tue 15 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2266 | people | teamlead | (page) load | 00-design-inventory §People; < 3 s | 883 ms → /analytics/hr/people | WORKS |
| C2267 | people | teamlead | (page) console errors | none | none | WORKS |
| C2268 | people | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2269 | people | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2270 | people | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2271 | people | teamlead | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C2272 | people | teamlead | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C2273 | people | teamlead | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C2274 | people | teamlead | button "Notifications and achievements" | 00-design-inventory §People | updates the page | WORKS |
| C2275 | people | teamlead | a "People" | 00-design-inventory §People | updates the page | WORKS |
| C2276 | people | teamlead | a "Attendance" | 00-design-inventory §People | goes to /analytics/hr/attendance | WORKS |
| C2277 | people | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §People | opens a dialog | WORKS |
| C2278 | people | teamlead | button[button] "Department" | 00-design-inventory §People | updates the page | WORKS |
| C2279 | people | teamlead | button[button] "Employment type" | 00-design-inventory §People | updates the page | WORKS |
| C2280 | people | teamlead | input "Search employee by name" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C2281 | people | teamlead | button[button] "Reset" | 00-design-inventory §People | updates the page | WORKS |
| C2282 | people | teamlead | button[button] "Last working days 1" | 00-design-inventory §People | updates the page | WORKS |
| C2283 | people | teamlead | button[button] "Probation ending —" | 00-design-inventory §People | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C2284 | people | teamlead | button[button] "Internships / contracts ending —" | 00-design-inventory §People | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C2285 | people | teamlead | button[button] "Joining 0" | 00-design-inventory §People | updates the page | WORKS |
| C2286 | people | teamlead | button[button] "Birthdays 0" | 00-design-inventory §People | updates the page | WORKS |
| C2287 | people | teamlead | button[button] "Work anniversaries 1" | 00-design-inventory §People | updates the page | WORKS |
| C2288 | people | teamlead | button[button] "Joined, left or leaving 5" | 00-design-inventory §People | already the selected option; clicking it again keeps the view | WORKS |
| C2289 | people | teamlead | button[button] "Everyone 10" | 00-design-inventory §People | updates the page | WORKS |
| C2290 | att-analytics | teamlead | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 948 ms → /analytics/hr/attendance#analytics | WORKS |
| C2291 | att-analytics | teamlead | (page) console errors | none | none | WORKS |
| C2292 | att-analytics | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2293 | att-analytics | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2294 | att-analytics | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2295 | att-analytics | teamlead | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C2296 | att-analytics | teamlead | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2297 | att-analytics | teamlead | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2298 | att-analytics | teamlead | button "Notifications and achievements" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2299 | att-analytics | teamlead | a "People" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/people | WORKS |
| C2300 | att-analytics | teamlead | a "Attendance" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance | WORKS |
| C2301 | att-analytics | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2302 | att-analytics | teamlead | button[button] "Department" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2303 | att-analytics | teamlead | button[button] "Employment type" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2304 | att-analytics | teamlead | input "Search employee by name" | 00-design-inventory §Attendance view 1 | loads data (1 calls) | WORKS |
| C2305 | att-analytics | teamlead | button[button] "Reset" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2306 | att-analytics | teamlead | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 1 | already the selected option; clicking it again keeps the view | WORKS |
| C2307 | att-analytics | teamlead | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#daily | WORKS |
| C2308 | att-analytics | teamlead | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 1 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2309 | att-analytics | teamlead | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#monthly | WORKS |
| C2310 | att-daily | teamlead | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 976 ms → /analytics/hr/attendance#daily | WORKS |
| C2311 | att-daily | teamlead | (page) console errors | none | none | WORKS |
| C2312 | att-daily | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2313 | att-daily | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2314 | att-daily | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2315 | att-daily | teamlead | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C2316 | att-daily | teamlead | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2317 | att-daily | teamlead | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2318 | att-daily | teamlead | button "Notifications and achievements" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2319 | att-daily | teamlead | a "People" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/people | WORKS |
| C2320 | att-daily | teamlead | a "Attendance" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance | WORKS |
| C2321 | att-daily | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2322 | att-daily | teamlead | button[button] "Department" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2323 | att-daily | teamlead | button[button] "Employment type" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2324 | att-daily | teamlead | input "Search employee by name" | 00-design-inventory §Attendance view 2 | loads data (2 calls) | WORKS |
| C2325 | att-daily | teamlead | button[button] "Reset" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2326 | att-daily | teamlead | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#analytics | WORKS |
| C2327 | att-daily | teamlead | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 2 | already the selected option; clicking it again keeps the view | WORKS |
| C2328 | att-daily | teamlead | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2329 | att-daily | teamlead | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#monthly | WORKS |
| C2330 | att-daily | teamlead | button[button] "Previous" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C2331 | att-daily | teamlead | button[button] "Next" | 00-design-inventory §Attendance view 2 | disabled: "This is today: there are no later days yet" | DISABLED-WITH-REASON |
| C2332 | att-daily | teamlead | button[button] "No record yet 10" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2333 | att-daily | teamlead | button[button] "Corrections waiting 1" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#requests | WORKS |
| C2334 | att-requests | teamlead | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 977 ms → /analytics/hr/attendance#requests | WORKS |
| C2335 | att-requests | teamlead | (page) console errors | none | none | WORKS |
| C2336 | att-requests | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2337 | att-requests | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2338 | att-requests | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2339 | att-requests | teamlead | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C2340 | att-requests | teamlead | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2341 | att-requests | teamlead | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2342 | att-requests | teamlead | button "Notifications and achievements" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2343 | att-requests | teamlead | a "People" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/people | WORKS |
| C2344 | att-requests | teamlead | a "Attendance" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance | WORKS |
| C2345 | att-requests | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2346 | att-requests | teamlead | button[button] "Department" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2347 | att-requests | teamlead | button[button] "Employment type" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2348 | att-requests | teamlead | input "Search employee by name" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C2349 | att-requests | teamlead | button[button] "Reset" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2350 | att-requests | teamlead | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#analytics | WORKS |
| C2351 | att-requests | teamlead | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#daily | WORKS |
| C2352 | att-requests | teamlead | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2353 | att-requests | teamlead | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#monthly | WORKS |
| C2354 | att-requests | teamlead | button[button] "Raised" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2355 | att-requests | teamlead | input[date] "Request for" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2356 | att-requests | teamlead | button[button] "Sort" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2357 | att-requests | teamlead | button[button] "My team" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C2358 | att-requests | teamlead | button[button] "All" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2359 | att-requests | teamlead | button[button] "Pending" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C2360 | att-requests | teamlead | button[button] "Approved" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2361 | att-requests | teamlead | button[button] "Rejected" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2362 | att-requests | teamlead | button[button] "All types" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C2363 | att-requests | teamlead | button[button] "Corrections" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C2364 | att-requests | teamlead | button[button] "Leave" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C2365 | att-requests | teamlead | button[button] "Other approvals" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C2366 | att-requests | teamlead | button[button] "Approve" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2367 | att-requests | teamlead | button[button] "Reject" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2368 | att-requests | teamlead | button[button] "Transfer to…" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2369 | att-monthly | teamlead | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 976 ms → /analytics/hr/attendance#monthly | WORKS |
| C2370 | att-monthly | teamlead | (page) console errors | none | none | WORKS |
| C2371 | att-monthly | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2372 | att-monthly | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2373 | att-monthly | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2374 | att-monthly | teamlead | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C2375 | att-monthly | teamlead | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2376 | att-monthly | teamlead | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2377 | att-monthly | teamlead | button "Notifications and achievements" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2378 | att-monthly | teamlead | a "People" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/people | WORKS |
| C2379 | att-monthly | teamlead | a "Attendance" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance | WORKS |
| C2380 | att-monthly | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2381 | att-monthly | teamlead | button[button] "Department" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2382 | att-monthly | teamlead | button[button] "Employment type" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2383 | att-monthly | teamlead | input "Search employee by name" | 00-design-inventory §Attendance view 4 | loads data (2 calls) | WORKS |
| C2384 | att-monthly | teamlead | button[button] "Reset" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2385 | att-monthly | teamlead | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#analytics | WORKS |
| C2386 | att-monthly | teamlead | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#daily | WORKS |
| C2387 | att-monthly | teamlead | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 4 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2388 | att-monthly | teamlead | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C2389 | att-monthly | teamlead | button[button] "Summary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C2390 | att-monthly | teamlead | button[button] "Day by day" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2391 | att-monthly | teamlead | button[button] "Download for people shown" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C2392 | att-monthly | teamlead | button[button] "CSV package (.zip)" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C2393 | att-monthly | teamlead | button[button] "Previous" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C2394 | att-monthly | teamlead | button[button] "Next" | 00-design-inventory §Attendance view 4 | disabled: "This is this month: there are no later months yet" | DISABLED-WITH-REASON |
| C2395 | att-monthly | teamlead | button[button] "Open Emery Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2396 | att-monthly | teamlead | button[button] "Open Indra Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2397 | att-monthly | teamlead | button[button] "Open Ishaan Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2398 | att-monthly | teamlead | button[button] "Open Kavya Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2399 | att-monthly | teamlead | button[button] "Open Kiran Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2400 | att-monthly | teamlead | button[button] "Open Neel Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2401 | att-monthly | teamlead | button[button] "Open Pooja Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2402 | att-monthly | teamlead | button[button] "Open Riya Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2403 | att-monthly | teamlead | button[button] "Open Rohan Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2404 | att-monthly | teamlead | button[button] "Open Zoya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2405 | assets-analytics | teamlead | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 959 ms → /analytics/hr/people | WORKS |
| C2406 | assets-analytics | teamlead | (page) console errors | none | none | WORKS |
| C2407 | assets-analytics | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2408 | assets-analytics | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2409 | assets-analytics | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2410 | assets-analytics | teamlead | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C2411 | assets-analytics | teamlead | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2412 | assets-analytics | teamlead | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2413 | assets-analytics | teamlead | button "Notifications and achievements" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2414 | assets-analytics | teamlead | a "People" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2415 | assets-analytics | teamlead | a "Attendance" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C2416 | assets-analytics | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2417 | assets-analytics | teamlead | button[button] "Department" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2418 | assets-analytics | teamlead | button[button] "Employment type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2419 | assets-analytics | teamlead | input "Search employee by name" | 00-design-inventory §Assets; owner list 8 Dec | loads data (1 calls) | WORKS |
| C2420 | assets-analytics | teamlead | button[button] "Reset" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2421 | assets-analytics | teamlead | button[button] "Last working days 1" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2422 | assets-analytics | teamlead | button[button] "Probation ending —" | 00-design-inventory §Assets; owner list 8 Dec | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C2423 | assets-analytics | teamlead | button[button] "Internships / contracts ending —" | 00-design-inventory §Assets; owner list 8 Dec | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C2424 | assets-analytics | teamlead | button[button] "Joining 0" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2425 | assets-analytics | teamlead | button[button] "Birthdays 0" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2426 | assets-analytics | teamlead | button[button] "Work anniversaries 1" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2427 | assets-analytics | teamlead | button[button] "Joined, left or leaving 5" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C2428 | assets-analytics | teamlead | button[button] "Everyone 10" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2429 | assets-register | teamlead | (page) load | 00-design-inventory §Assets register; < 3 s | 967 ms → /analytics/hr/people | WORKS |
| C2430 | assets-register | teamlead | (page) console errors | none | none | WORKS |
| C2431 | assets-register | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2432 | assets-register | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2433 | assets-register | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2434 | assets-register | teamlead | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C2435 | assets-register | teamlead | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2436 | assets-register | teamlead | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2437 | assets-register | teamlead | button "Notifications and achievements" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2438 | assets-register | teamlead | a "People" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2439 | assets-register | teamlead | a "Attendance" | 00-design-inventory §Assets register | goes to /analytics/hr/attendance | WORKS |
| C2440 | assets-register | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2441 | assets-register | teamlead | button[button] "Department" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2442 | assets-register | teamlead | button[button] "Employment type" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2443 | assets-register | teamlead | input "Search employee by name" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C2444 | assets-register | teamlead | button[button] "Reset" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2445 | assets-register | teamlead | button[button] "Last working days 1" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2446 | assets-register | teamlead | button[button] "Probation ending —" | 00-design-inventory §Assets register | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C2447 | assets-register | teamlead | button[button] "Internships / contracts ending —" | 00-design-inventory §Assets register | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C2448 | assets-register | teamlead | button[button] "Joining 0" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2449 | assets-register | teamlead | button[button] "Birthdays 0" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2450 | assets-register | teamlead | button[button] "Work anniversaries 1" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2451 | assets-register | teamlead | button[button] "Joined, left or leaving 5" | 00-design-inventory §Assets register | already the selected option; clicking it again keeps the view | WORKS |
| C2452 | assets-register | teamlead | button[button] "Everyone 10" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2453 | assets-requests | teamlead | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 1001 ms → /analytics/hr/people | WORKS |
| C2454 | assets-requests | teamlead | (page) console errors | none | none | WORKS |
| C2455 | assets-requests | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2456 | assets-requests | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2457 | assets-requests | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2458 | assets-requests | teamlead | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C2459 | assets-requests | teamlead | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2460 | assets-requests | teamlead | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2461 | assets-requests | teamlead | button "Notifications and achievements" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2462 | assets-requests | teamlead | a "People" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2463 | assets-requests | teamlead | a "Attendance" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C2464 | assets-requests | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2465 | assets-requests | teamlead | button[button] "Department" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2466 | assets-requests | teamlead | button[button] "Employment type" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2467 | assets-requests | teamlead | input "Search employee by name" | 00-design-inventory §Assets requests; owner list 8 Dec | loads data (1 calls) | WORKS |
| C2468 | assets-requests | teamlead | button[button] "Reset" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2469 | assets-requests | teamlead | button[button] "Last working days 1" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2470 | assets-requests | teamlead | button[button] "Probation ending —" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C2471 | assets-requests | teamlead | button[button] "Internships / contracts ending —" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C2472 | assets-requests | teamlead | button[button] "Joining 0" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2473 | assets-requests | teamlead | button[button] "Birthdays 0" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2474 | assets-requests | teamlead | button[button] "Work anniversaries 1" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2475 | assets-requests | teamlead | button[button] "Joined, left or leaving 5" | 00-design-inventory §Assets requests; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C2476 | assets-requests | teamlead | button[button] "Everyone 10" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2477 | my-assets | teamlead | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 869 ms → /my-assets | WORKS |
| C2478 | my-assets | teamlead | (page) console errors | none | none | WORKS |
| C2479 | my-assets | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2480 | my-assets | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2481 | my-assets | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2482 | my-assets | teamlead | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C2483 | my-assets | teamlead | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C2484 | my-assets | teamlead | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C2485 | my-assets | teamlead | button "Notifications and achievements" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2486 | my-assets | teamlead | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2487 | my-assets | teamlead | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2488 | my-assets | teamlead | button[button] "My requests 1" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2489 | my-assets | teamlead | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2490 | my-assets | teamlead | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2491 | my-assets | teamlead | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2492 | my-assets | teamlead | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2493 | my-assets | teamlead | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2494 | my-assets | teamlead | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2495 | my-assets | teamlead | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C2496 | my-assets-waiting | teamlead | (page) load | Block 7 item 8 (manager step); < 3 s | 886 ms → /my-assets?tab=waiting | WORKS |
| C2497 | my-assets-waiting | teamlead | (page) console errors | none | none | WORKS |
| C2498 | my-assets-waiting | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2499 | my-assets-waiting | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2500 | my-assets-waiting | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2501 | my-assets-waiting | teamlead | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C2502 | my-assets-waiting | teamlead | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C2503 | my-assets-waiting | teamlead | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C2504 | my-assets-waiting | teamlead | button "Notifications and achievements" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2505 | my-assets-waiting | teamlead | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2506 | my-assets-waiting | teamlead | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2507 | my-assets-waiting | teamlead | button[button] "My requests 1" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2508 | my-assets-waiting | teamlead | button[button] "Waiting for you 0" | Block 7 item 8 (manager step) | already the selected option; clicking it again keeps the view | WORKS |
| C2509 | asset-forms | teamlead | (page) load | owner list 8 Dec (#287 regression); < 3 s | 885 ms → /asset-forms | WORKS |
| C2510 | asset-forms | teamlead | (page) console errors | none | none | WORKS |
| C2511 | asset-forms | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2512 | asset-forms | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2513 | asset-forms | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2514 | asset-forms | teamlead | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C2515 | asset-forms | teamlead | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C2516 | asset-forms | teamlead | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C2517 | asset-forms | teamlead | button "Notifications and achievements" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C2518 | dashboard | teamlead | (page) load | sidebar: owner Phase 2; < 3 s | 1309 ms → /dashboard | WORKS |
| C2519 | dashboard | teamlead | (page) console errors | none | none | WORKS |
| C2520 | dashboard | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2521 | dashboard | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2522 | dashboard | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2523 | dashboard | teamlead | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2524 | dashboard | teamlead | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2525 | dashboard | teamlead | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2526 | dashboard | teamlead | button "Notifications and achievements" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2527 | dashboard | teamlead | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2528 | dashboard | teamlead | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2529 | dashboard | teamlead | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2530 | dashboard | teamlead | button[button] "0 waiting for your approval" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2531 | dashboard | teamlead | button[button] "0 projects you belong to" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2532 | dashboard | teamlead | button[button] "3 waiting for your decision" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2533 | dashboard | teamlead | button[button] "Weekly achievement Rohan Stub has the highest recorded hours this week 18h 10m r" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2534 | dashboard | teamlead | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2535 | dashboard | teamlead | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2536 | dashboard | teamlead | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2537 | dashboard | teamlead | button[button] "Filter attendance calendar by employee name" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2538 | dashboard | teamlead | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2539 | dashboard | teamlead | button[button] "Open leave analysis for Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2540 | dashboard | teamlead | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2541 | dashboard | teamlead | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2542 | dashboard | teamlead | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2543 | dashboard | teamlead | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2544 | dashboard | teamlead | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2545 | dashboard | teamlead | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2546 | dashboard | teamlead | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2547 | dashboard | teamlead | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2548 | dashboard | teamlead | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2549 | dashboard | teamlead | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2550 | dashboard | teamlead | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2551 | dashboard | teamlead | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2552 | dashboard | teamlead | button[button] "2026-12-05: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2553 | dashboard | teamlead | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2554 | dashboard | teamlead | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2555 | dashboard | teamlead | button[button] "2026-12-08: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2556 | dashboard | teamlead | button[button] "2026-12-09: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2557 | dashboard | teamlead | button[button] "2026-12-10: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2558 | dashboard | teamlead | button[button] "2026-12-11: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2559 | dashboard | teamlead | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2560 | dashboard | teamlead | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2561 | dashboard | teamlead | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2562 | dashboard | teamlead | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2563 | dashboard | teamlead | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2564 | dashboard | teamlead | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2565 | dashboard | teamlead | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2566 | dashboard | teamlead | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2567 | dashboard | teamlead | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2568 | dashboard | teamlead | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2569 | dashboard | teamlead | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2570 | dashboard | teamlead | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2571 | dashboard | teamlead | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2572 | dashboard | teamlead | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2573 | dashboard | teamlead | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2574 | dashboard | teamlead | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2575 | dashboard | teamlead | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2576 | dashboard | teamlead | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2577 | dashboard | teamlead | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2578 | dashboard | teamlead | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2579 | dashboard | teamlead | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2580 | dashboard | teamlead | button[button] "Total present days: 6. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2581 | dashboard | teamlead | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2582 | dashboard | teamlead | button[button] "Total absent days: 1. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2583 | dashboard | teamlead | button[button] "Show KPIs" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2584 | dashboard | teamlead | button[button] "What colours mean" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2585 | dashboard | teamlead | button[button] "TD Taylor Demo · Engineering ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2586 | dashboard | teamlead | button[button] "Month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2587 | dashboard | teamlead | button[button] "TIME Any time ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2588 | dashboard | teamlead | button[button] "COLOURS All ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2589 | dashboard | teamlead | button[button] "All days" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2590 | dashboard | teamlead | button[button] "1–15" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2591 | dashboard | teamlead | button[button] "16–31" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2592 | dashboard | teamlead | button[button] "1 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2593 | dashboard | teamlead | button[button] "2 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2594 | dashboard | teamlead | button[button] "3 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2595 | dashboard | teamlead | button[button] "4 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2596 | dashboard | teamlead | button[button] "5 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2597 | dashboard | teamlead | button[button] "6 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2598 | dashboard | teamlead | button[button] "7 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2599 | dashboard | teamlead | button[button] "8 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2600 | dashboard | teamlead | button[button] "9 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2601 | dashboard | teamlead | button[button] "10 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2602 | dashboard | teamlead | button[button] "11 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2603 | dashboard | teamlead | button[button] "12 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2604 | dashboard | teamlead | button[button] "13 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2605 | dashboard | teamlead | button[button] "14 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2606 | dashboard | teamlead | button[button] "15 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2607 | dashboard | teamlead | button[button] "16 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2608 | dashboard | teamlead | button[button] "17 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2609 | dashboard | teamlead | button[button] "18 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2610 | dashboard | teamlead | button[button] "19 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2611 | dashboard | teamlead | button[button] "20 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2612 | dashboard | teamlead | button[button] "21 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2613 | dashboard | teamlead | button[button] "22 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2614 | dashboard | teamlead | button[button] "23 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2615 | dashboard | teamlead | button[button] "24 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2616 | dashboard | teamlead | button[button] "25 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2617 | dashboard | teamlead | button[button] "26 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2618 | dashboard | teamlead | button[button] "27 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2619 | dashboard | teamlead | button[button] "28 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2620 | dashboard | teamlead | button[button] "29 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2621 | dashboard | teamlead | button[button] "30 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2622 | dashboard | teamlead | button[button] "31 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2623 | dashboard | teamlead | button[button] "Tue 1 Dec 9:19 AM – 6:22 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2624 | dashboard | teamlead | button[button] "Wed 2 Dec 9:31 AM – 6:57 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2625 | dashboard | teamlead | button[button] "Thu 3 Dec 9:11 AM – 6:57 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2626 | dashboard | teamlead | button[button] "Fri 4 Dec 9:21 AM – 7:21 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2627 | dashboard | teamlead | button[button] "Sat 5 Dec absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2628 | dashboard | teamlead | button[button] "Sun 6 Dec weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2629 | dashboard | teamlead | button[button] "Mon 7 Dec 9:29 AM – 7:10 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2630 | dashboard | teamlead | button[button] "Tue 8 Dec 10:06 AM – 8:06 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2631 | dashboard | teamlead | button[button] "Wed 9 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2632 | dashboard | teamlead | button[button] "Thu 10 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2633 | dashboard | teamlead | button[button] "Fri 11 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2634 | dashboard | teamlead | button[button] "Sat 12 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2635 | dashboard | teamlead | button[button] "Sun 13 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2636 | dashboard | teamlead | button[button] "Mon 14 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2637 | dashboard | teamlead | button[button] "Tue 15 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2638 | people | employee | (page) load | 00-design-inventory §People; < 3 s | 938 ms → /analytics/hr/people (access message shown) | WORKS |
| C2639 | people | employee | (page) console errors | none | none | WORKS |
| C2640 | people | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2641 | people | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2642 | people | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2643 | people | employee | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C2644 | people | employee | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C2645 | people | employee | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C2646 | people | employee | button "Notifications and achievements" | 00-design-inventory §People | updates the page | WORKS |
| C2647 | att-analytics | employee | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 863 ms → /analytics/hr/attendance#analytics (access message shown) | WORKS |
| C2648 | att-analytics | employee | (page) console errors | none | none | WORKS |
| C2649 | att-analytics | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2650 | att-analytics | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2651 | att-analytics | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2652 | att-analytics | employee | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C2653 | att-analytics | employee | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2654 | att-analytics | employee | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2655 | att-analytics | employee | button "Notifications and achievements" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2656 | att-daily | employee | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 880 ms → /analytics/hr/attendance#daily (access message shown) | WORKS |
| C2657 | att-daily | employee | (page) console errors | none | none | WORKS |
| C2658 | att-daily | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2659 | att-daily | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2660 | att-daily | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2661 | att-daily | employee | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C2662 | att-daily | employee | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2663 | att-daily | employee | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2664 | att-daily | employee | button "Notifications and achievements" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2665 | att-requests | employee | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 895 ms → /analytics/hr/attendance#requests (access message shown) | WORKS |
| C2666 | att-requests | employee | (page) console errors | none | none | WORKS |
| C2667 | att-requests | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2668 | att-requests | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2669 | att-requests | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2670 | att-requests | employee | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C2671 | att-requests | employee | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2672 | att-requests | employee | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2673 | att-requests | employee | button "Notifications and achievements" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2674 | att-monthly | employee | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 884 ms → /analytics/hr/attendance#monthly (access message shown) | WORKS |
| C2675 | att-monthly | employee | (page) console errors | none | none | WORKS |
| C2676 | att-monthly | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2677 | att-monthly | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2678 | att-monthly | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2679 | att-monthly | employee | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C2680 | att-monthly | employee | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2681 | att-monthly | employee | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2682 | att-monthly | employee | button "Notifications and achievements" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2683 | assets-analytics | employee | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 872 ms → /analytics/hr/assets#analytics (access message shown) | WORKS |
| C2684 | assets-analytics | employee | (page) console errors | none | none | WORKS |
| C2685 | assets-analytics | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2686 | assets-analytics | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2687 | assets-analytics | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2688 | assets-analytics | employee | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C2689 | assets-analytics | employee | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2690 | assets-analytics | employee | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2691 | assets-analytics | employee | button "Notifications and achievements" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2692 | assets-register | employee | (page) load | 00-design-inventory §Assets register; < 3 s | 927 ms → /analytics/hr/assets#register (access message shown) | WORKS |
| C2693 | assets-register | employee | (page) console errors | none | none | WORKS |
| C2694 | assets-register | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2695 | assets-register | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2696 | assets-register | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2697 | assets-register | employee | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C2698 | assets-register | employee | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2699 | assets-register | employee | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2700 | assets-register | employee | button "Notifications and achievements" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2701 | assets-requests | employee | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 882 ms → /analytics/hr/assets#requests (access message shown) | WORKS |
| C2702 | assets-requests | employee | (page) console errors | none | none | WORKS |
| C2703 | assets-requests | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2704 | assets-requests | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2705 | assets-requests | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2706 | assets-requests | employee | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C2707 | assets-requests | employee | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2708 | assets-requests | employee | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2709 | assets-requests | employee | button "Notifications and achievements" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2710 | my-assets | employee | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 881 ms → /my-assets | WORKS |
| C2711 | my-assets | employee | (page) console errors | none | none | WORKS |
| C2712 | my-assets | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2713 | my-assets | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2714 | my-assets | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2715 | my-assets | employee | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C2716 | my-assets | employee | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C2717 | my-assets | employee | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C2718 | my-assets | employee | button "Notifications and achievements" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2719 | my-assets | employee | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2720 | my-assets | employee | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2721 | my-assets | employee | button[button] "My requests 1" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2722 | my-assets | employee | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2723 | my-assets | employee | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2724 | my-assets | employee | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2725 | my-assets | employee | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2726 | my-assets | employee | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2727 | my-assets | employee | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2728 | my-assets | employee | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C2729 | my-assets-waiting | employee | (page) load | Block 7 item 8 (manager step); < 3 s | 877 ms → /my-assets?tab=waiting | WORKS |
| C2730 | my-assets-waiting | employee | (page) console errors | none | none | WORKS |
| C2731 | my-assets-waiting | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2732 | my-assets-waiting | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2733 | my-assets-waiting | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2734 | my-assets-waiting | employee | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C2735 | my-assets-waiting | employee | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C2736 | my-assets-waiting | employee | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C2737 | my-assets-waiting | employee | button "Notifications and achievements" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2738 | my-assets-waiting | employee | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2739 | my-assets-waiting | employee | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2740 | my-assets-waiting | employee | button[button] "My requests 1" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2741 | my-assets-waiting | employee | button[button] "Waiting for you 0" | Block 7 item 8 (manager step) | already the selected option; clicking it again keeps the view | WORKS |
| C2742 | asset-forms | employee | (page) load | owner list 8 Dec (#287 regression); < 3 s | 866 ms → /asset-forms | WORKS |
| C2743 | asset-forms | employee | (page) console errors | none | none | WORKS |
| C2744 | asset-forms | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2745 | asset-forms | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2746 | asset-forms | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2747 | asset-forms | employee | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C2748 | asset-forms | employee | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C2749 | asset-forms | employee | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C2750 | asset-forms | employee | button "Notifications and achievements" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C2751 | asset-forms | employee | a "Asset issuance form (single asset) AF-20261127-AC6271 · DK-05 · Sent 27 Nov 2026" | owner list 8 Dec (#287 regression) | goes to /asset-forms/c3255600d39f1623b9068bd3a | WORKS |
| C2752 | dashboard | employee | (page) load | sidebar: owner Phase 2; < 3 s | 1227 ms → /dashboard | WORKS |
| C2753 | dashboard | employee | (page) console errors | none | none | WORKS |
| C2754 | dashboard | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2755 | dashboard | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2756 | dashboard | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2757 | dashboard | employee | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2758 | dashboard | employee | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2759 | dashboard | employee | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2760 | dashboard | employee | button "Notifications and achievements" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2761 | dashboard | employee | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2762 | dashboard | employee | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2763 | dashboard | employee | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2764 | dashboard | employee | button[button] "0 projects you belong to" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2765 | dashboard | employee | button[button] "Weekly achievement Rohan Stub has the highest recorded hours this week 18h 10m r" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2766 | dashboard | employee | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2767 | dashboard | employee | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2768 | dashboard | employee | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2769 | dashboard | employee | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2770 | dashboard | employee | button[button] "Open leave analysis for Emery Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2771 | dashboard | employee | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2772 | dashboard | employee | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2773 | dashboard | employee | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2774 | dashboard | employee | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2775 | dashboard | employee | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2776 | dashboard | employee | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2777 | dashboard | employee | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2778 | dashboard | employee | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2779 | dashboard | employee | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2780 | dashboard | employee | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2781 | dashboard | employee | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2782 | dashboard | employee | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2783 | dashboard | employee | button[button] "2026-12-05: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2784 | dashboard | employee | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2785 | dashboard | employee | button[button] "2026-12-07: Leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2786 | dashboard | employee | button[button] "2026-12-08: Leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2787 | dashboard | employee | button[button] "2026-12-09: Leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2788 | dashboard | employee | button[button] "2026-12-10: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2789 | dashboard | employee | button[button] "2026-12-11: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2790 | dashboard | employee | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2791 | dashboard | employee | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2792 | dashboard | employee | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2793 | dashboard | employee | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2794 | dashboard | employee | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2795 | dashboard | employee | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2796 | dashboard | employee | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2797 | dashboard | employee | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2798 | dashboard | employee | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2799 | dashboard | employee | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2800 | dashboard | employee | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2801 | dashboard | employee | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2802 | dashboard | employee | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2803 | dashboard | employee | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2804 | dashboard | employee | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2805 | dashboard | employee | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2806 | dashboard | employee | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2807 | dashboard | employee | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2808 | dashboard | employee | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2809 | dashboard | employee | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2810 | dashboard | employee | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2811 | dashboard | employee | button[button] "Total present days: 5. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2812 | dashboard | employee | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2813 | dashboard | employee | button[button] "Total absent days: 0. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2814 | people | intern | (page) load | 00-design-inventory §People; < 3 s | 959 ms → /analytics/hr/people (access message shown) | WORKS |
| C2815 | people | intern | (page) console errors | none | none | WORKS |
| C2816 | people | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2817 | people | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2818 | people | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2819 | people | intern | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C2820 | people | intern | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C2821 | people | intern | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C2822 | people | intern | button "Notifications and achievements" | 00-design-inventory §People | updates the page | WORKS |
| C2823 | att-analytics | intern | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 904 ms → /analytics/hr/attendance#analytics (access message shown) | WORKS |
| C2824 | att-analytics | intern | (page) console errors | none | none | WORKS |
| C2825 | att-analytics | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2826 | att-analytics | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2827 | att-analytics | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2828 | att-analytics | intern | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C2829 | att-analytics | intern | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2830 | att-analytics | intern | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2831 | att-analytics | intern | button "Notifications and achievements" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2832 | att-daily | intern | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 897 ms → /analytics/hr/attendance#daily (access message shown) | WORKS |
| C2833 | att-daily | intern | (page) console errors | none | none | WORKS |
| C2834 | att-daily | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2835 | att-daily | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2836 | att-daily | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2837 | att-daily | intern | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C2838 | att-daily | intern | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2839 | att-daily | intern | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2840 | att-daily | intern | button "Notifications and achievements" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2841 | att-requests | intern | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 869 ms → /analytics/hr/attendance#requests (access message shown) | WORKS |
| C2842 | att-requests | intern | (page) console errors | none | none | WORKS |
| C2843 | att-requests | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2844 | att-requests | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2845 | att-requests | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2846 | att-requests | intern | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C2847 | att-requests | intern | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2848 | att-requests | intern | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2849 | att-requests | intern | button "Notifications and achievements" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2850 | att-monthly | intern | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 885 ms → /analytics/hr/attendance#monthly (access message shown) | WORKS |
| C2851 | att-monthly | intern | (page) console errors | none | none | WORKS |
| C2852 | att-monthly | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2853 | att-monthly | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2854 | att-monthly | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2855 | att-monthly | intern | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C2856 | att-monthly | intern | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2857 | att-monthly | intern | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2858 | att-monthly | intern | button "Notifications and achievements" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2859 | assets-analytics | intern | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 883 ms → /analytics/hr/assets#analytics (access message shown) | WORKS |
| C2860 | assets-analytics | intern | (page) console errors | none | none | WORKS |
| C2861 | assets-analytics | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2862 | assets-analytics | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2863 | assets-analytics | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2864 | assets-analytics | intern | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C2865 | assets-analytics | intern | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2866 | assets-analytics | intern | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2867 | assets-analytics | intern | button "Notifications and achievements" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2868 | assets-register | intern | (page) load | 00-design-inventory §Assets register; < 3 s | 876 ms → /analytics/hr/assets#register (access message shown) | WORKS |
| C2869 | assets-register | intern | (page) console errors | none | none | WORKS |
| C2870 | assets-register | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2871 | assets-register | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2872 | assets-register | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2873 | assets-register | intern | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C2874 | assets-register | intern | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2875 | assets-register | intern | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2876 | assets-register | intern | button "Notifications and achievements" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2877 | assets-requests | intern | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 875 ms → /analytics/hr/assets#requests (access message shown) | WORKS |
| C2878 | assets-requests | intern | (page) console errors | none | none | WORKS |
| C2879 | assets-requests | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2880 | assets-requests | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2881 | assets-requests | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2882 | assets-requests | intern | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C2883 | assets-requests | intern | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2884 | assets-requests | intern | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2885 | assets-requests | intern | button "Notifications and achievements" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2886 | my-assets | intern | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 887 ms → /my-assets | WORKS |
| C2887 | my-assets | intern | (page) console errors | none | none | WORKS |
| C2888 | my-assets | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2889 | my-assets | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2890 | my-assets | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2891 | my-assets | intern | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C2892 | my-assets | intern | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C2893 | my-assets | intern | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C2894 | my-assets | intern | button "Notifications and achievements" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2895 | my-assets | intern | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2896 | my-assets | intern | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2897 | my-assets | intern | button[button] "My requests 1" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2898 | my-assets | intern | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2899 | my-assets | intern | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2900 | my-assets | intern | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2901 | my-assets | intern | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2902 | my-assets | intern | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2903 | my-assets | intern | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2904 | my-assets | intern | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C2905 | my-assets-waiting | intern | (page) load | Block 7 item 8 (manager step); < 3 s | 875 ms → /my-assets?tab=waiting | WORKS |
| C2906 | my-assets-waiting | intern | (page) console errors | none | none | WORKS |
| C2907 | my-assets-waiting | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2908 | my-assets-waiting | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2909 | my-assets-waiting | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2910 | my-assets-waiting | intern | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C2911 | my-assets-waiting | intern | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C2912 | my-assets-waiting | intern | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C2913 | my-assets-waiting | intern | button "Notifications and achievements" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2914 | my-assets-waiting | intern | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2915 | my-assets-waiting | intern | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2916 | my-assets-waiting | intern | button[button] "My requests 1" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2917 | my-assets-waiting | intern | button[button] "Waiting for you 0" | Block 7 item 8 (manager step) | already the selected option; clicking it again keeps the view | WORKS |
| C2918 | asset-forms | intern | (page) load | owner list 8 Dec (#287 regression); < 3 s | 875 ms → /asset-forms | WORKS |
| C2919 | asset-forms | intern | (page) console errors | none | none | WORKS |
| C2920 | asset-forms | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2921 | asset-forms | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2922 | asset-forms | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2923 | asset-forms | intern | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C2924 | asset-forms | intern | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C2925 | asset-forms | intern | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C2926 | asset-forms | intern | button "Notifications and achievements" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C2927 | dashboard | intern | (page) load | sidebar: owner Phase 2; < 3 s | 1357 ms → /dashboard | WORKS |
| C2928 | dashboard | intern | (page) console errors | none | none | WORKS |
| C2929 | dashboard | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2930 | dashboard | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2931 | dashboard | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2932 | dashboard | intern | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2933 | dashboard | intern | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2934 | dashboard | intern | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2935 | dashboard | intern | button "Notifications and achievements" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2936 | dashboard | intern | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2937 | dashboard | intern | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2938 | dashboard | intern | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2939 | dashboard | intern | button[button] "0 projects you belong to" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2940 | dashboard | intern | button[button] "Weekly achievement Rohan Stub has the highest recorded hours this week 18h 10m r" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2941 | dashboard | intern | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2942 | dashboard | intern | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2943 | dashboard | intern | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2944 | dashboard | intern | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2945 | dashboard | intern | button[button] "Open leave analysis for Indra Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2946 | dashboard | intern | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2947 | dashboard | intern | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2948 | dashboard | intern | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2949 | dashboard | intern | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2950 | dashboard | intern | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2951 | dashboard | intern | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2952 | dashboard | intern | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2953 | dashboard | intern | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2954 | dashboard | intern | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2955 | dashboard | intern | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2956 | dashboard | intern | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2957 | dashboard | intern | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2958 | dashboard | intern | button[button] "2026-12-05: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2959 | dashboard | intern | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2960 | dashboard | intern | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2961 | dashboard | intern | button[button] "2026-12-08: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2962 | dashboard | intern | button[button] "2026-12-09: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2963 | dashboard | intern | button[button] "2026-12-10: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2964 | dashboard | intern | button[button] "2026-12-11: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2965 | dashboard | intern | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2966 | dashboard | intern | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2967 | dashboard | intern | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2968 | dashboard | intern | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2969 | dashboard | intern | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2970 | dashboard | intern | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2971 | dashboard | intern | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2972 | dashboard | intern | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2973 | dashboard | intern | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2974 | dashboard | intern | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2975 | dashboard | intern | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2976 | dashboard | intern | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2977 | dashboard | intern | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2978 | dashboard | intern | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2979 | dashboard | intern | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2980 | dashboard | intern | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2981 | dashboard | intern | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2982 | dashboard | intern | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2983 | dashboard | intern | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2984 | dashboard | intern | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2985 | dashboard | intern | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2986 | dashboard | intern | button[button] "Total present days: 7. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2987 | dashboard | intern | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2988 | dashboard | intern | button[button] "Total absent days: 0. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2989 | sidebar | super | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · My assets · ANALYTICS · HR Management · People · Attendance · Assets · ADMIN · Users & Roles · Departments · Settings · SE Sam Example Super Admin | WORKS |
| C2990 | redirects | super | /insights | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C2991 | redirects | super | /team | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C2992 | redirects | super | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C2993 | redirects | super | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /analytics/hr/attendance (Attendance) | WORKS |
| C2994 | redirects | super | /assets | retired pages redirect when switches on; Leave never retired | → /analytics/hr/assets#register (Assets) | WORKS |
| C2995 | redirects | super | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C2996 | redirects | super | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C2997 | redirects | super | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C2998 | sidebar | admin | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · My assets · ANALYTICS · HR Management · People · Attendance · Assets · ADMIN · Users & Roles · Departments · Settings · AE Alex Example Admin | WORKS |
| C2999 | redirects | admin | /insights | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3000 | redirects | admin | /team | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3001 | redirects | admin | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3002 | redirects | admin | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /analytics/hr/attendance (Attendance) | WORKS |
| C3003 | redirects | admin | /assets | retired pages redirect when switches on; Leave never retired | → /analytics/hr/assets#register (Assets) | WORKS |
| C3004 | redirects | admin | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C3005 | redirects | admin | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C3006 | redirects | admin | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3007 | sidebar | hr | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · My assets · ANALYTICS · HR Management · People · Attendance · Assets · Settings · HS Harper Sample Employee | WORKS |
| C3008 | redirects | hr | /insights | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3009 | redirects | hr | /team | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3010 | redirects | hr | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3011 | redirects | hr | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /analytics/hr/attendance (Attendance) | WORKS |
| C3012 | redirects | hr | /assets | retired pages redirect when switches on; Leave never retired | → /analytics/hr/assets#register (Assets) | WORKS |
| C3013 | redirects | hr | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C3014 | redirects | hr | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C3015 | redirects | hr | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3016 | sidebar | manager | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · Departments · MY WORK · My Attendance · Leave · ANALYTICS · HR Management · People · Attendance · Settings · MD Morgan Demo Manager | WORKS |
| C3017 | redirects | manager | /insights | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3018 | redirects | manager | /team | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3019 | redirects | manager | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3020 | redirects | manager | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /analytics/hr/attendance (Attendance) | WORKS |
| C3021 | redirects | manager | /assets | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3022 | redirects | manager | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C3023 | redirects | manager | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C3024 | redirects | manager | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3025 | sidebar | teamlead | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · My assets · ANALYTICS · HR Management · People · Attendance · Settings · TD Taylor Demo Team Lead | WORKS |
| C3026 | redirects | teamlead | /insights | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3027 | redirects | teamlead | /team | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3028 | redirects | teamlead | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3029 | redirects | teamlead | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /analytics/hr/attendance (Attendance) | WORKS |
| C3030 | redirects | teamlead | /assets | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3031 | redirects | teamlead | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C3032 | redirects | teamlead | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C3033 | redirects | teamlead | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3034 | sidebar | employee | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · My assets · Settings · ET Emery Test Employee | WORKS |
| C3035 | redirects | employee | /insights | retired pages redirect when switches on; Leave never retired | → /dashboard (Good afternoon, Emery) | WORKS |
| C3036 | redirects | employee | /team | retired pages redirect when switches on; Leave never retired | → /dashboard (Good afternoon, Emery) | WORKS |
| C3037 | redirects | employee | /analytics | retired pages redirect when switches on; Leave never retired | → /dashboard (Good afternoon, Emery) | WORKS |
| C3038 | redirects | employee | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /dashboard (Good afternoon, Emery) | WORKS |
| C3039 | redirects | employee | /assets | retired pages redirect when switches on; Leave never retired | → /dashboard (Good afternoon, Emery) | WORKS |
| C3040 | redirects | employee | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C3041 | redirects | employee | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C3042 | redirects | employee | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr (HR Management) | WORKS |
| C3043 | sidebar | intern | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · My assets · Settings · IT Indra Test Intern | WORKS |
| C3044 | redirects | intern | /insights | retired pages redirect when switches on; Leave never retired | → /dashboard (Good afternoon, Indra) | WORKS |
| C3045 | redirects | intern | /team | retired pages redirect when switches on; Leave never retired | → /dashboard (Good afternoon, Indra) | WORKS |
| C3046 | redirects | intern | /analytics | retired pages redirect when switches on; Leave never retired | → /dashboard (Good afternoon, Indra) | WORKS |
| C3047 | redirects | intern | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /dashboard (Good afternoon, Indra) | WORKS |
| C3048 | redirects | intern | /assets | retired pages redirect when switches on; Leave never retired | → /dashboard (Good afternoon, Indra) | WORKS |
| C3049 | redirects | intern | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C3050 | redirects | intern | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C3051 | redirects | intern | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr (HR Management) | WORKS |
